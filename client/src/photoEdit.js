// The photo editor's math (1.40.0 part 62, Arjang Nov 29 item 29): crop, rotate, mirror, a frame size and a filter, kept
// as plain numbers on the photo (photoEdit) and baked into a new JPEG from the original, so every other part of the app
// (the deck, the carousel, the magnifier, Pollen's drawings) keeps drawing an ordinary photo.
//
// An edit: { source, crop: { x, y, w, h } (fractions of the turned photo), rotate: 0 | 90 | 180 | 270, mirror, ratio, filter }.
// source is the photo it was first made from, so a second edit starts again from the original, never from a copy.

export const ROTATIONS = [0, 90, 180, 270];
export const FULL = { x: 0, y: 0, w: 1, h: 1 };
export const MIN_CROP = 0.06; // a side of the crop box never goes under 6% of the photo

// The frame sizes for Resize, and the Crop box's own Resize button. "free" lets the box take any shape; "original"
// keeps the photo's own shape.
export const RATIOS = [
  { id: "original", label: "Original", r: null },
  { id: "free", label: "Free", r: null },
  { id: "4:5", label: "4:5", r: 4 / 5 },
  { id: "1:1", label: "1:1", r: 1 },
  { id: "9:16", label: "9:16", r: 9 / 16 },
  { id: "3:4", label: "3:4", r: 3 / 4 },
  { id: "16:9", label: "16:9", r: 16 / 9 },
];

// Filters as plain pixel math, so they look the same in Safari (which has no canvas filter) and in what's posted.
// sat: saturation, con: contrast around the middle, lift: raises the blacks, gain: per channel, mono: black and white.
export const FILTERS = [
  { id: "none", label: "Original" },
  { id: "vivid", label: "Vivid", sat: 1.35, con: 1.08 },
  { id: "warm", label: "Warm", sat: 1.05, gain: [1.08, 1.0, 0.9], lift: 4 },
  { id: "cool", label: "Cool", sat: 1.0, gain: [0.92, 1.0, 1.08], lift: 4 },
  { id: "fade", label: "Fade", sat: 0.85, con: 0.85, lift: 18 },
  { id: "film", label: "Film", sat: 0.9, con: 1.05, lift: 10, gain: [1.04, 1.0, 0.95] },
  { id: "mono", label: "Mono", mono: true },
  { id: "noir", label: "Noir", mono: true, con: 1.35 },
];
const FILTER_IDS = FILTERS.map((f) => f.id);

export const DEFAULT_EDIT = { crop: FULL, rotate: 0, mirror: false, ratio: "free", filter: "none", collage: [] };

// Collage (1.40.0 part 65): photos laid over hers. Each layer: { src, x, y, w } in fractions of the edited photo (x and y
// its top left, w its width), crop { x, y, w, h } in fractions of its own photo, aspect its own width over height.
export const COLLAGE_MAX = 8;
const LAYER_SRC = /^(\/uploads\/|\/api\/)/;
function cleanLayer(l) {
  if (!l || !LAYER_SRC.test(String(l.src || ""))) return null;
  const c = l.crop || FULL;
  const cw = clamp(num(c.w, 1), MIN_CROP, 1), chh = clamp(num(c.h, 1), MIN_CROP, 1);
  const w = clamp(num(l.w, 0.4), 0.05, 2);
  return { src: String(l.src), x: clamp(num(l.x, 0.3), -w, 1), y: clamp(num(l.y, 0.3), -2, 1), w,
    crop: { x: clamp(num(c.x, 0), 0, 1 - cw), y: clamp(num(c.y, 0), 0, 1 - chh), w: cw, h: chh }, aspect: clamp(num(l.aspect, 1), 0.05, 20) };
}
/** A layer's height, in fractions of the edited photo's height (rw x rh), from its width, its crop and its own shape. */
export function layerHeight(l, rw, rh) {
  const shown = (l.crop.w * l.aspect) / l.crop.h; // the cropped layer's width over height
  return (l.w * rw) / shown / rh;
}
/** A new layer in the middle of the photo, 40% across. */
export function newLayer(src, aspect, rw, rh) {
  const l = cleanLayer({ src, aspect, w: 0.4, x: 0.3, y: 0, crop: FULL });
  l.y = (1 - layerHeight(l, rw, rh)) / 2;
  return l;
}
/** A drag on a layer: the middle moves it; a corner resizes it, keeping its shape, around the opposite corner. */
export function dragLayer(l, handle, dx, dy, rw, rh) {
  if (handle === "move") return { ...l, x: l.x + dx, y: l.y + dy };
  const h = layerHeight(l, rw, rh);
  const grow = handle.includes("e") ? dx : -dx;
  const w = clamp(l.w + grow, 0.05, 2);
  const nh = h * (w / l.w);
  const x = handle.includes("w") ? l.x + l.w - w : l.x;
  const y = handle.includes("n") ? l.y + h - nh : l.y;
  return { ...l, w, x, y };
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);

