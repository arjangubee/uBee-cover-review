// Draws a cover the way the review screen shows it: the photo, its image effects, and the text on top.
// The screen and the posted JPEG both go through drawCover, so what she approved is what posts.
// The photo comes from this app's own address (/api/items/:id/image), so a photo from Drive or
// another site never blocks the canvas export.
import { RANDOM_LAYOUTS, randomEditorialLayout } from "./reviewMath.js";

export const FONT_CSS = {
  tiktok: "'TikTok Sans', system-ui, sans-serif",
  avenir: "Avenir, 'Avenir Next', 'Segoe UI', system-ui, sans-serif",
  serif: "Georgia, 'Times New Roman', serif",
  condensed: "'Arial Narrow', 'Helvetica Neue Condensed', sans-serif",
  papyrus: "Papyrus, fantasy",
  papyrus_condensed: "Papyrus, fantasy",
};

/** What the font menu says for each font. */
export const FONT_LABELS = {
  tiktok: "TikTok Sans", // the plain TikTok Sans face; new text starts at Medium (1.28.0)
  avenir: "Avenir",
  serif: "Serif",
  condensed: "Condensed",
  papyrus: "Papyrus",
  papyrus_condensed: "Papyrus Condensed",
};

/**
 * Her own fonts (1.20.0, Big Edit item 4), from her data folder: each gets its own family name, so it never mixes with
 * a font of the same name on the device, and its faces are loaded from the app's own address, signed in.
 */
let fontsSeen = 0;
/** Goes up each time her fonts change, so a cover drawn before they arrived loads them and draws again. */
export const fontsVersion = () => fontsSeen;
export function registerFonts(list) {
  const rules = [];
  for (const f of Array.isArray(list) ? list : []) {
    if (!f?.id || !Array.isArray(f.faces)) continue;
    const family = `uBee ${f.id}`;
    FONT_CSS[f.id] = `"${family}", system-ui, sans-serif`;
    FONT_LABELS[f.id] = f.label || f.id;
    for (const face of f.faces) rules.push(`@font-face { font-family: "${family}"; src: url("${face.url}"); font-weight: ${Number(face.weight) || 400}; font-display: block; }`);
  }
  if (typeof document === "undefined") return;
  let tag = document.getElementById("ubeeCustomFonts");
  if (!tag) { tag = document.createElement("style"); tag.id = "ubeeCustomFonts"; document.head.appendChild(tag); }
  if (tag.textContent !== rules.join("\n")) { tag.textContent = rules.join("\n"); fontsSeen += 1; }
}

/**
 * The queue's look (1.20.0, Big Edit items 1 and 2): the font and the color she last picked on any queued cover, and
 * her default color until she picks one. Null for either means each cover draws its own, as before.
 */
export function lookOf() {
  // 1.26.0 (Arjang #1092, Quill #1140): the queue lock is gone. Each cover draws with its own font and color.
  return { textFont: null, textColor: null };
}
/**
 * A queued cover as it draws: the queue's look on it and on every text box. A decided cover keeps its own.
 * Part 82 (Arjang Dec 2): her Font lock and Weight lock ride here too. A locked font or weight shows on every queued cover
 * and every photo's text without rewriting a single cover; a cover takes it for good only when it's decided.
 */
export function withLook(item, look) {
  if (!item || item.status !== "queue" || !look || (!look.textFont && !look.textColor && !look.fontWeight)) return item;
  const put = (b) => ({ ...b, ...(look.textFont ? { textFont: look.textFont } : {}), ...(look.textColor ? { textColor: look.textColor } : {}),
    ...(look.fontWeight ? { fontWeight: look.fontWeight } : {}) });
  return { ...put(item), extraTexts: (Array.isArray(item.extraTexts) ? item.extraTexts : []).map(put) };
}
/** What a cover takes for good from her Font and Weight locks when it's decided: the changed style, or null. */
export function lookPatch(item, look) {
  if (!item || !look || (!look.textFont && !look.fontWeight)) return null;
  const set = { ...(look.textFont ? { textFont: look.textFont } : {}), ...(look.fontWeight ? { fontWeight: look.fontWeight } : {}) };
  const differs = (b) => Object.entries(set).some(([k, v]) => b?.[k] !== v);
  const boxes = Array.isArray(item.extraTexts) ? item.extraTexts : [];
  if (!differs(item) && !boxes.some(differs)) return null;
  return { ...set, extraTexts: boxes.map((b) => ({ ...b, ...set })) };
}

// Two presets beside the 11 colors (1.8, Arjang #263, Quill #269). Each sets the color and the opacity together;
// they are not palette colors, so the palette stays 11 and a palette color picked after sets the color only.
export const HALF_PRESETS = [
  { name: "Black 50%", patch: { textColor: "#000000", opacity: 50 } },
  { name: "White 50%", patch: { textColor: "#FFFFFF", opacity: 50 } },
];
/** True when a text box carries exactly this preset's color and opacity. */
export const presetOn = (box, preset) =>
  String(box?.textColor || "").toUpperCase() === preset.patch.textColor && Number(box?.opacity) === preset.patch.opacity;
/**
 * What picking a color does to a box (1.20.0, Big Edit item 8): a color picked after either 50% preset brings the text
 * back to 100%. Any other opacity, set by hand on the slider, stays.
 */
export const colorPatch = (box, hex) => (HALF_PRESETS.some((p) => presetOn(box, p)) ? { textColor: hex, opacity: 100 } : { textColor: hex });

// The deck's photo width on a computer screen. Text sizes are set against it, so a cover drawn wider
// scales them up by (cover width / this) and the quote covers the same share of the photo.
export const PREVIEW_WIDTH = 494;

/** Every text box style field, with the value a cover had before it existed. */
export const STYLE_DEFAULTS = {
  textColor: "#FFFFFF", textFont: "tiktok", textAlign: "center",
  fontSize: 58, fontWeight: 500, opacity: 100,
  horizontalPosition: 50, verticalPosition: 50, lineCount: 0,
  textWidth: 84, textHeight: 100, widthScale: 30, heightScale: 30,
  layoutV: 1, // 1.40.0 part 57: 2 draws the box at its exact size, set by the editorial layout (editorialLayout.js)
  textBlur: -1, textStroke: -1, // 1.40.0 part 59: px; -1 is the default, 1 on an exact box and 0 on an older one
};
/** A box's blur and stroke in preview px (1.40.0 part 60, Arjang Nov 29 item 20): both start subtle at 1 px on a box at its
 * exact size (layoutV 2). An older box starts at 0, so a cover already decided draws as it always did. */
