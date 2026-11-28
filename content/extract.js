(function (root) {
  const GAI = (root.GAI = root.GAI || {});
  const GROUP_ORDER = { gallery: 0, variation: 1000, description: 2000, page: 3000, other: 4000 };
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
    return /pixel|tracking|analytics|favicon|sprite|blank\.(gif|png)|spacer|data:image\/svg|\.svg(\?|$)/i.test(url);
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
    upsert(map, {
      key: canonical.key,
      url: canonical.url,
      id: canonical.id,
      group: meta.group || "other",
      order: meta.order ?? GROUP_ORDER[meta.group || "other"] + (meta.index || 0),
      width: upgraded ? 0 : meta.width || 0,
      height: upgraded ? 0 : meta.height || 0,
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
    const descriptionHeading = isShopee
      ? findHeading(/mô tả sản phẩm|chi tiết sản phẩm|product description|product details/i)
      : null;
    const reviewsHeading = isShopee
      ? findHeading(/đánh giá sản phẩm|product ratings|customer reviews/i)
      : null;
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
  }

  function idsOf(value, bucket) {
    if (!value) return;
    if (typeof value === "string") {
      const fromUrl = GAI.fileIdFromUrl(value) || GAI.normalizeFileId(value);
      if (fromUrl) bucket.push(fromUrl);
      const htmlIds = value.match(/\/file\/([^"'?\s@>]+)/gi) || [];
      for (const hit of htmlIds) {
        const id = GAI.fileIdFromUrl(hit);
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
      description: unique(description)
    };
    if (!parsed.gallery.length && !parsed.variations.length && !parsed.description.length) return null;
    return parsed;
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
          fromApi: true,
          index
        });
      });
    }
  }

  async function revealPage() {
    const start = window.scrollY;
    const step = Math.max(Math.round(window.innerHeight * 0.85), 320);
    try {
      for (let i = 0; i < 15; i += 1) {
        const height = Math.min(document.documentElement.scrollHeight || 0, 30000);
        const next = Math.min(start + step * (i + 1), height);
        window.scrollTo(0, next);
        await sleep(180);
        if (next >= height - 4) break;
      }
      const heading = findHeading(/mô tả sản phẩm|chi tiết sản phẩm|product description|product details/i);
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
    const isShopee = Boolean(opts.forceShopee) || /shopee\./i.test(location.hostname);
    const product = isShopee ? GAI.productIdsFromUrl(location.href) : null;
    let catalog = null;
    let revealed = false;

    if (isTop && product) catalog = await fetchPdp(product);

    const needsReveal =
      isTop &&
      isShopee &&
      opts.reveal !== "off" &&
      (opts.reveal === "force" || !catalog || catalog.description.length === 0);
    if (needsReveal) {
      await revealPage();
      revealed = true;
      if (!catalog && product) catalog = await fetchPdp(product);
    }

    const map = new Map();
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
            fromApi: false,
            index
          });
        });
    }
    collectDom(map, isShopee);
    if (catalog) applyCatalog(map, catalog);

    const images = [...map.values()]
      .filter(visibleEnough)
      .sort((a, b) => a.order - b.order || a.url.localeCompare(b.url))
      .slice(0, MAX_IMAGES)
      .map((image) => ({
        key: image.key,
        url: image.url,
        group: image.group,
        width: image.width || 0,
        height: image.height || 0,
        alt: image.alt || "",
        fromApi: Boolean(image.fromApi)
      }));

    return {
      frameUrl: location.href,
      isTop,
      title: (catalog && catalog.title) || (isTop ? pageTitle() : ""),
      isShopee,
      source: catalog ? "product" : "page",
      revealed,
      counts: catalog
        ? {
            gallery: catalog.gallery.length,
            variation: catalog.variations.length,
            description: catalog.description.length
          }
        : null,
      images
    };
  }

  GAI.collectImages = collectImages;
  GAI.parsePdpPayload = parsePdpPayload;
})(typeof globalThis !== "undefined" ? globalThis : this);
