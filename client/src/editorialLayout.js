// Editorial text layout (1.40.0 part 57, Arjang Nov 29, 8:24 AM). Every cover's quote is set by editorial design rules
// instead of one default spot, and Randomize layout draws from the same rules.
//
// The look comes from Arjang's viral example covers (Design Assets/Example Covers): the quote is the hero of the photo.
// Its block is wide (most of the photo's width), its lines are short and balanced, the size is whatever makes the block
// fill its column, and on average the block covers most of the photo. Text never starts black and never touches an edge.
//
// The magazine rules applied here:
// - Margins: the block keeps an outer margin from every edge of the photo (6% across, 5% down), so it never touches one.
// - A grid and a strong axis: a block sits on the photo's center axis, or flush to the left or right margin, never at
//   a random x. Its column width comes from the grid (whole-ish fractions of the measure).
// - Thirds: a block's middle sits on the photo's center, or on its upper or lower third line, kept inside the margins.
// - Measure and rag: lines are balanced (balanceLines), so no line is much longer than the others and the rag is even.
//   A line keeps 1 to 5 words on average, like the examples.
// - Scale: the size is set so the longest line fills the column exactly, so the quote reads as one shape (display type).
// - Leading: tight, as display type is set (about 1.08).
// - On a 9:16 photo, which turns into a Reel, the block keeps to the Reels safe zone so nothing on top of a Reel covers
//   it. The safe zone is a guide for this layout and for snapping only. She can still drag text anywhere.
import { PREVIEW_WIDTH, TALLEST, balanceLines } from "./renderCover.js";

/** The layout version these rules write. A box with layoutV 2 draws at its exact size, without the old fit and hold. */
export const LAYOUT_V = 2;

// The Reels safe zone on a 1080 x 1920 frame (1.40.0 part 43): where text isn't covered by the Reels screen.
export const REEL_SAFE = { left: 48, right: 1080 - 176, top: 230, bottom: 1400 };
/** True for a 9:16 photo (the shape that turns into a Reel). */
export const isReelShape = (aspect) => Math.abs(Math.log((aspect || 0) / (9 / 16))) < 0.04;

/** The editorial margins, as fractions of the photo. */
export const MARGIN_X = 0.06, MARGIN_Y = 0.05;
const LEADING = 1.08;

// The archetypes: how often each is drawn, its alignment, its column width (a fraction of the inner measure), how many
// words a line holds on average, and how much of the photo the block aims to cover.
// Part 78 (Arjang Nov 30, his 10 Instagram references): every cover looked the same, a hero across the whole width. The
// references sit mostly centered in a column about half to two thirds of the photo wide, a few lines deep, with some
// wide heroes, narrow towers, left-aligned stacks, justified blocks (letters spread) and smaller captions low on the
// photo. Size, alignment, column and coverage all vary per cover now.
const ARCHETYPES = [
  { id: "column", weight: 0.32, align: "center", width: [0.45, 0.7], wpl: [1.5, 3.6], cover: [0.2, 0.42] },
  { id: "hero", weight: 0.18, align: "center", width: [0.72, 0.95], wpl: [2, 5], cover: [0.28, 0.5] },
  { id: "tower", weight: 0.1, align: "center", width: [0.3, 0.48], wpl: [1.5, 2.6], cover: [0.14, 0.32], minWords: 6 },
  { id: "left", weight: 0.12, align: "left", width: [0.55, 0.82], wpl: [1.3, 3.6], cover: [0.2, 0.45], minWords: 3 },
  { id: "justify", weight: 0.12, align: "justify", width: [0.5, 0.8], wpl: [1.8, 4], cover: [0.18, 0.4], minWords: 4 },
  { id: "caption", weight: 0.12, align: "center", width: [0.62, 0.9], wpl: [3, 7], cover: [0.05, 0.14] },
  { id: "right", weight: 0.04, align: "right", width: [0.55, 0.8], wpl: [1.4, 3.6], cover: [0.2, 0.4], minWords: 3 },
];
const PLACES = [{ id: "center", weight: 0.5, at: 1 / 2 }, { id: "lower", weight: 0.3, at: 2 / 3 }, { id: "upper", weight: 0.2, at: 1 / 3 }];
/** The archetype ids and how often each is drawn, for the tests. */
export const ARCHETYPE_WEIGHTS = Object.fromEntries(ARCHETYPES.map((a) => [a.id, a.weight]));
const pick = (list, r) => {
  const total = list.reduce((t, x) => t + x.weight, 0);
  let at = r * total;
  for (const x of list) { at -= x.weight; if (at < 0) return x; }
  return list[list.length - 1];
};
const between = (r, [lo, hi]) => lo + r * (hi - lo);
const round1 = (x) => Math.round(x * 10) / 10;

/**
 * Where text may go on a frame of w x h (preview px): the photo itself, or the photo inside its bars (photo: a rect in
 * fractions of the frame, { x, y, w, h }), less the margins. On a 9:16 photo, the Reels safe zone too.
 */
