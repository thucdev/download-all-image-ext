const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const sizes = [16, 32, 48, 128];

function create(size) {
  const pixels = new Uint8Array(size * size * 4);
  const scale = size / 128;

  function set(x, y, r, g, b, a) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= size || iy >= size) return;
    const offset = (iy * size + ix) * 4;
    const srcA = a / 255;
    const dstA = pixels[offset + 3] / 255;
    const outA = srcA + dstA * (1 - srcA);
    if (outA === 0) return;
    pixels[offset] = Math.round((r * srcA + pixels[offset] * dstA * (1 - srcA)) / outA);
    pixels[offset + 1] = Math.round((g * srcA + pixels[offset + 1] * dstA * (1 - srcA)) / outA);
    pixels[offset + 2] = Math.round((b * srcA + pixels[offset + 2] * dstA * (1 - srcA)) / outA);
    pixels[offset + 3] = Math.round(outA * 255);
  }

  function fillRoundRect(x, y, w, h, radius, color) {
    for (let py = Math.floor(y); py < y + h; py += 1) {
      for (let px = Math.floor(x); px < x + w; px += 1) {
        const cx = Math.min(Math.max(px, x + radius), x + w - radius);
        const cy = Math.min(Math.max(py, y + radius), y + h - radius);
        const dx = px - cx;
        const dy = py - cy;
        if (dx * dx + dy * dy <= radius * radius) set(px, py, ...color);
      }
    }
  }

  function fillCircle(cx, cy, radius, color) {
    for (let py = Math.floor(cy - radius); py <= cy + radius; py += 1) {
      for (let px = Math.floor(cx - radius); px <= cx + radius; px += 1) {
        const dx = px - cx;
        const dy = py - cy;
        if (dx * dx + dy * dy <= radius * radius) set(px, py, ...color);
      }
    }
  }

  function fillPolygon(points, color) {
    const ys = points.map((point) => point[1]);
    const minY = Math.floor(Math.min(...ys));
    const maxY = Math.ceil(Math.max(...ys));
    for (let py = minY; py <= maxY; py += 1) {
      const nodes = [];
      for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
        const [xi, yi] = points[i];
        const [xj, yj] = points[j];
        if ((yi < py && yj >= py) || (yj < py && yi >= py)) {
          nodes.push(xi + ((py - yi) / (yj - yi)) * (xj - xi));
        }
      }
      nodes.sort((a, b) => a - b);
      for (let i = 0; i < nodes.length; i += 2) {
        const start = Math.ceil(nodes[i]);
        const end = Math.floor(nodes[i + 1]);
        for (let px = start; px <= end; px += 1) set(px, py, ...color);
      }
    }
  }

  const s = (value) => value * scale;
  fillRoundRect(s(6), s(6), s(116), s(116), s(28), [216, 58, 46, 255]);
  fillRoundRect(s(26), s(32), s(76), s(66), s(8), [255, 250, 245, 255]);
  fillCircle(s(78), s(48), s(7), [216, 58, 46, 255]);
  fillPolygon(
    [
      [s(34), s(88)],
      [s(50), s(64)],
      [s(62), s(78)],
      [s(80), s(52)],
      [s(98), s(88)]
    ],
    [30, 25, 22, 255]
  );

  return pixels;
}

function png(size, pixels) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y += 1) {
    raw[y * (size * 4 + 1)] = 0;
    Buffer.from(pixels.buffer, pixels.byteOffset, pixels.byteLength).copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  const compressed = zlib.deflateSync(raw);
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([signature, chunk("IHDR", ihdr), chunk("IDAT", compressed), chunk("IEND", Buffer.alloc(0))]);
}

function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "ascii");
  data.copy(out, 8);
  out.writeUInt32BE(crc(Buffer.concat([Buffer.from(type), data])), 8 + data.length);
  return out;
}

function crc(buf) {
  let c = ~0;
  for (const byte of buf) {
    c ^= byte;
    for (let k = 0; k < 8; k += 1) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

const dir = path.join(__dirname, "..", "icons");
fs.mkdirSync(dir, { recursive: true });
for (const size of sizes) {
  fs.writeFileSync(path.join(dir, `icon${size}.png`), png(size, create(size)));
}
console.log("icons written");
