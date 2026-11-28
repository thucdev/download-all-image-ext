const GROUP_LABELS = {
  gallery: "Product photos",
  video: "Videos",
  variation: "Variations",
  description: "Description",
  page: "Page images",
  other: "Other"
};

const GROUP_RANK = { gallery: 0, video: 1, variation: 2, description: 3, page: 4, other: 5 };

const state = {
  tabId: null,
  pageUrl: "",
  title: "images",
  images: [],
  selected: new Set(),
  scanning: false
};

const els = {
  count: document.querySelector("#count"),
  pageTitle: document.querySelector("#page-title"),
  status: document.querySelector("#status"),
  toolbar: document.querySelector("#toolbar"),
  list: document.querySelector("#list"),
  footer: document.querySelector("#footer"),
  showSmall: document.querySelector("#show-small"),
  includeVideos: document.querySelector("#include-videos"),
  convertWebp: document.querySelector("#convert-webp"),
  downloadZip: document.querySelector("#download-zip"),
  downloadFiles: document.querySelector("#download-files"),
  copyLinks: document.querySelector("#copy-links")
};

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "gai-progress") {
    setStatus(`Fetching ${message.current} of ${message.total}… Keep this popup open.`);
  }
});

document.querySelector("#select-all").addEventListener("click", () => {
  visibleImages().forEach((image) => state.selected.add(image.key));
  render();
});

document.querySelector("#select-none").addEventListener("click", () => {
  visibleImages().forEach((image) => state.selected.delete(image.key));
  render();
});

document.querySelector("#rescan").addEventListener("click", () => scan("force"));
els.showSmall.addEventListener("change", render);
els.includeVideos.addEventListener("change", render);
els.downloadZip.addEventListener("click", () => downloadZip());
els.downloadFiles.addEventListener("click", () => saveSeparately(chosenImages()));
els.copyLinks.addEventListener("click", copyLinks);
els.list.addEventListener("change", (event) => {
  const input = event.target.closest("input[data-key]");
  if (!input) return;
  if (input.checked) state.selected.add(input.dataset.key);
  else state.selected.delete(input.dataset.key);
  updateActions();
});

scan("auto");

function setStatus(text) {
  els.status.textContent = text || "";
}

function isSmall(image) {
  if (image.kind === "video") return false;
  if (image.group === "gallery" || image.group === "variation" || image.group === "description") return false;
  const maxSide = Math.max(image.width || 0, image.height || 0);
  return maxSide > 0 && maxSide < 100;
}

function visibleImages() {
  return state.images.filter((image) => {
    if (image.kind === "video" && !els.includeVideos.checked) return false;
    if (!els.showSmall.checked && isSmall(image)) return false;
    return true;
  });
}

function chosenImages() {
  const visible = new Set(visibleImages().map((image) => image.key));
  return state.images.filter((image) => state.selected.has(image.key) && visible.has(image.key));
}

function defaultOn(image) {
  if (image.kind === "video") return true;
  if (image.group === "gallery" || image.group === "variation" || image.group === "description") return true;
  const maxSide = Math.max(image.width || 0, image.height || 0);
  return image.group === "page" && (maxSide === 0 || maxSide >= 100);
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[char]));
}

function updateActions() {
  const selected = chosenImages();
  const visible = visibleImages();
  els.count.textContent = state.images.length ? `${selected.length} selected` : "";
  els.downloadZip.disabled = selected.length === 0 || state.scanning;
  els.downloadFiles.disabled = selected.length === 0 || state.scanning;
  els.copyLinks.disabled = selected.length === 0;
  els.downloadZip.textContent = selected.length ? `Download ZIP (${selected.length})` : "Download ZIP";
  if (!visible.length && state.images.length) {
    els.list.innerHTML = '<p class="empty">Only small images were found. Turn on Small to see them.</p>';
  }
}

