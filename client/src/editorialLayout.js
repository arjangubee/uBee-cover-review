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
// - Where it sits (part 80): against the top or bottom margin, in a corner, or on the middle or a third line, always
//   inside the margins.
// - Measure and rag: lines are balanced (balanceLines), so no line is much longer than the others and the rag is even.
//   A line keeps 1 to 5 words on average, like the examples.
// - Scale: the size is set so the longest line fills the column exactly, so the quote reads as one shape (display type).
// - Leading: tight, as display type is set (about 1.08).
// - On a 9:16 photo, which turns into a Reel, the block keeps to the Reels safe zone so nothing on top of a Reel covers
//   it. The safe zone is a guide for this layout and for snapping only. She can still drag text anywhere.
// - On a photo wider than the Queue grid's 4:5 tile (part 98, call 101), a cover's own text keeps inside the tile, which
//   shows the photo's middle at full height (TileCover). On one so tall that the tile cuts into its margins (part 100,
//   call 103), the tile shows its middle at full width, and the text keeps inside that too. Like the safe zone, it guides
//   this layout only.
import { PREVIEW_WIDTH, TALLEST, balanceLines, estimatedLineCount } from "./renderCover.js";

/** The layout version these rules write. A box with layoutV 2 draws at its exact size, without the old fit and hold. */
export const LAYOUT_V = 2;

// The Reels safe zone on a 1080 x 1920 frame (1.40.0 part 43): where text isn't covered by the Reels screen.
export const REEL_SAFE = { left: 48, right: 1080 - 176, top: 230, bottom: 1400 };
/** True for a 9:16 photo (the shape that turns into a Reel). */
export const isReelShape = (aspect) => Math.abs(Math.log((aspect || 0) / (9 / 16))) < 0.04;
/** The Queue grid's tile, width over height (TileCover). */
export const TILE = 4 / 5;

/** The editorial margins, as fractions of the photo. */
export const MARGIN_X = 0.06, MARGIN_Y = 0.05;
const LEADING = 1.08;