// 1.40.0 part 66 (Arjang Nov 29, 12:38 PM item 5): text never starts with a stroke or a blur. -1 (unset) is 0 now.
export const textBlurOf = (box) => { const v = Number(box?.textBlur); return Number.isFinite(v) && v >= 0 ? v : 0; };
export const textStrokeOf = (box) => { const v = Number(box?.textStroke); return Number.isFinite(v) && v >= 0 ? v : 0; };
/** The stroke's color: dark around light text, light around dark text, a little see-through so it stays subtle. */
export function strokeColorFor(hex) {
  const n = parseInt(String(hex || "#FFFFFF").replace("#", ""), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? "rgba(0, 0, 0, 0.55)" : "rgba(255, 255, 255, 0.55)";
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
// Justify spreads only the spaces between words (1.40.0 part 80, Arjang Dec 1 item 1: never between the letters of a word,
// so part 78's letter spreading is gone). Every row of two or more words runs edge to edge, the last row too (1.20.0, Big
// Edit item 11). A row of one word has nothing to spread, so it's set plainly from the left edge, and so is a row too long
// to spread (its gaps never close up below a plain space).
/** One justified row: its words as { text, x } pieces from boxLeft, the width they run, and the gap between words. */
export function justifyRow(text, boxLeft, boxW, measure) {
  const words = String(text || "").split(" ").filter(Boolean);
  const space = measure(" ");
  const inked = words.reduce((sum, wd) => sum + measure(wd), 0);
  const gap = words.length > 1 ? Math.max(space, (boxW - inked) / (words.length - 1)) : space;
  let x = boxLeft;
  const placed = words.map((wd) => { const at = x; x += measure(wd) + gap; return { text: wd, x: at }; });
  return { words: placed, width: words.length ? inked + gap * (words.length - 1) : 0, gap };
}
const num = (v, fallback) => (v == null || v === "" || !Number.isFinite(Number(v)) ? fallback : Number(v));

/**
 * The reel's view of a cover (1.40.0 part 60, Arjang Nov 29 item 27): once its reel has its own text (item.reel.unlinked),
 * the Reel tab draws and edits that text, never the post's. Before that, the reel shows the post's text.
 */
export const REEL_KEYS = ["textColor", "textFont", "textAlign", "fontSize", "fontWeight", "opacity", "horizontalPosition", "verticalPosition", "lineCount",
  "textWidth", "textHeight", "widthScale", "heightScale", "layoutV", "textBlur", "textStroke"];
export function reelView(item) {
  const r = item?.reel;
  if (!r?.unlinked) return item;
  return { ...item, ...Object.fromEntries(REEL_KEYS.filter((k) => r[k] !== undefined).map((k) => [k, r[k]])),
    quote: String(r.quote ?? ""), showQuote: Boolean(r.showQuote), showQuoteSet: true, extraTexts: Array.isArray(r.extraTexts) ? r.extraTexts : [] };
}

/** A text box with every style field filled in. */
export function withDefaults(box) {
  const out = { ...STYLE_DEFAULTS, ...box };
  for (const k of Object.keys(STYLE_DEFAULTS)) {
    if (typeof STYLE_DEFAULTS[k] === "number") out[k] = num(box?.[k], STYLE_DEFAULTS[k]);
    else if (out[k] == null || out[k] === "") out[k] = STYLE_DEFAULTS[k];
  }
  out.quote = String(box?.quote ?? "");
  return out;
}

/** The deck's text size for a box, before scaling: 55% of the size slider, never under 14px. */
export const previewFontPx = (item) => Math.max(14, Number(item.fontSize ?? 58) * 0.55);

/**
 * How many rows Lines on Auto draws (1.13.8, the original's estimatedLineCount, Quill #687 and #689): her typed line
 * count when she typed more than one line, otherwise the characters / 20, rounded. Never under 1 or over the words;
 * an empty quote has none. The words are then balanced across that many rows (balanceLines).
 */
export function estimatedLineCount(quote) {
  const text = String(quote ?? "").trim();
  const words = text.split(/\s+/).filter(Boolean).length;
  if (!words) return 0;
  const typed = text.split("\n").filter((l) => l.trim()).length;
  return Math.max(1, Math.min(words, typed > 1 ? typed : Math.round(text.length / 20)));
}

/** The column width (1.27.0, Quill #1145): text starts this wide, and a drag off center narrows it no further than
 * LANDSCAPE_MIN_WIDTH. Landscape only in 1.27.0, every ratio since 1.29.0 (Quill #1212). */
export const LANDSCAPE_WIDTH = 84, LANDSCAPE_MIN_WIDTH = 38;
/**
 * Lines on Auto. On a cover whose box is narrower than the 84% column (a drag off center re-wrapped it, or she set it
 * narrower), the words take more rows in the same ratio, so the text re-wraps into a taller column at about the same
 * size instead of shrinking. The 84% column itself is as before. Every ratio since 1.29.0 (Quill #1212).
 */
export function autoLines(s, width, height) {
  const n = estimatedLineCount(s.quote);
  const w = clamp(Number(s.textWidth) || LANDSCAPE_WIDTH, 20, 100);
  if (w >= LANDSCAPE_WIDTH || !n) return n;
  const words = String(s.quote ?? "").split(/\s+/).filter(Boolean).length;
  return Math.min(words, Math.ceil((n * LANDSCAPE_WIDTH) / w));
}
/**
 * The width a landscape drag re-wraps a box to (1.27.0, Quill #1145): when the center she's pulling to (cx, px) would
 * put the block's edge past the photo, the box narrows so the block fits around that center, down to 38%. half is the
 * block's half width at width w0. Answers null while the block still fits at w0, so its width stays hers.
 */
export function rewrapWidth(cx, half, w0, left, right) {
  const room = Math.min(cx - left, right - cx);
  if (!(half > 0) || room >= half) return null;
  return Math.max(LANDSCAPE_MIN_WIDTH, Math.min(w0, Math.floor((w0 * Math.max(0, room)) / half)));
}

/**
 * The Lines picker: the quote's words in exactly `count` rows (fewer when there are fewer words),
 * split so the widest row is as narrow as it can be. Her own line breaks become spaces here.
 */
export function balanceLines(text, count, measure) {
  const words = String(text ?? "").split(/\s+/).filter(Boolean);
  const k = Math.min(Math.max(1, Math.round(count)), words.length);
  if (!words.length) return [];
  const n = words.length;
  const width = [];
  for (let i = 0; i < n; i++) {
    width[i] = [];
    for (let j = i; j < n; j++) width[i][j] = measure(words.slice(i, j + 1).join(" "));
  }
  // best[r][i]: the best way to set words i.. in r rows, as [widest row, sum of squared widths, first cut].
  const best = Array.from({ length: k + 1 }, () => new Array(n + 1).fill(null));
  for (let i = 0; i < n; i++) best[1][i] = [width[i][n - 1], width[i][n - 1] ** 2, n];
  for (let r = 2; r <= k; r++) {
    for (let i = 0; i <= n - r; i++) {
      let pick = null;
      for (let cut = i + 1; cut <= n - r + 1; cut++) {
        const rest = best[r - 1][cut];
        if (!rest) continue;
        const w = width[i][cut - 1];
        const cand = [Math.max(w, rest[0]), w * w + rest[1], cut];
        if (!pick || cand[0] < pick[0] - 1e-9 || (Math.abs(cand[0] - pick[0]) <= 1e-9 && cand[1] < pick[1])) pick = cand;
      }
      best[r][i] = pick;
    }
  }
  const rows = [];
  for (let r = k, i = 0; r >= 1; r--) {
    const cut = best[r][i][2];
    rows.push(words.slice(i, cut).join(" "));
    i = cut;
  }
  return rows;
}

/**
 * Where a text box goes on a cover of width x height. measureAt(px) returns a function that measures a
 * string at that text size. Like the original, the block fits inside the photo less 2 px and its center is clamped.
 * With safe (1.13.8, the deck's constrainToSafeZone for a box she hasn't dragged this session), the block fits and
 * clamps inside the safe rectangle instead, the same way.
 */
export function coverLayout(box, width, height, measureAt, { safe = false } = {}) {
  const s = withDefaults(box);
  if (s.layoutV >= 2) return exactLayout(s, width, height, measureAt);
  const boxW = (width * clamp(s.textWidth, 20, 100)) / 100;
  let fontPx = previewFontPx(s) * (width / PREVIEW_WIDTH);
  const lineCount = clamp(Math.round(s.lineCount), 0, 99); // no cap: the balancer stops at the word count
  // Lines picks the rows (on Auto, the original's estimate, 1.13.8); the size gives way so the widest row fits the box.
  const lines = balanceLines(s.quote, lineCount > 0 ? lineCount : autoLines(s, width, height), measureAt(fontPx));
  for (let pass = 0; pass < 3 && lines.length; pass++) {
    const m = measureAt(fontPx);
    const widest = Math.max(...lines.map((l) => m(l)));
    if (widest <= boxW + 1e-9) break;
    fontPx *= boxW / widest;
  }
  const measure = measureAt(fontPx);
  const lineHeight = (fontPx * clamp(s.textHeight, 60, 200)) / 100;

  // Fit and place like the original (SafeQuote fitInsideSafeZone): measured unstretched on the column, the whole
  // block shrinks (never grows) until the stretched block fits inside the photo less a 2 px inset, its center is
  // clamped by the stretched half-extents, and only then is it stretched. Runs at 30/30 too, where it shrinks an
  // oversized block and pulls a center near an edge in. Text width and Text height are the stretch (30 = none).
  const sx = clamp(Number(s.widthScale) || 30, 10, 50) / 30;
  const sy = clamp(Number(s.heightScale) || 30, 10, 50) / 30;
  // The photo keeps a 2 px inset; the safe rectangle (1.13.8) is already in from the edges, so a held block's edge can sit
  // right on it, where a drag's crossing lock puts it too.
  const area = safe ? safeZoneFor(width, height) : { left: 0, top: 0, right: width, bottom: height };
  const inset = safe ? 0 : (2 * width) / PREVIEW_WIDTH;
  const naturalW = Math.max(boxW, ...lines.map((l) => measure(l)));
  const naturalH = lines.length * lineHeight;
  const fit = lines.length ? Math.min(1, (area.right - area.left - 2 * inset) / (naturalW * sx), (area.bottom - area.top - 2 * inset) / (naturalH * sy)) : 1;
  const halfW = (naturalW * fit * sx) / 2, halfH = (naturalH * fit * sy) / 2;
  const cx = clamp((width * s.horizontalPosition) / 100, area.left + inset + halfW, area.right - inset - halfW);
  const cy = clamp((height * s.verticalPosition) / 100, area.top + inset + halfH, area.bottom - inset - halfH);
  const justify = s.textAlign === "justify";
  const align = justify ? "left" : ["left", "right"].includes(s.textAlign) ? s.textAlign : "center";
  const boxLeft = cx - boxW / 2;
  const top = cy - naturalH / 2;

  // Every row of two or more words is stretched edge to edge, the last row too (1.20.0, Big Edit item 11: the last word
  // touches the right edge), by widening the spaces between its words only (part 80). A row of one word starts at the left.
  const rows = lines.map((text, i) => {
    const w = measure(text);
    const y = top + (i + 0.5) * lineHeight;
    if (justify) {
      const j = justifyRow(text, boxLeft, boxW, measure);
      return { text, y, x: boxLeft, left: boxLeft, width: j.width, words: j.words };
    }
    const x = align === "left" ? boxLeft : align === "right" ? boxLeft + boxW : boxLeft + boxW / 2;
    const left = align === "left" ? x : align === "right" ? x - w : x - w / 2;
    return { text, y, x, left, width: w };
  });

  const x = align === "left" ? boxLeft : align === "right" ? boxLeft + boxW : boxLeft + boxW / 2;
  // drawCover scales the rows by (kx, ky) around the clamped center; the tap box is the same block, as drawn.
  const kx = fit * sx, ky = fit * sy, anchorX = cx, anchorY = cy;
  const rawLeft = rows.length ? Math.min(...rows.map((r) => r.left)) : boxLeft;
  const rawRight = rows.length ? Math.max(...rows.map((r) => r.left + r.width)) : boxLeft + boxW;
  const bounds = {
    left: anchorX + (rawLeft - anchorX) * kx, right: anchorX + (rawRight - anchorX) * kx,
    top: anchorY + (top - anchorY) * ky, bottom: anchorY + (top + naturalH - anchorY) * ky,
  };
  return { fontPx, lines, rows, x, top, lineHeight, align, justify, boxLeft, boxW, alpha: clamp(s.opacity, 0, 100) / 100,
    color: s.textColor, font: s.textFont, weight: s.fontWeight, sx, sy, fit, kx, ky, anchorX, anchorY, bounds, halfW, halfH, naturalW, naturalH };
}

/**
 * A box at its exact size (1.40.0 part 57, layoutV 2, Arjang Nov 29 items 7 and 11): the size is the size, with no
 * shrink to a column or to the photo and no limit, and the block goes exactly where it's placed, past the safe zone or
 * the photo's edge if she puts it there. Lines picks the rows (Auto: the estimate). The column is the longest row.
 * The editorial layout picks size, Lines and place so it sits inside the margins on its own.
 */
function exactLayout(s, width, height, measureAt) {
  const fontPx = Math.max(1, Number(s.fontSize) * 0.55 * (width / PREVIEW_WIDTH));
  const lineCount = clamp(Math.round(s.lineCount), 0, 999);
  const measure = measureAt(fontPx);
  const lines = balanceLines(s.quote, lineCount > 0 ? lineCount : estimatedLineCount(s.quote), measure);
  const lineHeight = (fontPx * clamp(s.textHeight, 60, 200)) / 100;
  const sx = clamp(Number(s.widthScale) || 30, 10, 50) / 30;
  const sy = clamp(Number(s.heightScale) || 30, 10, 50) / 30;
  const justify = s.textAlign === "justify";
  // Justify width (1.40.0 part 82, Arjang Dec 2: the slider did nothing on a box at its exact size): a justified box
  // spreads its rows to the width she sets, when that's wider than its longest line. Within 0.6% of the frame of the
  // longest line it's the saved rounding, not her setting, so the box draws as before. Narrower than the longest line,
  // the editor gives the text more lines instead.
  const natural = lines.length ? Math.max(...lines.map((l) => measure(l))) : 0;
  const setW = justify ? ((Number(s.textWidth) || 0) / 100) * width / sx : 0;
  const boxW = setW > natural + 0.006 * width ? setW : natural;
  const naturalH = lines.length * lineHeight;
  const cx = (width * s.horizontalPosition) / 100, cy = (height * s.verticalPosition) / 100;
  const align = justify ? "left" : ["left", "right"].includes(s.textAlign) ? s.textAlign : "center";
  const boxLeft = cx - boxW / 2, top = cy - naturalH / 2;
  const rows = lines.map((text, i) => {
    const w = measure(text);
    const y = top + (i + 0.5) * lineHeight;
    if (justify) {
      const j = justifyRow(text, boxLeft, boxW, measure); // the spaces between its words widen (part 80)
      return { text, y, x: boxLeft, left: boxLeft, width: j.width, words: j.words };
    }
    const x = align === "left" ? boxLeft : align === "right" ? boxLeft + boxW : cx;
    return { text, y, x, left: align === "left" ? x : align === "right" ? x - w : x - w / 2, width: w };
  });
  const x = align === "left" ? boxLeft : align === "right" ? boxLeft + boxW : cx;
  const halfW = (boxW * sx) / 2, halfH = (naturalH * sy) / 2;
  const bounds = { left: cx - halfW, right: cx + halfW, top: cy - halfH, bottom: cy + halfH };
  return { fontPx, lines, rows, x, top, lineHeight, align, justify, boxLeft, boxW, alpha: clamp(s.opacity, 0, 100) / 100,
    color: s.textColor, font: s.textFont, weight: s.fontWeight, sx, sy, fit: 1, kx: sx, ky: sy, anchorX: cx, anchorY: cy, bounds, halfW, halfH,
    naturalW: boxW, naturalH, exact: true };
}

/**
 * Justify width on a box at its exact size (1.40.0 part 82, Arjang Dec 2): the Lines that let its rows fit `textWidth`.
 * Narrower than its longest row gives the text the fewest more rows that fit, the way a narrower column would; wide
 * enough keeps `base`, the Lines the drag started from (0 is Auto).
 */
export function justifyLines(box, textWidth, base, measureAt) {
  const text = String(box.quote || "");
  const words = text.split(/\s+/).filter(Boolean).length;
  if (!words || !measureAt) return base;
  const measure = measureAt(Math.max(1, Number(box.fontSize) * 0.55));
  const room = ((textWidth / 100) * PREVIEW_WIDTH) / (clamp(Number(box.widthScale) || 30, 10, 50) / 30) + 0.5;
  const widest = (n) => Math.max(...balanceLines(text, n, measure).map((l) => measure(l)));
  const start = base > 0 ? Math.min(base, words) : estimatedLineCount(text);
  let n = start;
  while (n < words && widest(n) > room) n += 1;
  return n === start ? base : n;
}

/** How many rows Lines on Auto draws for this box. The stepper shows it, and its first tap starts from it. */
export function autoLineCount(box, measureAt) {
  const words = String(box.quote || "").split(/\s+/).filter(Boolean).length;
  if (!words) return 0;
  const L = coverLayout({ ...box, lineCount: 0 }, PREVIEW_WIDTH, PREVIEW_WIDTH * 1.25, measureAt);
  return Math.max(1, Math.min(words, L.rows.length));
}

/** True for a text box on the cover itself; a box with a slide sits on that carousel photo (1.20.0, Big Edit item 3). */
export const onCoverPhoto = (box) => box?.slide === undefined || box?.slide === null;
/** The cover's font, for a carousel photo's box she hasn't picked a font for (part 72); null when the box keeps its own. */
export const slideFont = (item, box) => (box && Number.isInteger(box.slide) && !box.fontSet && item?.textFont ? item.textFont : null);
/**
 * The text boxes a photo draws. The cover (slideAt null): the quote when it's on, then her extra boxes on the cover.
 * A carousel photo (slideAt, its place in the cover's slides): only the boxes she put on it.
 */
export function textBoxes(item, quoteOn, slideAt = null) {
  const boxes = [];
  // A reel's text stays on every photo, in the same spot from start to finish (1.40.0 part 71, Arjang Nov 29, 12:38 PM
  // item 7): each photo of a reel draws the cover's own text.
  if (item?.reelText) slideAt = null;
  // A carousel photo's text can be off (1.40.0 part 67, Arjang Nov 29, 12:38 PM item 3): the crossed T on that photo.
  if (slideAt !== null && item.slides?.[slideAt]?.textOff) return boxes;
  if (slideAt === null && quoteOn && String(item.quote || "").trim()) boxes.push({ ...withDefaults(item), quote: String(item.quote), main: true });
  (Array.isArray(item.extraTexts) ? item.extraTexts : []).forEach((extra, extraIndex) => {
    const here = slideAt === null ? onCoverPhoto(extra) : extra?.slide === slideAt;
    // A carousel photo's box draws in the cover's font until she picks one for it (1.40.0 part 72, Arjang Nov 29, 3:26 PM
    // item 1), so a carousel or reel starts in the cover's font.
    const font = slideFont(item, extra);
    if (extra && here && String(extra.quote || "").trim()) boxes.push({ ...withDefaults(extra), ...(font ? { textFont: font } : {}), extraIndex });
  });
  return boxes;
}

/** One pixel through the Image contrast setting: normal, high (more contrast) or bw (black and white). */
export function contrastPixel(r, g, b, mode) {
  if (mode === "bw") {
    const l = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
    return [l, l, l];
  }
  if (mode === "high") return [r, g, b].map((v) => clamp(Math.round((v - 128) * 1.35 + 128), 0, 255));
  return [r, g, b];
}

export const CONTRAST_MODES = [
  { id: "normal", label: "Normal color" },
  { id: "high", label: "More contrast" },
  { id: "bw", label: "Black and white" },
];

/** Face mosaic boxes (percent of the photo) as whole pixels inside a width x height cover. Broken ones are dropped. Each is
 *  drawn as a mosaic, or a blur (kind "blur", part 91). */
export const BOX_KINDS = ["mosaic", "blur"];
export function mosaicRects(list, width, height) {
  const out = [];
  for (const r of Array.isArray(list) ? list : []) {
    if (!r) continue;
    const [x, y, w, h] = [r.x, r.y, r.w, r.h].map(Number);
    if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) continue;
    const px = Math.round((clamp(x, 0, 100) * width) / 100);
    const py = Math.round((clamp(y, 0, 100) * height) / 100);
    const pw = Math.min(Math.round((w * width) / 100), width - px);
    const ph = Math.min(Math.round((h * height) / 100), height - py);
    if (pw > 0 && ph > 0) out.push({ x: px, y: py, w: pw, h: ph, kind: BOX_KINDS.includes(r.kind) ? r.kind : "mosaic" });
  }
  return out;
}

const fontString = (box, px) => `${box.fontWeight || 500} ${px}px ${FONT_CSS[box.textFont] || FONT_CSS.tiktok}`;

let measureCtx = null;
/** Measures a box's font at any size on one shared canvas (the editor's Lines estimate). Null without a DOM. */
export function canvasMeasureAt(box) {
  if (typeof document === "undefined") return null;
  measureCtx ||= document.createElement("canvas").getContext("2d");
  return (px) => { measureCtx.font = fontString(box, px); return (t) => measureCtx.measureText(t).width; };
}

// Whether a font really has a face at a weight (1.20.0, Big Edit item 5): a font with no Light face draws Light as
// Regular, so the editor greys Light out for it. Found by drawing a sample at both weights; kept per font and weight.
const faces = new Map();
/** Resolves true when this font draws differently at `weight` than at Regular (400), false when it's the same face. */
export function hasFace(fontId, weight) {
  const key = `${fontId}|${weight}`;
  if (typeof document === "undefined" || !document.fonts?.load) return Promise.resolve(true);
  if (!faces.has(key)) {
    const family = FONT_CSS[fontId] || FONT_CSS.tiktok;
    faces.set(key, Promise.all([weight, 400].map((w) => document.fonts.load(`${w} 40px ${family}`).catch(() => null))).then(() => {
      const c = document.createElement("canvas");
      c.width = 460; c.height = 64;
      const x = c.getContext("2d", { willReadFrequently: true });
      const ink = (w) => {
        x.clearRect(0, 0, c.width, c.height);
        x.font = `${w} 40px ${family}`;
        x.fillText("Hamburgefonstiv", 4, 46);
        let s = 0;
        const d = x.getImageData(0, 0, c.width, c.height).data;
        for (let i = 3; i < d.length; i += 4) s += d[i];
        return s;
      };
      return Math.abs(ink(weight) - ink(400)) >= 1;
    }).catch(() => true));
  }
  return faces.get(key);
}

/** Loads every font the cover's text uses, so canvas measures and draws with the real face. */
export async function ensureFonts(item, quoteOn = true) {
  if (typeof document === "undefined" || !document.fonts?.load) return;
  const slides = [...new Set((item.extraTexts || []).filter((b) => !onCoverPhoto(b)).map((b) => b.slide))];
  const boxes = [...textBoxes(item, quoteOn), ...slides.flatMap((at) => textBoxes(item, false, at))]; // the carousel photos' text too (1.20.0)
  await Promise.all(boxes.map((b) => document.fonts.load(fontString(b, 40), b.quote).catch(() => null)));
}

// ---------- The carousel's frame (1.40.0 part 39, Damiana #1686 item 3, Arjang's calls 16 to 18) ----------
// A cover with carousel photos sets one frame for all of them: the cover's own shape, except a portrait taller than 3:4
// (a 9:16 photo), which is cropped to fill 3:4. Each carousel photo then takes that frame. A photo the same way round as
// the frame is cropped to fill it. A landscape photo in a portrait or square frame shows whole, with bars in her bar
// color (black by default). A landscape frame fills every photo. Each photo can be switched between fill and bars.
export const TALLEST = 3 / 4;
export const hasCarousel = (item) => (item?.slides || []).some((s) => !s.deletedAt);
export const frameAspectOf = (coverW, coverH) => Math.max(TALLEST, coverW / coverH);
export function slideFitOf(slide, frameA, photoA) {
  if (slide?.fit === "fill" || slide?.fit === "bars") return slide.fit;
  if (frameA > 1) return "fill";
  return photoA > 1 ? "bars" : "fill";
}
/** Where a photo sits in a frame: { src } (a crop rect, in the photo's pixels) to fill, or { bars } (fractions) to show whole. */
// focus (1.40.0 part 67, Arjang Nov 29, 12:38 PM item 1): where a cropped photo sits in the frame, { x, y } from 0 to 1 (0.5
// is centered). She sets it by holding the photo and dragging it.
export function placeInFrame(photoW, photoH, frameA, fit, color = "#000000", focus = null) {
  const fx = Number.isFinite(Number(focus?.x)) ? Math.min(1, Math.max(0, Number(focus.x))) : 0.5;
  const fy = Number.isFinite(Number(focus?.y)) ? Math.min(1, Math.max(0, Number(focus.y))) : 0.5;
  const a = photoW / photoH;
  if (fit === "bars") {
    if (Math.abs(a - frameA) < 0.005) return { src: null, bars: null };
    return a > frameA
      ? { src: null, bars: { color, x: 0, w: 1, h: frameA / a, y: (1 - frameA / a) / 2 } }
      : { src: null, bars: { color, y: 0, h: 1, w: a / frameA, x: (1 - a / frameA) / 2 } };
  }
  if (Math.abs(a - frameA) < 0.005) return { src: null, bars: null };
  if (a > frameA) { const w = photoH * frameA; return { src: { x: (photoW - w) * fx, y: 0, w, h: photoH }, bars: null }; }
  const h = photoW / frameA;
  return { src: { x: 0, y: (photoH - h) * fy, w: photoW, h }, bars: null };
}
/** How a photo sits in the Reel's 9:16 frame (1.40.0 part 83, Arjang Dec 2): a portrait photo (3:4, 4:5, 9:16) fills it,
 *  cropped at her framing (pan 0 to 100, the middle by default); a square or landscape photo (4:3, 16:9) shows whole,
 *  with black bars above and below. A story is drawn the same way. */
export const REEL_A = 9 / 16;
export function reelPlace(w, h, panX = 50, panY = 50) {
  const pan = (v) => { const n = Number(v ?? 50); return Number.isFinite(n) ? Math.min(1, Math.max(0, n / 100)) : 0.5; };
  return placeInFrame(w, h, REEL_A, w < h ? "fill" : "bars", "#000000", { x: pan(panX), y: pan(panY) });
}
/** The frame and placement for the cover (slide null) or one carousel photo, given both photos' sizes. Null: no frame. */
export function carouselPlace(item, slide, cover, photo) {
  if (!hasCarousel(item) || !cover || !photo) return null;
  const frameA = frameAspectOf(cover.w, cover.h);
  const fit = slide ? slideFitOf(slide, frameA, photo.w / photo.h) : "fill";
  // A photo's own background color first (1.40.0 part 72), then the carousel's, then black.
  return { frameA, fit, ...placeInFrame(photo.w, photo.h, frameA, fit, (slide && slide.barColor) || item.barColor || "#000000", slide ? slide.focus : item.coverFocus) };
}

const scratch = (w, h) => (typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(w, h) : Object.assign(document.createElement("canvas"), { width: w, height: h }));

// A blur box (part 91, Arjang Dec 2, 1:44 PM): what's under it, shrunk to a few pixels and grown back smooth, twice, so
// nothing under it can be made out. Its edge fades out over a few pixels past the box, and inside the box it's all blur.
// Drawn the same in every browser (no canvas filter, which Safari doesn't draw).
function blurBox(ctx, r, width, height) {
  const k = Math.max(8, Math.round(Math.min(width, height) / 24)); // how far it smears, in pixels of this cover
  const f = Math.max(2, Math.round(k / 2)); // the soft edge
  const x = Math.max(0, r.x - f), y = Math.max(0, r.y - f);
  const w = Math.min(width, r.x + r.w + f) - x, h = Math.min(height, r.y + r.h + f) - y;
  const tw = Math.max(2, Math.round(w / k)), th = Math.max(2, Math.round(h / k));
  const tiny = scratch(tw, th), t = tiny.getContext("2d");
  t.imageSmoothingEnabled = true; t.imageSmoothingQuality = "high";
  t.drawImage(ctx.canvas, x, y, w, h, 0, 0, tw, th);
  const mid = scratch(tw * 3, th * 3), m = mid.getContext("2d");
  m.imageSmoothingEnabled = true; m.imageSmoothingQuality = "high";
  m.drawImage(tiny, 0, 0, tw * 3, th * 3);
  const out = scratch(w, h), o = out.getContext("2d");
  o.imageSmoothingEnabled = true; o.imageSmoothingQuality = "high";
  o.drawImage(mid, 0, 0, w, h);
  // The soft edge: a mask that's solid over the box and fades out past it.
  const mask = scratch(w, h), g = mask.getContext("2d");
  const far = w + h + 100;
  g.shadowColor = "#000"; g.shadowBlur = f; g.shadowOffsetX = far;
  g.fillRect(r.x - x - far, r.y - y, r.w, r.h);
  g.shadowColor = "transparent"; g.shadowOffsetX = 0;
  g.fillRect(r.x - x, r.y - y, r.w, r.h);
  o.globalCompositeOperation = "destination-in";
  o.drawImage(mask, 0, 0);
  ctx.drawImage(out, x, y);
}

// Strokes she paints with a finger (part 92, Arjang Dec 2, 2:44 PM): each a mosaic or a blur. Its width is size percent of
// the cover's short side; strength 0 to 1 sets how far a blur smears or how big a mosaic's blocks are. Both scale with the
// cover, so the phone and the posted cover look alike.
export function strokeLook(stroke, width, height) {
  const short = Math.min(width, height);
  const s = Math.min(1, Math.max(0, Number(stroke.strength ?? 0.6)));
  const width_ = Math.max(1, Math.round((Math.min(40, Math.max(1, Number(stroke.size) || 8)) * short) / 100));
  const reach = stroke.kind === "blur" ? Math.max(4, Math.round(short * (0.008 + 0.052 * s))) : Math.max(3, Math.round(short * (0.008 + 0.042 * s)));
  return { width: width_, reach };
}
/** Strokes in order, the ones next to each other that look alike (kind and strength) together, empty ones left out. */
export function strokeGroups(strokes) {
  const out = [];
  for (const st of Array.isArray(strokes) ? strokes : []) {
    if (!st || !Array.isArray(st.points) || !st.points.length) continue;
    const last = out[out.length - 1];
    if (last && last[0].kind === st.kind && last[0].strength === st.strength) last.push(st);
    else out.push([st]);
  }
  return out;
}
// The whole cover under one group of strokes: blurred (shrunk and grown back smooth, twice) or in blocks.
function effectLayer(source, width, height, kind, reach) {
  const tw = Math.max(2, Math.round(width / reach)), th = Math.max(2, Math.round(height / reach));
  const tiny = scratch(tw, th), t = tiny.getContext("2d");
  t.imageSmoothingEnabled = true; t.imageSmoothingQuality = "high";
  t.drawImage(source, 0, 0, width, height, 0, 0, tw, th);
  const out = scratch(width, height), o = out.getContext("2d");
  if (kind === "blur") {
    const mid = scratch(tw * 3, th * 3), m = mid.getContext("2d");
    m.imageSmoothingEnabled = true; m.imageSmoothingQuality = "high";
    m.drawImage(tiny, 0, 0, tw * 3, th * 3);
    o.imageSmoothingEnabled = true; o.imageSmoothingQuality = "high";
    o.drawImage(mid, 0, 0, width, height);
  } else {
    o.imageSmoothingEnabled = false;
    o.drawImage(tiny, 0, 0, width, height);
  }
  return out;
}
/** Paints her strokes onto the cover drawn in ctx: for each group, its effect, kept only where she painted. */
export function paintStrokes(ctx, strokes, width, height) {
  for (const group of strokeGroups(strokes)) {
    const { reach } = strokeLook(group[0], width, height);
    const mask = scratch(width, height), g = mask.getContext("2d");
    g.lineCap = "round"; g.lineJoin = "round"; g.strokeStyle = "#000"; g.fillStyle = "#000";
    const soft = group[0].kind === "blur";
    const far = width + height + 100;
    const trace = (st, w, dx) => {
      const pts = st.points.map(([x, y]) => [(x * width) / 100 + dx, (y * height) / 100]);
      if (pts.length === 1) { g.beginPath(); g.arc(pts[0][0], pts[0][1], w / 2, 0, Math.PI * 2); g.fill(); return; }
      g.lineWidth = w;
      g.beginPath();
      g.moveTo(pts[0][0], pts[0][1]);
      for (const p of pts.slice(1)) g.lineTo(p[0], p[1]);
      g.stroke();
    };
    for (const st of group) {
      const { width: w } = strokeLook(st, width, height);
      if (soft) { // a blur's edge fades: its shadow, cast from off the canvas, then the stroke itself a little narrower
        g.shadowColor = "#000"; g.shadowBlur = Math.max(2, w * 0.25); g.shadowOffsetX = far;
        trace(st, w, -far);
        g.shadowColor = "transparent"; g.shadowBlur = 0; g.shadowOffsetX = 0;
        trace(st, w * 0.8, 0);
      } else trace(st, w, 0);
    }
    const layer = effectLayer(ctx.canvas, width, height, group[0].kind, reach);
    const l = layer.getContext("2d");
    l.globalCompositeOperation = "destination-in";
    l.drawImage(mask, 0, 0);
    ctx.drawImage(layer, 0, 0);
  }
}

/**
 * Draws the cover into ctx at width x height: the photo (src rect optional, for the 9:16 story frame),
 * Image contrast, face mosaic, then the text. Returns { effectsSkipped } when the photo's pixels
 * couldn't be read (a photo from another site), so the screen can say so.
 */
export function drawCover(ctx, item, img, width, height, { quoteOn = Boolean(item.showQuote), src = null, safe = false, free = null, slideAt = null, bars = null } = {}) {
  let effectsSkipped = false;
  ctx.save();
  ctx.clearRect(0, 0, width, height);
  if (img && bars) {
    // A photo shown whole inside the carousel's frame (1.40.0 part 39): her bar color fills around it.
    ctx.fillStyle = bars.color || "#000000";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, bars.x * width, bars.y * height, bars.w * width, bars.h * height);
  } else if (img) {
    // A crop is kept inside the photo (1.40.0 part 58): Safari draws nothing for a source rect that reaches past it.
    if (src) {
      const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
      const x = Math.max(0, Math.min(src.x, iw - 1)), y = Math.max(0, Math.min(src.y, ih - 1));
      ctx.drawImage(img, x, y, Math.max(1, Math.min(src.w, iw - x)), Math.max(1, Math.min(src.h, ih - y)), 0, 0, width, height);
    }
    else ctx.drawImage(img, 0, 0, width, height);
  }
  const edit = (slideAt === null && item.imageEdit) || {}; // contrast and mosaics belong to the cover photo
  if (img && edit.contrast && edit.contrast !== "normal") {
    try {
      const data = ctx.getImageData(0, 0, width, height);
      const p = data.data;
      for (let i = 0; i < p.length; i += 4) {
        const [r, g, b] = contrastPixel(p[i], p[i + 1], p[i + 2], edit.contrast);
        p[i] = r; p[i + 1] = g; p[i + 2] = b;
      }
      ctx.putImageData(data, 0, 0);
    } catch { effectsSkipped = true; }
  }
  if (img) {
    const block = Math.max(4, Math.round(Math.min(width, height) / 48));
    for (const r of mosaicRects(edit.mosaics, width, height)) {
      if (r.kind === "blur") { blurBox(ctx, r, width, height); continue; }
      const tw = Math.max(1, Math.ceil(r.w / block)), th = Math.max(1, Math.ceil(r.h / block));
      const tiny = scratch(tw, th);
      const t = tiny.getContext("2d");
      t.drawImage(ctx.canvas, r.x, r.y, r.w, r.h, 0, 0, tw, th);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(tiny, 0, 0, tw, th, r.x, r.y, r.w, r.h);
      ctx.imageSmoothingEnabled = true;
    }
    if (edit.strokes?.length) paintStrokes(ctx, edit.strokes, width, height); // part 92: what she painted
  }
  for (const box of textBoxes(item, quoteOn, slideAt)) {
    const L = coverLayout(box, width, height, (px) => { ctx.font = fontString(box, px); return (t) => ctx.measureText(t).width; }, { safe: held(box, safe, free) });
    ctx.font = fontString(box, L.fontPx);
    ctx.fillStyle = box.textColor || "#FFFFFF";
    ctx.globalAlpha = L.alpha;
    ctx.textBaseline = "middle";
    ctx.save();
    ctx.translate(L.anchorX, L.anchorY);
    ctx.scale(L.kx, L.ky);
    ctx.translate(-L.anchorX, -L.anchorY);
    // Stroke and blur (1.40.0 part 60, Arjang Nov 29 item 20), in preview px scaled to this cover. The stroke goes under
    // the fill, so it reads as an outline of its width. Blur is drawn with a shadow of the text cast from off the canvas,
    // which every browser draws (Safari has no canvas filter), so the text itself shows only blurred.
    const k = width / PREVIEW_WIDTH, blur = textBlurOf(box) * k, stroke = textStrokeOf(box) * k;
    const rowsAt = (dx, draw) => {
      for (const row of L.rows) {
        if (row.words) { ctx.textAlign = "left"; for (const w of row.words) draw(w.text, w.x + dx, row.y); }
        else { ctx.textAlign = L.align; draw(row.text, row.x + dx, row.y); }
      }
    };
    const pass = (color, draw) => {
      if (blur > 0.01) {
        const off = (width * 3) / L.kx;
        ctx.shadowColor = color; ctx.shadowBlur = blur * 2; ctx.shadowOffsetX = width * 3; ctx.shadowOffsetY = 0;
        rowsAt(-off, draw);
        ctx.shadowColor = "transparent"; ctx.shadowBlur = 0; ctx.shadowOffsetX = 0;
      } else rowsAt(0, draw);
    };
    if (stroke > 0.01) {
      const sc = strokeColorFor(box.textColor);
      ctx.strokeStyle = sc;
      ctx.lineJoin = "round";
      ctx.lineWidth = (2 * stroke) / ((L.kx + L.ky) / 2);
      pass(sc, (t, x, y) => ctx.strokeText(t, x, y));
    }
    pass(box.textColor || "#FFFFFF", (t, x, y) => ctx.fillText(t, x, y));
    ctx.restore();
    ctx.globalAlpha = 1;
  }
  ctx.restore();
  return { effectsSkipped };
}