/** An edit with every field in range. */
export function cleanEdit(e = {}) {
  const c = e.crop || FULL;
  const w = clamp(num(c.w, 1), MIN_CROP, 1), h = clamp(num(c.h, 1), MIN_CROP, 1);
  return {
    crop: { x: clamp(num(c.x, 0), 0, 1 - w), y: clamp(num(c.y, 0), 0, 1 - h), w, h },
    rotate: ROTATIONS.includes(Number(e.rotate)) ? Number(e.rotate) : 0,
    mirror: Boolean(e.mirror),
    ratio: RATIOS.some((r) => r.id === e.ratio) ? e.ratio : "free",
    filter: FILTER_IDS.includes(e.filter) ? e.filter : "none",
    collage: (Array.isArray(e.collage) ? e.collage : []).map(cleanLayer).filter(Boolean).slice(0, COLLAGE_MAX),
  };
}

/** True when the edit changes nothing: saving it just puts the original back. */
export function isPlain(e) {
  const x = cleanEdit(e);
  return x.rotate === 0 && !x.mirror && x.filter === "none" && !x.collage.length && x.crop.x < 1e-4 && x.crop.y < 1e-4 && x.crop.w > 1 - 1e-4 && x.crop.h > 1 - 1e-4;
}

/** The photo's size once turned: a quarter turn swaps its sides. */
export const turned = (w, h, rotate) => (rotate % 180 ? { w: h, h: w } : { w, h });

/** The shape a ratio asks for on this turned photo (width over height), or null for any shape. */
export function ratioValue(id, tw, th) {
  if (id === "original") return tw / th;
  return RATIOS.find((r) => r.id === id)?.r ?? null;
}

/** The biggest box of that shape, centered on the photo (or on the box she had). In fractions of the turned photo. */
export function fitRatio(id, tw, th, around = FULL) {
  const want = ratioValue(id, tw, th);
  if (!want) return { ...FULL };
  const photo = tw / th;
  let w = 1, h = 1;
  if (want > photo) h = photo / want; else w = want / photo;
  const cx = around.x + around.w / 2, cy = around.y + around.h / 2;
  return { x: clamp(cx - w / 2, 0, 1 - w), y: clamp(cy - h / 2, 0, 1 - h), w, h };
}

/**
 * A drag on the crop box. handle: "move", or the sides it holds ("n", "se", ...). dx and dy are fractions of the turned
 * photo. With a shape set (want: width over height in pixels, tw x th the photo), the box keeps it.
 */
export function dragCrop(box, handle, dx, dy, want = null, tw = 1, th = 1) {
  let { x, y, w, h } = box;
  if (handle === "move") return { x: clamp(x + dx, 0, 1 - w), y: clamp(y + dy, 0, 1 - h), w, h };
  const n = handle.includes("n"), s = handle.includes("s"), wst = handle.includes("w"), e = handle.includes("e");
  let left = x, top = y, right = x + w, bottom = y + h;
  if (wst) left = clamp(left + dx, 0, right - MIN_CROP);
  if (e) right = clamp(right + dx, left + MIN_CROP, 1);
  if (n) top = clamp(top + dy, 0, bottom - MIN_CROP);
  if (s) bottom = clamp(bottom + dy, top + MIN_CROP, 1);
  if (want) {
    // Keep the shape: the side she pulls leads, the other follows, and the box stays on the photo.
    const k = want * (th / tw); // the shape in fractions: w / h
    let nw = right - left, nh = bottom - top;
    const byWidth = (wst || e) && !(n || s) ? true : (n || s) && !(wst || e) ? false : Math.abs(dx) >= Math.abs(dy);
    if (byWidth) nh = nw / k; else nw = nh * k;
    if (nw > 1) { nw = 1; nh = nw / k; }
    if (nh > 1) { nh = 1; nw = nh * k; }
    if (nw < MIN_CROP) { nw = MIN_CROP; nh = nw / k; }
    if (nh < MIN_CROP) { nh = MIN_CROP; nw = nh * k; }
    if (wst) left = right - nw; else if (e) right = left + nw; else { const c = (left + right) / 2; left = c - nw / 2; right = c + nw / 2; }
    if (n) top = bottom - nh; else if (s) bottom = top + nh; else { const c = (top + bottom) / 2; top = c - nh / 2; bottom = c + nh / 2; }
    const sx = left < 0 ? -left : right > 1 ? 1 - right : 0, sy = top < 0 ? -top : bottom > 1 ? 1 - bottom : 0;
    left += sx; right += sx; top += sy; bottom += sy;
  }
  return { x: left, y: top, w: right - left, h: bottom - top };
}

/** A quarter turn clockwise moves the crop box with the photo. */
export function turnCrop(c) {
  return { x: 1 - c.y - c.h, y: c.x, w: c.h, h: c.w };
}
/** A mirror flips the crop box with the photo. */
export const mirrorCrop = (c) => ({ ...c, x: 1 - c.x - c.w });

