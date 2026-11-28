(function (root) {
  const GAI = (root.GAI = root.GAI || {});
  const MAX_BYTES = 15 * 1024 * 1024;

  function sniff(buf, contentType) {
    const type = String(contentType || "").toLowerCase();
    if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpg";
    if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "png";
    if (buf.length >= 6 && buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) return "gif";
    if (
      buf.length >= 12 &&
      buf[0] === 0x52 &&
      buf[1] === 0x49 &&
      buf[2] === 0x46 &&
      buf[3] === 0x46 &&
      buf[8] === 0x57 &&
      buf[9] === 0x45 &&
      buf[10] === 0x42 &&
      buf[11] === 0x50
    ) {
      return "webp";
    }
    if (buf.length > 12 && buf[4] === 0x66 && buf[5] === 0x74 && buf[6] === 0x79 && buf[7] === 0x70) {
      const brand = String.fromCharCode(buf[8], buf[9], buf[10], buf[11]);
      if (brand.startsWith("av")) return "avif";
    }
    if (type.includes("jpeg")) return "jpg";
    if (type.includes("png")) return "png";
    if (type.includes("webp")) return "webp";
    if (type.includes("gif")) return "gif";
    if (type.includes("avif")) return "avif";
    return "";
  }

  async function mapPool(items, limit, fn) {
    const results = new Array(items.length);
    let cursor = 0;
    async function worker() {
      while (cursor < items.length) {
        const index = cursor;
        cursor += 1;
        results[index] = await fn(items[index], index);
      }
    }
    const workers = Math.max(1, Math.min(limit, items.length));
    await Promise.all(Array.from({ length: workers }, () => worker()));
    return results;
  }

  function report(current, total) {
    try {
      chrome.runtime.sendMessage({ type: "gai-progress", current, total });
    } catch (error) {
      /* popup may have closed */
    }
  }

  async function toJpeg(buf) {
    const bitmap = await createImageBitmap(new Blob([buf]));
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d", { alpha: false });
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close?.();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
    if (!blob) throw new Error("could not convert to jpg");
    return {
      data: new Uint8Array(await blob.arrayBuffer()),
      ext: "jpg",
      width: canvas.width,
      height: canvas.height
    };
  }

  async function fetchOne(image, convertWebp) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);
    try {
      const response = await fetch(image.url, {
        credentials: "omit",
        mode: "cors",
        signal: controller.signal,
        headers: { accept: "image/jpeg,image/png,image/webp,image/*;q=0.8" }
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const buf = new Uint8Array(await response.arrayBuffer());
      if (buf.byteLength > MAX_BYTES) throw new Error("image is larger than 15 MB");
      const ext = sniff(buf, response.headers.get("content-type"));
      if (!ext) throw new Error("response was not an image");
      if (convertWebp && ext !== "jpg" && ext !== "png") {
        try {
          const converted = await toJpeg(buf);
          return { ok: true, name: `${image.stem}.${converted.ext}`, data: converted.data };
        } catch (error) {
          return { ok: true, name: `${image.stem}.${ext}`, data: buf };
        }
      }
      const finalExt = ext === "jpeg" ? "jpg" : ext;
      return { ok: true, name: `${image.stem}.${finalExt}`, data: buf };
    } catch (error) {
      const message = error && error.name === "AbortError" ? "timed out" : error.message || String(error);
      return { ok: false, url: image.url, stem: image.stem, error: message };
    } finally {
      clearTimeout(timer);
    }
  }

  async function downloadZip(payload) {
    const images = payload.images || [];
    let finished = 0;
    report(0, images.length);
    const results = await mapPool(images, 3, async (image) => {
      const result = await fetchOne(image, payload.convertWebp !== false);
      finished += 1;
      report(finished, images.length);
      return result;
    });

    const files = results.filter((result) => result.ok).map((result) => ({ name: result.name, data: result.data }));
    const failed = results
      .filter((result) => !result.ok)
      .map((result) => ({ url: result.url, stem: result.stem, error: result.error }));

    if (!files.length) {
      return { ok: false, saved: 0, failed };
    }

    return {
      ok: true,
      saved: files.length,
      failed,
      zipName: payload.zipName || "images.zip",
      zip: GAI.zipStore(files)
    };
  }

  GAI.downloadZip = downloadZip;
})(typeof globalThis !== "undefined" ? globalThis : this);
