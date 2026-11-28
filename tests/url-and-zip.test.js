const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { execFileSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const context = {
  console,
  TextEncoder,
  Uint8Array,
  Uint32Array,
  DataView,
  Date,
  URL,
  decodeURIComponent
};
context.globalThis = context;
vm.createContext(context);

for (const file of ["lib/image-url.js", "lib/zip.js", "content/extract.js"]) {
  vm.runInContext(fs.readFileSync(path.join(root, file), "utf8"), context, { filename: file });
}

const { GAI } = context;
const page = "https://shopee.vn/product-i.1601407758.45215322077";

const thumb = GAI.canonicalImageUrl(
  "https://down-vn.img.susercontent.com/file/vn-11134207-81ztc-mrdjojzkglc058_tn",
  page
);
assert.equal(thumb.url, "https://down-vn.img.susercontent.com/file/vn-11134207-81ztc-mrdjojzkglc058");
assert.equal(thumb.key, "shopee:vn-11134207-81ztc-mrdjojzkglc058");

const resized = GAI.canonicalImageUrl(
  "https://down-vn.img.susercontent.com/file/vn-11134207-81ztc-mrdjojzkglc058@resize_w82_nl.webp",
  page
);
assert.equal(resized.url, thumb.url);
assert.equal(resized.key, thumb.key);

const cf = GAI.canonicalImageUrl(
  "https://cf.shopee.vn/file/vn-11134207-81ztc-mrdjojzkglc058.webp",
  page
);
assert.equal(cf.url, thumb.url);

const sg = GAI.canonicalImageUrl(
  "https://cf.shopee.sg/file/sg-11134201-abcde-ffffffffffff",
  "https://shopee.sg/item-i.1.2"
);
assert.equal(sg.url, "https://down-sg.img.susercontent.com/file/sg-11134201-abcde-ffffffffffff");

const plain = GAI.canonicalImageUrl("https://example.com/banner.jpg?w=100", page);
assert.equal(plain.url, "https://example.com/banner.jpg?w=100");
assert.equal(plain.id, "");

assert.equal(GAI.productIdsFromUrl(page).shopId, "1601407758");
assert.equal(GAI.productIdsFromUrl(page).itemId, "45215322077");
assert.equal(GAI.safeFileName('Đầm: Ren / test?. '), "Đầm Ren test");

const parsed = GAI.parsePdpPayload({
  data: {
    item: {
      title: "Đầm Ren",
      image: "vn-11134207-81ztc-mrdjojzkglc058",
      images: ["vn-11134207-81ztc-mrdjojzkglc058", "vn-11134207-81ztc-bbbbbbbbbbbbbb"],
      tier_variations: [{ name: "Màu", images: ["vn-11134207-81ztc-cccccccccccccc", ""] }],
      description: '<img src="https://cf.shopee.vn/file/vn-11134207-81ztc-dddddddddddddd.webp">',
      rich_text_description: {
        paragraph_list: [{ type: 1, img_id: "vn-11134207-81ztc-eeeeeeeeeeeeee" }]
      },
      product_images: {
        images: [{ image_id: "vn-11134207-81ztc-ffffffffffff" }]
      },
      video_info_list: [
        {
          video_id: "abc123def456",
          thumb_url: "vn-11134207-81ztc-vvvvvvvvvvvvvv",
          duration: 15000,
          formats: [
            { defn: "V480P", url: "https://down-tx-sg.vod.susercontent.com/c/low.mp4", width: 480, height: 854 },
            { defn: "V720P", url: "https://down-tx-sg.vod.susercontent.com/c/high.mp4", width: 720, height: 1280 },
            { defn: "HLS", url: "https://down-tx-sg.vod.susercontent.com/c/stream.m3u8", width: 1080, height: 1920 }
          ]
        }
      ]
    }
  }
});
assert.equal(parsed.title, "Đầm Ren");
assert.equal(
  parsed.gallery.join(","),
  [
    "vn-11134207-81ztc-mrdjojzkglc058",
    "vn-11134207-81ztc-bbbbbbbbbbbbbb",
    "vn-11134207-81ztc-ffffffffffff"
  ].join(",")
);
assert.equal(parsed.variations.join(","), "vn-11134207-81ztc-cccccccccccccc");
assert.equal(
  parsed.description.join(","),
  ["vn-11134207-81ztc-dddddddddddddd", "vn-11134207-81ztc-eeeeeeeeeeeeee"].join(",")
);
assert.equal(parsed.videos.length, 1);
assert.equal(parsed.videos[0].url, "https://down-tx-sg.vod.susercontent.com/c/high.mp4");
assert.equal(parsed.videos[0].width, 720);
assert.equal(parsed.videos[0].poster, "vn-11134207-81ztc-vvvvvvvvvvvvvv");
assert.equal(parsed.videos[0].duration, 15000);

const embedded = GAI.embeddedVideoUrls(
  '{"browser_native_hd_url":"https:\\/\\/video.xx.fbcdn.net\\/v\\/t42\\/clip.mp4?x=1\\u0026y=2","browser_native_sd_url":"https:\\/\\/video.xx.fbcdn.net\\/v\\/t42\\/clip-sd.mp4"}'
);
assert.equal(embedded.join("\n"), "https://video.xx.fbcdn.net/v/t42/clip.mp4?x=1&y=2");

const png = Uint8Array.from([
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1,
  8, 6, 0, 0, 0, 31, 21, 196, 137, 0, 0, 0, 13, 73, 68, 65, 84, 120, 156, 99, 248, 255,
  255, 63, 0, 5, 254, 2, 254, 167, 53, 129, 132, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130
]);
const zipBytes = GAI.zipStore(
  [
    { name: "product/01.png", data: png },
    { name: "description/01.jpg", data: Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]) }
  ],
  new Date("2026-01-02T03:04:06Z")
);
const zipPath = path.join(__dirname, "sample.zip");
fs.writeFileSync(zipPath, zipBytes);

const listing = execFileSync("python", ["-c", `
import zipfile, pathlib
path = pathlib.Path(r"${zipPath}")
with zipfile.ZipFile(path) as zf:
    bad = zf.testzip()
    names = zf.namelist()
    first = zf.read(names[0])[:8]
print("BAD" if bad else "OK")
print("\\n".join(names))
print(list(first))
`], { encoding: "utf8" });
assert.match(listing, /OK/);
assert.match(listing, /product\/01\.png/);
assert.match(listing, /description\/01\.jpg/);
assert.match(listing, /137, 80, 78, 71/);
fs.unlinkSync(zipPath);

console.log("url and zip tests passed");
