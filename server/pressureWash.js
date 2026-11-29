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

// ---------- The wash check (1.40.0 part 70, Arjang Nov 29, 12:38 PM, second list item 5) ----------
// What a photo carries, read from its bytes, against Arjang's Pressure-Wash rule (Oct 31): a file with signs of AI (C2PA
// content credentials, an AI label, or an AI tool named in its metadata or its file name) gets the full wash, every
// block and a random name; any other file keeps its own metadata, but its location always comes off.

// Every metadata block, with where it sits: { type: exif | xmp | iptc | c2pa | comment | text, start, end, data }.
// start and end cover the whole segment or chunk; data is what's inside it.
function metaBlocks(buf) {
  const kind = imageKind(buf), out = [];
  if (kind === "jpg") {
    let i = 2;
    while (i + 4 <= buf.length && buf[i] === 0xff) {
      let m = buf[i + 1];
      while (m === 0xff && i + 2 < buf.length) { i += 1; m = buf[i + 1]; }
      if (m === 0xd9 || m === 0xda) break; // the picture's data from here on
      if (m >= 0xd0 && m <= 0xd7) { i += 2; continue; }
      const len = buf.readUInt16BE(i + 2), start = i, end = Math.min(buf.length, i + 2 + len), data = buf.subarray(i + 4, end);
      const head = data.toString("latin1", 0, Math.min(40, data.length));
      if (m === 0xe1 && head.startsWith("Exif\0")) out.push({ type: "exif", start, end, data: data.subarray(6) });
      else if (m === 0xe1 && head.includes("ns.adobe.com/xap")) out.push({ type: "xmp", start, end, data });
      else if (m === 0xed) out.push({ type: "iptc", start, end, data });
      else if (m === 0xeb) out.push({ type: /c2pa|jumb/i.test(data.toString("latin1")) ? "c2pa" : "text", start, end, data });
      else if (m === 0xfe) out.push({ type: "comment", start, end, data });
      i = end;
    }
  } else if (kind === "png") {
    let i = 8;
    while (i + 8 <= buf.length) {
      const len = buf.readUInt32BE(i), type = buf.toString("latin1", i + 4, i + 8), end = i + 12 + len;
      if (end > buf.length) break;
      const data = buf.subarray(i + 8, i + 8 + len);
      if (type === "eXIf") out.push({ type: "exif", start: i, end, data });
      else if (type === "caBX") out.push({ type: "c2pa", start: i, end, data });
      else if (["tEXt", "iTXt", "zTXt"].includes(type)) out.push({ type: data.toString("latin1", 0, 17) === "XML:com.adobe.xmp" ? "xmp" : "text", start: i, end, data });
      i = end;
      if (type === "IEND") break;
    }
  } else if (kind === "webp") {
    let i = 12;
    while (i + 8 <= buf.length) {
      const type = buf.toString("latin1", i, i + 4), len = buf.readUInt32LE(i + 4), end = Math.min(buf.length, i + 8 + len + (len % 2));
      const data = buf.subarray(i + 8, Math.min(buf.length, i + 8 + len));
      if (type === "EXIF") out.push({ type: "exif", start: i, end, data: data.toString("latin1", 0, 6) === "Exif\0\0" ? data.subarray(6) : data });
      else if (type === "XMP ") out.push({ type: "xmp", start: i, end, data });
      else if (type === "C2PA") out.push({ type: "c2pa", start: i, end, data });
      i = end;
    }
  }
  return out;
}

// EXIF is a little TIFF file. Its first directory points to the GPS one with tag 0x8825; tags 1 to 4 there are the
// latitude and longitude.
const TIFF_SIZES = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8 };
function gpsDir(t) {
  if (t.length < 8) return null;
  const le = t.toString("latin1", 0, 2) === "II";
  const u16 = (o) => (le ? t.readUInt16LE(o) : t.readUInt16BE(o)), u32 = (o) => (le ? t.readUInt32LE(o) : t.readUInt32BE(o));
  const ifd = u32(4);
  if (ifd + 2 > t.length) return null;
  for (let k = 0, n = u16(ifd); k < n; k++) {
    const e = ifd + 2 + k * 12;
    if (e + 12 > t.length) break;
    if (u16(e) !== 0x8825) continue;
    const at = u32(e + 8);
    if (at + 2 > t.length) return null;
    return { at, le, u16, u32 };
  }
  return null;
}
function tiffHasPlace(t) {
  const g = gpsDir(t);
  if (!g) return false;
  for (let k = 0, n = g.u16(g.at); k < n; k++) {
    const e = g.at + 2 + k * 12;
    if (e + 12 > t.length) break;
    if (g.u16(e) >= 1 && g.u16(e) <= 4) return true;
  }
  return false;
}
/** Zeroes the GPS directory and every value it points to, in place. The rest of the EXIF stays as it was. */
function tiffDropPlace(t) {
  const g = gpsDir(t);
  if (!g) return;
  const n = g.u16(g.at);
  for (let k = 0; k < n; k++) {
    const e = g.at + 2 + k * 12;
    if (e + 12 > t.length) break;
    const size = (TIFF_SIZES[g.u16(e + 2)] || 1) * g.u32(e + 4);
    if (size > 4) { const at = g.u32(e + 8); if (at < t.length) t.fill(0, at, Math.min(t.length, at + size)); }
    t.fill(0, e, e + 12);
  }
  t.fill(0, g.at, g.at + 2); // no entries
}