function render() {
  const visible = visibleImages();
  if (!state.images.length) {
    els.list.innerHTML = '<p class="empty">No images or videos found. Open a product page and scan again after the media loads.</p>';
    updateActions();
    return;
  }

  const groups = new Map();
  for (const image of visible) {
    if (!groups.has(image.group)) groups.set(image.group, []);
    groups.get(image.group).push(image);
  }
  const order = [...groups.keys()].sort((a, b) => (GROUP_RANK[a] ?? 9) - (GROUP_RANK[b] ?? 9));
  els.list.innerHTML = order
    .map((group) => {
      const images = groups.get(group);
      const cards = images
        .map((image) => {
          const checked = state.selected.has(image.key);
          const size = image.kind === "video"
            ? image.label || "Video"
            : String(image.key).startsWith("shopee:")
              ? "full size"
              : image.width && image.height
                ? `${image.width}×${image.height}`
                : "size unknown";
          const media = image.kind === "video"
            ? image.poster
              ? `<img src="${esc(image.poster)}" alt="${esc(image.alt || "Video")}" />`
              : `<video muted preload="metadata" src="${esc(image.url)}"></video>`
            : `<img src="${esc(image.url)}" alt="${esc(image.alt || "Image")}" />`;
          const badge = image.kind === "video" ? `<span class="badge">MP4</span>` : "";
          return `<label class="card${checked ? "" : " off"}">
            <input type="checkbox" data-key="${esc(image.key)}" ${checked ? "checked" : ""} />
            ${media}
            ${badge}
            <span class="meta">${esc(size)}</span>
          </label>`;
        })
        .join("");
      return `<section class="group"><h2>${esc(GROUP_LABELS[group] || group)} · ${images.length}</h2><div class="grid">${cards}</div></section>`;
    })
    .join("");
  updateActions();
}

async function scan(reveal) {
  if (state.scanning) return;
  state.scanning = true;
  els.toolbar.classList.add("hidden");
  els.footer.classList.add("hidden");
  els.pageTitle.textContent = reveal === "force" ? "Scanning again…" : "Scanning this page…";
  setStatus("Looking for images on this page.");
  els.list.innerHTML = "";

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !/^https?:/i.test(tab.url || "")) {
      els.pageTitle.textContent = "Open a web page";
      setStatus("This extension runs on normal http and https pages.");
      els.list.innerHTML = '<p class="empty">Open a Shopee product page, then click the extension icon.</p>';
      return;
    }
    state.tabId = tab.id;
    state.pageUrl = tab.url || "";
    await executeInPage(tab.id, { files: ["lib/image-url.js", "content/extract.js"] });
    const frames = await executeInPage(tab.id, {
      func: (mode) => globalThis.GAI.collectImages({ reveal: mode }),
      args: [reveal]
    });
    const merged = mergeFrames(frames.map((frame) => frame.result).filter(Boolean));
    state.title = merged.title || "images";
    state.images = merged.images;
    state.selected = new Set(merged.images.filter(defaultOn).map((image) => image.key));
    els.pageTitle.textContent = state.title;
    els.pageTitle.title = state.title;
    els.toolbar.classList.remove("hidden");
    els.footer.classList.remove("hidden");
    if (merged.source === "product") {
      setStatus("Full-size product, variation, and description photos.");
    } else if (merged.revealed && !merged.isShopee) {
      setStatus("Collected photos and videos on this page, including media that loads while scrolling.");
    } else if (merged.isShopee) {
      setStatus("Collected from the page. Scan again to scroll the description into view.");
    } else {
      setStatus("Large images are selected. Turn on Small for icons and thumbnails.");
    }
    const videoCount = merged.images.filter((image) => image.kind === "video").length;
    if (videoCount) {
      setStatus(`${els.status.textContent} ${videoCount} video${videoCount === 1 ? "" : "s"} will be packed into the same ZIP.`);
    }
    render();
  } catch (error) {
    els.pageTitle.textContent = "Could not scan this page";
    setStatus(error.message || String(error));
  } finally {
    state.scanning = false;
    updateActions();
  }
}

async function executeInPage(tabId, details) {
  try {
    return await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, ...details });
  } catch (error) {
    return chrome.scripting.executeScript({ target: { tabId }, ...details });
  }
}

function mergeFrames(results) {
  const map = new Map();
  let title = "";
  let source = "page";
  let isShopee = false;
  let revealed = false;
  for (const result of results) {
    if (result.isTop && result.title) title = result.title;
    if (result.source === "product") source = "product";
    if (result.isShopee) isShopee = true;
    if (result.revealed) revealed = true;
    for (const image of result.images || []) {
      const prev = map.get(image.key);
      if (!prev || (GROUP_RANK[image.group] ?? 9) < (GROUP_RANK[prev.group] ?? 9)) {
        map.set(image.key, {
          ...prev,
          ...image,
          poster: image.poster || prev?.poster || "",
          label: image.label || prev?.label || "",
          ext: image.ext || prev?.ext || "",
          width: Math.max(prev?.width || 0, image.width || 0),
          height: Math.max(prev?.height || 0, image.height || 0)
        });
      } else {
        prev.width = Math.max(prev.width || 0, image.width || 0);
        prev.height = Math.max(prev.height || 0, image.height || 0);
        prev.poster = prev.poster || image.poster || "";
        prev.label = prev.label || image.label || "";
        prev.ext = prev.ext || image.ext || "";
      }
    }
  }
  const images = [...map.values()].sort((a, b) => (GROUP_RANK[a.group] ?? 9) - (GROUP_RANK[b.group] ?? 9) || a.url.localeCompare(b.url));
  return { title, source, isShopee, revealed, images };
}