/**
 * The deck holds a box inside the safe rectangle until she drags it (1.13.8, Quill #687 and #689). free is the set of
 * boxes she dragged on this cover this session, by index (-1 is the quote, 0 and up her own boxes), like the
 * original's positionedTextIds: never saved, so a reload holds them again until she drags them.
 */
const held = (box, safe, free) => Boolean(safe) && !free?.has(box.main ? -1 : box.extraIndex);

/** Where each text box sits on a width x height cover, for tapping the text to edit it, with the drawing's own hold. */
export function textHitBoxes(item, width, height, measureCtx, quoteOn = Boolean(item.showQuote), { safe = false, free = null, slideAt = null } = {}) {
  return textBoxes(item, quoteOn, slideAt).map((box) => {
    const L = coverLayout(box, width, height, (px) => { measureCtx.font = fontString(box, px); return (t) => measureCtx.measureText(t).width; }, { safe: held(box, safe, free) });
    return { index: box.main ? -1 : box.extraIndex, ...L.bounds, centerX: L.anchorX, centerY: L.anchorY, halfW: L.halfW, halfH: L.halfH,
      textWidth: clamp(withDefaults(box).textWidth, 20, 100), exact: Boolean(L.exact) }; // a landscape drag re-wraps from it (1.27.0)
  });
}