/**
 * Rotate: a quarter turn clockwise, as she sees it. The photo is turned before it's mirrored, so on a mirrored photo the
 * stored turn goes the other way. A box with a set shape keeps that shape on the turned photo.
 */
export function rotateEdit(edit, W, H) {
  const e = cleanEdit(edit);
  const rotate = (e.rotate + (e.mirror ? 270 : 90)) % 360;
  let crop = turnCrop(e.crop);
  if (e.ratio !== "free" && e.ratio !== "original") { const t = turned(W, H, rotate); crop = fitRatio(e.ratio, t.w, t.h, crop); }
  return { ...e, rotate, crop };
}
export const mirrorEdit = (edit) => { const e = cleanEdit(edit); return { ...e, mirror: !e.mirror, crop: mirrorCrop(e.crop) }; };

/** One filter's lookup tables and settings. */
function filterPlan(id) {
  const f = FILTERS.find((x) => x.id === id);
  if (!f || f.id === "none") return null;
  const con = f.con ?? 1, lift = f.lift ?? 0, gain = f.gain || [1, 1, 1];
  const lut = [0, 1, 2].map((ch) => {
    const t = new Uint8ClampedArray(256);
    for (let v = 0; v < 256; v++) t[v] = Math.round(((v - 128) * con + 128) * gain[ch] * (1 - lift / 255) + lift);
    return t;
  });
  return { lut, sat: f.sat ?? 1, mono: Boolean(f.mono) };
}

/** Puts a filter on pixels in place (an ImageData's data). */
export function applyFilter(data, id) {
  const p = filterPlan(id);
  if (!p) return data;
  const [lr, lg, lb] = p.lut;
  for (let i = 0; i < data.length; i += 4) {
    let r = data[i], g = data[i + 1], b = data[i + 2];
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    if (p.mono) { r = g = b = y; } else if (p.sat !== 1) { r = y + (r - y) * p.sat; g = y + (g - y) * p.sat; b = y + (b - y) * p.sat; }
    data[i] = lr[clamp(Math.round(r), 0, 255)];
    data[i + 1] = lg[clamp(Math.round(g), 0, 255)];
    data[i + 2] = lb[clamp(Math.round(b), 0, 255)];
  }
  return data;
}

/**
 * Draws the edited photo into a new canvas: turned, mirrored, cropped, filtered. maxSide caps the longest side (the
 * preview draws small; the saved photo keeps the crop's own pixels, up to 4096). crop: null draws the whole turned photo.
 */
export function bakePhoto(img, edit, { maxSide = 4096, crop = undefined, doc = globalThis.document, layers = null } = {}) {
  const e = cleanEdit(edit);
  const W = img.naturalWidth || img.width, H = img.naturalHeight || img.height;
  const t = turned(W, H, e.rotate);
  const c = crop === null ? FULL : e.crop;
  const cx = c.x * t.w, cy = c.y * t.h, cw = Math.max(1, c.w * t.w), ch = Math.max(1, c.h * t.h);
  const s = Math.min(1, maxSide / Math.max(cw, ch), Math.sqrt(16e6 / (cw * ch))); // a phone draws nothing past about 16 million pixels
  const canvas = doc.createElement("canvas");
  canvas.width = Math.max(1, Math.round(cw * s));
  canvas.height = Math.max(1, Math.round(ch * s));
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  ctx.scale(s, s);
  ctx.translate(-cx, -cy);
  if (e.mirror) { ctx.translate(t.w, 0); ctx.scale(-1, 1); }
  if (e.rotate === 90) { ctx.translate(H, 0); ctx.rotate(Math.PI / 2); }
  else if (e.rotate === 180) { ctx.translate(W, H); ctx.rotate(Math.PI); }
  else if (e.rotate === 270) { ctx.translate(0, W); ctx.rotate(-Math.PI / 2); }
  ctx.drawImage(img, 0, 0);
  if (e.filter !== "none") {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const px = ctx.getImageData(0, 0, canvas.width, canvas.height);
    applyFilter(px.data, e.filter);
    ctx.putImageData(px, 0, 0);
  }
  // The collage's layers go on top, as they are (the filter is the photo's own). layers maps each src to its loaded image.
  if (layers && crop !== null) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const RW = canvas.width, RH = canvas.height;
    for (const l of e.collage) {
      const li = layers.get(l.src);
      if (!li) continue;
      const nw = li.naturalWidth || li.width, nh = li.naturalHeight || li.height;
      const h = layerHeight(l, RW, RH);
      ctx.drawImage(li, l.crop.x * nw, l.crop.y * nh, l.crop.w * nw, l.crop.h * nh, l.x * RW, l.y * RH, l.w * RW, h * RH);
    }
  }
  return canvas;
}