// The archetypes: how often each is drawn, its column width (a fraction of the inner measure), how many words a line
// holds on average, and how much of the photo the block aims to cover.
// Part 78 (Arjang Nov 30, his 10 Instagram references): every cover looked the same, a hero across the whole width. The
// references sit mostly in a column about half to two thirds of the photo wide, a few lines deep, with some wide heroes,
// narrow towers, left-aligned stacks, justified blocks and smaller captions. Size, column and coverage vary per cover.
// Part 80 (Arjang Dec 1 item 3): Randomize kept the text in the photo's middle third. A block now sits where editorial
// covers set type: mostly against the top or bottom margin, often in a corner, sometimes on the middle or a third line.
// A block on the left or right is set flush to that margin, its lines aligned to it. More of the shapes are small (a
// caption, a note, a corner stack), so a Randomize sometimes makes the text smaller too.
const ARCHETYPES = [
  { id: "column", weight: 0.22, width: [0.45, 0.7], wpl: [1.5, 3.6], cover: [0.2, 0.42] },
  { id: "hero", weight: 0.14, width: [0.72, 0.95], wpl: [2, 5], cover: [0.28, 0.5] },
  { id: "tower", weight: 0.08, width: [0.3, 0.48], wpl: [1.5, 2.6], cover: [0.14, 0.32], minWords: 6 },
  { id: "stack", weight: 0.1, width: [0.5, 0.8], wpl: [1.3, 3.6], cover: [0.16, 0.4], minWords: 3 },
  { id: "block", weight: 0.1, width: [0.5, 0.8], wpl: [1.8, 4], cover: [0.16, 0.38], minWords: 4 }, // part 96: was "justify"
  { id: "caption", weight: 0.12, width: [0.6, 0.9], wpl: [3, 7], cover: [0.04, 0.12], small: true },
  { id: "note", weight: 0.14, width: [0.3, 0.55], wpl: [1.5, 4], cover: [0.03, 0.1], small: true },
  { id: "corner", weight: 0.1, width: [0.26, 0.44], wpl: [1.2, 3], cover: [0.05, 0.14], minWords: 3, small: true },
];
// Where a block sits: its row (against the top or bottom margin, or centered on the middle or a third line) and its side
// (flush to the left or right margin, or on the center axis). A small block keeps to the margins and corners: it's
// seldom left floating in the middle.
const ROWS = [
  { id: "top", weight: 0.28, at: 0 }, { id: "upper", weight: 0.12, at: 1 / 3 }, { id: "middle", weight: 0.16, at: 1 / 2 },
  { id: "lower", weight: 0.12, at: 2 / 3 }, { id: "bottom", weight: 0.32, at: 1 },
];
// Part 96 (Arjang Dec 4): the alignment is its own draw, and justified comes up as often as left, right and center (it
// was one shape in ten). The side follows it: flush to the left or right margin, or on the center axis. A justified
// block spans the photo from margin to margin, so its edges are the frame's; it narrows only to fit the height.
// Justifying needs words to spread, so under JUSTIFY_MIN_WORDS words the draw is left, right or center.
const ALIGNMENTS = [{ id: "left", weight: 1 }, { id: "center", weight: 1 }, { id: "right", weight: 1 }, { id: "justify", weight: 1 }];
const JUSTIFY_MIN_WORDS = 4;
/** The archetype ids and how often each is drawn, the rows and the alignments, for the tests. */
export const ARCHETYPE_WEIGHTS = Object.fromEntries(ARCHETYPES.map((a) => [a.id, a.weight]));
export const PLACEMENTS = { rows: ROWS.map((r) => r.id), sides: ALIGNMENTS.map((x) => x.id) };
const pick = (list, r) => {
  const total = list.reduce((t, x) => t + x.weight, 0);
  let at = r * total;
  for (const x of list) { at -= x.weight; if (at < 0) return x; }
  return list[list.length - 1];
};
const between = (r, [lo, hi]) => lo + r * (hi - lo);
const round1 = (x) => Math.round(x * 10) / 10;
// A position in percent, to a tenth, kept inside [lo, hi] when the block fits there (rounded inward at an edge), and
// centered when it's too big to fit.
const within = (v, lo, hi) => {
  if (lo > hi) return round1((lo + hi) / 2);
  const r = round1(v);
  if (r < lo) return Math.min(Math.ceil(lo * 10 - 1e-9) / 10, hi);
  if (r > hi) return Math.max(Math.floor(hi * 10 + 1e-9) / 10, lo);
  return r;
};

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
 * What a lock keeps (parts 75 and 80), so the layout is drawn around it instead of overwritten after it:
 * - heightScale: a text height to keep (part 75, Arjang #2246), laid out with that stretch instead of a drawn one.
 * - size: { fontSize, lineCount } to keep (the Size lock): the block is that size, placed where it fits.
 * - at: { h, v } to keep, in percent (the Placement lock): the block stays centered there, at a size that fits there.
 * - align: an alignment to keep (the Alignment lock): left and right blocks sit flush to that side.
 * - width: a block width to keep, in percent of the frame (the Placement lock, which keeps where the text sits and how
 *   wide, part 87): the column is that width, so the text is sized to fill it and a justified block spreads to it.
 * Every random number is drawn whatever is kept, so the other draws of a seeded layout stay the same.
 * tile: the text is the cover's own, which the Queue grid shows in its 4:5 tile (part 98, call 101). On a photo wider
 * than the tile, the block is laid out on the tile's band of the photo: inside its margins, a justified block spans it,
 * and how much it covers is of the band. On a photo so tall that the tile cuts into its margins (part 100, call 103),
 * the same down: inside the band's margins and the photo's own (the Reels safe zone on 9:16), on the band's rows. A kept
 * place and width (the Placement lock) win, on the whole photo as before.
 */
export function editorialLayout(quote, aspect, measureAt, rand = Math.random, { photo = null, heightScale: keep = null, size = null, at = null, align: keptAlign = null, width: keptWidth = null, tile = false } = {}) {
  const words = String(quote ?? "").split(/\s+/).filter(Boolean);
  if (!words.length) return null;
  const a = aspect || 0.8, W = PREVIEW_WIDTH, H = W / a;
  const placed = Boolean(at) || Number(keptWidth) > 0;
  // The tile shows the middle across of a photo wider than it (part 98), and the middle down of one so tall that the tile
  // cuts into its margins (part 100, call 103: 2:3 and 9:16; a 3:4 loses less than its margin). The block keeps inside
  // both the tile's band and the photo's own area (on 9:16 the Reels safe zone), and its rows are the band's.
  const band = !tile || photo || placed ? null : a > TILE ? { x: (1 - TILE / a) / 2, y: 0, w: TILE / a, h: 1 }
    : (1 - a / TILE) / 2 > MARGIN_Y ? { x: 0, y: (1 - a / TILE) / 2, w: 1, h: a / TILE } : null;
  const whole = textArea(W, H, photo), inBand = band ? textArea(W, H, band) : null;
  const P = inBand ? inBand.photo : whole.photo;
  const I = inBand ? { left: Math.max(whole.inner.left, inBand.inner.left), right: Math.min(whole.inner.right, inBand.inner.right),
    top: Math.max(whole.inner.top, inBand.inner.top), bottom: Math.min(whole.inner.bottom, inBand.inner.bottom) } : whole.inner;
  const iw = I.right - I.left, ih = I.bottom - I.top, area = (P.right - P.left) * (P.bottom - P.top);
  const fits = ARCHETYPES.filter((a) => !a.minWords || words.length >= a.minWords);
  const type = pick(fits, rand());
  const widthDraw = rand();
  const target = between(rand(), type.cover);
  // Text height (the vertical stretch, 30 is none) is drawn from 30 to 40 (1.40.0 part 59, Arjang Nov 29 item 15), and the
  // block's height counts it, so a taller stretch still keeps inside the margins.
  const drawn = Math.round(30 + rand() * 10); // drawn even when kept, so a seeded layout's other draws stay the same
  const heightScale = Number(keep) > 0 ? Number(keep) : drawn, sy = heightScale / 30;
  const row = pick(type.small ? ROWS.map((r) => (r.at > 0 && r.at < 1 ? { ...r, weight: r.weight * 0.5 } : r)) : ROWS, rand());
  // The alignment (part 96), drawn even when kept. A kept alignment (the Alignment lock) picks the side it reads from.
  const drawnAlign = pick(words.length >= JUSTIFY_MIN_WORDS ? ALIGNMENTS : ALIGNMENTS.slice(0, 3), rand()).id;
  const textAlign = keptAlign || drawnAlign;
  const justified = textAlign === "justify";
  const sideId = ["left", "right"].includes(textAlign) ? textAlign : "center";
  const width = justified ? iw : iw * between(widthDraw, type.width); // justified: the frame's width, margin to margin
  const ref = 100, m = measureAt(ref);
  const text = words.join(" ");
  const keptAt = at && Number.isFinite(Number(at.h)) && Number.isFinite(Number(at.v)) ? { x: (Number(at.h) / 100) * W, y: (Number(at.v) / 100) * H } : null;
  const keptW = Number(keptWidth) > 0 ? Math.min(iw, (Number(keptWidth) / 100) * W) : null;

  // Every line count from 1 to the word count (no cap): the size that makes the longest line fill the column, and how
  // much of the photo that block covers. The pick is the one nearest the target that fits the inner height and keeps
  // the archetype's words per line (and, with a kept place, fits the margins around it). A kept size is that block.
  let best = null;
  if (size && Number(size.fontSize) > 0) {
    const n = Number(size.lineCount) > 0 ? Math.round(Number(size.lineCount)) : estimatedLineCount(text);
    const rows = balanceLines(text, Math.min(words.length, Math.max(1, n)), m);
    const widest = Math.max(...rows.map((r) => m(r)));
    const px = Number(size.fontSize) * 0.55;
    best = { n: rows.length, px, blockW: (widest * px) / ref, blockH: rows.length * px * LEADING * sy };
  } else {
    // Around a kept place, the column and the block's height keep to the room on either side of it. A kept width is the
    // column itself (part 87): the block had that width there before.
    const col = keptW || (keptAt ? Math.min(width, 2 * Math.max(1, Math.min(keptAt.x - I.left, I.right - keptAt.x))) : width);
    const tall = keptAt ? Math.min(ih, 2 * Math.max(1, Math.min(keptAt.y - I.top, I.bottom - keptAt.y))) : ih;
    for (let n = 1; n <= words.length; n++) {
      const rows = balanceLines(text, n, m);
      const widest = Math.max(...rows.map((r) => m(r)));
      if (!(widest > 0)) continue;
      let px = (col * ref) / widest;
      let blockH = rows.length * px * LEADING * sy;
      if (blockH > tall) { px *= tall / blockH; blockH = tall; } // too tall for the photo: the block narrows to fit
      const blockW = (widest * px) / ref;
      const wpl = words.length / rows.length;
      const cover = (blockW * blockH) / area;
      // A justified line spreads its slack over its gaps, so it holds three words or more (part 96): two words leave one
      // wide hole.
      const [wLo, wHi] = justified ? [3, Math.max(7, type.wpl[1])] : type.wpl;
      const inRange = wpl >= wLo - 1e-9 && wpl <= wHi + 1e-9;
      // Off the target coverage, outside the words per line, a column narrowed to fit the height, text too small to read,
      // or (a kept place) past the margins around that place.
      const over = keptAt ? Math.max(0, I.left - (keptAt.x - blockW / 2), keptAt.x + blockW / 2 - I.right, I.top - (keptAt.y - blockH / 2), keptAt.y + blockH / 2 - I.bottom) : 0;
      const score = Math.abs(cover - target) + (inRange ? 0 : 1) + (1 - blockW / col) * 0.8 + (px < 0.045 * W ? 0.5 : 0) + (over > 0.5 ? 2 + (over / W) * 10 : 0);
      if (!best || score < best.score - 1e-9) best = { n: rows.length, px, blockW, blockH, score };
    }
  }
  if (!best) return null;

  // The size as it saves (a tenth of a point), and the block at that size, so its edges land inside the margins.
  const fontSize = round1(best.px / 0.55);
  const k = (fontSize * 0.55) / best.px;
  const bw = best.blockW * k, bh = best.blockH * k;
  // The side (sideId, drawn with the alignment): flush to the left or right margin, or on the center axis.
  let h, v;
  if (keptAt) { h = round1(Number(at.h)); v = round1(Number(at.v)); } else {
    const cx = sideId === "left" ? I.left + bw / 2 : sideId === "right" ? I.right - bw / 2 : (I.left + I.right) / 2;
    const cy = row.at === 0 ? I.top + bh / 2 : row.at === 1 ? I.bottom - bh / 2 : P.top + (P.bottom - P.top) * row.at;
    h = within((cx / W) * 100, ((I.left + bw / 2) / W) * 100, ((I.right - bw / 2) / W) * 100);
    v = within((cy / H) * 100, ((I.top + bh / 2) / H) * 100, ((I.bottom - bh / 2) / H) * 100);
  }
  return {
    textAlign,
    fontSize,
    lineCount: best.n,
    horizontalPosition: h,
    verticalPosition: v,
    // A justified block draws exactly this wide, so it rounds down to a tenth and stays inside the margins (part 96).
    textWidth: Math.min(100, Math.max(20, justified ? Math.floor((bw / W) * 1000 + 1e-6) / 10 : Math.round((bw / W) * 100))),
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