/**
 * The cover as a JPEG Blob, longest side at most maxLong. quoteOn follows the deck: the toggle, and quotes unlocked.
 * It draws what the deck shows (1.13.8): boxes held in the safe rectangle, except any in free (dragged this session).
 */
export async function renderCover(item, { maxLong = 2160, quoteOn = Boolean(item.showQuote), free = null, slideAt = null, reel = false } = {}) {
  // slideAt (1.31.1): one of her carousel photos, with its own text only, the way the deck draws it.
  const slide = slideAt === null ? null : (item.slides || [])[slideAt] || null;
  if (slideAt !== null && (!slide || slide.mediaType === "video")) throw new Error("That slide isn't a photo.");
  const load = async (url) => { const i = new Image(); i.decoding = "async"; i.src = url; await i.decode(); return i; };
  const coverUrl = `/api/items/${item.id}/image?v=${encodeURIComponent(String(item.imageUrl || "").slice(-80))}`;
  const img = await load(slide ? slide.mediaUrl : coverUrl);
  // In a carousel every photo takes the frame (1.40.0 part 39), so a carousel photo needs the cover's size too.
  const coverImg = !hasCarousel(item) ? null : slide ? await load(coverUrl).catch(() => null) : img;
  const size = (i) => (i ? { w: i.naturalWidth, h: i.naturalHeight } : null);
  // reel (part 83): the Reel's 9:16 frame, the way Reel view shows it (reelPlace), for the reel's and the story's drawings.
  const place = reel ? { frameA: REEL_A, ...reelPlace(img.naturalWidth, img.naturalHeight, slide ? 50 : item.storyPanX, slide ? 50 : item.storyPanY) }
    : carouselPlace(item, slide, size(coverImg), size(img));
  // The output keeps the photo's own detail: a crop is as big as its rect, a photo with bars sets the frame around it.
  let ow = img.naturalWidth, oh = img.naturalHeight;
  if (place?.src) { ow = place.src.w; oh = place.src.h; }
  else if (place?.bars) { ow = place.bars.w < 1 ? img.naturalHeight * place.frameA : img.naturalWidth; oh = ow / place.frameA; }
  const s = Math.min(1, maxLong / Math.max(ow, oh));
  const w = Math.max(1, Math.round(ow * s));
  const h = Math.max(1, Math.round(oh * s));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  await ensureFonts(item, quoteOn);
  drawCover(canvas.getContext("2d"), slide ? { ...item, imageEdit: null } : item, img, w, h, { quoteOn, safe: true, free, slideAt, src: place?.src || null, bars: place?.bars || null });
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't make the cover image."))), "image/jpeg", 0.92));
}