const AI_TOOLS = /higgsfield|midjourney|dall[\s·_-]?e|stable[\s_-]?diffusion|sdxl|firefly|openai|chatgpt|gpt[\s_-]?image|\bsora\b|leonardo\.?ai|ideogram|black forest labs|flux[\s._-]?(?:1|pro|dev|schnell|kontext)|imagen|gemini|nano[\s_-]?banana|runway(?:ml)?|kling|seedream|seedance|bytedance|comfyui|automatic1111|invokeai|novelai|dreamstudio|krea\.?ai|recraft|hf_\d{6,}/i;
/** Whether a name (a file's or a title) names an AI tool. */
export const namesAiTool = (name) => AI_TOOLS.test(String(name || ""));
const AI_LABEL = /trainedAlgorithmicMedia|compositeWithTrainedAlgorithmicMedia|algorithmicMedia|ai[\s_-]?generated|generated (?:by|with) ai|made with ai|synthid/i;
const PLACE_TEXT = /GPSLatitude|GPSLongitude|exif:GPS|photoshop:City|Iptc4xmpCore:Location|iptcExt:LocationShown/i;

/** The check: { kind, checks: [{ key, ok }], ai, place, clean }. names: the file's name and the cover's title. */
export function washReport(buf, names = []) {
  const kind = imageKind(buf);
  if (!kind) return { kind: null, checks: [], ai: false, place: false, clean: false };
  const blocks = metaBlocks(buf);
  const text = blocks.map((b) => b.data.toString("latin1")).join("\n");
  const credentials = blocks.some((b) => b.type === "c2pa") || /c2pa/i.test(text);
  const label = AI_LABEL.test(text);
  const tool = AI_TOOLS.test(text);
  const named = names.some(namesAiTool);
  const place = blocks.some((b) => b.type === "exif" && tiffHasPlace(b.data)) || PLACE_TEXT.test(text);
  const ai = credentials || label || tool || named;
  const checks = [
    { key: "place", ok: !place },
    { key: "credentials", ok: !credentials },
    { key: "label", ok: !label },
    { key: "tool", ok: !tool },
    { key: "name", ok: !named },
  ];
  return { kind, checks, ai, place, clean: !ai && !place, blocks: blocks.length };
}

// PNG chunks carry a CRC of their type and data.
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function crc32(b) { let c = 0xffffffff; for (const x of b) c = CRC_TABLE[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

/** Takes the location off and keeps everything else: the GPS directory zeroed, and an XMP block that names a place
 *  dropped. For a file with no signs of AI. */
export function washPlace(buf) {
  const kind = imageKind(buf);
  if (!kind) throw new Error("that isn't a JPEG, PNG or WebP");
  const copy = Buffer.from(buf);
  const drop = [];
  for (const b of metaBlocks(copy)) {
    if (b.type === "exif") {
      tiffDropPlace(b.data); // b.data is a view into copy
      if (kind === "png") copy.writeUInt32BE(crc32(copy.subarray(b.start + 4, b.end - 4)), b.end - 4);
    } else if (b.type === "xmp" && PLACE_TEXT.test(b.data.toString("latin1"))) drop.push(b);
  }
  if (!drop.length) return { buf: copy, ext: kind };
  const parts = [];
  let at = 0;
  for (const b of drop) { parts.push(copy.subarray(at, b.start)); at = b.end; }
  parts.push(copy.subarray(at));
  const out = Buffer.concat(parts);
  if (kind === "webp") {
    out.writeUInt32LE(out.length - 8, 4);
    if (out.toString("latin1", 12, 16) === "VP8X") out[20] &= ~0x04; // no XMP any more
  }
  return { buf: out, ext: kind };
}
