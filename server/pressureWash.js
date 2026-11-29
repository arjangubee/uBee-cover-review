// The Pressure-Wash (1.40.0 part 64, Arjang Nov 29 item 29): a generated photo keeps only what draws it. Every metadata
// block goes (EXIF, XMP, IPTC, comments, ICC, and C2PA content credentials in JPEG APP11 or PNG caBX), and it gets a
// random file name, before it joins a cover. Pure byte work, so it needs no image library.

import { randomBytes } from "node:crypto";

/** What kind of image the bytes are, or null. */
export function imageKind(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpg";
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (buf.length > 12 && buf.toString("latin1", 0, 4) === "RIFF" && buf.toString("latin1", 8, 12) === "WEBP") return "webp";
  return null;
}

// JPEG: keep the markers that draw the picture; drop every APPn (0xE0 to 0xEF) and comment (0xFE).
function washJpeg(buf) {
  const out = [buf.subarray(0, 2)];
  let i = 2;
  while (i < buf.length) {
    if (buf[i] !== 0xff) throw new Error("not a clean JPEG");
    let m = buf[i + 1];
    while (m === 0xff) { i += 1; m = buf[i + 1]; } // fill bytes
    if (m === 0xd9) { out.push(buf.subarray(i, i + 2)); return Buffer.concat(out); } // end of image
    if (m >= 0xd0 && m <= 0xd7) { out.push(buf.subarray(i, i + 2)); i += 2; continue; }
    const len = buf.readUInt16BE(i + 2);
    const seg = buf.subarray(i, i + 2 + len);
    if (m === 0xda) { // start of scan: the picture's data runs to the next marker that isn't a restart or a stuffed byte
      let j = i + 2 + len;
      while (j < buf.length - 1 && !(buf[j] === 0xff && buf[j + 1] !== 0x00 && !(buf[j + 1] >= 0xd0 && buf[j + 1] <= 0xd7))) j += 1;
      out.push(buf.subarray(i, j));
      i = j;
      continue;
    }
    const meta = (m >= 0xe0 && m <= 0xef) || m === 0xfe;
    if (!meta) out.push(seg);
    i += 2 + len;
  }
  return Buffer.concat(out);
}

// PNG: keep the chunks that draw the picture (and its transparency); drop text, EXIF, ICC, time, C2PA (caBX) and the rest.
const PNG_KEEP = new Set(["IHDR", "PLTE", "IDAT", "IEND", "tRNS"]);
function washPng(buf) {
  const out = [buf.subarray(0, 8)];
  let i = 8;
  while (i + 8 <= buf.length) {
    const len = buf.readUInt32BE(i), type = buf.toString("latin1", i + 4, i + 8);
    const end = i + 12 + len;
    if (end > buf.length) throw new Error("not a clean PNG");
    if (PNG_KEEP.has(type)) out.push(buf.subarray(i, end));
    i = end;
    if (type === "IEND") break;
  }
  return Buffer.concat(out);
}

// WebP: keep the picture's chunks; drop EXIF, XMP, ICCP and anything else, and clear VP8X's flags for them.
const WEBP_KEEP = new Set(["VP8 ", "VP8L", "VP8X", "ALPH", "ANIM", "ANMF"]);
function washWebp(buf) {
  const chunks = [];
  let i = 12;
  while (i + 8 <= buf.length) {
    const type = buf.toString("latin1", i, i + 4), len = buf.readUInt32LE(i + 4);
    const end = i + 8 + len + (len % 2);
    if (i + 8 + len > buf.length) throw new Error("not a clean WebP");
    if (WEBP_KEEP.has(type)) {
      const c = Buffer.from(buf.subarray(i, Math.min(end, buf.length)));
      if (type === "VP8X") c[8] &= ~(0x20 | 0x08 | 0x04); // ICC, EXIF and XMP flags off
      chunks.push(c);
    }
    i = end;
  }
  const body = Buffer.concat(chunks);
  const head = Buffer.alloc(12);
  head.write("RIFF", 0, "latin1");
  head.writeUInt32LE(4 + body.length, 4);
  head.write("WEBP", 8, "latin1");
  return Buffer.concat([head, body]);
}

/** The washed image and its extension. Throws for bytes that aren't a JPEG, PNG or WebP. */
export function pressureWash(buf) {
  const kind = imageKind(buf);
  if (!kind) throw new Error("that isn't a JPEG, PNG or WebP");
  const clean = kind === "jpg" ? washJpeg(buf) : kind === "png" ? washPng(buf) : washWebp(buf);
  return { buf: clean, ext: kind };
}

/** A random file name that says nothing about where the photo came from. */
export const washedName = (ext) => `${randomBytes(9).toString("hex")}.${ext}`;