// ---------- Randomize layout (1.8): the original's six layouts, kept inside the original's safe zone ----------
// The safe zone in % of the photo itself, per shape (the original's safeBoundsFor). A portrait or square cover takes the
// profile whose shape is nearest its own: 9:16, 3:4, 4:5 or square.
const SAFE_ZONES = [
  { aspect: 9 / 16, left: 5, top: 300 / 19.2, width: 90, height: 1200 / 19.2 },
  { aspect: 3 / 4, left: 6, top: 6, width: 88, height: 88 },
  { aspect: 4 / 5, left: 5, top: 6, width: 90, height: 88 },
  { aspect: 1, left: 6, top: 6, width: 88, height: 88 },
];
/**
 * A landscape cover (any shape wider than square) has no inset since 1.24.0 (Arjang #1087, Quill #1090): its safe zone
 * is the whole photo, so the fit, the safe-edge locks and Randomize all meet the photo's own edges. Text still stays on
 * the photo. Portrait and square shapes keep their insets.
 */
function landscapeZone() {
  return { left: 0, top: 0, width: 100, height: 100 };
}
/** The safe zone of a width x height cover, in pixels. */
export function safeZoneFor(width, height) {
  const a = width / height;
  const z = a > 1 ? landscapeZone() : SAFE_ZONES.reduce((best, p) => (Math.abs(Math.log(p.aspect / a)) < Math.abs(Math.log(best.aspect / a)) ? p : best));
  return { left: (width * z.left) / 100, top: (height * z.top) / 100, right: (width * (z.left + z.width)) / 100, bottom: (height * (z.top + z.height)) / 100 };
}
/** True when the whole drawn block (its fit and stretch included) sits inside the safe zone, 2 px in. */
export function insideSafeZone(box, width, height, measureAt) {
  const b = coverLayout(box, width, height, measureAt).bounds, z = safeZoneFor(width, height), inset = (2 * width) / PREVIEW_WIDTH, e = 1e-6;
  return b.left >= z.left + inset - e && b.right <= z.right - inset + e && b.top >= z.top + inset - e && b.bottom <= z.bottom - inset + e;
}
/**
 * Randomize layout, Quill's spec on the original: one of the six layouts, drawn again up to `tries` times until the
 * whole block fits the safe zone. If none does, the centered hero keeps its draw and only its size shrinks until it
 * fits. Returns layout fields only (align, size, Lines, position): never the color, the font or the weight.
 */
