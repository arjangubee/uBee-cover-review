// Each cover's own color (1.26.0, Arjang #1092 and #1138, Quill #1098 and #1140). The queue lock is gone: a cover's
// color is its own, picked once from the 11-color house palette against the photo behind its text, the way the
// original picks: luminance contrast first, hue contrast second. Since part 78 it starts in white, pink or cream (see
// START_COLORS), never yellow. The Random button picks a truly random hue from the wheel, lit to read on the photo.

// 1.40.0 part 59: Electric Purple #3D2BE6 and Fuchsia #E94151 replaced Lemon Lime and Hot Fuchsia, as in the palette.
// Part 87 (Arjang Dec 2, 1:44 PM): Hot Fuchsia #FE0956 is back in the last place.
export const HOUSE = ["#FAFFB4", "#3D2BE6", "#FFFFFF", "#1ED760", "#FBFA38", "#B8FFFF", "#FB0909", "#000000", "#FFB8CF", "#92AFFF", "#FE0956"];
// Part 78 (Arjang Nov 30): a cover starts in the colors of his Instagram references, about half white, the rest pastel
// pink or pale cream, each picked only where it reads on the photo. Yellow is never a starting color, and neither is
// black; both stay in the palette for her to pick.
export const START_COLORS = [["#FFFFFF", 0.55], ["#FFB8CF", 0.23], ["#FAFFB4", 0.22]];
export const NEVER_START = ["#000000", "#FBFA38"];