function stemsFor(images) {
  const counters = {};
  return images.map((image) => {
    const folder = {
      gallery: "product",
      video: "videos",
      variation: "variations",
      description: "description",
      page: "page",
      other: "other"
    }[image.group] || "images";
    counters[folder] = (counters[folder] || 0) + 1;
    return { ...image, stem: `${folder}/${String(counters[folder]).padStart(2, "0")}` };
  });
}

function zipFileName() {
  return `${GAI.safeFileName(state.title, "images")}.zip`;
}

async function downloadZip() {
  const chosen = stemsFor(chosenImages());
  const images = chosen.filter((item) => item.kind !== "video");
  const videos = chosen.filter((item) => item.kind === "video");
  if (!chosen.length || !state.tabId) return;
  lock(true);
  setStatus(`Fetching ${chosen.length} file${chosen.length === 1 ? "" : "s"}… Keep this popup open.`);
  try {
    let files = [];
    let failedImages = [];
    let imageError = "";
    if (images.length) {
      try {
        await executeInPage(state.tabId, { files: ["content/download.js"] });
        const [response] = await chrome.scripting.executeScript({
          target: { tabId: state.tabId },
          func: (payload) => globalThis.GAI.downloadZip(payload),
          args: [{
            images: images.map((image) => ({ url: image.url, stem: image.stem })),
            convertWebp: els.convertWebp.checked
          }]
        });
        const result = response?.result;
        if (!result) throw new Error("The page did not return the images.");
        files = (result.files || []).map((file) => ({ name: file.name, data: toBytes(file.data) }));
        failedImages = result.failed || [];
        if (failedImages.length) {
          const failedUrls = new Set(failedImages.map((item) => item.url));
          const fallback = images.filter((image) => failedUrls.has(image.url));
          const stillFailed = [];
          for (const image of fallback) {
            try {
              files.push(await fetchRemoteImage(image, state.pageUrl));
            } catch (error) {
              stillFailed.push(image);
            }
          }
          if (stillFailed.length) await saveSeparately(stillFailed, { quiet: true });
          failedImages = stillFailed;
        } else if (!files.length) {
          const stillFailed = [];
          for (const image of images) {
            try {
              files.push(await fetchRemoteImage(image, state.pageUrl));
            } catch (error) {
              stillFailed.push(image);
            }
          }
          if (stillFailed.length) await saveSeparately(stillFailed, { quiet: true });
          failedImages = stillFailed;
        }
      } catch (error) {
        imageError = error.message || String(error);
      }
    }

    const videoErrors = [];
    for (let index = 0; index < videos.length; index += 1) {
      const video = videos[index];
      setStatus(`Fetching video ${index + 1} of ${videos.length}… Keep this popup open.`);
      try {
        files.push(await fetchVideoFile(video, state.pageUrl));
      } catch (error) {
        videoErrors.push(error.message || String(error));
      }
    }

    if (files.length) await saveZip(GAI.zipStore(files), zipFileName());
    const packedImages = files.filter((file) => !String(file.name).startsWith("videos/")).length;
    const packedVideos = videos.length - videoErrors.length;
    const notes = [];
    const packed = [];
    if (packedImages) packed.push(`${packedImages} image${packedImages === 1 ? "" : "s"}`);
    if (packedVideos) packed.push(`${packedVideos} video${packedVideos === 1 ? "" : "s"}`);
    if (packed.length) notes.push(`Saved ${packed.join(" and ")} in one ZIP.`);
    if (failedImages.length) notes.push(`${failedImages.length} image${failedImages.length === 1 ? "" : "s"} saved separately.`);
    if (videoErrors.length) notes.push(`${videoErrors.length} video${videoErrors.length === 1 ? "" : "s"} could not be read.`);
    if (imageError) notes.push(imageError);
    setStatus(notes.join(" ") || "Nothing was saved.");
  } catch (error) {
    setStatus(error.message || String(error));
  } finally {
    lock(false);
  }
}

