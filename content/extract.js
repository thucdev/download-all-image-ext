(function (root) {
  const GAI = (root.GAI = root.GAI || {});
  const GROUP_ORDER = { gallery: 0, video: 500, variation: 1000, description: 2000, page: 3000, other: 4000 };
  const DESCRIPTION_HEADING = /mô tả sản phẩm|chi tiết sản phẩm|product description|product details/i;
  const REVIEWS_HEADING = /đánh giá sản phẩm|product ratings|customer reviews/i;
  const MAX_IMAGES = 200;

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function eachRoot(fn) {
    const stack = [document];
    const seen = new Set();
    while (stack.length) {
      const node = stack.pop();
      if (!node || seen.has(node)) continue;
      seen.add(node);
      fn(node);
      const elements = node.querySelectorAll ? node.querySelectorAll("*") : [];
      for (const el of elements) {
        if (el.shadowRoot) stack.push(el.shadowRoot);
      }
    }
  }

  function largestSrcset(srcset) {
    let bestUrl = "";
    let bestScore = -1;
    for (const part of String(srcset || "").split(",")) {
      const bits = part.trim().split(/\s+/);
      const url = bits[0];
      if (!url) continue;
      const desc = bits[1] || "1x";
      let score = 1;
      if (/w$/i.test(desc)) score = parseInt(desc, 10) || 1;
      else if (/x$/i.test(desc)) score = (parseFloat(desc) || 1) * 1000;
      if (score >= bestScore) {
        bestScore = score;
        bestUrl = url;
      }
    }
    return bestUrl;
  }

  function bestImageSource(img) {
    const lazy =
      img.getAttribute("data-src") ||
      img.getAttribute("data-original") ||
      img.getAttribute("data-lazy-src") ||
      img.getAttribute("data-lazy") ||
      "";
    const current = img.currentSrc || img.getAttribute("src") || "";
    const fromSet = largestSrcset(img.getAttribute("srcset") || img.getAttribute("data-srcset") || "");
    if (fromSet) return fromSet;
    if (lazy && (!current || /^(data:|blob:|about:)/i.test(current) || /placeholder|blank|1x1|sprite/i.test(current))) {
      return lazy;
    }
    return current || lazy;
  }

  function boxSize(el) {
    const rect = el.getBoundingClientRect();
    const width = el.naturalWidth || el.videoWidth || Math.round(rect.width) || 0;
    const height = el.naturalHeight || el.videoHeight || Math.round(rect.height) || 0;
    return { width, height, max: Math.max(width, height) };
  }

  function findHeading(pattern) {
    const nodes = document.querySelectorAll("h1,h2,h3,h4,h5,div,span,p,section,button");
    for (const el of nodes) {
      if (el.childElementCount > 4) continue;
      if (el.querySelector("img, video, picture")) continue;
      const text = (el.innerText || el.textContent || "").trim();
      if (!text || text.length > 48) continue;
      if (pattern.test(text)) return el;
    }
    return null;
  }

  function isAfter(start, el) {
    if (!start || !el || start === el) return false;
    return (start.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
  }

  function pageTitle() {
    const heading = document.querySelector("h1");
    const fromHeading = heading && (heading.innerText || "").trim();
    if (fromHeading && fromHeading.length > 2 && fromHeading.length < 180) return fromHeading;
    return (document.title || "images")
      .replace(/\s*[|\-–—].*shopee.*$/i, "")
      .trim();
  }

  function junkUrl(url) {
    return /pixel|tracking|analytics|favicon|sprite|blank\.(gif|png)|spacer|data:image\/svg|\.svg(\?|$)|emoji\.php|\/rsrc\.php|\/images\/emoji|\/rsrc\/|safe_image\.php\?.*url=/i.test(url);
  }

  function hintedSize(url) {
    const match = String(url).match(/[sp](\d{2,4})x(\d{2,4})/i);
    if (!match) return 0;
    return Math.max(Number(match[1]), Number(match[2]));
  }

  function upsert(map, image) {
    if (!image || !image.key || !image.url) return;
    const prev = map.get(image.key);
    if (!prev) {
      map.set(image.key, image);
      return;
    }
    const rank = { gallery: 4, description: 3, variation: 2, page: 1, other: 0 };
    let group;
    if (image.fromApi && prev.fromApi) {
      group = rank[image.group] >= rank[prev.group] ? image.group : prev.group;
    } else if (image.fromApi) {
      group = image.group;
    } else if (prev.fromApi) {
      group = prev.group;
    } else {
      group = rank[image.group] > rank[prev.group] ? image.group : prev.group;
    }
    const fromApi = Boolean(image.fromApi || prev.fromApi);
    const order = group === image.group ? image.order : prev.order;
    map.set(image.key, {
      ...prev,
      ...image,
      group,
      order,
      fromApi,
      width: Math.max(prev.width || 0, image.width || 0),
      height: Math.max(prev.height || 0, image.height || 0),
      alt: prev.alt || image.alt || ""
    });
  }

  function addUrl(map, rawUrl, meta) {
    const canonical = GAI.canonicalImageUrl(rawUrl, location.href);
    if (!canonical || junkUrl(canonical.url)) return;
    let upgraded = false;
    if (canonical.id) {
      try {
        const raw = new URL(rawUrl, location.href);
        raw.hash = "";
        raw.search = "";
        upgraded = raw.href !== canonical.url;
      } catch (error) {
        upgraded = true;
      }
    }
    let width = upgraded ? 0 : meta.width || 0;
    let height = upgraded ? 0 : meta.height || 0;
    if (!upgraded) {
      const hinted = hintedSize(canonical.url);
      if (hinted > Math.max(width, height)) {
        width = hinted;
        height = hinted;
      }
    }
    upsert(map, {
      key: canonical.key,
      url: canonical.url,
      group: meta.group || "other",
      order: meta.order ?? GROUP_ORDER[meta.group || "other"] + (meta.index || 0),
      width,
      height,
      alt: meta.alt || "",
      fromApi: Boolean(meta.fromApi)
    });
  }

  function isInDescription(el, start, end) {
    if (!isAfter(start, el)) return false;
    if (end && isAfter(end, el)) return false;
    if (!end) {
      const delta = el.getBoundingClientRect().top - start.getBoundingClientRect().top;
      if (delta > 14000) return false;
    }
    return true;
  }

  function classifyShopee(el, size, descriptionHeading, reviewsHeading) {
    if (el.closest && el.closest("header, nav, footer")) return "other";
    if (descriptionHeading && isInDescription(el, descriptionHeading, reviewsHeading)) return "description";
    if ((descriptionHeading && isAfter(descriptionHeading, el)) || (reviewsHeading && isAfter(reviewsHeading, el))) {
      return "other";
    }
    if (size.max >= 48 || size.max === 0) return "gallery";
    if (size.max >= 28) return "variation";
    return "other";
  }

  function collectDom(map, isShopee) {
    const descriptionHeading = isShopee ? findHeading(DESCRIPTION_HEADING) : null;
    const reviewsHeading = isShopee ? findHeading(REVIEWS_HEADING) : null;
    let index = 0;

    eachRoot((root) => {
      for (const img of root.querySelectorAll ? root.querySelectorAll("img, video[poster], source[srcset]") : []) {
        if (img.tagName === "SOURCE") {
          const url = largestSrcset(img.getAttribute("srcset") || "");
          if (!url) continue;
          addUrl(map, url, { group: isShopee ? "other" : "page", index: index++, width: 0, height: 0 });
          continue;
        }
        const url = img.tagName === "VIDEO" ? img.getAttribute("poster") : bestImageSource(img);
        if (!url) continue;
        const size = boxSize(img);
        const group = isShopee ? classifyShopee(img, size, descriptionHeading, reviewsHeading) : "page";
        addUrl(map, url, {
          group,
          index: index++,
          width: size.width,
          height: size.height,
          alt: img.alt || img.getAttribute("aria-label") || ""
        });
      }

      const styled = root.querySelectorAll ? root.querySelectorAll("[style*='url']") : [];
      for (const el of styled) {
        const bg = el.style.backgroundImage || "";
        for (const match of bg.matchAll(/url\((['"]?)(.*?)\1\)/gi)) {
          const size = boxSize(el);
          const group = isShopee ? classifyShopee(el, size, descriptionHeading, reviewsHeading) : "page";
          addUrl(map, match[2], { group, index: index++, width: size.width, height: size.height });
        }
      }
    });

    if (isShopee) return;
    try {
      for (const entry of performance.getEntriesByType("resource")) {
        const photo = /\.(png|jpe?g|webp|gif|avif)(\?|$)/i.test(entry.name) || /scontent[^/]*\.fbcdn\.net/i.test(entry.name);
        if (!photo || junkUrl(entry.name)) continue;
        const hinted = hintedSize(entry.name);
        const bytes = entry.encodedBodySize || 0;
        if (hinted > 0 && hinted < 120) continue;
        if (hinted < 120 && bytes > 0 && bytes < 20000) continue;
        if (!hinted && !bytes && !/\.(png|jpe?g|webp)(\?|$)/i.test(entry.name)) continue;
        addUrl(map, entry.name, { group: "page", index: index++, width: 0, height: 0 });
      }
    } catch (error) {
      /* performance entries are optional */
    }
  }

  function idsOf(value, bucket) {
    if (!value) return;
    if (typeof value === "string") {
      const bare = GAI.normalizeFileId(value);
      if (bare) bucket.push(bare);
      for (const hit of value.matchAll(/\/file\/([a-z0-9][a-z0-9_-]*)/gi)) {
        const id = GAI.normalizeFileId(hit[1]);
        if (id) bucket.push(id);
      }
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((entry) => idsOf(entry, bucket));
      return;
    }
    if (typeof value === "object") {
      for (const key of ["image_id", "img_id", "image", "url", "images"]) {
        if (value[key]) idsOf(value[key], bucket);
      }
    }
  }

  function unique(list) {
    const seen = new Set();
    const out = [];
    for (const item of list) {
      const id = GAI.normalizeFileId(item) || GAI.fileIdFromUrl(item);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      out.push(id);
    }
    return out;
  }

  function parsePdpPayload(payload) {
    if (!payload || typeof payload !== "object" || payload.error) return null;
    const data = payload.data || payload;
    const item = data.item || data;
    if (!item || typeof item !== "object") return null;
    const photos = item.product_images || data.product_images || {};
    const gallery = [];
    const variations = [];
    const description = [];
    idsOf(item.image, gallery);
    idsOf(item.images, gallery);
    idsOf(photos.images, gallery);
    idsOf(item.tier_variations, variations);
    idsOf(photos.first_tier_variations, variations);
    idsOf(photos.sorted_variation_image_index_list, variations);
    idsOf(item.description, description);
    const paragraphs = item.rich_text_description?.paragraph_list || data.rich_text_description?.paragraph_list || [];
    for (const paragraph of paragraphs) {
      if (!paragraph || typeof paragraph !== "object") continue;
      if (paragraph.img_id || paragraph.image_id || paragraph.type === 1) idsOf(paragraph, description);
    }
    const parsed = {
      title: item.title || item.name || "",
      gallery: unique(gallery),
      variations: unique(variations),
      description: unique(description),
      videos: collectApiVideos(item)
    };
    if (!parsed.gallery.length && !parsed.variations.length && !parsed.description.length && !parsed.videos.length) {
      return null;
    }
    return parsed;
  }

  function videoScore(format) {
    const url = String(format.url || format.path || "");
    if (!/^https?:/i.test(url) || /\.m3u8(\?|$)/i.test(url)) return -1;
    const profile = String(format.profile || format.mime || format.defn || "");
    if (/m3u8|hls|mpegurl/i.test(profile) && !/\.mp4(\?|$)/i.test(url)) return -1;
    if (/ori|source|raw/i.test(String(format.defn || ""))) return 1000000000000 + (Number(format.size) || 0);
    const named = Number(String(format.defn || "").replace(/\D/g, "")) || 0;
    const width = Number(format.width) || named;
    return width * 1000000 + Math.min(Number(format.size) || 0, 999999);
  }

  function absorbVideoFormats(value, formats, depth) {
    if (!value || depth > 5) return;
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
        try {
          absorbVideoFormats(JSON.parse(trimmed), formats, depth + 1);
        } catch (error) {
          /* not JSON */
        }
      } else if (/^https?:/i.test(trimmed)) {
        formats.push({ url: trimmed, width: 1 });
      }
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((entry) => absorbVideoFormats(entry, formats, depth + 1));
      return;
    }
    if (typeof value !== "object") return;
    if (value.url || value.path) formats.push(value);
    if (value.formats) absorbVideoFormats(value.formats, formats, depth + 1);
    if (value.default_format) absorbVideoFormats(value.default_format, formats, depth + 1);
    if (value.mms_data) absorbVideoFormats(value.mms_data, formats, depth + 1);
  }

  function bestVideoUrl(node) {
    const formats = [];
    absorbVideoFormats(node.formats, formats, 0);
    absorbVideoFormats(node.default_format, formats, 0);
    absorbVideoFormats(node.mms_data, formats, 0);
    absorbVideoFormats(node.video_url, formats, 0);
    if (!formats.length && /^https?:/i.test(String(node.url || ""))) formats.push(node);
    let best = null;
    let bestScore = -1;
    for (const format of formats) {
      const score = videoScore(format);
      if (score > bestScore) {
        bestScore = score;
        best = format;
      }
    }
    if (!best) return null;
    return {
      url: best.url || best.path,
      width: Number(best.width) || Number(String(best.defn || "").replace(/\D/g, "")) || 0,
      height: Number(best.height) || 0
    };
  }

  function pushVideo(found, video) {
    if (!video || !video.url || /\.m3u8(\?|$)/i.test(video.url)) return;
    if (found.some((item) => item.url === video.url)) return;
    found.push(video);
  }

  function collectApiVideos(item) {
    const found = [];
    const visit = (node) => {
      if (!node) return;
      if (Array.isArray(node)) {
        node.forEach(visit);
        return;
      }
      if (typeof node !== "object") return;
      if (!(node.video_id || node.vid || node.mms_data || node.formats || node.default_format || node.video_url)) return;
      const picked = bestVideoUrl(node);
      if (!picked) return;
      pushVideo(found, {
        ...picked,
        poster: node.thumb_url || node.cover || node.thumbnail || node.poster || "",
        duration: node.duration || node.video_duration || 0
      });
    };
    visit(item.video_info_list);
    visit(item.video_info);
    visit(item.product_video);
    visit(item.product_images && item.product_images.video);
    visit(item.product_images && item.product_images.videos);
    const paragraphs = item.rich_text_description?.paragraph_list || [];
    for (const paragraph of paragraphs) {
      visit(paragraph?.video || paragraph?.video_info);
      if (paragraph?.video_url) visit({ video_url: paragraph.video_url, duration: paragraph.duration });
    }
    if (typeof item.description === "string") {
      for (const match of item.description.matchAll(/<(?:video|source)\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)) {
        if (/video|mp4|webm|m4v|\.mov/i.test(match[0])) pushVideo(found, { url: match[1], width: 0, height: 0, poster: "", duration: 0 });
      }
    }
    return found;
  }

  function videoExt(url) {
    const match = String(url || "").split("?")[0].match(/\.(mp4|webm|mov|m4v)$/i);
    return match ? match[1].toLowerCase() : "mp4";
  }

  function videoDurationLabel(duration) {
    let seconds = Number(duration) || 0;
    if (!seconds) return "";
    if (seconds > 1000) seconds = Math.round(seconds / 1000);
    else seconds = Math.round(seconds);
    if (!seconds) return "";
    const minutes = Math.floor(seconds / 60);
    const remain = seconds % 60;
    return minutes ? `${minutes}:${String(remain).padStart(2, "0")}` : `${seconds}s`;
  }

  function resolvePoster(poster) {
    if (!poster) return "";
    if (/^https?:/i.test(poster)) return GAI.canonicalImageUrl(poster, location.href)?.url || poster;
    const id = GAI.normalizeFileId(poster) || GAI.fileIdFromUrl(poster);
    if (!id) return "";
    const region = GAI.regionFromHost(location.hostname) || "vn";
    return `https://down-${region}.img.susercontent.com/file/${id}`;
  }

  function addVideo(map, rawUrl, meta) {
    let absolute;
    try {
      absolute = new URL(rawUrl, location.href);
    } catch (error) {
      return;
    }
    if (!/^https?:$/i.test(absolute.protocol) || /\.m3u8(\?|$)/i.test(absolute.pathname)) return;
    const videoLike =
      meta.force ||
      /\.(mp4|webm|mov|m4v)$/i.test(absolute.pathname) ||
      /(^|\.)video\.|vod\.|fbcdn\.net\/v\/|\/video/i.test(`${absolute.hostname}${absolute.pathname}`);
    if (!videoLike || /\.(m4s|mpd)(\?|$)/i.test(absolute.pathname)) return;
    if (/doubleclick|googlesyndication|google-analytics|scorecardresearch|adservice|taboola|outbrain/i.test(absolute.hostname)) {
      return;
    }
    const key = `video:${absolute.href}`;
    if (map.has(key)) return;
    const width = meta.width || 0;
    const height = meta.height || 0;
    const shortSide = width && height ? Math.min(width, height) : width;
    const durationLabel = videoDurationLabel(meta.duration);
    const label = ["Video", shortSide ? `${shortSide}p` : "", durationLabel].filter(Boolean).join(" · ");
    map.set(key, {
      key,
      url: absolute.href,
      kind: "video",
      group: "video",
      order: GROUP_ORDER.video + map.size,
      width,
      height,
      alt: meta.alt || "Video",
      poster: resolvePoster(meta.poster || ""),
      ext: videoExt(absolute.href),
      label,
      fromApi: Boolean(meta.fromApi)
    });
  }

  function decodeEmbeddedUrl(raw) {
    try {
      return JSON.parse(`"${raw}"`);
    } catch (error) {
      return String(raw).replace(/\\\//g, "/").replace(/\\u0026/gi, "&").replace(/&amp;/g, "&");
    }
  }

  function embeddedVideoUrls(text) {
    const pull = (pattern) => {
      const found = [];
      const re = new RegExp(pattern, "g");
      let match;
      while ((match = re.exec(text))) found.push(decodeEmbeddedUrl(match[1]));
      return found;
    };
    const hd = pull('"(?:browser_native_hd_url|playable_url_quality_hd)"\\s*:\\s*"([^"]+)"');
    const sd = pull('"(?:browser_native_sd_url|playable_url)"\\s*:\\s*"([^"]+)"');
    return hd.length ? hd : sd;
  }

  function collectPageMedia(map, videos) {
    for (const meta of document.querySelectorAll('meta[property="og:image"], meta[property="og:image:url"], meta[name="twitter:image"], meta[property="og:video"], meta[property="og:video:url"]')) {
      const content = meta.getAttribute("content");
      if (!content) continue;
      if (/video/i.test(meta.getAttribute("property") || "")) {
        if (/\.(mp4|webm|mov|m4v)(\?|$)/i.test(content) || /fbcdn\.net/i.test(content)) addVideo(videos, content, { force: true });
      } else addUrl(map, content, { group: "page", index: 0, width: 0, height: 0 });
    }

    let scanned = 0;
    for (const script of document.scripts) {
      const text = script.textContent || "";
      if (text.length < 40 || text.length > 5000000 || !/playable_url|browser_native_|fbcdn\.net/i.test(text)) continue;
      scanned += 1;
      if (scanned > 40) break;
      for (const url of embeddedVideoUrls(text)) addVideo(videos, url, { force: true });
    }

    const nodes = document.querySelectorAll("div, a, span");
    let checked = 0;
    for (const el of nodes) {
      if (checked >= 250) break;
      const rect = el.getBoundingClientRect();
      if (rect.width < 80 || rect.height < 80) continue;
      checked += 1;
      const bg = getComputedStyle(el).backgroundImage;
      if (!bg || bg === "none") continue;
      for (const match of bg.matchAll(/url\((['"]?)(.*?)\1\)/gi)) {
        addUrl(map, match[2], { group: "page", index: checked, width: Math.round(rect.width), height: Math.round(rect.height) });
      }
    }
  }

  function collectDomVideos(videos) {
    eachRoot((root) => {
      const nodes = root.querySelectorAll ? root.querySelectorAll("video") : [];
      for (const video of nodes) {
        if (video.closest && video.closest("header, nav, footer")) continue;
        const size = boxSize(video);
        const sources = [
          video.currentSrc,
          video.getAttribute("src"),
          video.getAttribute("data-src"),
          video.getAttribute("data-video-src"),
          video.getAttribute("data-url")
        ];
        for (const source of video.querySelectorAll("source")) {
          sources.push(source.src || source.getAttribute("src"));
        }
        for (const src of sources) {
          if (!src || String(src).startsWith("blob:")) continue;
          addVideo(videos, src, {
            force: true,
            poster: video.getAttribute("poster") || "",
            width: size.width,
            height: size.height,
            alt: video.getAttribute("aria-label") || "Video"
          });
        }
      }
    });
    try {
      for (const entry of performance.getEntriesByType("resource")) {
        if (!/\.(mp4|webm|mov|m4v)(\?|$)/i.test(entry.name) && entry.initiatorType !== "video") continue;
        if (entry.encodedBodySize && entry.encodedBodySize < 100000) continue;
        addVideo(videos, entry.name, { force: false, width: 0, height: 0 });
      }
    } catch (error) {
      /* performance entries are optional */
    }
  }

  async function fetchPdp(ids) {
    const url = `/api/v4/pdp/get_pc?shop_id=${ids.shopId}&item_id=${ids.itemId}&detail_level=0`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    try {
      const response = await fetch(url, {
        credentials: "include",
        signal: controller.signal,
        headers: {
          accept: "application/json",
          "x-api-source": "pc",
          "x-requested-with": "XMLHttpRequest",
          "x-shopee-language": "vi"
        }
      });
      if (!response.ok) return null;
      const payload = await response.json();
      return parsePdpPayload(payload);
    } catch (error) {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  function applyCatalog(map, catalog) {
    const region = GAI.regionFromHost(location.hostname) || "vn";
    const host = `https://down-${region}.img.susercontent.com`;
    const groups = [
      ["gallery", catalog.gallery],
      ["variation", catalog.variations],
      ["description", catalog.description]
    ];
    for (const [group, ids] of groups) {
      ids.forEach((id, index) => {
        addUrl(map, `${host}/file/${id}`, {
          group,
          order: GROUP_ORDER[group] + index,
          fromApi: true
        });
      });
    }
  }

  async function revealPage(maxSteps) {
    const start = window.scrollY;
    const step = Math.max(Math.round(window.innerHeight * 0.85), 320);
    const limit = maxSteps || 15;
    try {
      for (let i = 0; i < limit; i += 1) {
        const height = Math.min(document.documentElement.scrollHeight || 0, 30000);
        const next = Math.min(start + step * (i + 1), height);
        window.scrollTo(0, next);
        await sleep(180);
        if (next >= height - 4) break;
      }
      const heading = findHeading(DESCRIPTION_HEADING);
      if (heading) heading.scrollIntoView({ block: "center" });
      await sleep(250);
      const buttons = document.querySelectorAll("button, [role='button']");
      for (const button of buttons) {
        const text = (button.innerText || "").trim();
        if (!/^(xem thêm|see more|view more)$/i.test(text)) continue;
        if (heading && !isAfter(heading, button)) continue;
        button.click();
        await sleep(400);
        break;
      }
    } finally {
      window.scrollTo(0, start);
    }
  }

  function visibleEnough(image) {
    const maxSide = Math.max(image.width || 0, image.height || 0);
    const knownTiny = image.width > 0 && image.height > 0 && maxSide < 24;
    if (knownTiny && image.group !== "gallery" && image.group !== "description") return false;
    if (String(image.key).startsWith("shopee:")) return true;
    if (image.group === "gallery" || image.group === "description" || image.group === "variation") return true;
    return maxSide === 0 || maxSide >= 80;
  }

  async function collectImages(options) {
    const opts = options || {};
    const isTop = window === window.top;
    const isShopee = /shopee\./i.test(location.hostname);
    const product = isShopee ? GAI.productIdsFromUrl(location.href) : null;
    let catalog = null;
    let revealed = false;

    if (isTop && product) catalog = await fetchPdp(product);

    const needsReveal =
      isTop &&
      opts.reveal !== "off" &&
      (opts.reveal === "force" || !isShopee || !catalog || catalog.description.length === 0);
    if (needsReveal) {
      await revealPage(isShopee ? 15 : 8);
      revealed = true;
      if (!catalog && product) catalog = await fetchPdp(product);
    }

    const map = new Map();
    const videos = new Map();
    if (isTop && product) {
      const params = new URL(location.href).searchParams.get("image_ids") || "";
      params
        .split(",")
        .map((id) => id.trim())
        .filter(Boolean)
        .forEach((id, index) => {
          addUrl(map, `https://${location.hostname}/file/${id}`, {
            group: "gallery",
            order: index,
            fromApi: false
          });
        });
    }
    collectDom(map, isShopee);
    collectDomVideos(videos);
    if (isTop && !isShopee) collectPageMedia(map, videos);
    if (catalog) {
      applyCatalog(map, catalog);
      for (const video of catalog.videos || []) {
        addVideo(videos, video.url, { ...video, fromApi: true, force: true });
      }
    }

    const images = [...map.values()]
      .filter(visibleEnough)
      .sort((a, b) => a.order - b.order || a.url.localeCompare(b.url))
      .slice(0, MAX_IMAGES)
      .map((image) => ({
        key: image.key,
        url: image.url,
        kind: "image",
        group: image.group,
        width: image.width || 0,
        height: image.height || 0,
        alt: image.alt || ""
      }));
    for (const video of videos.values()) {
      if (images.length >= MAX_IMAGES) break;
      images.push({
        key: video.key,
        url: video.url,
        kind: "video",
        group: "video",
        width: video.width || 0,
        height: video.height || 0,
        alt: video.alt || "Video",
        poster: video.poster || "",
        ext: video.ext || "mp4",
        label: video.label || "Video"
      });
    }
    images.sort((a, b) => (GROUP_ORDER[a.group] ?? 9000) - (GROUP_ORDER[b.group] ?? 9000) || a.url.localeCompare(b.url));

    return {
      isTop,
      title: (catalog && catalog.title) || (isTop ? pageTitle() : ""),
      isShopee,
      source: catalog ? "product" : "page",
      revealed,
      images
    };
  }

  GAI.collectImages = collectImages;
  GAI.parsePdpPayload = parsePdpPayload;
  GAI.embeddedVideoUrls = embeddedVideoUrls;
})(typeof globalThis !== "undefined" ? globalThis : this);
