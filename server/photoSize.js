// A photo's size from the first bytes of its file (1.40.0 part 42, Arjang's call 18): Pick filters by shape without
// loading every photo. PNG, JPEG, GIF and WebP headers are read; anything else, or a photo on another site, is unknown.
import { closeSync, openSync, readSync } from "node:fs";
import { join, normalize } from "node:path";
import { currentSpace, libraryDir, uploadsDir } from "./store.js";

const HEAD = 256 * 1024;
const FIRST = 16 * 1024; // part 89: most headers sit in the first few bytes, so 16 KB first, the rest only when needed

export function sizeFromBuffer(b) {
  if (!b || b.length < 24) return null;
  // PNG: the IHDR chunk right after the signature.
  if (b[0] === 0x89 && b.toString("ascii", 1, 4) === "PNG") return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  // GIF
  if (b.toString("ascii", 0, 3) === "GIF") return { w: b.readUInt16LE(6), h: b.readUInt16LE(8) };
  // WebP: lossy (VP8 ), lossless (VP8L) or extended (VP8X).
  if (b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") {
    const kind = b.toString("ascii", 12, 16);
    if (kind === "VP8 " && b.length >= 30) return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
    if (kind === "VP8L" && b.length >= 25) {
      const v = b.readUInt32LE(21);
      return { w: (v & 0x3fff) + 1, h: ((v >> 14) & 0x3fff) + 1 };
    }
    if (kind === "VP8X" && b.length >= 30) return { w: (b.readUIntLE(24, 3)) + 1, h: (b.readUIntLE(27, 3)) + 1 };
    return null;
  }
  // JPEG: walk the markers to the first frame header (SOF0 to SOF15, not DHT, JPG or DAC). EXIF rotation is applied, so a
  // phone photo stored sideways reads the way it shows.
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2, turned = false;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i += 1; continue; }
      const m = b[i + 1];
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
      const len = b.readUInt16BE(i + 2);
      if (m === 0xe1 && b.toString("ascii", i + 4, i + 8) === "Exif") turned = exifTurned(b, i + 10, len - 8);
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) {
        const h = b.readUInt16BE(i + 5), w = b.readUInt16BE(i + 7);
        return turned ? { w: h, h: w } : { w, h };
      }
      i += 2 + len;
    }
  }
  return null;
}

// EXIF orientation 5 to 8 means the photo shows turned a quarter.
function exifTurned(b, start, len) {
  try {
    const end = Math.min(b.length, start + len);
    const le = b.toString("ascii", start, start + 2) === "II";
    const u16 = (o) => (le ? b.readUInt16LE(o) : b.readUInt16BE(o));
    const u32 = (o) => (le ? b.readUInt32LE(o) : b.readUInt32BE(o));
    const ifd = start + u32(start + 4);
    const n = u16(ifd);
    for (let k = 0; k < n; k++) {
      const e = ifd + 2 + k * 12;
      if (e + 12 > end) break;
      if (u16(e) === 0x0112) return u16(e + 8) >= 5 && u16(e + 8) <= 8;
    }
  } catch { /* no orientation */ }
  return false;
}

function headOf(path, bytes = HEAD) {
  let fd;
  try {
    fd = openSync(path, "r");
    const buf = Buffer.alloc(bytes);
    const got = readSync(fd, buf, 0, bytes, 0);
    return buf.subarray(0, got);
  } catch { return null; } finally { if (fd !== undefined) closeSync(fd); }
}

function fileFor(url) {
  const inside = (prefix, root) => {
    let name;
    try { name = decodeURIComponent(url.slice(prefix.length)); } catch { return null; }
    const path = normalize(join(root, name));
    return path.startsWith(normalize(root + "/")) ? path : null;
  };
  if (url.startsWith("/uploads/")) return inside("/uploads/", uploadsDir());
  if (url.startsWith("/api/library/")) return inside("/api/library/", libraryDir());
  return null;
}

const known = new Map(); // photo address -> its size, or null when it can't be read here; kept in memory only
// Whether this photo's size was read here already (part 95): Pick for me reads only so many itself.
export const photoSizeKnown = (url) => known.has(`${currentSpace()}|${String(url || "")}`);
export function photoSizeOf(url) {
  url = String(url || "");
  const key = `${currentSpace()}|${url}`; // an account's uploads are its own
  if (known.has(key)) return known.get(key);
  let size = null;
  const data = url.match(/^data:image\/[\w.+-]+;base64,(.+)$/);
  if (data) size = sizeFromBuffer(Buffer.from(data[1].slice(0, 400000), "base64"));
  else {
    const file = fileFor(url);
    if (file) {
      const head = headOf(file, FIRST);
      size = sizeFromBuffer(head);
      if (!size && head && head.length === FIRST) size = sizeFromBuffer(headOf(file, HEAD));
    }
  }
  if (size && !(size.w > 0 && size.h > 0)) size = null;
  if (known.size > 20000) known.clear();
  known.set(key, size);
  return size;
}