export function textArea(w, h, photo = null) {
  const p = photo ? { left: photo.x * w, top: photo.y * h, right: (photo.x + photo.w) * w, bottom: (photo.y + photo.h) * h }
    : { left: 0, top: 0, right: w, bottom: h };
  const pw = p.right - p.left, ph = p.bottom - p.top;
  const inner = { left: p.left + MARGIN_X * pw, right: p.right - MARGIN_X * pw, top: p.top + MARGIN_Y * ph, bottom: p.bottom - MARGIN_Y * ph };
  if (isReelShape(pw / ph)) {
    inner.left = Math.max(inner.left, p.left + (REEL_SAFE.left / 1080) * pw);
    inner.right = Math.min(inner.right, p.left + (REEL_SAFE.right / 1080) * pw);
    inner.top = Math.max(inner.top, p.top + (REEL_SAFE.top / 1920) * ph);
    inner.bottom = Math.min(inner.bottom, p.top + (REEL_SAFE.bottom / 1920) * ph);
  }
  return { photo: p, inner };
}

/**
 * One editorial layout for a quote on a frame of the given aspect (width / height). measureAt(px) answers a function
 * that measures a string at that size, for the box's font. rand gives numbers in [0, 1): Math.random for Randomize,
 * a seeded one for a cover's own layout, so the same cover always gets the same one. photo: the photo's rect inside
 * its frame when it has bars. Answers the box fields: textAlign, fontSize, lineCount, horizontalPosition,
 * verticalPosition, textWidth, textHeight, heightScale (30 to 40), widthScale (30) and layoutV. Null for an empty quote.
 * heightScale: a text height to keep (part 75, Arjang #2246), laid out with that stretch instead of a drawn one.
 */
export function editorialLayout(quote, aspect, measureAt, rand = Math.random, { photo = null, heightScale: keep = null } = {}) {
  const words = String(quote ?? "").split(/\s+/).filter(Boolean);
  if (!words.length) return null;
  const W = PREVIEW_WIDTH, H = W / (aspect || 0.8);
  const { photo: P, inner: I } = textArea(W, H, photo);
  const iw = I.right - I.left, ih = I.bottom - I.top, area = (P.right - P.left) * (P.bottom - P.top);
  const fits = ARCHETYPES.filter((a) => !a.minWords || words.length >= a.minWords);
  const type = pick(fits, rand());
  const width = iw * between(rand(), type.width);
  const target = between(rand(), type.cover);
  // Text height (the vertical stretch, 30 is none) is drawn from 30 to 40 (1.40.0 part 59, Arjang Nov 29 item 15), and the
  // block's height counts it, so a taller stretch still keeps inside the margins.
  const drawn = Math.round(30 + rand() * 10); // drawn even when kept, so a seeded layout's other draws stay the same
  const heightScale = Number(keep) > 0 ? Number(keep) : drawn, sy = heightScale / 30;
  const ref = 100, m = measureAt(ref);
  const text = words.join(" ");

  // Every line count from 1 to the word count (no cap): the size that makes the longest line fill the column, and how
  // much of the photo that block covers. The pick is the one nearest the target that fits the inner height and keeps
  // the archetype's words per line.
  let best = null;
  for (let n = 1; n <= words.length; n++) {
    const rows = balanceLines(text, n, m);
    const widest = Math.max(...rows.map((r) => m(r)));
    if (!(widest > 0)) continue;
    let px = (width * ref) / widest;
    let blockH = rows.length * px * LEADING * sy;
    if (blockH > ih) { px *= ih / blockH; blockH = ih; } // too tall for the photo: the block narrows to fit
    const blockW = (widest * px) / ref;
    const wpl = words.length / rows.length;
    const cover = (blockW * blockH) / area;
    const inRange = wpl >= type.wpl[0] - 1e-9 && wpl <= type.wpl[1] + 1e-9;
    // Off the target coverage, outside the words per line, a column narrowed to fit the height, or text too small to read.
    const score = Math.abs(cover - target) + (inRange ? 0 : 1) + (1 - blockW / width) * 0.8 + (px < 0.045 * W ? 0.5 : 0);
    if (!best || score < best.score - 1e-9) best = { n: rows.length, px, blockW, blockH, score };
  }
  if (!best) return null;

  // The axis: the center, or flush to a margin. The height: centered on the middle or a third line, inside the margins.
  const cx = type.align === "left" ? I.left + best.blockW / 2 : type.align === "right" ? I.right - best.blockW / 2 : (I.left + I.right) / 2; // justify sits on the center axis
  const place = pick(PLACES, rand());
  const want = P.top + (P.bottom - P.top) * place.at;
  const cy = Math.min(I.bottom - best.blockH / 2, Math.max(I.top + best.blockH / 2, want));
  return {
    textAlign: type.align,
    fontSize: round1(best.px / 0.55),
    lineCount: best.n,
    horizontalPosition: round1((cx / W) * 100),
    verticalPosition: round1((cy / H) * 100),
    textWidth: Math.min(100, Math.max(20, Math.round((best.blockW / W) * 100))),
    textHeight: Math.round(LEADING * 100),
    heightScale,
    widthScale: 30,
    layoutV: LAYOUT_V,
  };
}

/** A steady random for a cover id (mulberry32), so a cover's own layout is the same on every device and every pass. */
export function seededRand(id) {
  let a = (Math.imul(Number(id) || 1, 2654435761) ^ 0x5bd1e995) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The frame a cover's text is laid out on: the photo's own shape, or the carousel frame it's cropped to (frameAspectOf). */
export function coverFrameAspect(photoAspect, carousel) {
  return carousel ? Math.max(TALLEST, photoAspect) : photoAspect;
}
