(function (root) {
  const GAI = (root.GAI = root.GAI || {});

  const HOST_REGIONS = [
    [/(?:^|\.)shopee\.vn$/i, "vn"],
    [/(?:^|\.)shopee\.sg$/i, "sg"],
    [/(?:^|\.)shopee\.co\.th$/i, "th"],
    [/(?:^|\.)shopee\.co\.id$/i, "id"],
    [/(?:^|\.)shopee\.com\.my$/i, "my"],
    [/(?:^|\.)shopee\.ph$/i, "ph"],
    [/(?:^|\.)shopee\.tw$/i, "tw"],
    [/(?:^|\.)shopee\.com\.br$/i, "br"],
    [/(?:^|\.)shopee\.com\.mx$/i, "mx"],
    [/(?:^|\.)shopee\.pl$/i, "pl"],
    [/(?:^|\.)shopee\.cl$/i, "cl"],
    [/(?:^|\.)shopee\.com\.co$/i, "co"]
  ];

  function regionFromHost(hostname) {
    const host = String(hostname || "").toLowerCase();
    const cdn = host.match(/(?:^|\.)down-([a-z0-9]+)\.img\.susercontent\.com$/);
    if (cdn) return cdn[1];
    for (const [pattern, region] of HOST_REGIONS) {
      if (pattern.test(host)) return region;
    }
    return "";
  }

  function isShopeeHost(hostname) {
    return /susercontent\.com|shopee\./i.test(String(hostname || ""));
  }

  function normalizeFileId(raw) {
    let id = String(raw || "");
    try {
      id = decodeURIComponent(id);
    } catch (error) {
      /* keep the raw id */
    }
    id = id.split("@")[0].split("?")[0];
    id = id.replace(/\.(webp|avif|jpe?g|png|gif)$/i, "");
    id = id.replace(/_(tn|covered|xxhdpi|xhdpi|hdpi)$/i, "");
    if (!/^[a-z0-9][a-z0-9_-]{5,}$/i.test(id)) return "";
    return id;
  }

  function fileIdFromUrl(url) {
    const match = String(url || "").match(/\/file\/([a-z0-9][a-z0-9_-]*)/i);
    if (!match) return "";
    return normalizeFileId(match[1]);
  }

  function cdnOrigin(imageHost, pageHost) {
    const host = String(imageHost || "").toLowerCase();
    if (/^down-[a-z0-9]+\.img\.susercontent\.com$/i.test(host)) {
      return `https://${host}`;
    }
    const region = regionFromHost(host) || regionFromHost(pageHost) || "vn";
    return `https://down-${region}.img.susercontent.com`;
  }

  function canonicalImageUrl(rawUrl, pageHref) {
    let pageHost = "";
    try {
      pageHost = pageHref ? new URL(pageHref).hostname : "";
    } catch (error) {
      pageHost = "";
    }
    let absolute;
    try {
      absolute = new URL(rawUrl, pageHref || "https://localhost/");
    } catch (error) {
      return null;
    }
    if (!/^https?:$/i.test(absolute.protocol)) return null;

    const id = isShopeeHost(absolute.hostname) ? fileIdFromUrl(absolute.href) : "";
    if (id) {
      const origin = cdnOrigin(absolute.hostname, pageHost);
      return {
        url: `${origin}/file/${id}`,
        key: `shopee:${id}`,
        id
      };
    }

    absolute.hash = "";
    return {
      url: absolute.href,
      key: absolute.href,
      id: ""
    };
  }

  function safeFileName(name, fallback) {
    const cleaned = String(name || "")
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/[. ]+$/g, "")
      .slice(0, 80);
    return cleaned || fallback || "images";
  }

  function productIdsFromUrl(href) {
    const match = String(href || "").match(/i\.(\d+)\.(\d+)/);
    if (!match) return null;
    return { shopId: match[1], itemId: match[2] };
  }

  GAI.regionFromHost = regionFromHost;
  GAI.normalizeFileId = normalizeFileId;
  GAI.fileIdFromUrl = fileIdFromUrl;
  GAI.canonicalImageUrl = canonicalImageUrl;
  GAI.safeFileName = safeFileName;
  GAI.productIdsFromUrl = productIdsFromUrl;
  GAI.isShopeeHost = isShopeeHost;
})(typeof globalThis !== "undefined" ? globalThis : this);
