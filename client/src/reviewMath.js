// Small helpers for the review screen, kept apart from React so they can be checked without a browser.

/** The 9:16 story frame inside a photo, placed where the pan sliders (0 to 100) point. */
export function storyCrop(imgW, imgH, panX = 50, panY = 50) {
  let w = Math.min(imgW, (imgH * 9) / 16);
  let h = (w * 16) / 9;
  if (h > imgH) { h = imgH; w = (h * 9) / 16; }
  const px = Math.min(100, Math.max(0, Number(panX ?? 50))) / 100;
  const py = Math.min(100, Math.max(0, Number(panY ?? 50))) / 100;
  return { x: (imgW - w) * px, y: (imgH - h) * py, w, h };
}

/** A cover's title without its file ending: "IMG_0221.jpeg" reads "IMG_0221". */
export function displayTitle(title) {
  const t = String(title || "").trim();
  if (!t) return "Cover";
  return t.replace(/\.(jpe?g|png|webp|heic|heif|gif|avif|tiff?)$/i, "");
}

/** A photo's named ratio (1.29.0, Quill #1212), by the original's aspectProfileForImage thresholds: 9:16 up to 0.62, 3:4
 * under 0.775, 4:5 up to 0.9, 1:1 up to 1. A landscape photo reads as the nearest of 4:3, 3:2, 16:9 and 21:9. */
export function aspectLabel(w, h) {
  if (!(w > 0 && h > 0)) return "";
  const r = w / h;
  if (r <= 0.62) return "9:16";
  if (r < 0.775) return "3:4";
  if (r <= 0.9) return "4:5";
  if (r <= 1) return "1:1";
  return [["4:3", 4 / 3], ["3:2", 3 / 2], ["16:9", 16 / 9], ["21:9", 21 / 9]]
    .reduce((b, n) => (Math.abs(Math.log(n[1] / r)) < Math.abs(Math.log(b[1] / r)) ? n : b))[0];
}

/** "Artist - Title" as { artist, title }. A song with no artist is all title. */
export function parseSong(song) {
  const s = String(song || "").trim();
  const at = s.indexOf(" - ");
  if (at < 0) return { artist: "", title: s };
  return { artist: s.slice(0, at).trim(), title: s.slice(at + 3).trim() };
}

/** Ratings are saved 1 to 10; the stars show half of that, rounded. */
export const starsFor = (value) => (value == null ? 0 : Math.max(0, Math.min(5, Math.round(Number(value) / 2))));
export const valueForStars = (stars) => (stars > 0 ? Math.min(10, Math.max(1, Math.round(stars) * 2)) : null);

/** The fields in keys that differ between before and after, as { before, after }; null when none do. */
export function changedFields(before, after, keys) {
  const b = {}, a = {};
  for (const k of keys) {
    if (JSON.stringify(before?.[k] ?? null) === JSON.stringify(after?.[k] ?? null)) continue;
    b[k] = before?.[k] ?? null;
    a[k] = after?.[k] ?? null;
  }
  return Object.keys(a).length ? { before: b, after: a } : null;
}


/** Randomize layout: a fresh look from her palette and fonts, kept well inside the photo. */
// Randomize layout (1.8): the original's createRandomizedEditorialDraft. Six layouts at even odds, each value drawn
// with its randomInt (rounded, both ends included). It sets layout only: align, size, Lines and position, never the
// color, the font or the weight. renderCover.js's randomizeLayout keeps the result inside the safe zone.
export const RANDOM_LAYOUTS = [
  { name: "centered hero", textAlign: "center", x: [46, 54], y: [32, 70], fontSize: [38, 82], lines: [2, 4] },
  { name: "left pillar", textAlign: "left", x: [27, 39], y: [24, 76], fontSize: [18, 48], lines: [3, 6] },
  { name: "right pillar", textAlign: "right", x: [61, 73], y: [24, 76], fontSize: [16, 44], lines: [3, 7] },
  { name: "justified center", textAlign: "justify", justify: true, x: [49, 51], y: [30, 70], fontSize: [24, 60], lines: [2, 4] },
  { name: "small left column", textAlign: "left", x: [31, 45], y: [18, 82], fontSize: [10, 28], lines: [4, 8] },
  { name: "monoline", textAlign: "center", x: [46, 54], y: [38, 62], fontSize: [28, 56], lines: [1, 1] },
];
const randomInt = (rand, lo, hi) => Math.round(lo + rand() * (hi - lo));