export function randomizeLayout(box, aspect, measureAt, rand = Math.random, { tries = 10 } = {}) {
  const width = PREVIEW_WIDTH, height = PREVIEW_WIDTH / (aspect || 0.8);
  const fits = (p) => insideSafeZone({ ...box, ...p }, width, height, measureAt);
  for (let i = 0; i < tries; i++) {
    const p = randomEditorialLayout(rand, box.quote);
    if (fits(p)) return p;
  }
  const p = randomEditorialLayout(rand, box.quote, RANDOM_LAYOUTS[0]);
  while (p.fontSize > 6 && !fits(p)) p.fontSize -= 2;
  return p;
}

/**
 * The placement pass's answer, made ready (1.13.8, Quill #685 and #687, the original's normalizeQueuedTextPlacement).
 * Ready means leave it alone: when the answer says nothing needs to change and the deck's safe hold wouldn't move or
 * shrink the block, this returns null and only the stamp moves. Otherwise it takes the center, the alignment, the size
 * and the line count from the answer (the box's own where the answer has none) and nothing else. Lines are 1 to 8 and
 * never more than the words: an explicit count wins exactly, and with none on the answer or the box, the estimate is
 * written. The size is 8 to 110. Then the whole block goes inside the safe rectangle: the size scaled down (never up)
 * until the block is short enough, and the center clamped by the block's half extents. Positions keep one decimal.
 */
