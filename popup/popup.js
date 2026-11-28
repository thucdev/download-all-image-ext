const GROUP_LABELS = {
  gallery: "Product photos",
  variation: "Variations",
  description: "Description",
  page: "Page images",
  other: "Other"
};

const GROUP_RANK = { gallery: 0, variation: 1, description: 2, page: 3, other: 4 };

const state = {
  tabId: null,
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
  if (image.group === "gallery" || image.group === "variation" || image.group === "description") return false;
  const maxSide = Math.max(image.width || 0, image.height || 0);
  return maxSide > 0 && maxSide < 160;
}

function visibleImages() {
  if (els.showSmall.checked) return state.images;
  return state.images.filter((image) => !isSmall(image));
}

function chosenImages() {
  const visible = new Set(visibleImages().map((image) => image.key));
  return state.images.filter((image) => state.selected.has(image.key) && visible.has(image.key));
}

function defaultOn(image) {
  if (image.group === "gallery" || image.group === "variation" || image.group === "description") return true;
  const maxSide = Math.max(image.width || 0, image.height || 0);
  return image.group === "page" && maxSide >= 160;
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
    els.list.innerHTML = '<p class="empty">No images found. Open a product page and scan again after the photos load.</p>';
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
          const size = String(image.key).startsWith("shopee:")
            ? "full size"
            : image.width && image.height
              ? `${image.width}×${image.height}`
              : "size unknown";
          return `<label class="card${checked ? "" : " off"}">
            <input type="checkbox" data-key="${esc(image.key)}" ${checked ? "checked" : ""} />
            <img src="${esc(image.url)}" alt="${esc(image.alt || "Image")}" />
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
    await inject(tab.id, ["lib/image-url.js", "content/extract.js"]);
    const frames = await runCollect(tab.id, reveal);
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
    } else if (merged.revealed) {
      setStatus("Collected from the page. Scan again if the description was still loading.");
    } else if (merged.isShopee) {
      setStatus("Collected from the page. Scan again to scroll the description into view.");
    } else {
      setStatus("Large images are selected. Turn on Small for icons and thumbnails.");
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

async function inject(tabId, files) {
  try {
    await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files });
  } catch (error) {
    await chrome.scripting.executeScript({ target: { tabId }, files });
  }
}

async function runCollect(tabId, reveal) {
  try {
    return await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      func: (mode) => globalThis.GAI.collectImages({ reveal: mode }),
      args: [reveal]
    });
  } catch (error) {
    return chrome.scripting.executeScript({
      target: { tabId },
      func: (mode) => globalThis.GAI.collectImages({ reveal: mode }),
      args: [reveal]
    });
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
          width: Math.max(prev?.width || 0, image.width || 0),
          height: Math.max(prev?.height || 0, image.height || 0)
        });
      } else {
        prev.width = Math.max(prev.width || 0, image.width || 0);
        prev.height = Math.max(prev.height || 0, image.height || 0);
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
  const images = stemsFor(chosenImages());
  if (!images.length || !state.tabId) return;
  lock(true);
  setStatus(`Fetching ${images.length} images… Keep this popup open.`);
  try {
    await inject(state.tabId, ["lib/image-url.js", "lib/zip.js", "content/download.js"]);
    const [response] = await chrome.scripting.executeScript({
      target: { tabId: state.tabId },
      func: (payload) => globalThis.GAI.downloadZip(payload),
      args: [{
        images: images.map((image) => ({ url: image.url, stem: image.stem })),
        zipName: zipFileName(),
        convertWebp: els.convertWebp.checked
      }]
    });
    const result = response?.result;
    if (!result) throw new Error("The page did not return a download.");
    if (result.zip) {
      await saveZip(result.zip, result.zipName || zipFileName());
    }
    if (result.failed?.length) {
      const failedUrls = new Set(result.failed.map((item) => item.url));
      const fallback = images.filter((image) => failedUrls.has(image.url));
      if (fallback.length) await saveSeparately(fallback, { quiet: true });
      setStatus(`Saved ${result.saved || 0} in the ZIP. ${result.failed.length} saved as separate files.`);
    } else if (result.saved) {
      setStatus(`Saved ${result.saved} images to Downloads / Get All Images.`);
    } else {
      setStatus("Could not read the image files from this page.");
      await saveSeparately(images, { quiet: true });
      setStatus("The site blocked the ZIP, so the original files were saved separately.");
    }
  } catch (error) {
    setStatus(error.message || String(error));
  } finally {
    lock(false);
  }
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
      const ext = els.convertWebp.checked ? "jpg" : "img";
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