function sniffVideo(buf, contentType) {
  const type = String(contentType || "").toLowerCase();
  if (buf.length > 12 && buf[4] === 0x66 && buf[5] === 0x74 && buf[6] === 0x79 && buf[7] === 0x70) {
    const brand = String.fromCharCode(buf[8], buf[9], buf[10], buf[11]);
    return brand === "qt  " ? "mov" : "mp4";
  }
  if (buf.length > 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return "webm";
  if (type.includes("mp4")) return "mp4";
  if (type.includes("webm")) return "webm";
  if (type.includes("quicktime")) return "mov";
  return "";
}

async function fetchRemoteBytes(url, pageUrl, timeout) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(url, {
      credentials: "omit",
      signal: controller.signal,
      referrer: pageUrl || undefined,
      referrerPolicy: "strict-origin-when-cross-origin"
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return {
      data: new Uint8Array(await response.arrayBuffer()),
      type: response.headers.get("content-type") || ""
    };
  } catch (error) {
    const message = error && error.name === "AbortError" ? "timed out" : error.message || String(error);
    throw new Error(message);
  } finally {
    clearTimeout(timer);
  }
}

function sniffImage(buf, contentType) {
  const type = String(contentType || "").toLowerCase();
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpg";
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "png";
  if (buf.length >= 6 && buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) return "gif";
  if (buf.length >= 12 && buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46) return "webp";
  if (type.includes("jpeg")) return "jpg";
  if (type.includes("png")) return "png";
  if (type.includes("webp")) return "webp";
  if (type.includes("gif")) return "gif";
  return "";
}

async function fetchRemoteImage(image, pageUrl) {
  const { data, type } = await fetchRemoteBytes(image.url, pageUrl, 25000);
  if (data.byteLength > 15 * 1024 * 1024) throw new Error("image is larger than 15 MB");
  const ext = sniffImage(data, type);
  if (!ext) throw new Error("the link did not return an image");
  return { name: `${image.stem}.${ext}`, data };
}

async function fetchVideoFile(video, pageUrl) {
  const { data, type } = await fetchRemoteBytes(video.url, pageUrl, 120000);
  if (data.byteLength > 150 * 1024 * 1024) throw new Error("video is larger than 150 MB");
  const ext = sniffVideo(data, type);
  if (!ext) throw new Error("the link did not return a video file");
  return { name: `${video.stem}.${ext}`, data };
}

async function saveZip(bytes, filename) {
  const url = URL.createObjectURL(new Blob([toBytes(bytes)], { type: "application/zip" }));
  try {
    const downloadId = await chrome.downloads.download({
      url,
      filename: `Get All Images/${filename}`,
      conflictAction: "uniquify",
      saveAs: false
    });
    const onChanged = (delta) => {
      if (delta.id !== downloadId) return;
      const state = delta.state?.current;
      if (state === "complete" || state === "interrupted") {
        chrome.downloads.onChanged.removeListener(onChanged);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    };
    chrome.downloads.onChanged.addListener(onChanged);
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

async function saveSeparately(images, options) {
  const named = images[0]?.stem ? images : stemsFor(images);
  if (!options?.quiet) {
    lock(true);
    setStatus(`Saving ${named.length} files…`);
  }
  try {
    for (const image of named) {
      const ext = image.kind === "video" ? image.ext || "mp4" : els.convertWebp.checked ? "jpg" : "img";
      await chrome.downloads.download({
        url: image.url,
        filename: `Get All Images/${GAI.safeFileName(state.title, "images")}/${image.stem}.${ext}`,
        conflictAction: "uniquify",
        saveAs: false
      });
    }
    if (!options?.quiet) setStatus(`Saved ${named.length} files to Downloads / Get All Images.`);
  } catch (error) {
    if (!options?.quiet) setStatus(error.message || String(error));
  } finally {
    if (!options?.quiet) lock(false);
  }
}

async function copyLinks() {
  const images = chosenImages();
  try {
    await navigator.clipboard.writeText(images.map((image) => image.url).join("\n"));
    setStatus(`Copied ${images.length} links.`);
  } catch (error) {
    setStatus("Could not copy links.");
  }
}

function lock(locked) {
  state.scanning = locked;
  els.downloadZip.disabled = locked || chosenImages().length === 0;
  els.downloadFiles.disabled = locked || chosenImages().length === 0;
  document.querySelector("#rescan").disabled = locked;
}

function toBytes(value) {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (Array.isArray(value)) return Uint8Array.from(value);
  if (value && ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  if (value && typeof value === "object") {
    const length = value.length || Object.keys(value).length;
    const bytes = new Uint8Array(length);
    for (let i = 0; i < length; i += 1) bytes[i] = value[i];
    return bytes;
  }
  throw new Error("Download data was empty.");
}