const PASS_ALIGNS = ["left", "center", "right"];
export function normalizePlacement(box, aspect, measureAt, answer) {
  const width = PREVIEW_WIDTH, height = PREVIEW_WIDTH / (aspect || 0.8);
  const s = withDefaults(box);
  const same = (a, b) => Math.abs(a.anchorX - b.anchorX) < 1e-6 && Math.abs(a.anchorY - b.anchorY) < 1e-6 && Math.abs(a.fit - b.fit) < 1e-9;
  if (!answer?.needsChange && same(coverLayout(s, width, height, measureAt), coverLayout(s, width, height, measureAt, { safe: true }))) return null;
  const a = answer || {};
  const words = s.quote.split(/\s+/).filter(Boolean).length;
  const asked = num(a.lineCount, 0) > 0 ? Math.round(num(a.lineCount, 0)) : s.lineCount > 0 ? Math.round(s.lineCount) : estimatedLineCount(s.quote);
  const next = {
    horizontalPosition: clamp(num(a.horizontalPosition, s.horizontalPosition), 0, 100),
    verticalPosition: clamp(num(a.verticalPosition, s.verticalPosition), 0, 100),
    textAlign: PASS_ALIGNS.includes(a.textAlign) ? a.textAlign : s.textAlign,
    fontSize: clamp(num(a.fontSize, s.fontSize), 8, 110),
    lineCount: clamp(asked, 1, Math.max(1, Math.min(8, words))),
  };
  const z = safeZoneFor(width, height), roomH = z.bottom - z.top;
  for (let pass = 0; pass < 6 && next.fontSize > 8 && next.fontSize * 0.55 > 14; pass++) {
    const L = coverLayout({ ...s, ...next }, width, height, measureAt);
    const tall = L.naturalH * L.sy;
    if (tall <= roomH + 1e-6) break;
    next.fontSize = Math.max(8, Math.floor((next.fontSize * roomH) / tall));
  }
  const L = coverLayout({ ...s, ...next }, width, height, measureAt, { safe: true });
  next.horizontalPosition = Math.round((L.anchorX / width) * 1000) / 10;
  next.verticalPosition = Math.round((L.anchorY / height) * 1000) / 10;
  return next;
}