export function hexToRgb(hex) {
  const n = parseInt(String(hex).replace("#", ""), 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}
const lin = (c) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
export const luminance = ({ r, g, b }) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
/** The contrast ratio of a hex color on a tone ({ r, g, b }), 1 to 21. */
export function contrastOf(hex, tone) {
  const a = luminance(hexToRgb(hex)), b = luminance(tone);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
function hueOf({ r, g, b }) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (d < 12) return null; // grey: no hue to stand against
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}
const hueGap = (a, b) => (a == null || b == null ? 90 : Math.min(Math.abs(a - b), 360 - Math.abs(a - b)));

/** A steady number in [0, 1) for a cover id, so a cover keeps its pick when the pass meets it again. */
export function seeded(n) {
  let x = (Math.imul(Number(n) || 1, 2654435761) >>> 0) ^ 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b) >>> 0;
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

/** pickHouseColor(tone, seed): the house color for text on a photo whose tone behind the text is { r, g, b }. */
export function pickHouseColor(tone, seed = Math.random()) {
  // The reference colors that read on this photo, picked by their weights (part 78).
  const starts = START_COLORS.filter(([hex]) => contrastOf(hex, tone) >= 3);
  if (starts.length) {
    const total = starts.reduce((t, [, w]) => t + w, 0);
    let at = (((seed * 7919) % 1) + 1) % 1 * total;
    for (const [hex, w] of starts) { at -= w; if (at < 0) return hex; }
    return starts[starts.length - 1][0];
  }
  // A photo too light for any of them: the house colors that read best, luminance contrast first, hue contrast second.
  // Text never starts black (part 57) or yellow (part 78).
  const scored = HOUSE.filter((hex) => !NEVER_START.includes(hex)).map((hex) => ({ hex, contrast: contrastOf(hex, tone), gap: hueGap(hueOf(hexToRgb(hex)), hueOf(tone)) }));
  const readable = scored.filter((s) => s.contrast >= 3);
  const from = readable.length ? readable : [...scored].sort((a, b) => b.contrast - a.contrast).slice(0, 1);
  from.sort((a, b) => b.contrast - a.contrast || b.gap - a.gap);
  const top = from.slice(0, 3); // the best few, so the queue isn't one color
  return top[Math.floor(((seed * 7919) % 1) * top.length)].hex;
}

export function hsvToHex(h, s, v) {
  const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return `#${[f(5), f(3), f(1)].map((x) => Math.round(x * 255).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
}
export function hexToHsv(hex) {
  const { r, g, b } = hexToRgb(/^#[0-9A-Fa-f]{6}$/.test(hex) ? hex : "#FFFFFF");
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  return { h: hueOf({ r, g, b }) ?? 0, s: max ? d / max : 0, v: max / 255 };
}

/** randomWheelColor(tone): a truly random hue from the wheel, its brightness set so it reads on the photo. */
export function randomWheelColor(tone, rand = Math.random) {
  const h = rand() * 360, s = 0.55 + rand() * 0.45, dark = luminance(tone) > 0.3;
  for (let i = 0; i < 16; i++) {
    const hex = hsvToHex(h, dark ? s : s * (0.35 + rand() * 0.65), dark ? 0.12 + rand() * 0.33 : 0.85 + rand() * 0.15);
    if (contrastOf(hex, tone) >= 3) return hex;
  }
  return contrastOf("#FFFFFF", tone) >= contrastOf("#000000", tone) ? "#FFFFFF" : "#000000";
}

/** The photo's tone in the band the text sits in, read from an image URL: { r, g, b }, or null when it can't be read. */
export async function photoTone(url, box) {
  if (!url || typeof Image === "undefined") return null;
  const img = await new Promise((done) => { const i = new Image(); i.onload = () => done(i); i.onerror = () => done(null); i.src = url; });
  if (!img || !img.naturalWidth) return null;
  try {
    const w = 96, h = Math.max(1, Math.round((96 * img.naturalHeight) / img.naturalWidth));
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    const v = Math.min(100, Math.max(0, Number(box?.verticalPosition ?? 50))) / 100;
    const y0 = Math.max(0, Math.round(h * (v - 0.15))), y1 = Math.min(h, Math.max(y0 + 1, Math.round(h * (v + 0.15))));
    const d = ctx.getImageData(Math.round(w * 0.08), y0, Math.round(w * 0.84), y1 - y0).data;
    let r = 0, g = 0, b = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n += 1; }
    return n ? { r: r / n, g: g / n, b: b / n } : null;
  } catch {
    return null; // a photo from another site that won't share its pixels
  }
}

/**
 * A genuinely random text color (1.40.0 part 57, Arjang Nov 29 item 13), for Randomize layout with Color lock off: any
 * hue, about half pastel (light, soft) and half saturated (vivid), and only now and then a darker shade (1 in 12). With a
 * tone, a draw that would vanish into the photo (contrast under 2.2) is drawn again, up to 12 times. Never black.
 */
export function randomTextColor(rand = Math.random, tone = null) {
  let hex = "#FFFFFF";
  for (let i = 0; i < 12; i++) {
    const h = rand() * 360, kind = rand();
    if (kind < 0.46) hex = hsvToHex(h, 0.18 + rand() * 0.27, 0.93 + rand() * 0.07); // pastel
    else if (kind < 11 / 12) hex = hsvToHex(h, 0.75 + rand() * 0.25, 0.82 + rand() * 0.18); // saturated
    else hex = hsvToHex(h, 0.6 + rand() * 0.4, 0.38 + rand() * 0.2); // darker, rarely
    if (!tone || contrastOf(hex, tone) >= 2.2) return hex;
  }
  return hex;
}

/**
 * A background color for a photo's bars (part 87, Arjang Dec 2, 1:44 PM), for Randomize with Background color unlocked.
 * Mostly black (about 2 in 5) or white (1 in 5), otherwise a shade of the photo's own color so the bars sit with it:
 * deep (dark and quiet) or soft (a pale tint). With no photo to read, black or white.
 */
export function randomBarColor(rand = Math.random, tone = null) {
  const k = rand();
  const hue = tone ? hueOf(tone) : null;
  if (k < 0.4 || hue == null) return k < 0.4 ? "#000000" : rand() < 0.6 ? "#000000" : "#FFFFFF";
  if (k < 0.6) return "#FFFFFF";
  const h = (hue + (rand() - 0.5) * 16 + 360) % 360;
  return k < 0.8 ? hsvToHex(h, 0.35 + rand() * 0.25, 0.12 + rand() * 0.16) : hsvToHex(h, 0.08 + rand() * 0.12, 0.9 + rand() * 0.07);
}