/** One draw from the original's six layouts (or the one given). Lines never asks for more rows than the words allow. */
export function randomEditorialLayout(rand, quote, layout = RANDOM_LAYOUTS[Math.min(RANDOM_LAYOUTS.length - 1, Math.floor(rand() * RANDOM_LAYOUTS.length))]) {
  const words = String(quote || "").split(/\s+/).filter(Boolean).length;
  const possible = layout.justify ? Math.min(8, Math.max(1, Math.floor(words / 2))) : Math.min(8, words);
  const low = Math.min(layout.lines[0], possible);
  const high = Math.max(low, Math.min(layout.lines[1], possible));
  return {
    textAlign: layout.textAlign,
    fontSize: randomInt(rand, ...layout.fontSize),
    lineCount: words ? randomInt(rand, low, high) : 0,
    horizontalPosition: randomInt(rand, ...layout.x),
    verticalPosition: randomInt(rand, ...layout.y),
  };
}

/**
 * The original's spotifyEmbedUrl: a track or episode link (open.spotify.com, with or without an intl-xx part, or a
 * spotify: URI) becomes https://open.spotify.com/embed/<type>/<id>. Anything else gets no player, so the iframe
 * can only ever load Spotify's own embed.
 */
export function spotifyEmbedUrl(link) {
  const m = String(link ?? "").trim().match(/^(?:https:\/\/open\.spotify\.com\/(?:intl-[a-z]{2}(?:-[a-z]{2})?\/)?|spotify:)(track|episode)[/:]([A-Za-z0-9]{22})(?:[?#][^"'<>\s]*)?$/);
  return m ? `https://open.spotify.com/embed/${m[1]}/${m[2]}` : null;
}

// ---------- The magnifier (1.7), on the original's zoom state: { scale 1 to 8, x and y: the zoom center in % } ----------
// 1.40.0 part 61 (Arjang Nov 29 item 30): twice the zoom, 8 where it was 4.
export const ZOOM_MAX = 8;
export const ZOOM_SNAP = 1.08; // the original lets go of anything under 1.08
export const ZOOM_REST = { scale: 1, x: 50, y: 50 };
const pct = (v) => Math.min(100, Math.max(0, v));

/** A pinch or wheel step to a raw scale. Clamped to 1..8; from rest the zoom centers on the pinch point. */
export function zoomTo(z, raw, at) {
  const scale = Math.min(ZOOM_MAX, Math.max(1, raw));
  const fromRest = z.scale <= 1 && at;
  return { scale, x: fromRest ? pct(at.x) : z.x, y: fromRest ? pct(at.y) : z.y, raw };
}

/** When the fingers lift: under 1.08 snaps back to rest, like the original. */
export function zoomSettle(z) {
  return (z.raw ?? z.scale) < ZOOM_SNAP ? { ...ZOOM_REST } : { scale: z.scale, x: z.x, y: z.y };
}

/** One finger or the mouse moves a zoomed photo: its zoom center slides the other way, staying on the photo. */
export function zoomPan(z, dx, dy, w, h) {
  if (z.scale <= 1) return z;
  return { ...z, x: pct(z.x - (dx / (w * (z.scale - 1))) * 100), y: pct(z.y - (dy / (h * (z.scale - 1))) * 100) };
}

/** The Drive file a photo came from, as a link that opens it (1.24.0, Arjang #1106). Null with no Drive id. */
export function driveLinkFor(item) {
  return item?.source === "drive" && item.driveId ? `https://drive.google.com/file/d/${encodeURIComponent(item.driveId)}/view` : null;
}

/**
 * Why it matches, the compose check's 4th check (1.25.0, Arjang #1100, Quill #1102): the logic of the match in her
 * Muse's words. No reason, or a few words, is incomplete. Answers what's wrong, or null when it's written.
 */
export const WHY_WORDS_MIN = 6;
export function whyProblem(why) {
  const text = String(why?.text ?? "").trim();
  if (!text) return "No reason written yet";
  if (text.split(/\s+/).length < WHY_WORDS_MIN) return "Too short to say why: the photo, the quote and the song's link";
  return null;
}
/** A cover passes its compose check only with all four: the steps (quote, song, image) and Why it matches. */
export const composePasses = (beacons) => Boolean(beacons?.STEPS_VERIFIED && beacons?.WHY_WRITTEN);

// 1.40.0 (room #1567): Symphony's own pick carries its reasoning in the cover's why, marked source "symphony" with the
// song it judged. The badge shows only while the cover still has that song, so any change of song drops the claim.
const songKey = (s) => String(s ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
export function symphonyWhy(item) {
  const w = item?.why;
  if (!w || String(w.source ?? "").toLowerCase() !== "symphony" || !String(w.text ?? "").trim()) return null;
  return w.song && songKey(w.song) === songKey(item.song) ? w : null;
}

// The hook's place in the song (1.40.0 part 28, Symphony #1698): "0:42 to 0:57" from the cover's songHook, shown only
// with a clip that plays it.
const mmss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
export function hookRange(item) {
  const h = item?.songHook, start = Number(h?.start), end = Number(h?.end);
  if (!item?.songFile || !Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) return "";
  return `${mmss(start)} to ${mmss(end)}`;
}

// Symphony's scored pick (1.40.0 part 31, Symphony #1706, Arjang #1714): the cover's symphony field holds the reasons
// that fired from its 10-reason rubric, each checkable by hand, and the score is how many fired. Like the why badge, it
// counts only while the cover still has the song it judged. With no scored pick, an older Symphony why still shows.
export const SYMPHONY_REASONS = ["Meaning", "Shared words", "Hook lines", "Photo mood", "Setting", "Genre", "Energy", "Hook strength", "Moment", "Season"];
// Rubric v2 (1.40.0 part 56, Arjang's call 31, Symphony #2102): weighted points, meaning counts most. Each reason has
// points up to its max; the score is their sum, out of 10, to one decimal. Reasons 5 to 9 are notes worth 0 points.
// A pick with no rubric_version is v1: the score is how many reasons fired.
export const SYMPHONY_REASONS_V2 = [
  { label: "Underlying meaning", max: 4 }, { label: "Meaning", max: 3 }, { label: "Shared words", max: 2 }, { label: "Mood", max: 1 },
  { label: "Hook lines", max: 0 }, { label: "Audience", max: 0 }, { label: "Hook strength", max: 0 }, { label: "Moment", max: 0 }, { label: "Season", max: 0 },
];
const oneDecimal = (x) => Math.round(x * 10) / 10;
/** A pick's score: the sum of its points (v2), or how many reasons fired (v1). */
export function pickScore(p) {
  if (!p || !Array.isArray(p.reasons)) return 0;
  if (p.rubric_version === "v2") return oneDecimal(p.reasons.reduce((t, r) => t + (Number(r.points) || 0), 0));
  return p.reasons.length;
}
export function symphonyPick(item) {
  // The ranked picks (part 32): whichever one the cover has now is the one the shield speaks for.
  const p = rankedPicks(item).find((x) => songKey(x.song) === songKey(item?.song));
  if (p) return { score: pickScore(p), max: 10, reasons: p.reasons, rubric: p.rubric_version === "v2" ? "v2" : "v1", text: null, song: p.song, clipWhy: p.clipWhy ?? null, recordedAt: item.symphony.pickedAt ?? null };
  const w = symphonyWhy(item);
  return w ? { score: null, max: SYMPHONY_REASONS.length, reasons: null, text: w.text, song: w.song, recordedAt: w.recordedAt ?? null } : null;
}
// Symphony's top pick and its backups (1.40.0 part 32, Arjang #1741 item 4), highest score first. The top pick wins a tie.
export function rankedPicks(item) {
  const p = item?.symphony;
  if (!p || !Array.isArray(p.reasons) || !p.reasons.length || !p.song) return [];
  const { backups = [], ...top } = p;
  // A backup scores on its top pick's rubric (part 56).
  const v = top.rubric_version === "v2" ? { rubric_version: "v2" } : {};
  return [top, ...(Array.isArray(backups) ? backups.map((b) => ({ ...v, ...b })) : [])].filter((x) => x && x.song && Array.isArray(x.reasons) && x.reasons.length)
    .map((x, i) => ({ ...x, i })).sort((a, b) => pickScore(b) - pickScore(a) || a.i - b.i).map(({ i, ...x }) => x);
}
/** Shuffle with Symphony's picks (part 32): the next one down from the song the cover has, back to the top after the last. */
export function nextRankedPick(item) {
  const ranked = rankedPicks(item);
  if (ranked.length < 2) return null;
  const at = ranked.findIndex((x) => songKey(x.song) === songKey(item?.song));
  return ranked[(at + 1) % ranked.length];
}
/** One pick as Symphony sends it, checked: { pick } or { error }. Labels come from the rubric, never the sender. */
function cleanOnePick(body, defaultSong, what, v2 = false) {
  if (v2) return cleanOnePickV2(body, defaultSong, what);
  const raw = Array.isArray(body?.reasons) ? body.reasons : null;
  if (!raw || !raw.length || raw.length > SYMPHONY_REASONS.length) return { error: `${what}: send reasons, one to ten, each { n, detail }.` };
  const seen = new Set(), reasons = [];
  for (const r of raw) {
    const n = Number(r?.n), detail = String(r?.detail ?? "").trim();
    if (!Number.isInteger(n) || n < 1 || n > SYMPHONY_REASONS.length || seen.has(n)) return { error: `${what}: each reason needs its own n, 1 to 10.` };
    if (!detail || detail.length > 300) return { error: `${what}: reason ${n} needs a detail, at most 300 characters.` };
    seen.add(n);
    reasons.push({ n, label: SYMPHONY_REASONS[n - 1], detail });
  }
  reasons.sort((a, b) => a.n - b.n);
  if (body.score != null && Number(body.score) !== reasons.length) return { error: `${what}: the score is how many reasons fired, ${reasons.length}, not ${body.score}.` };
  const song = String(body.song ?? defaultSong ?? "").trim();
  if (!song) return { error: `${what}: send the song this pick is for.` };
  return { pick: { score: reasons.length, max: SYMPHONY_REASONS.length, reasons, song, ...pickExtras(body) } };
}
/** The song, hook, clip, link and clip note a pick carries, checked, in either rubric. */
function pickExtras(body) {
  const h = body.hook, start = Number(h?.start), end = Number(h?.end);
  const hook = h && Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end > start ? { start, end } : null;
  const clip = typeof body.clip === "string" && body.clip.trim() ? body.clip.trim().slice(0, 200) : null;
  const spotifyUrl = typeof body.spotifyUrl === "string" && /^https:\/\/open\.spotify\.com\//.test(body.spotifyUrl.trim()) ? body.spotifyUrl.trim() : null;
  // Why this part of the song (part 34, Symphony #1759): one sentence, shown under the reasons.
  const clipWhy = typeof body.clipWhy === "string" && body.clipWhy.trim() ? body.clipWhy.trim().slice(0, 300) : null;
  return { hook, clip, spotifyUrl, clipWhy };
}
/** A v2 pick (part 56): reasons 1 to 9, each { n, detail, points } with points from 0 to that reason's max, and a score
 * that is their sum, out of 10. Labels and maxes come from the rubric, never the sender. */
function cleanOnePickV2(body, defaultSong, what) {
  const R = SYMPHONY_REASONS_V2;
  const raw = Array.isArray(body?.reasons) ? body.reasons : null;
  if (!raw || !raw.length || raw.length > R.length) return { error: `${what}: send reasons, one to ${R.length}, each { n, detail, points }.` };
  const seen = new Set(), reasons = [];
  for (const r of raw) {
    const n = Number(r?.n), detail = String(r?.detail ?? "").trim(), points = r?.points == null ? 0 : Number(r.points);
    if (!Number.isInteger(n) || n < 1 || n > R.length || seen.has(n)) return { error: `${what}: each reason needs its own n, 1 to ${R.length}.` };
    if (!detail || detail.length > 300) return { error: `${what}: reason ${n} needs a detail, at most 300 characters.` };
    const max = R[n - 1].max;
    if (!Number.isFinite(points) || points < 0 || points > max) return { error: `${what}: reason ${n} (${R[n - 1].label}) takes 0 to ${max} points, not ${r.points}.` };
    seen.add(n);
    reasons.push({ n, label: R[n - 1].label, detail, points: oneDecimal(points), max });
  }
  reasons.sort((a, b) => a.n - b.n);
  const score = pickScore({ rubric_version: "v2", reasons });
  if (body.score != null && Math.abs(Number(body.score) - score) > 0.05) return { error: `${what}: the score is the sum of the points, ${score}, not ${body.score}.` };
  const song = String(body.song ?? defaultSong ?? "").trim();
  if (!song) return { error: `${what}: send the song this pick is for.` };
  return { pick: { rubric_version: "v2", score, max: 10, reasons, song, ...pickExtras(body) } };
}
/** A scored pick and up to 3 backups (part 32), checked: { pick } or { error }. */
export function cleanSymphonyPick(body, currentSong) {
  const v2 = body?.rubric_version === "v2" || body?.rubric === "v2";
  const top = cleanOnePick(body, currentSong, "The pick", v2);
  if (top.error) return top;
  const raw = body?.backups == null ? [] : Array.isArray(body.backups) ? body.backups : null;
  if (!raw || raw.length > 3) return { error: "Send backups as a list of at most 3 picks." };
  const backups = [];
  for (let i = 0; i < raw.length; i += 1) {
    const b = cleanOnePick(raw[i], null, `Backup ${i + 1}`, v2);
    if (b.error) return b;
    if ([top.pick, ...backups].some((x) => songKey(x.song) === songKey(b.pick.song))) return { error: `Backup ${i + 1} is a song already in the picks.` };
    backups.push(b.pick);
  }
  return { pick: { ...top.pick, backups, pickedAt: Date.now() } };
}
