import { randomUUID } from "node:crypto";
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { generateCaption, loadQuotes } from "./services.js";
import { DATA_DIR, currentSpace, libraryDir, spaceFile, store, uploadsDir } from "./store.js";
import { nextOpacity } from "./styleRules.js";
import { canDraft, captionPrompt, captionState, draftProblems, needsDescription } from "./captionDrafts.js";
import { cleanCtas } from "./captionCtas.js";
import { downloadedSongs, matchSongClip } from "./songs.js";
import { musicOf } from "./music.js";
import { overlayTextOf, rankPhotos } from "./photoMatch.js";
import { offlineQuote, quotePrompt } from "./quoteFill.js";
import { basisOf, offlineRationale, rationaleProblems, rationalePrompt, sameBasis } from "./rationale.js";
import { overlayOf, quoteShown } from "../client/src/quoteOverlay.js";
import { aspectLabel, cleanSymphonyPick, whyProblem } from "../client/src/reviewMath.js";
import { photoSizeKnown, photoSizeOf } from "./photoSize.js";
import { keepGridLook } from "./gridLook.js";
import { FONTS, HEX, PALETTE, fontOk, rememberCustomColor } from "./brand.js";
import { fetchPhoto } from "./safety.js";

export { FONTS, PALETTE }; // they live in brand.js since 1.20.0

// Full Cover Review feature set, ported from the Muse original.
// The original server/src/actions.ts (5,020 lines) maps onto these endpoints.
// Hatch-only parts are replaced as documented per section.

// The 11 colors and the six fonts are in brand.js since 1.20.0, with her own colors, the queue's text lock and her fonts.

export function styleDefaults() {
  return {
    textColor: "#FFFFFF", textFont: "tiktok", textAlign: "center",
    fontSize: 58, fontWeight: 500, opacity: 100, // 1.28.0 (Arjang, room #1194): new text starts in TikTok Sans Medium, the original's default
    horizontalPosition: 50, verticalPosition: 50, lineCount: 0,
    textWidth: 84, textHeight: 100, widthScale: 30, heightScale: 30, extraTexts: [],
    barColor: "#000000", textNegative: false,
  };
}

// ---------- v1.4 (Quill look): text box fields, her custom colors, image edits, why it matches ----------
export const ALIGNS = ["left", "center", "right", "justify"];
export const CONTRASTS = ["normal", "high", "bw"];
const clampNum = (v, lo, hi) => Math.min(hi, Math.max(lo, Number(v)));
const isNum = (v) => v != null && v !== "" && Number.isFinite(Number(v));
// A photo's shape ("3:4", "9:16" and the rest), or null when its size can't be read here (part 89: Pick's filter and
// Generate's pool).
const shapeOf = (url) => { const size = photoSizeOf(url); return size ? aspectLabel(size.w, size.h) : null; };
// Pick for me reads this many photos' shapes itself; past that it asks the page for them (part 95, call 91). The page's
// first batch of shapes is the same size.
const GEN_OWN_READS = 48;
// The shapes the page says it read (part 95): { id: "3:4" | null }. A label that isn't a shape is left out, so it's read here.
const toldShapes = (body) => {
  const told = new Map();
  if (body && typeof body === "object" && !Array.isArray(body)) {
    for (const [k, v] of Object.entries(body)) if (Number.isInteger(Number(k)) && (v === null || /^\d{1,2}:\d{1,2}$/.test(v))) told.set(Number(k), v);
  }
  return told;
};
// Ranges for the number fields a text box carries. Old fields keep their old (open) handling.
// v1.5: Lines has no real cap (99 is a sanity bound); widthScale and heightScale stretch the text, 30 is neutral.
// 1.40.0 part 57: layoutV 2 is a box at its exact size (editorialLayout.js); fontSize has no upper limit (Arjang Nov 29
// item 7), only a floor of 1 and a sanity bound.
// 1.40.0 part 60: textBlur and textStroke in preview px, -1 for the default (1 on an exact box, 0 on an older one).
const BOX_RANGES = { lineCount: [0, 999], textWidth: [20, 100], textHeight: [60, 200], widthScale: [10, 50], heightScale: [10, 50], layoutV: [1, 2], fontSize: [1, 5000], textBlur: [-1, 40], textStroke: [-1, 30] };
const BOX_NUMBERS = ["fontSize", "fontWeight", "opacity", "horizontalPosition", "verticalPosition", "lineCount", "textWidth", "textHeight", "widthScale", "heightScale", "layoutV", "textBlur", "textStroke"];

// `stored` is the same text as saved now (the cover itself, or the text box in the same place), for the opacity rule.
function setNumbers(target, src, stored = target) {
  for (const k of BOX_NUMBERS) {
    if (!isNum(src[k])) continue;
    if (k === "opacity") { target.opacity = nextOpacity(src.opacity, stored?.opacity); continue; }
    target[k] = BOX_RANGES[k] ? clampNum(src[k], ...BOX_RANGES[k]) : Number(src[k]);
    if (k === "lineCount" || k === "layoutV") target[k] = Math.round(target[k]);
  }
}

/** What a model is asked when it places a cover's quote (1.13.8, Quill #685): the original's rules, in plain words. */
export function placementPrompt(item) {
  const lines = Number(item.lineCount) > 0 ? `${Math.round(Number(item.lineCount))} lines` : "lines picked from its length";
  return [
    "Place the quote on this cover photo. First look at the photo: faces, heads and bodies, the main subject, busy detail,",
    "and real empty space such as sky, walls, or dark or even areas.",
    "- Put the text block in empty space first. Never cover a face or a head. Don't fight the main subject. Covering a torso or body is fine.",
    "- Align the text with the space it sits in: open space on the left means left align, on the right means right align,",
    "  and center only when the open space is centered. When there's room at a side, the side beats the center.",
    "- The whole block, not just its center, stays inside the safe area, in percent of the photo (left, top, width, height):",
    "  4:5 photos 5, 6, 90, 88. Square and 3:4 photos 6, 6, 88, 88. Landscape 5, 6, 90, 88, or 6, 8, 88, 84 when the photo is",
    "  1.7 or more times wider than tall. 9:16 photos 5, 15.625, 90, 62.5.",
    "- Even, easy lines: 1 to 8 lines, never more lines than words. Text size 8 to 110.",
    "- If the text already sits well (all inside the safe area, on no face or head, even lines, easy to read, not crammed",
    "  against an edge), answer needsChange false and change nothing.",
    'Answer with JSON only: {"needsChange": true or false, "horizontalPosition": 0 to 100, "verticalPosition": 0 to 100,',
    '"textAlign": "left", "center" or "right", "fontSize": 8 to 110, "lineCount": 1 to 8}. The positions are the center of',
    "the block, in percent of the photo's width and height.",
    `The quote: "${String(item.quote || "")}". Now its center sits ${Number(item.horizontalPosition ?? 50)}% across and`,
    `${Number(item.verticalPosition ?? 50)}% down, aligned ${item.textAlign || "center"}, size ${Number(item.fontSize ?? 58)}, ${lines}.`,
  ].join("\n");
}

/**
 * Her extra text boxes, cleaned: text up to 300 characters, only known style fields. Since 1.20.0 (Big Edit item 3) a
 * box can sit on a carousel photo: slide is that photo's place in the cover's slides, kept while the photo exists. Each
 * photo, the cover and every carousel photo, holds up to 5. A box on a photo that isn't there is dropped.
 */
export function cleanTextBoxes(list, stored = [], slideCount = 0) {
  const per = new Map();
  const fits = (b) => {
    const on = b.slide === undefined || b.slide === null ? "cover" : b.slide;
    if (on !== "cover" && !(Number.isInteger(on) && on >= 0 && on < slideCount)) return false;
    per.set(on, (per.get(on) || 0) + 1);
    return per.get(on) <= 5;
  };
  return (Array.isArray(list) ? list : []).filter((b) => b && typeof b === "object").filter(fits).map((b, i) => {
    const box = { ...styleDefaults(), quote: String(b.quote ?? "").slice(0, 300), ...(Number.isInteger(b.slide) ? { slide: b.slide } : {}) };
    delete box.extraTexts; delete box.barColor; delete box.textNegative;
    if (typeof b.textColor === "string" && HEX.test(b.textColor)) box.textColor = b.textColor.toUpperCase();
    if (fontOk(b.textFont)) box.textFont = b.textFont; // her own fonts too (1.20.0)
    // A carousel photo's box follows the cover's font until she picks one for it (1.40.0 part 72, Arjang Nov 29, 3:26 PM
    // item 1): fontSet marks her pick.
    if (b.fontSet === true && Number.isInteger(b.slide)) box.fontSet = true;
    if (ALIGNS.includes(b.textAlign)) box.textAlign = b.textAlign;
    setNumbers(box, b, (Array.isArray(stored) ? stored : [])[i]);
    return box;
  });
}

/** "Why it matches", as her Muse records it. Null when there is no text. */
export function cleanWhy(w) {
  const text = String(w?.text ?? "").trim().slice(0, 1200);
  if (!text) return null;
  const tags = (Array.isArray(w.tags) ? w.tags : []).map((t) => String(t).trim().slice(0, 40)).filter(Boolean).slice(0, 8);
  // 1.40.0 (room #1567): the song the reason was written for, so a claim like "Symphony picked this" only shows while
  // the cover still has that song.
  const song = String(w.song ?? "").trim().slice(0, 300);
  return { text, tags, audience: String(w.audience ?? "").trim().slice(0, 200), source: String(w.source ?? "").trim().slice(0, 200),
    ...(song ? { song } : {}), recordedAt: Date.now() };
}

// A box is a mosaic, or a blur since part 91 (Arjang Dec 2, 1:44 PM). A mosaic keeps no kind, so older boxes read the same.
const BOX_KINDS = ["blur"];
function cleanMosaics(list) {
  return (Array.isArray(list) ? list : []).filter((r) => r && ["x", "y", "w", "h"].every((k) => isNum(r[k])))
    .map((r) => ({ x: clampNum(r.x, 0, 100), y: clampNum(r.y, 0, 100), w: clampNum(r.w, 0, 100), h: clampNum(r.h, 0, 100),
      ...(BOX_KINDS.includes(r.kind) ? { kind: r.kind } : {}) }))
    .filter((r) => r.w > 0 && r.h > 0).slice(0, 12);
}

// Strokes she paints with a finger (part 92, Arjang Dec 2, 2:44 PM): each a mosaic or a blur, its size a percent of the
// photo's short side (1 to 40), its strength 0 to 1, its points percents of the photo, rounded to a tenth. At most 120
// strokes of 400 points each; a stroke with no points is dropped, and any kind but blur paints a mosaic.
const tenth = (v) => Math.round(clampNum(v, 0, 100) * 10) / 10;
function cleanStrokes(list) {
  return (Array.isArray(list) ? list : []).filter((r) => r && Array.isArray(r.points)).map((r) => ({
    kind: r.kind === "blur" ? "blur" : "mosaic",
    size: Math.round(clampNum(isNum(r.size) ? r.size : 8, 1, 40) * 10) / 10,
    strength: Math.round(clampNum(isNum(r.strength) ? r.strength : 0.6, 0, 1) * 100) / 100,
    points: r.points.filter((p) => Array.isArray(p) && isNum(p[0]) && isNum(p[1])).slice(0, 400).map((p) => [tenth(p[0]), tenth(p[1])]),
  })).filter((r) => r.points.length).slice(0, 120);
}

// ---------- Drive import progress + in-flight guard ----------
// In-memory only: this is progress state, never creator data, and it must
// not persist a creator's photos or Drive ids to disk.
// A fresh batch sets importStartedAt and state "loading", then "ready" once
// its items are created. The guard only blocks an exact repeat of the same
// batch: same Drive ids, within 30 seconds, returns { inFlight: true,
// started: false } and creates nothing, so repeat taps can never pile
// duplicate jobs on top of each other. A different batch, like the next chunk
// of a large import, always goes through, even inside the window.
// Dedupe by driveId also applies after the window: a driveId already in
// the queue is never enqueued a second time.
export const IMPORT_WINDOW_MS = 30_000;
// Each account's own import (1.15.0).
const imports = new Map();
const importNow = () => {
  if (!imports.has(currentSpace())) imports.set(currentSpace(), { state: "idle", startedAt: null, lastBatchAt: 0, lastBatchSize: 0, totalEnqueued: 0, lastBatchDriveIds: [] });
  return imports.get(currentSpace());
};
function sameBatchDriveIds(entries) {
  const importState = importNow();
  const ids = entries.map((e) => e.driveId).filter(Boolean).sort();
  if (!ids.length || ids.length !== importState.lastBatchDriveIds.length) return false;
  return ids.every((id, i) => id === importState.lastBatchDriveIds[i]);
}
export function getImportStatus() {
  const importState = importNow();
  return {
    importState: importState.state,
    importStartedAt: importState.startedAt,
    lastBatchSize: importState.lastBatchSize,
    totalEnqueued: importState.totalEnqueued,
    // Queue length is the pending-style count: photos enqueued, not yet decided.
    importPending: store.db.items.filter((i) => i.status === "queue").length,
  };
}

function mustItem(req, res) {
  const item = store.getItem(req.params.id);
  if (!item) res.status(404).json({ error: "item not found" });
  return item;
}

// A carousel holds this many photos, its cover included (1.37.0, Arjang Nov 26: "The maximum in a carousel can be 10").
export const CAROUSEL_MAX = 20; // 1.40.0 part 66 (Arjang Nov 29, 12:38 PM item 12): was 10
const CAROUSEL_FULL = `A carousel holds ${CAROUSEL_MAX} photos, and this one is full. Remove one to add another.`;
const PHOTO_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "image/heif": "heif", "image/gif": "gif" };

// A cover's photo as a carousel slide (1.37.0). A photo this app keeps is shared as it is: its files are never rewritten
// or deleted. One from Drive or another site, or kept inline, is copied in, so the slide stays when that cover changes.
async function photoAsSlide(src) {
  const url = String(src.imageUrl || "");
  if (url.startsWith("/uploads/") || url.startsWith("/api/library/")) return url;
  let type = "", buf;
  const data = url.match(/^data:(image\/[\w.+-]+);base64,(.+)$/);
  if (data) { type = data[1]; buf = Buffer.from(data[2], "base64"); }
  else if (/^https?:\/\//i.test(url)) {
    let r;
    try { r = await fetchPhoto(url); } catch { throw new Error(`cover ${src.id}'s photo didn't load`); }
    type = (r?.headers.get("content-type") || "").split(";")[0].trim();
    if (!r?.ok || !type.startsWith("image/")) throw new Error(`cover ${src.id}'s photo didn't load`);
    buf = Buffer.from(await r.arrayBuffer());
  } else throw new Error(`cover ${src.id} has no photo`);
  if (!buf.length || buf.length > 40 * 1024 * 1024) throw new Error(`cover ${src.id}'s photo is empty or too big`);
  const name = `${Date.now()}-${randomUUID().slice(0, 8)}-cover-${src.id}.${PHOTO_TYPES[type] || "jpg"}`;
  writeFileSync(join(uploadsDir(), name), buf);
  return `/uploads/${name}`;
}

function loadSongPool() {
  const p = join(DATA_DIR, "song-pool.json");
  if (!existsSync(p)) return [];
  try { return JSON.parse(readFileSync(p, "utf8")); } catch { return []; }
}

// Compose verification gate, same three beacons as the original:
// QUOTE_IN_STOCK, SONG_IN_POOL, STEPS_VERIFIED.
// One deliberate change from the original (1.5.2, Quill's ruling): a cover with its quote off draws no quote, so
// QUOTE_IN_STOCK reads null (not applicable) and the steps rest on the image and the song. In the original the
// quote field only ever held stock quotes; here a quote-off cover can hold caption-like text that was never a quote.
// 1.13.9 (Quill #706, #707 and #719): each check is stamped with the rule it was made under. A saved check with no stamp
// was made before 1.13.9, when every post started with its quote off; the one-time recheck brings it up to date.
export const BEACONS_VERSION = 2; // 2 (1.25.0): Why it matches is the 4th check
// The quote lock (1.13.9, Quill #725): until she connects quotes or keeps one from the quiz, the page draws no quote on any
// cover, so the server reads none as shown either. Unlocked, global hide, then each post's own choice (quoteOverlay.js).
function quotesUnlocked() {
  return Boolean(store.settings.quotesUnlocked) || creatorQuotes().length > 0;
}
function quoteDrawn(item) {
  return quotesUnlocked() && quoteShown(item, store.settings.quoteOverlay);
}
/** A quote as the stock check reads it, the original's normalizeForStockCheck (composeVerification.ts, Quill #826): lower
 * case, curly quotes made straight, anything but a-z, 0-9 and spaces made a space, runs of spaces made one, then trimmed. */
export function normalizeForStockCheck(text) {
  return String(text ?? "").toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"')
    .replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
}
/** QUOTE_IN_STOCK's test: the quote is on her quote list, read the original's way (1.17.1). The remix menu checks its pick
 * with it (1.17.0). */
export function quoteInStock(quote) {
  const q = normalizeForStockCheck(quote);
  return Boolean(q) && loadQuotes().some((x) => normalizeForStockCheck(x?.text) === q);
}
/** SONG_IN_POOL's test: the song pool, her Spotify library or the songs folder has the song, or it came from trending. */
export function songInPool(item) {
  const pool = loadSongPool().map((s) => `${s.artist} - ${s.title}`.toLowerCase());
  const spotify = (store.settings.spotifyLibrary || []).map((s) => `${s.artist} - ${s.title}`.toLowerCase());
  const downloaded = downloadedSongs().map((s) => `${s.artist} - ${s.title}`.toLowerCase()); // 1.11: the songs folder's list
  return Boolean(item.song) && (pool.includes(item.song.trim().toLowerCase()) || spotify.includes(item.song.trim().toLowerCase())
    || downloaded.includes(item.song.trim().replace(/\s+/g, " ").toLowerCase()) || item.songSource === "trending");
}
export function verifyItem(item) {
  const quoteOk = quoteDrawn(item) ? quoteInStock(item.quote) : null;
  const songOk = songInPool(item);
  const beacons = { QUOTE_IN_STOCK: quoteOk, SONG_IN_POOL: songOk, STEPS_VERIFIED: quoteOk !== false && songOk && Boolean(item.imageUrl),
    WHY_WRITTEN: !whyProblem(item.why) }; // 1.25.0: the logic of the match, in words
  item.beacons = beacons;
  item.composeAttestedAt = beacons.STEPS_VERIFIED ? Date.now() : null;
  item.beaconsVersion = BEACONS_VERSION;
  writeRationale(item, beacons);
  return beacons;
}
/** She saved the cover's song (1.15.0's Save). */
function savedSong(item) {
  if (!item.songFile) return false;
  const { saved } = musicOf();
  return downloadedSongs().some((s) => s.hookFile === item.songFile && saved.includes(s.id));
}
/** The compose check's lines (1.21.0, Big Edit item 12): a model's lines stay while they're about what the cover shows,
 * otherwise the check writes this server's own. */
function writeRationale(item, beacons) {
  const quoteOn = quoteDrawn(item);
  const basedOn = basisOf(item, quoteOn);
  const checked = { quoteInStock: beacons.QUOTE_IN_STOCK !== false, songInPool: Boolean(beacons.SONG_IN_POOL) };
  const passing = checked.quoteInStock && (checked.songInPool || !basedOn.song.trim()); // no model argues for a part that fails
  if (passing && item.rationale?.source === "model" && sameBasis(item.rationale.basedOn, basedOn)) return;
  item.rationale = { ...offlineRationale(item, { quoteOn, saved: savedSong(item), ...checked }), source: "offline", basedOn, at: Date.now() };
}

// A saved check, checked again under the rule in force, the 1.13.3 switch's way (Quill #707): beacons only, never
// showQuote or any other choice of hers, and a cover that stays verified keeps when it was. Answers the beacons that changed.
export function recheckSaved(item) {
  const was = item.beacons || {}, when = item.composeAttestedAt;
  const now = verifyItem(item);
  if (was.STEPS_VERIFIED && now.STEPS_VERIFIED && when) item.composeAttestedAt = when;
  return Object.keys(now).filter((k) => was[k] !== now[k]);
}
// Every checked cover, checked again after what shows changed on all of them. Answers the covers whose check changed.
function recheckChecked() {
  const items = [];
  for (const i of store.db.items) if (i.beacons && recheckSaved(i).length) items.push(i);
  if (items.length) store.saveDb();
  return items;
}

// ---------- Quotes: toggle, connect, and the quote quiz ----------
// Quote over image is locked at first: no cover draws a quote. It unlocks only
// when the creator connects their own quotes, or takes the quote quiz and steals
// generalized quotes from the uBee pack for themselves. Then each post shows its
// quote unless she turned it off there (1.13.9). The quiz pool is
// data/quiz-quotes.json: the default pack with every Arjang-specific quote
// filtered out (name, rugs, modeling, agency story, return arc). Generalized
// only, so what a creator steals reads as theirs, never as Arjang's story.
const creatorQuotesPath = () => spaceFile("quotes.json"); // each account's own quotes (1.15.0)
function creatorQuotes() {
  if (!existsSync(creatorQuotesPath())) return [];
  try { const raw = JSON.parse(readFileSync(creatorQuotesPath(), "utf8")); return raw.map((q) => (typeof q === "string" ? q : q.text)).filter(Boolean); } catch { return []; }
}
function saveCreatorQuotes(texts) {
  writeFileSync(creatorQuotesPath(), JSON.stringify(texts.map((text) => ({ text, source: store.settings.quotesSource })), null, 1));
}
function quizPool() {
  try { return JSON.parse(readFileSync(join(DATA_DIR, "quiz-quotes.json"), "utf8")); } catch { return []; }
}
export function quotesStatus() {
  const kept = creatorQuotes();
  return {
    unlocked: quotesUnlocked(),
    source: store.settings.quotesSource,
    creatorQuoteCount: kept.length,
    quizPoolSize: quizPool().length,
    quizRemaining: quizPool().filter((q) => !store.settings.quizDecisions[q.text]).length,
    quoteOverlay: overlayOf(store.settings.quoteOverlay), // 1.13.3: the one switch for every cover, or null when it isn't set
  };
}

// A new revision is its own cover: a deep copy (so slides and image edits never change both), with no
// Pollen booking and no compose check carried over from the cover it came from. v1.4. The remix menu (1.17.0) builds on it.
export function revisionOf(src) {
  // A cover's place in the queue isn't part of it (1.20.1): a revision gets its own.
  const { id, status, decidedAt, pollen, pollenReel, pollenStory, pollenRender, pollenStoryRender, pollenSlides, beacons, composeAttestedAt, beaconsVersion, reviewOrderAt, deckPlace, rationale, skipUntil, skipJitter, ...rest } = structuredClone(src);
  return rest; // a copy starts unchecked: no check, and none of the check's lines (1.21.0)
}

export function registerFull(app, upload) {
  app.get("/api/quotes/status", (_req, res) => res.json(quotesStatus()));

  // Connect your own quotes: unlocks the overlay toggle. By default they join her list; with replace: true
  // (v1.5.1) her list becomes exactly the quotes sent. Quiz verdicts stay. An empty list is refused either way.
  app.post("/api/quotes/connect", (req, res) => {
    const texts = (Array.isArray(req.body.quotes) ? req.body.quotes : []).map(String).map((s) => s.trim()).filter(Boolean);
    if (!texts.length) return res.status(400).json({ error: "quotes array is empty" });
    const replace = [true, "true"].includes(req.body.replace);
    const wasLocked = !quotesUnlocked();
    store.settings.quotesSource = "connected";
    saveCreatorQuotes([...new Set(replace ? texts : [...creatorQuotes(), ...texts])]);
    store.settings.quotesUnlocked = true;
    store.saveSettings();
    if (wasLocked) recheckChecked(); // quotes show now: every checked cover is checked again, beacons only (1.13.9)
    res.json({ ok: true, ...quotesStatus() });
  });

  // The quote quiz: rate generalized quotes, steal the ones that sound like you.
  app.get("/api/quiz/quotes", (_req, res) => {
    const decided = store.settings.quizDecisions || {};
    res.json({ quotes: quizPool().filter((q) => !decided[q.text]), total: quizPool().length });
  });
  app.post("/api/quiz/decide", (req, res) => {
    const text = String(req.body.text || "");
    const keep = Boolean(req.body.keep);
    if (!quizPool().some((q) => q.text === text)) return res.status(400).json({ error: "quote is not in the generalized quiz pool" });
    const wasLocked = !quotesUnlocked();
    store.settings.quizDecisions[text] = keep ? "kept" : "skipped";
    if (keep) {
      store.settings.quotesSource = store.settings.quotesSource === "connected" ? "connected" : "quiz";
      saveCreatorQuotes([...new Set([...creatorQuotes(), text])]);
      store.settings.quotesUnlocked = true;
    }
    store.saveSettings();
    if (wasLocked && keep) recheckChecked(); // her first kept quote unlocks them: every checked cover is checked again (1.13.9)
    res.json({ ok: true, ...quotesStatus() });
  });

  // The toggle itself. Turning it ON while locked is refused, with the reason.
  // 1.13 (Arjang via Rose #559 and #567, Quill #562 and #569): her last choice on the Quote on the cover switch carries
  // over to covers she hasn't set. from "switch" is her own switch (undo and redo too) and becomes the default. Any
  // explicit toggle marks the cover as set, so it keeps its choice. from "default" applies the default to a cover that
  // isn't set yet: it only ever turns a quote on, since a new cover starts with it off.
  // A post's own quote, from the T icon (1.13.9, Quill #695): showQuote with the mark that she chose it. Undo can take
  // the mark back off with set: false, so the post shows its quote by default again. 1.13.0's carry-over (from
  // "default" or "switch") is gone; an old page's carry-over call changes nothing.
  app.post("/api/items/:id/quote-toggle", (req, res) => {
    const item = mustItem(req, res); if (!item) return;
    if (req.body.from === "default") return res.json({ item, applied: false });
    const want = Boolean(req.body.showQuote);
    if (want && !quotesStatus().unlocked) {
      return res.status(403).json({ error: "Quote overlay is locked. Connect your quotes, or take the quote quiz and steal quotes that sound like you first." });
    }
    item.showQuote = want;
    item.showQuoteSet = req.body.set !== false;
    if (item.beacons) verifyItem(item); // a checked cover stays truthful: the quote check depends on what shows (1.5.2)
    store.saveDb();
    res.json({ item });
  });

  // 1.13.3's one setting for every cover, which 1.13.9 reads as global hide (Quill #696): false hides every quote, and
  // null (unset) hands each post its own choice again. True is still taken but no longer forces quotes on. It never
  // rewrites a cover's own choice. A cover that was checked is checked again so its quote check stays truthful, and only
  // a cover whose check comes out different is saved and sent back (a cover still verified keeps when it was).
  app.post("/api/settings/quote-overlay", (req, res) => {
    const on = req.body?.on;
    if (!(on === true || on === false || on === null)) return res.status(400).json({ error: "on must be true, false or null." });
    if (on === true && !quotesStatus().unlocked) {
      return res.status(403).json({ error: "Quote overlay is locked. Connect your quotes, or take the quote quiz and steal quotes that sound like you first." });
    }
    if (on === null) delete store.settings.quoteOverlay; else store.settings.quoteOverlay = on;
    store.saveSettings();
    const items = recheckChecked();
    res.json({ ...quotesStatus(), items });
  });

  // 1.13.9's one-time recheck (Quill #706, #707 and #719). Every cover with a saved check made before 1.13.9 (no stamp)
  // is checked once more, whatever its status. The page runs it: idle, one cover at a time, the one on screen last.
  // The tally counts the covers rechecked, the covers whose check changed and the beacon values that changed.
  const wantsRecheck = (i) => Boolean(i.beacons) && !(Number(i.beaconsVersion || 0) >= BEACONS_VERSION);
  // The tally is the copy's (1.15.0): only covers saved before 1.13.9, which are the owner's, ever want a recheck.
  const recheckTally = () => ({ rechecked: 0, coversChanged: 0, valuesChanged: 0, ...(store.shared.beaconRecheck || {}) });
  app.get("/api/beacons/wanted", (_req, res) => {
    res.json({ ids: store.db.items.filter(wantsRecheck).sort((a, b) => a.id - b.id).map((i) => i.id), recheck: recheckTally() });
  });
  app.post("/api/items/:id/recheck", (req, res) => {
    const item = mustItem(req, res); if (!item) return;
    if (!wantsRecheck(item)) return res.json({ rechecked: false, reason: "done", item });
    const changed = recheckSaved(item);
    const t = recheckTally();
    store.shared.beaconRecheck = { rechecked: t.rechecked + 1, coversChanged: t.coversChanged + (changed.length ? 1 : 0), valuesChanged: t.valuesChanged + changed.length };
    store.saveDb();
    store.saveShared();
    res.json({ rechecked: true, changed, item });
  });

  // ---------- Workspace: own Drive by default, uBee shared Drive for clients ----------
  app.post("/api/workspace/configure", (req, res) => {
    const mode = req.body.mode === "ubee_shared" ? "ubee_shared" : "own_drive";
    store.settings.workspace = { mode, clientName: req.body.clientName ? String(req.body.clientName) : null };
    store.saveSettings();
    res.json({ ok: true, workspace: store.settings.workspace });
  });
  app.get("/api/workspace", (_req, res) => res.json({ workspace: store.settings.workspace }));

  // The palette, her colors, the text lock and her fonts are answered by brand.js since 1.20.0.

  // Style editor: updatecoverstyle + updatebarcolor in the original.
  // Each cover's own color (1.26.0, Arjang #1092, Quill #1140): the page's pick from the photo, for a queued cover whose
  // color she never picked herself. Its text on its own photo takes it; text on a carousel photo keeps its own.
  app.post("/api/items/:id/auto-color", (req, res) => {
    const item = mustItem(req, res); if (!item) return;
    const hex = String(req.body?.textColor || "").toUpperCase();
    if (!HEX.test(hex)) return res.status(400).json({ error: "Send the color as #RRGGBB." });
    if (item.textColorSet || item.status !== "queue") return res.json({ ok: true, skipped: true, item });
    item.textColor = hex;
    item.extraTexts = (Array.isArray(item.extraTexts) ? item.extraTexts : []).map((x) => (Number.isInteger(x.slide) ? x : { ...x, textColor: hex }));
    item.colorAuto = true;
    store.saveDb();
    res.json({ ok: true, item });
  });

  app.post("/api/items/:id/style", (req, res) => {
    const item = mustItem(req, res); if (!item) return;
    const b = req.body || {};
    // The 11 palette colors come first; since v1.4 any #RRGGBB works and joins her custom colors.
    if (typeof b.textColor === "string" && HEX.test(b.textColor)) {
      item.textColor = b.textColor.toUpperCase();
      item.textColorSet = true; // her own pick on this cover: the color pass never changes it (1.26.0)
      rememberCustomColor(item.textColor);
    }
    const boxColors = JSON.stringify((item.extraTexts || []).map((x) => x.textColor));
    if (b.textFont && fontOk(b.textFont)) item.textFont = b.textFont;
    if (ALIGNS.includes(b.textAlign)) item.textAlign = b.textAlign;
    if (b.fontWeight != null) item.fontWeightSet = true; // her own weight on this cover: a default change never moves it (1.28.0)
    const boxWeights = JSON.stringify((item.extraTexts || []).map((x) => x.fontWeight));
    setNumbers(item, b);
    if (b.extraTexts !== undefined) item.extraTexts = cleanTextBoxes(b.extraTexts, item.extraTexts, (item.slides || []).length);
    if (JSON.stringify((item.extraTexts || []).map((x) => x.textColor)) !== boxColors) item.textColorSet = true;
    // A box's weight she changed marks the cover too. A new box arrives at the default, which isn't a pick.
    const wasWeights = JSON.parse(boxWeights);
    if ((item.extraTexts || []).some((x, i) => i < wasWeights.length && x.fontWeight !== wasWeights[i])) item.fontWeightSet = true;
    // The carousel's bar color (1.40.0 part 39): any #RRGGBB, black by default. Her last pick is what a new cover starts with.
    if (typeof b.barColor === "string" && HEX.test(b.barColor)) {
      item.barColor = b.barColor.toUpperCase();
      store.settings.lastBarColor = item.barColor;
      store.saveSettings();
    }
    if (b.textNegative != null) item.textNegative = Boolean(b.textNegative);
    store.saveDb();
    res.json({ item });
  });

  // The reel's own text (1.40.0 part 60, Arjang Nov 29 item 27). Once a reel has more than one photo, its text is its own:
  // a copy of the post's text at that moment, in item.reel, that changes only from the Reel tab. The post never changes
  // with it, and it never changes with the post. { unlinked, quote, showQuote, extraTexts, and the style fields }.
  const REEL_KEYS = ["textColor", "textFont", "textAlign", "fontSize", "fontWeight", "opacity", "horizontalPosition", "verticalPosition", "lineCount",
    "textWidth", "textHeight", "widthScale", "heightScale", "layoutV", "textBlur", "textStroke"];
  const reelOf = (item) => {
    if (item.reel?.unlinked) return item.reel;
    item.reel = { unlinked: true, unlinkedAt: Date.now(), quote: String(item.quote || ""), showQuote: item.showQuoteSet ? Boolean(item.showQuote) : true,
      extraTexts: structuredClone(item.extraTexts || []), ...Object.fromEntries(REEL_KEYS.filter((k) => item[k] !== undefined).map((k) => [k, item[k]])) };
    return item.reel;
  };
  app.post("/api/items/:id/reel-unlink", (req, res) => {
    const item = mustItem(req, res); if (!item) return;
    const was = Boolean(item.reel?.unlinked);
    reelOf(item);
    if (!was) store.saveDb();
    res.json({ item, unlinked: !was });
  });
  app.post("/api/items/:id/reel-style", (req, res) => {
    const item = mustItem(req, res); if (!item) return;
    const b = req.body || {}, r = reelOf(item);
    if (typeof b.textColor === "string" && HEX.test(b.textColor)) { r.textColor = b.textColor.toUpperCase(); rememberCustomColor(r.textColor); }
    if (b.textFont && fontOk(b.textFont)) r.textFont = b.textFont;
    if (ALIGNS.includes(b.textAlign)) r.textAlign = b.textAlign;
    setNumbers(r, b);
    if (b.extraTexts !== undefined) r.extraTexts = cleanTextBoxes(b.extraTexts, r.extraTexts, (item.slides || []).length);
    if (typeof b.quote === "string") r.quote = b.quote.slice(0, 500);
    if (typeof b.showQuote === "boolean") r.showQuote = b.showQuote;
    store.saveDb();
    res.json({ item });
  });

  // Per-part ratings: ratecover in the original (quality / song / quote separately).
  app.post("/api/items/:id/rate", (req, res) => {
    const item = mustItem(req, res); if (!item) return;
    const RATINGS = ["qualityRating", "songRating", "quoteRating"];
    if (RATINGS.some((k) => req.body[k] != null && !Number.isFinite(Number(req.body[k])))) return res.status(400).json({ error: "A rating is a number from 1 to 10." });
    for (const k of RATINGS) {
      if (req.body[k] === null) item[k] = null; // v1.4: undo can take back a first rating
      else if (req.body[k] != null) item[k] = Math.max(1, Math.min(10, Number(req.body[k])));
    }
    item.ratingUpdatedAt = Date.now();
    store.saveDb();
    res.json({ item });
  });

  // Swap photo: keep quote, song and styling, change only the image.
  // Original: swapcoverphoto + usesearchedphoto.
  app.post("/api/items/:id/swap-photo", (req, res) => {
    const item = mustItem(req, res); if (!item) return;
    if (!req.body.imageUrl) return res.status(400).json({ error: "imageUrl is required" });
    item.originalImageUrl = item.originalImageUrl || item.imageUrl;
    item.imageUrl = String(req.body.imageUrl);
    if (req.body.title) item.title = String(req.body.title);
    store.saveDb();
    res.json({ item });
  });
  app.post("/api/items/:id/restore-original", (req, res) => {
    const item = mustItem(req, res); if (!item) return;
    if (item.originalImageUrl) item.imageUrl = item.originalImageUrl;
    store.saveDb();
    res.json({ item });
  });

  // Removed media goes back to the queue (1.40.0 part 63, Arjang Nov 29 item 29): a photo that leaves a cover (a carousel
  // photo removed, the cover photo removed or replaced) comes back as a cover of its own at the end of the queue, until she
  // rejects it. A photo that came from a cover still in the queue or approved already has a home there, and an edited copy
  // or a solid color slide never comes back. If the photo goes back into the cover (Undo), the copy she hasn't decided on
  // leaves the queue again. Each cover keeps the photos it has had (photoLog). This runs a moment after the last change,
  // so a swap made of two steps (Reorder's cover trade) never sends anything.
  const RETURN_MS = Number(process.env.COVER_REVIEW_RETURN_MS || 1500);
  const returnTimers = new Map();
  const SOLID = /^color-[0-9a-f]{6}\.png$/i;
  const photosIn = (item) => [
    { mediaUrl: item.imageUrl, title: item.title, fromItemId: item.photoFromItemId ?? null, photoEdit: item.photoEdit || null },
    ...(item.slides || []).filter((x) => !x.deletedAt && x.mediaType !== "video")
      .map((x) => ({ mediaUrl: x.mediaUrl, title: x.title, fromItemId: x.fromItemId ?? null, photoEdit: x.photoEdit || null })),
  ].filter((p) => p.mediaUrl && !String(p.mediaUrl).startsWith("data:"));
  function logPhotos(item) {
    item.photoLog = item.photoLog || [];
    const add = (mediaUrl, title, fromItemId, edited) => {
      const known = item.photoLog.find((l) => l.mediaUrl === mediaUrl);
      if (known) { if (edited) known.edited = true; return; }
      item.photoLog.push({ mediaUrl, title: String(title || "photo"), fromItemId, edited, solid: SOLID.test(String(title || "")) });
    };
    for (const p of photosIn(item)) {
      if (p.photoEdit?.source) add(p.photoEdit.source, p.title, p.fromItemId, false); // an edited photo's original is the photo that counts
      add(p.mediaUrl, p.title, p.fromItemId, Boolean(p.photoEdit));
    }
  }
  function settleReturns(item) {
    logPhotos(item);
    const present = new Set();
    for (const p of photosIn(item)) { present.add(p.mediaUrl); if (p.photoEdit?.source) present.add(p.photoEdit.source); }
    let changed = false;
    for (const l of item.photoLog) {
      if (present.has(l.mediaUrl) || l.edited || l.solid || l.trashed) continue; // a trashed photo is rejected, not returned (part 87)
      const home = l.fromItemId != null && ["queue", "approved"].includes(store.getItem(l.fromItemId)?.status);
      if (home || store.db.items.some((i) => i.returnedFrom === item.id && i.imageUrl === l.mediaUrl)) continue;
      store.addItem({ imageUrl: l.mediaUrl, title: l.title, returnedFrom: item.id });
      changed = true;
    }
    const before = store.db.items.length;
    store.db.items = store.db.items.filter((i) => !(i.returnedFrom === item.id && present.has(i.imageUrl) && i.status === "queue" && !i.decidedAt));
    if (changed || store.db.items.length !== before) store.saveDb();
  }
  function photosMoved(item) {
    logPhotos(item);
    if (!(RETURN_MS > 0)) return; // 0 turns it off (the smoke run's main copy)
    const key = `${currentSpace()}:${item.id}`;
    clearTimeout(returnTimers.get(key));
    returnTimers.set(key, setTimeout(() => {
      returnTimers.delete(key);
      const fresh = store.getItem(item.id);
      if (fresh) settleReturns(fresh);
    }, RETURN_MS));
  }

  // Replace Photo (1.36.0, Arjang Nov 26), in the remix menu: a photo she uploads goes behind the same text. With no slide
  // it's the cover's photo; with a slide (its place in the stored list) it's that carousel photo. Nothing else changes.
  // Undo and redo send a photo the cover has had back as { mediaUrl, mediaType, title }, with no file.
  app.post("/api/items/:id/photo", upload.single("photo"), async (req, res) => {
    const drop = () => { if (req.file?.path) rmSync(req.file.path, { force: true }); };
    const item = mustItem(req, res); if (!item) return drop();
    logPhotos(item); // what the cover has before the change (part 63)
    const raw = req.body?.slide;
    const at = raw == null || raw === "" ? null : Number(raw);
    const slide = at === null ? null : (item.slides || [])[at];
    if (at !== null && !slide) { drop(); return res.status(404).json({ error: "slide not found" }); }
    let photo;
    if (req.file) {
      if (!String(req.file.mimetype).startsWith("image/")) { drop(); return res.status(400).json({ error: "Replace Photo takes a photo. Pick a photo, not a video." }); }
      photo = { mediaUrl: `/uploads/${req.file.filename}`, mediaType: "image", title: req.file.originalname };
    } else if (req.body?.fromItemId != null && !req.body?.mediaUrl) {
      // Replace with a photo from the queue or approved (part 63): its photo comes in as a copy, and that cover stays.
      const from = store.getItem(req.body.fromItemId);
      if (!from || from.id === item.id || !["queue", "approved"].includes(from.status) || !from.imageUrl) return res.status(400).json({ error: "Pick a cover from the queue or approved, other than this one." });
      try { photo = { mediaUrl: await photoAsSlide(from), mediaType: "image", title: String(from.title || "photo") }; }
      catch (e) { return res.status(502).json({ error: `The photo didn't come through: ${e.message}. Try again.` }); }
    } else {
      const mediaUrl = String(req.body?.mediaUrl || "");
      if (!/^(\/uploads\/|\/api\/library\/|https?:\/\/|data:image\/)/i.test(mediaUrl)) return res.status(400).json({ error: "Send a photo file, or a photo this cover has had." });
      photo = { mediaUrl, mediaType: slide && req.body?.mediaType === "video" ? "video" : "image", title: String(req.body?.title ?? "") };
    }
    const fromId = req.body?.fromItemId != null && Number.isInteger(Number(req.body.fromItemId)) ? Number(req.body.fromItemId) : null;
    if (fromId != null) photo.fromItemId = fromId;
    // The photo editor (1.40.0 part 62) sends what it did with the photo, and the original it started from. Any other
    // new photo has no edit. Undo sends back what the photo had.
    const photoEdit = cleanPhotoEdit(req.body?.photoEdit);
    if (photoEdit) photo.photoEdit = photoEdit;
    if (slide) {
      Object.assign(slide, { mediaUrl: photo.mediaUrl, mediaType: photo.mediaType, ...(photo.title ? { title: photo.title } : {}) });
      if (photoEdit) slide.photoEdit = photoEdit; else delete slide.photoEdit;
      if (fromId != null) slide.fromItemId = fromId; else delete slide.fromItemId;
    } else {
      item.originalImageUrl = item.originalImageUrl || item.imageUrl;
      item.imageUrl = photo.mediaUrl;
      if (photoEdit) item.photoEdit = photoEdit; else delete item.photoEdit;
      if (fromId != null) item.photoFromItemId = fromId; else delete item.photoFromItemId;
    }
    photosMoved(item);
    store.saveDb();
    res.json({ item, photo: slide ? { slide: at, ...photo } : { mediaUrl: photo.mediaUrl, ...(photoEdit ? { photoEdit } : {}), ...(fromId != null ? { fromItemId: fromId } : {}) } });
  });

  // What the photo editor did (1.40.0 part 62): the original it started from, and the numbers to draw it again from
  // there. Sent as JSON, or as a JSON string inside an upload.
  const EDIT_SOURCE = /^(\/uploads\/|\/api\/library\/|https?:\/\/)/i;
  function cleanPhotoEdit(raw) {
    let e = raw;
    if (typeof e === "string") { try { e = JSON.parse(e); } catch { return null; } }
    if (!e || typeof e !== "object" || !EDIT_SOURCE.test(String(e.source || ""))) return null;
    const n = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
    const c = e.crop || {};
    const w = Math.min(1, Math.max(0.06, n(c.w, 1))), h = Math.min(1, Math.max(0.06, n(c.h, 1)));
    return {
      source: String(e.source).slice(0, 2000),
      crop: { x: Math.min(1 - w, Math.max(0, n(c.x, 0))), y: Math.min(1 - h, Math.max(0, n(c.y, 0))), w, h },
      rotate: [0, 90, 180, 270].includes(Number(e.rotate)) ? Number(e.rotate) : 0,
      mirror: Boolean(e.mirror),
      ratio: ["original", "free", "4:5", "1:1", "9:16", "3:4", "16:9"].includes(e.ratio) ? e.ratio : "original",
      filter: ["none", "vivid", "warm", "cool", "fade", "film", "mono", "noir"].includes(e.filter) ? e.filter : "none",
      // Collage layers (part 65): photos on top of hers, each from this app's own uploads.
      collage: (Array.isArray(e.collage) ? e.collage : []).slice(0, 8).map((l) => {
        if (!l || !/^(\/uploads\/|\/api\/)/.test(String(l.src || ""))) return null;
        const lc = l.crop || {};
        const cw = Math.min(1, Math.max(0.06, n(lc.w, 1))), chh = Math.min(1, Math.max(0.06, n(lc.h, 1)));
        const lw = Math.min(2, Math.max(0.05, n(l.w, 0.4)));
        return { src: String(l.src).slice(0, 500), x: Math.min(1, Math.max(-lw, n(l.x, 0.3))), y: Math.min(1, Math.max(-2, n(l.y, 0.3))), w: lw,
          crop: { x: Math.min(1 - cw, Math.max(0, n(lc.x, 0))), y: Math.min(1 - chh, Math.max(0, n(lc.y, 0))), w: cw, h: chh },
          aspect: Math.min(20, Math.max(0.05, n(l.aspect, 1))) };
      }).filter(Boolean),
      editedAt: Date.now(),
    };
  }
  // A photo for a collage layer (part 65): her own upload, or a copy of a queue or approved cover's photo. It lives in
  // this app's uploads, so the editor's canvas can read it and a later edit still finds it.
  app.post("/api/collage-photo", upload.single("photo"), async (req, res) => {
    const drop = () => { if (req.file?.path) rmSync(req.file.path, { force: true }); };
    if (req.file) {
      if (!String(req.file.mimetype).startsWith("image/")) { drop(); return res.status(400).json({ error: "A collage takes photos. Pick a photo, not a video." }); }
      return res.json({ url: `/uploads/${req.file.filename}` });
    }
    const from = store.getItem(req.body?.fromItemId);
    if (!from || !["queue", "approved"].includes(from.status) || !from.imageUrl) return res.status(400).json({ error: "Pick a cover from the queue or approved." });
    try { res.json({ url: await photoAsSlide(from) }); }
    catch (e) { res.status(502).json({ error: `The photo didn't come through: ${e.message}. Try again.` }); }
  });

  // Save image edit notes/adjustments: saveimageedit in the original.
  app.post("/api/items/:id/image-edit", (req, res) => {
    const item = mustItem(req, res); if (!item) return;
    const body = { ...(req.body || {}) };
    const prev = item.imageEdit || {};
    // v1.4: Image contrast and Face mosaic live here too, kept clean; other notes merge as before.
    if ("contrast" in body) body.contrast = CONTRASTS.includes(body.contrast) ? body.contrast : (prev.contrast || "normal");
    if ("mosaics" in body) body.mosaics = cleanMosaics(body.mosaics);
    if ("strokes" in body) body.strokes = cleanStrokes(body.strokes);
    item.imageEdit = { ...prev, ...body, savedAt: Date.now() };
    store.saveDb();
    res.json({ item });
  });

  // Remix lives in remix.js since 1.17.0 (the remix menu).
  // Reject and revise: sends the cover back as a fresh queue revision with a note.
  app.post("/api/items/:id/reject-revise", (req, res) => {
    const src = mustItem(req, res); if (!src) return;
    src.status = "rejected"; src.decidedAt = Date.now(); store.saveDb();
    const copy = store.addItem({ ...revisionOf(src), status: "queue", parentId: src.id, revision: (src.revision || 1) + 1, note: String(req.body?.note || src.note || "") });
    res.json({ item: copy });
  });

  // Carousel slides: addcarouselslide, removecarouselslide (soft delete),
  // restorecarouselslide, setcarouselorder in the original.
  // A carousel holds CAROUSEL_MAX photos, its cover included (1.37.0, Arjang Nov 26).
  app.post("/api/items/:id/slides", upload.single("slide"), (req, res) => {
    const drop = () => { if (req.file?.path) rmSync(req.file.path, { force: true }); };
    const item = mustItem(req, res); if (!item) return drop();
    item.slides = item.slides || [];
    const slide = req.file
      ? { mediaUrl: `/uploads/${req.file.filename}`, mediaType: req.file.mimetype.startsWith("video") ? "video" : "image", title: req.file.originalname }
      : { mediaUrl: String(req.body?.mediaUrl || ""), mediaType: "image", title: String(req.body?.title || "slide") };
    if (!slide.mediaUrl) return res.status(400).json({ error: "slide file or mediaUrl is required" });
    const active = item.slides.filter((s) => !s.deletedAt).length;
    if (1 + active >= CAROUSEL_MAX) { drop(); return res.status(409).json({ error: CAROUSEL_FULL }); }
    slide.position = active;
    slide.deletedAt = null;
    item.slides.push(slide);
    store.saveDb();
    res.json({ item });
  });
  // Choose From Queue (1.37.0, Arjang Nov 26): photos of covers in the queue and approved join this carousel as its next
  // slides, in the order she picked them. Each is the photo alone, without that cover's text, and the cover it came from
  // stays where it is. All of them join, or none do.
  app.post("/api/items/:id/slides/from", async (req, res) => {
    const item = mustItem(req, res); if (!item) return;
    const ids = Array.isArray(req.body?.itemIds) ? req.body.itemIds.map(Number) : [];
    if (!ids.length || new Set(ids).size !== ids.length) return res.status(400).json({ error: "Pick one or more covers, each once." });
    const active = (item.slides || []).filter((s) => !s.deletedAt).length;
    const room = CAROUSEL_MAX - 1 - active;
    if (ids.length > room) return res.status(409).json({ error: room > 0 ? `A carousel holds ${CAROUSEL_MAX} photos. This one has room for ${room} more.` : CAROUSEL_FULL });
    const sources = ids.map((id) => store.getItem(id));
    if (sources.some((s) => !s || s.id === item.id || !["queue", "approved"].includes(s.status) || !s.imageUrl)) {
      return res.status(400).json({ error: "Pick covers from the queue or approved, other than this one." });
    }
    let photos;
    try { photos = await Promise.all(sources.map(photoAsSlide)); }
    catch (e) { return res.status(502).json({ error: `A photo didn't come through: ${e.message}. Try again.` }); }
    item.slides = item.slides || [];
    photos.forEach((mediaUrl, i) => item.slides.push({ mediaUrl, mediaType: "image", title: String(sources[i].title || "photo"),
      fromItemId: sources[i].id, position: active + i, deletedAt: null }));
    store.saveDb();
    res.json({ item, added: photos.length });
  });
  // New Reel (1.40.0 part 71, Arjang Nov 29, 12:38 PM item 8): in the Reel, New Reel makes a new cover from the photos she
  // picks. The first is its cover, the rest its photos in the order she picked them. It starts with the first cover's
  // words, song, caption and look (its cover-photo text only), and as a reel draft (part 69).
  const REEL_COPY = ["quote", "showQuote", "showQuoteSet", "song", "songSource", "songFile", "songHook", "songSpotifyUrl", "songPreviewUrl", "symphony",
    "caption", "captionSource", "cta", "ctaLine", "description", "textColor", "textColorSet", "textFont", "textAlign", "fontSize", "fontWeight", "fontWeightSet",
    "opacity", "horizontalPosition", "verticalPosition", "lineCount", "textWidth", "textHeight", "widthScale", "heightScale", "layoutV", "textPlacementVersion",
    "textBlur", "textStroke", "textNegative", "barColor"];
  app.post("/api/items/new-reel", async (req, res) => {
    const ids = Array.isArray(req.body?.itemIds) ? req.body.itemIds.map(Number) : [];
    if (!ids.length || new Set(ids).size !== ids.length) return res.status(400).json({ error: "Pick one or more photos, each once." });
    if (ids.length > CAROUSEL_MAX) return res.status(409).json({ error: `A reel holds ${CAROUSEL_MAX} photos, its cover included.` });
    const sources = ids.map((id) => store.getItem(id));
    if (sources.some((s) => !s || !["queue", "approved"].includes(s.status) || !s.imageUrl)) {
      return res.status(400).json({ error: "Pick covers from the queue or approved." });
    }
    let photos;
    try { photos = await Promise.all(sources.map(photoAsSlide)); }
    catch (e) { return res.status(502).json({ error: `A photo didn't come through: ${e.message}. Try again.` }); }
    const first = sources[0];
    const item = store.addItem({ title: String(first.title || "reel"), imageUrl: photos[0], source: "reel" });
    for (const k of REEL_COPY) if (first[k] !== undefined) item[k] = structuredClone(first[k]);
    item.extraTexts = (first.extraTexts || []).filter((x) => x && (x.slide === undefined || x.slide === null)).map((x) => ({ ...x }));
    item.slides = photos.slice(1).map((mediaUrl, i) => ({ mediaUrl, mediaType: "image", title: String(sources[i + 1].title || "photo"),
      fromItemId: sources[i + 1].id, position: i, deletedAt: null }));
    item.reelFrom = first.id;
    item.reelChangedAt = Date.now();
    store.saveDb();
    res.json({ item });
  });
  // Generate (1.40.0 part 19, room #1582): she picks how many, and the photos that best match the text on the cover join
  // the carousel, best first. Candidates are covers in the queue and approved with a photo, other than this one and any
  // already in it. A plain word match, no model (photoMatch.js). text is the overlay text as the page shows it; without
  // it, the quote and her boxes on the cover. matched counts the ones that shared a word with it.
  app.post("/api/items/:id/slides/generate", async (req, res) => {
    const item = mustItem(req, res); if (!item) return;
    const count = Number(req.body?.count);
    if (!Number.isInteger(count) || count < 1) return res.status(400).json({ error: "Send count, how many photos, 1 or more." });
    const active = (item.slides || []).filter((s) => !s.deletedAt).length;
    const room = CAROUSEL_MAX - 1 - active;
    if (room <= 0) return res.status(409).json({ error: CAROUSEL_FULL });
    if (count > room) return res.status(409).json({ error: `A carousel holds ${CAROUSEL_MAX} photos. This one has room for ${room} more.` });
    const inIt = new Set((item.slides || []).filter((s) => !s.deletedAt).map((s) => s.fromItemId).filter((v) => v != null));
    // Only photos in the cover's own shape (part 89, Arjang Dec 2, 1:44 PM). A cover whose shape can't be read here draws
    // from them all.
    // Part 95 (call 91): the shapes the page read with /api/photos/aspects come along as shapes { id: "3:4" }, and they
    // decide. With more than GEN_OWN_READS photos this server hasn't read, it changes nothing and answers needShapes, so the
    // page reads them a few at a time and asks again: where a size read is the whole photo, 900 in one call never ends.
    const told = toldShapes(req.body?.shapes);
    const shapeHere = (i) => (told.has(i.id) ? told.get(i.id) : shapeOf(i.imageUrl));
    const shape = shapeHere(item);
    let cands = store.db.items.filter((i) => i.id !== item.id && ["queue", "approved"].includes(i.status) && i.imageUrl && !inIt.has(i.id));
    if (shape) {
      const unread = cands.filter((i) => !told.has(i.id) && !photoSizeKnown(i.imageUrl));
      if (unread.length > GEN_OWN_READS) return res.status(409).json({ error: "Some of your photos' shapes haven't been read yet.", needShapes: unread.map((i) => i.id) });
      cands = cands.filter((i) => shapeHere(i) === shape);
    }
    if (!cands.length) return res.status(409).json({ error: `There are no other ${shape ? `${shape} ` : ""}photos in the queue or approved to pick from.` });
    const text = typeof req.body?.text === "string" ? req.body.text.slice(0, 2000) : overlayTextOf(item);
    // Best first. A photo that doesn't load is passed over for the next one, so one bad photo never stops the rest.
    const ranked = rankPhotos(text, cands, item.id * 31 + active), took = [];
    for (const p of ranked) {
      if (took.length >= count) break;
      try { took.push({ p, mediaUrl: await photoAsSlide(store.getItem(p.id)) }); } catch { /* the next one */ }
    }
    if (!took.length) return res.status(502).json({ error: "None of the photos came through. Try again." });
    item.slides = item.slides || [];
    took.forEach(({ p, mediaUrl }, i) => item.slides.push({ mediaUrl, mediaType: "image", title: String(p.title || "photo"),
      fromItemId: p.id, position: active + i, deletedAt: null }));
    store.saveDb();
    res.json({ item, added: took.length, matched: took.filter(({ p }) => p.score > 0).length });
  });
  app.post("/api/items/:id/slides/:index/remove", (req, res) => {
    const item = mustItem(req, res); if (!item) return;
    const slide = (item.slides || [])[Number(req.params.index)];
    if (!slide) return res.status(404).json({ error: "slide not found" });
    logPhotos(item);
    slide.deletedAt = Date.now();
    photosMoved(item); // part 63: a photo with no other home goes back to the queue
    store.saveDb();
    res.json({ item });
  });
  // Trash on one photo of a carousel (part 87, Arjang Dec 2, 1:44 PM). The photo has just left the cover (a carousel photo
  // removed, or the cover's photo swapped for the next one), and it goes to the rejected pile instead of back to the queue.
  // { mediaUrls, on }. On: each photo the cover no longer has is marked trashed in its photo log, so it never comes back.
  // A photo picked from another queued cover sends that cover to the rejected pile too (it's the same photo); an approved
  // one stays. A copy part 63 already put back in the queue is rejected, and a photo with no other home becomes a rejected
  // cover of its own. Off (Undo): the mark comes off, a rejected cover goes back to the queue, and a made copy is removed.
  // Answers { item, trashed: [{ id, imageUrl }], restored: [ids] }.
  app.post("/api/items/:id/photos/trash", (req, res) => {
    const item = mustItem(req, res); if (!item) return;
    const urls = req.body?.mediaUrls;
    if (!Array.isArray(urls) || !urls.length || urls.some((u) => typeof u !== "string" || !u)) return res.status(400).json({ error: "Send the photos to trash." });
    const on = req.body?.on !== false;
    logPhotos(item);
    const present = new Set();
    for (const p of photosIn(item)) { present.add(p.mediaUrl); if (p.photoEdit?.source) present.add(p.photoEdit.source); }
    const trashed = [], restored = [];
    // restore: Undo puts this cover back in the queue (a cover of its own); otherwise Undo removes the copy.
    const reject = (it, url, restore = false) => {
      if (restore) it.trashedWas = { decidedAt: it.decidedAt ?? null };
      it.status = "rejected"; it.decidedAt = Date.now(); it.trashedFrom = item.id; it.trashedUrl = url;
      trashed.push({ id: it.id, imageUrl: it.imageUrl });
    };
    for (const url of urls.slice(0, 20)) {
      const l = item.photoLog.find((x) => x.mediaUrl === url);
      if (!on) {
        if (l) delete l.trashed;
        for (const it of store.db.items.filter((i) => i.trashedFrom === item.id && i.trashedUrl === url && i.status === "rejected")) {
          if (it.trashedWas) { it.status = "queue"; it.decidedAt = it.trashedWas.decidedAt; restored.push(it.id); }
          else store.db.items = store.db.items.filter((i) => i !== it);
          delete it.trashedWas; delete it.trashedFrom; delete it.trashedUrl;
        }
        continue;
      }
      if (!l || present.has(url)) continue; // a photo the cover still has stays
      l.trashed = Date.now();
      if (l.edited || l.solid) continue; // an edit's original is the photo that counts; a color slide is no photo
      const home = l.fromItemId != null ? store.getItem(l.fromItemId) : null;
      if (home && home.id !== item.id && ["queue", "approved"].includes(home.status)) { if (home.status === "queue") reject(home, url, true); continue; }
      const copy = store.db.items.find((i) => i.returnedFrom === item.id && i.imageUrl === url && i.status === "queue" && !i.decidedAt);
      if (copy) reject(copy, url); // a copy part 63 made: Undo brings the photo back to the cover instead
      else if (!store.db.items.some((i) => i.trashedFrom === item.id && i.trashedUrl === url)) reject(store.addItem({ imageUrl: url, title: l.title, returnedFrom: item.id }), url);
    }
    store.saveDb();
    res.json({ item, trashed, restored });
  });
  app.post("/api/items/:id/slides/:index/restore", (req, res) => {
    const item = mustItem(req, res); if (!item) return;
    const slide = (item.slides || [])[Number(req.params.index)];
    if (!slide) return res.status(404).json({ error: "slide not found" });
    slide.deletedAt = null;
    photosMoved(item); // part 63: back in the cover, its untouched queue copy leaves
    store.saveDb();
    res.json({ item });
  });
  app.post("/api/items/:id/slides/order", (req, res) => {
    const item = mustItem(req, res); if (!item) return;
    const order = Array.isArray(req.body.order) ? req.body.order.map(Number) : [];
    const active = (item.slides || []).filter((s) => !s.deletedAt);
    // A photo that moves is marked (1.40.0 part 72): a background color picked on a photo before it doesn't carry onto it.
    order.forEach((from, to) => { const s = active[from]; if (s) { if ((s.position ?? from) !== to) s.reorderedAt = Date.now(); s.position = to; } });
    store.saveDb();
    res.json({ item });
  });

  // New Reel's Match (1.40.0 part 44, Arjang #1846): the photos ranked by how well their words fit this cover's text (its
  // quote while it's on, its description and title), the same match Generate uses. Answers ids, best first, with scores.
  app.post("/api/items/:id/match", (req, res) => {
    const item = mustItem(req, res); if (!item) return;
    const ids = new Set(Array.isArray(req.body?.ids) ? req.body.ids.slice(0, 2000).map(Number) : []);
    const cands = store.db.items.filter((i) => i.id !== item.id && ids.has(i.id));
    const text = [overlayTextOf(item), item.description, item.title].filter(Boolean).join(" ");
    res.json({ ranked: rankPhotos(text, cands, item.id * 31).map((p) => ({ id: p.id, score: p.score })) });
  });

  // Pick's filter by shape (1.40.0 part 42, Arjang's call 18): each photo's ratio, read from its file's first bytes.
  // { ids: [...] } answers { aspects: { id: "3:4" | ... | null } }; null is a photo whose size can't be read here.
  app.post("/api/photos/aspects", (req, res) => {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.slice(0, 2000).map(Number).filter(Number.isInteger) : [];
    const aspects = {};
    for (const id of ids) {
      const it = store.getItem(id);
      aspects[id] = it ? shapeOf(it.imageUrl) : null;
    }
    res.json({ aspects });
  });

  // One carousel photo's fit (1.40.0 part 39, Arjang #1838): "fill" crops it to the carousel's frame, "bars" shows it whole
  // with her bar color around it, null goes back to the rule (bars for a landscape photo in a portrait or square frame).
  app.post("/api/items/:id/slides/:index/fit", (req, res) => {
    const item = mustItem(req, res); if (!item) return;
    const slide = (item.slides || [])[Number(req.params.index)];
    if (!slide) return res.status(404).json({ error: "slide not found" });
    const fit = req.body?.fit ?? null;
    if (![null, "fill", "bars"].includes(fit)) return res.status(400).json({ error: 'fit is "fill", "bars" or null.' });
    if (fit) slide.fit = fit; else delete slide.fit;
    store.saveDb();
    res.json({ item });
  });

  // Reorder (1.40.0 part 38, Arjang #1828): the carousel's photos in the order she dropped them. ats are the slides' places
  // in item.slides, every photo still in the carousel exactly once, first to last. The cover's own photo isn't a slide:
  // when she moves a photo in front of it, the page swaps the two photos through /photo, and the text stays on the cover.
  // Where a cropped photo sits in the carousel's frame (1.40.0 part 67, Arjang Nov 29, 12:38 PM item 1): { at, x, y },
  // at a carousel photo's place or null for the cover's photo, x and y from 0 to 1. The middle (0.5, 0.5) clears it.
  app.post("/api/items/:id/focus", (req, res) => {
    const item = mustItem(req, res); if (!item) return;
    const raw = req.body?.at;
    const slide = raw == null ? null : (item.slides || [])[Number(raw)];
    if (raw != null && !slide) return res.status(404).json({ error: "slide not found" });
    if (!isNum(req.body?.x) || !isNum(req.body?.y)) return res.status(400).json({ error: "Send x and y, from 0 to 1." });
    const f = { x: clampNum(req.body.x, 0, 1), y: clampNum(req.body.y, 0, 1) };
    const centered = Math.abs(f.x - 0.5) < 1e-6 && Math.abs(f.y - 0.5) < 1e-6;
    if (slide) { if (centered) delete slide.focus; else slide.focus = f; }
    else if (centered) delete item.coverFocus; else item.coverFocus = f;
    store.saveDb();
    res.json({ item });
  });
  // A carousel photo's text on or off (1.40.0 part 67, Arjang Nov 29, 12:38 PM item 3): the T on that photo.
  app.post("/api/items/:id/slides/:index/text", (req, res) => {
    const item = mustItem(req, res); if (!item) return;
    const slide = (item.slides || [])[Number(req.params.index)];
    if (!slide) return res.status(404).json({ error: "slide not found" });
    if (req.body?.on === false) slide.textOff = true; else delete slide.textOff;
    store.saveDb();
    res.json({ item });
  });
  // A photo's own background color (1.40.0 part 72, Arjang Nov 29, 3:26 PM item 3): the color of the bars around a carousel
  // photo shown whole. { bars: [{ at, color }] }, each a slide's place and a #RRGGBB, or null to follow the carousel's
  // color again. The page works out which photos a pick reaches (this one and the ones after it, unless they were moved).
  app.post("/api/items/:id/slide-bars", (req, res) => {
    const item = mustItem(req, res); if (!item) return;
    const bars = Array.isArray(req.body?.bars) ? req.body.bars : null;
    const slides = item.slides || [];
    if (!bars || !bars.length || bars.length > 40) return res.status(400).json({ error: "Send the photos and their colors." });
    if (bars.some((b) => !b || !Number.isInteger(b.at) || !slides[b.at] || (b.color !== null && !(typeof b.color === "string" && HEX.test(b.color))))) {
      return res.status(400).json({ error: "Each photo needs its place in the carousel and a color like #1A2B3C, or null." });
    }
    for (const b of bars) {
      if (b.color === null) delete slides[b.at].barColor;
      else slides[b.at].barColor = b.color.toUpperCase();
    }
    store.saveDb();
    res.json({ item });
  });
  app.post("/api/items/:id/slides/arrange", (req, res) => {
    const item = mustItem(req, res); if (!item) return;
    const ats = Array.isArray(req.body?.ats) ? req.body.ats.map(Number) : null;
    const active = (item.slides || []).map((s, at) => (s.deletedAt ? null : at)).filter((at) => at !== null);
    const same = ats && ats.length === active.length && new Set(ats).size === ats.length && ats.every((at) => active.includes(at));
    if (!same) return res.status(400).json({ error: "Send every photo in the carousel once, in the new order." });
    const was = active.map((at) => [at, item.slides[at].position]).sort((a, b) => (a[1] ?? 0) - (b[1] ?? 0) || a[0] - b[0]).map(([at]) => at);
    ats.forEach((at, i) => { if (was[i] !== at) item.slides[at].reorderedAt = Date.now(); item.slides[at].position = i; }); // part 72
    store.saveDb();
    res.json({ item });
  });

  // Story framing: savestoryframing in the original. 9:16 lives only in Story view.
  app.post("/api/items/:id/story-framing", (req, res) => {
    const item = mustItem(req, res); if (!item) return;
    // Kept inside the frame (1.40.0): anything that isn't a number from 0 to 100 leaves the pan where it was.
    const pan = (v, was) => (isNum(v) ? clampNum(v, 0, 100) : isNum(was) ? Number(was) : 50);
    item.storyPanX = pan(req.body.storyPanX, item.storyPanX);
    item.storyPanY = pan(req.body.storyPanY, item.storyPanY);
    store.saveDb();
    res.json({ item });
  });

  // Caption: generateinstagramcaption in the original. Here it is the offline draft, a placeholder (1.9).
  app.post("/api/items/:id/caption", (req, res) => {
    const item = mustItem(req, res); if (!item) return;
    item.caption = generateCaption(item, store.settings.voiceProfile);
    item.captionSource = "placeholder";
    store.saveDb();
    res.json({ item });
  });

  // ---------- v1.9: captions drafted by a model, in the space's own voice (Quill #269, #276, #284, #292) ----------
  // This server has no model. A space with one maps caption-fill to its model call, with captionPrompt, draftProblems
  // and the unchanged-since-drafting check below. A model outside the server can use caption-prompt and caption-draft.
  if (store.settings.captionFillFrom == null) { store.settings.captionFillFrom = Date.now(); store.saveSettings(); }
  const draftOpts = (item) => ({ offlineDraft: generateCaption(item, store.settings.voiceProfile), fillFrom: store.settings.captionFillFrom });
  const captionVoice = () => String(store.settings.captionVoice || "");
  const voiceState = () => ({ voice: captionVoice(), fillFrom: store.settings.captionFillFrom });

  // The covers whose captions a model may draft: queue first, then approved.
  app.get("/api/captions/wanted", (_req, res) => {
    const order = { queue: 0, approved: 1 };
    const ids = store.db.items.filter((i) => canDraft(i, draftOpts(i))).sort((a, b) => order[a.status] - order[b.status] || a.id - b.id).map((i) => i.id);
    res.json({ ids });
  });
  app.get("/api/items/:id/caption-prompt", (req, res) => {
    const item = mustItem(req, res); if (!item) return;
    res.json({ prompt: captionPrompt({ ...item, showQuote: quoteDrawn(item) }, captionVoice()), voice: Boolean(captionVoice().trim()), basedOn: String(item.caption ?? ""), canDraft: canDraft(item, draftOpts(item)),
      imageUrl: item.imageUrl, description: String(item.description ?? ""), needsDescription: needsDescription(item, captionVoice()) });
  });
  // What the photo shows, in plain words, recorded by her Muse (1.9.2). A voiced caption on a cover with no text is
  // about the photo, so it needs this first.
  app.post("/api/items/:id/description", (req, res) => {
    const item = mustItem(req, res); if (!item) return;
    item.description = String(req.body?.text ?? "").trim().slice(0, 1000);
    store.saveDb();
    res.json({ item });
  });
  // Get quote (1.40.0 part 20, room #1582, Arjang #1596, call #13): a quote for the photo she uploaded, from her own list.
  // It answers the pick and saves nothing: the page puts it on the cover as one step for Undo. This server has no model,
  // so it picks by word match (quoteFill.js). A space with a model maps quote-fill to its model call with quotePrompt and
  // the photo, answers source "model" when quoteDraftProblems finds nothing wrong, and falls back to this pick otherwise.
  app.get("/api/items/:id/quote-prompt", (req, res) => {
    const item = mustItem(req, res); if (!item) return;
    res.json({ prompt: quotePrompt(item, loadQuotes()), imageUrl: item.imageUrl, description: String(item.description ?? "") });
  });
  app.post("/api/items/:id/quote-fill", (req, res) => {
    const item = mustItem(req, res); if (!item) return;
    const quote = offlineQuote(item, loadQuotes(), item.id * 17 + Date.now() % 997);
    if (!quote) return res.status(409).json({ error: "Your quote list has no other quote to pick from." });
    res.json({ quote, source: "offline" });
  });
  // A model's draft lands only while the caption is still what it was when drafting began, so a typed caption wins.
  app.post("/api/items/:id/caption-draft", (req, res) => {
    const item = mustItem(req, res); if (!item) return;
    const draft = String(req.body?.caption ?? "").trim();
    if (!canDraft(item, draftOpts(item))) return res.json({ saved: false, reason: "locked", item });
    if (String(item.caption ?? "") !== String(req.body?.basedOn ?? "")) return res.json({ saved: false, reason: "changed", item });
    if (needsDescription(item, captionVoice())) return res.json({ saved: false, reason: "no-description", item }); // say what the photo shows first (1.9.2)
    const problems = draftProblems(draft, { voice: captionVoice(), ctas: store.settings.captionCtas || [] });
    if (problems.length) return res.json({ saved: false, reason: "rules", problems, item });
    item.caption = draft;
    item.captionSource = "model";
    store.saveDb();
    res.json({ saved: true, item });
  });
  // The client's fill loop asks here for each cover it may draft. A blank caption gets the offline placeholder;
  // anything else needs a model, which this server doesn't have.
  app.post("/api/items/:id/caption-fill", (req, res) => {
    const item = mustItem(req, res); if (!item) return;
    if (!canDraft(item, draftOpts(item))) return res.json({ drafted: false, reason: "locked", item });
    if (captionState(item, draftOpts(item).offlineDraft) === "blank") {
      item.caption = generateCaption(item, store.settings.voiceProfile);
      item.captionSource = "placeholder";
      store.saveDb();
      return res.json({ drafted: true, reason: "offline", item });
    }
    res.json({ drafted: false, reason: "no-model", item });
  });
  // ---------- v1.13.8: default text placement (Arjang #559 item 6, Quill #685 and #687) ----------
  // The original's placement pass: once per queue cover, a model looks at the photo and moves the quote into empty
  // space, never onto a face or a head. This server has no model. A space with one maps placement-fill to its model
  // call with placementPrompt; a model outside the server can read placement-prompt. The client fits the answer with
  // the real text sizes (normalizePlacement) and saves it here, which stamps the cover. A missing stamp reads as 0.
  const PLACEMENT_VERSION = 1;
  const wantsPlacement = (i) => i.status === "queue" && Number(i.layoutV) !== 2 && !(Number(i.textPlacementVersion || 0) >= PLACEMENT_VERSION);

  // The editorial layout (1.40.0 part 57, Arjang Nov 29): every queued cover's quote is set by editorial rules, once.
  // The page measures the text in her fonts, so it does the layout; the server says which covers want one, with each
  // photo's shape, and saves the answers. A cover laid out this way has layoutV 2 and is never laid out again by this
  // pass: after that it's hers (Randomize layout draws a new one when she asks).
  // Part 78 (Arjang Nov 30): the rules vary size, column, alignment and justification now, so each queued cover is laid
  // out once more by them (layoutPass 2), unless she has changed it since Drafts began stamping her changes (changedAt).
  // Part 80 (Arjang Dec 1 item 3): the rules place text editorially (margins and corners) and sometimes smaller, so each
  // such cover is laid out once more by them (layoutPass 3), on the same terms.
  const LAYOUT_PASS = 3;
  const wantsLayout = (i) => i.status === "queue" && Boolean(String(i.quote || "").trim())
    && (Number(i.layoutV) !== 2 || (Number(i.layoutPass || 0) < LAYOUT_PASS && !i.changedAt));
  app.get("/api/layouts/wanted", (_req, res) => {
    const items = store.db.items.filter(wantsLayout).sort((a, b) => a.id - b.id).map((i) => {
      const size = photoSizeOf(i.imageUrl);
      return { id: i.id, aspect: size ? size.w / size.h : null, carousel: (i.slides || []).some((x) => !x.deletedAt),
        quote: String(i.quote), textFont: i.textFont || "tiktok", fontWeight: Number(i.fontWeight) || 500,
        textColor: i.textColor || "#FFFFFF", textColorSet: Boolean(i.textColorSet) };
    });
    res.json({ items });
  });
  // Saves up to 200 layouts: [{ id, fields }]. Only queued covers that still want one change. Fields: textAlign, the
  // number fields (fontSize, lineCount, positions, textWidth, textHeight), layoutV 2, opacity 100 (Arjang item 5), and a
  // starting color when the cover's color isn't her pick (never black, item 4). Answers the saved covers' fields.
  app.post("/api/items/layouts", (req, res) => {
    const list = Array.isArray(req.body?.layouts) ? req.body.layouts.slice(0, 200) : [];
    const saved = [];
    for (const l of list) {
      const item = store.getItem(l?.id);
      const f = l?.fields;
      if (!item || !wantsLayout(item) || !f || typeof f !== "object") continue;
      if (ALIGNS.includes(f.textAlign)) item.textAlign = f.textAlign;
      setNumbers(item, { ...f, layoutV: 2, opacity: 100 });
      item.layoutPass = LAYOUT_PASS;
      if (typeof f.textColor === "string" && HEX.test(f.textColor) && f.textColor.toUpperCase() !== "#000000" && !item.textColorSet) {
        item.textColor = f.textColor.toUpperCase();
        item.colorAuto = true;
      }
      item.textPlacementVersion = Math.max(Number(item.textPlacementVersion || 0), PLACEMENT_VERSION); // the old pass is done with it
      saved.push(Object.fromEntries(["id", "textAlign", "fontSize", "lineCount", "horizontalPosition", "verticalPosition", "textWidth", "textHeight",
        "layoutV", "opacity", "textColor", "colorAuto", "textPlacementVersion", "layoutPass"].map((k) => [k, item[k]])));
    }
    if (saved.length) store.saveDb();
    res.json({ saved });
  });
  // The grid's look, kept (part 86, Arjang Dec 2, 11:47 AM; gridLook.js): once per account, each untouched queued cover
  // on a photo wider than the 4:5 tile, or a carousel's cover on a photo taller than its 3:4 frame, takes the text the
  // grid drew for it. The page asks on every load; after the first time it's done. Answers the covers it changed with
  // their new fields, so the page shows them without a reload.
  app.post("/api/items/grid-look", (_req, res) => {
    if (store.settings.gridLookAt) return res.json({ saved: [], done: true });
    const at = Date.now(), saved = [];
    for (const item of store.db.items) {
      if (item.status !== "queue" || item.changedAt || item.gridLook) continue;
      const size = photoSizeOf(item.imageUrl);
      if (!size || !keepGridLook(item, size.w / size.h, at)) continue;
      saved.push(Object.fromEntries(["id", "horizontalPosition", "verticalPosition", "widthScale", "textWidth", "extraTexts", "gridLook"].map((k) => [k, item[k]])));
    }
    store.settings.gridLookAt = at;
    if (saved.length) store.saveDb();
    store.saveSettings();
    res.json({ saved, done: true });
  });
  app.get("/api/placements/wanted", (_req, res) => {
    res.json({ ids: store.db.items.filter(wantsPlacement).sort((a, b) => a.id - b.id).map((i) => i.id) });
  });
  app.get("/api/items/:id/placement-prompt", (req, res) => {
    const item = mustItem(req, res); if (!item) return;
    res.json({ prompt: placementPrompt(item), imageUrl: item.imageUrl, wanted: wantsPlacement(item) });
  });
  // A space with a model answers { reason: "answer", answer: { needsChange, horizontalPosition, verticalPosition,
  // textAlign, fontSize, lineCount }, item } from its model call. This one has no model.
  app.post("/api/items/:id/placement-fill", (req, res) => {
    const item = mustItem(req, res); if (!item) return;
    if (!wantsPlacement(item)) return res.json({ placed: false, reason: "done", item });
    res.json({ placed: false, reason: "no-model", item });
  });
  // The pass's answer, already fitted by the client. Only the center, the alignment, the size and the line count ever
  // change; color, font, quote and everything else stay hers. No fields means the text was ready: only the stamp moves.
  app.post("/api/items/:id/placement", (req, res) => {
    const item = mustItem(req, res); if (!item) return;
    if (!wantsPlacement(item)) return res.json({ saved: false, reason: "done", item });
    const f = req.body?.fields;
    let changed = false;
    if (f && typeof f === "object") {
      const next = {};
      if (isNum(f.horizontalPosition)) next.horizontalPosition = clampNum(f.horizontalPosition, 0, 100);
      if (isNum(f.verticalPosition)) next.verticalPosition = clampNum(f.verticalPosition, 0, 100);
      if (f.textAlign !== undefined) next.textAlign = ALIGNS.includes(f.textAlign) ? f.textAlign : "center";
      if (isNum(f.fontSize)) next.fontSize = clampNum(f.fontSize, 8, 110);
      if (isNum(f.lineCount)) next.lineCount = Math.round(clampNum(f.lineCount, 1, 8));
      for (const [k, v] of Object.entries(next)) if (item[k] !== v) { item[k] = v; changed = true; }
    }
    item.textPlacementVersion = PLACEMENT_VERSION;
    store.saveDb();
    res.json({ saved: true, changed, item });
  });

  // The space's caption voice: her Muse sets it, it stays in this copy's data. Empty means none. Backfill lets a
  // model redraft placeholders on covers made before drafting started; that is the owner's call.
  app.get("/api/settings/caption-voice", (_req, res) => res.json(voiceState()));
  app.post("/api/settings/caption-voice", (req, res) => {
    const b = req.body || {};
    if (b.voice != null) store.settings.captionVoice = String(b.voice).trim().slice(0, 20000);
    if (b.backfill === true) store.settings.captionFillFrom = 0;
    store.saveSettings();
    res.json(voiceState());
  });
  // The space's comment CTAs (1.10, Arjang #435): her Muse sets them, they stay in this copy's data. Upstream has
  // none. Each cover's switch under the caption picks one, off by default; an empty list clears them.
  app.get("/api/settings/caption-ctas", (_req, res) => res.json({ ctas: store.settings.captionCtas || [] }));
  app.post("/api/settings/caption-ctas", (req, res) => {
    const { ctas, error } = cleanCtas(req.body?.ctas);
    if (error) return res.status(400).json({ error });
    store.settings.captionCtas = ctas;
    store.saveSettings();
    res.json({ ctas });
  });

  // Symphony's scored pick (1.40.0 part 31, Symphony #1706): the reasons that fired from its rubric, the score (how many),
  // and the song it judged. It's a record only: the song, clip and hook go on the cover through edit, as they do now.
  app.post("/api/items/:id/symphony", (req, res) => {
    const item = mustItem(req, res); if (!item) return;
    const { pick, error } = cleanSymphonyPick(req.body, item.song);
    if (error) return res.status(400).json({ error });
    item.symphony = pick;
    store.saveDb();
    res.json({ item });
  });
  app.delete("/api/items/:id/symphony", (req, res) => {
    const item = mustItem(req, res); if (!item) return;
    delete item.symphony;
    store.saveDb();
    res.json({ item });
  });
  // Why it matches: her Muse records why the photo, quote and song belong together. v1.4.
  app.post("/api/items/:id/why", (req, res) => {
    const item = mustItem(req, res); if (!item) return;
    const why = cleanWhy(req.body);
    if (!why) return res.status(400).json({ error: "Say why it matches, in a sentence or two." });
    if (why.source.toLowerCase() === "symphony" && !why.song && item.song) why.song = item.song; // the song it judged
    item.why = why;
    if (item.beacons) recheckSaved(item); // its check reads the new reason at once (1.25.0)
    store.saveDb();
    res.json({ item });
  });

  // ---------- 1.21.0: the compose check's caveman lines (Big Edit item 12) ----------
  // A check writes them (verifyItem). This server has no model, so rationale-fill answers no-model. A space with one maps
  // rationale-fill to its model call with rationalePrompt, and saves the answer the way rationale-draft does: only for the
  // quote and song it was written for (basedOn), and only inside rationaleProblems' rules.
  const rationaleBasis = (item) => basisOf(item, quoteDrawn(item));
  app.get("/api/items/:id/rationale-prompt", (req, res) => {
    const item = mustItem(req, res); if (!item) return;
    res.json({ prompt: rationalePrompt(item, { quoteOn: quoteDrawn(item) }), basedOn: rationaleBasis(item), imageUrl: item.imageUrl,
      description: String(item.description ?? "") });
  });
  app.post("/api/items/:id/rationale-draft", (req, res) => {
    const item = mustItem(req, res); if (!item) return;
    const basedOn = rationaleBasis(item);
    if (!sameBasis(req.body?.basedOn, basedOn)) return res.json({ saved: false, reason: "changed", item });
    const line = (v) => (v == null ? null : String(v).trim());
    const lines = { quote: line(req.body?.quote), song: basedOn.song.trim() ? line(req.body?.song) : null }; // no song, no song line
    const problems = rationaleProblems(lines);
    if (problems.length) return res.json({ saved: false, reason: "rules", problems, item });
    item.rationale = { ...lines, source: "model", basedOn, at: Date.now() };
    store.saveDb();
    res.json({ saved: true, item });
  });
  app.post("/api/items/:id/rationale-fill", (req, res) => {
    const item = mustItem(req, res); if (!item) return;
    res.json({ drafted: false, reason: "no-model", item });
  });

  // Verification: verifycover + attestcomposesteps in the original.
  app.post("/api/items/:id/verify", (req, res) => {
    const item = mustItem(req, res); if (!item) return;
    const beacons = verifyItem(item);
    store.saveDb();
    res.json({ item, beacons });
  });

  // Drive enqueue: enqueuefromdrive + enqueuebatch in the original.
  // Portable replacement: the creator's Muse mirrors Drive files in, or posts
  // drive ids with public image URLs. Textless covers never enter the queue:
  // a stock quote is assigned on the way in, per the original queue rule.
  app.post("/api/items/enqueue", (req, res) => {
    const entries = Array.isArray(req.body.items) ? req.body.items : [];
    const importState = importNow();
    // In-flight guard: only an exact repeat of the same batch, inside the
    // window, is blocked. A different batch (next chunk) goes through.
    if (importState.lastBatchAt && Date.now() - importState.lastBatchAt < IMPORT_WINDOW_MS && sameBatchDriveIds(entries)) {
      return res.json({ ok: true, inFlight: true, started: false, created: [], ...getImportStatus() });
    }
    // A composed match (it brings its own quote or song) comes with its why, so none enters the queue incomplete (1.25.0).
    const bare = entries.findIndex((e) => e && (e.quote || e.song) && whyProblem(cleanWhy(e.why)));
    if (bare >= 0) return res.status(400).json({ error: `Item ${bare + 1} has a quote or song but no why: say why it matches, in a sentence or two.` });
    const quotes = loadQuotes();
    const seenDriveIds = new Set(store.db.items.map((i) => i.driveId).filter(Boolean));
    const created = [];
    importState.state = "loading";
    importState.startedAt = new Date().toISOString();
    for (const e of entries) {
      if (!e.imageUrl) continue;
      // Dedupe by driveId when present: never a second item for one Drive file.
      if (e.driveId && seenDriveIds.has(e.driveId)) continue;
      if (e.driveId) seenDriveIds.add(e.driveId);
      if (e.imageQualityStatus === "quarantined") {
        created.push(store.addItem({ title: e.title || e.driveId || "drive photo", imageUrl: e.imageUrl, source: "drive", driveId: e.driveId || null, imageQualityStatus: "quarantined", status: "rejected" }));
        continue;
      }
      const item = store.addItem({ title: e.title || e.driveId || "drive photo", imageUrl: e.imageUrl, source: "drive", driveId: e.driveId || null, imageQualityStatus: "passed", ...styleDefaults() });
      item.quote = e.quote || quotes[item.id % Math.max(quotes.length, 1)]?.text || "";
      item.song = e.song || "";
      matchSongClip(item); // 1.11: a song on the downloaded list comes with its hook clip
      if (e.why) item.why = cleanWhy(e.why);
      item.caption = generateCaption(item, store.settings.voiceProfile);
      item.captionSource = "placeholder"; // the offline draft (1.9)
      created.push(item);
    }
    // New covers go to the front of the queue, in the order sent, and the rest wait behind them in their own order (1.20.1,
    // Quill #970: the original's frontQueueTimes). A quarantined photo isn't in the queue, so it gets no review time.
    const fresh = created.filter((i) => i.status === "queue");
    store.frontTimes(fresh.length).forEach((t, n) => { fresh[n].reviewOrderAt = t; });
    importState.lastBatchAt = Date.now();
    importState.lastBatchSize = created.length;
    importState.lastBatchDriveIds = entries.map((e) => e.driveId).filter(Boolean).sort();
    importState.totalEnqueued += created.length;
    importState.state = "ready";
    store.saveDb();
    res.json({ ok: true, inFlight: false, started: true, created, ...getImportStatus() });
  });

  // One-off recovery (1.38.2, Quill #1367). A ported space can import a Drive photo before its batch is enqueued. The
  // photo then has a row, so the enqueue skips its Drive id and the row keeps no review time, behind every timed cover.
  // This gives that bare row the queue's front time, where the enqueue puts a batch's first photo. It writes the review
  // time and nothing else. It refuses a cover that already has a place, a why or a description, or whose Drive id the
  // last batch didn't send, so it can't run before the enqueue and can place a row only once.
  app.post("/api/items/:id/recover-front", (req, res) => {
    const item = mustItem(req, res); if (!item) return;
    const driveId = String(req.body?.driveId || "");
    if (!item.driveId || item.driveId !== driveId) return res.status(409).json({ error: "That isn't this photo's Drive id." });
    if (item.status !== "queue") return res.status(409).json({ error: "Only a photo in the queue can go to the front." });
    if (typeof item.reviewOrderAt === "number") return res.status(409).json({ error: "This photo already has its place in the queue." });
    if (item.why || String(item.description ?? "").trim()) return res.status(409).json({ error: "This photo has a why or a description, so it isn't a bare import." });
    if (!importNow().lastBatchDriveIds.includes(driveId)) return res.status(409).json({ error: "Enqueue this photo's batch first. The photo goes in front of that batch." });
    item.reviewOrderAt = store.frontTimes(1)[0];
    store.saveDb();
    res.json({ item });
  });

  // Import progress for the client / the creator's AI to poll.
  app.get("/api/import/status", (_req, res) => res.json(getImportStatus()));

  // Photo search across the sorted library and the queue: searchphotos in the original.
  app.get("/api/photos/search", (req, res) => {
    const q = String(req.query.q || "").toLowerCase();
    const results = [];
    try {
      const imagesDir = join(libraryDir(), "Images");
      if (existsSync(imagesDir)) for (const name of readdirSync(imagesDir)) {
        if (!q || name.toLowerCase().includes(q)) results.push({ title: name, imageUrl: `/api/library/Images/${encodeURIComponent(name)}`, source: "library" });
      }
    } catch { /* library empty */ }
    for (const item of store.db.items) {
      if (!q || item.title.toLowerCase().includes(q)) results.push({ title: item.title, imageUrl: item.imageUrl, source: "queue", itemId: item.id });
    }
    res.json({ results: results.slice(0, 100) });
  });

  // Quality feedback + cleanup: listqualityfeedback + cleanuptextlessqueue.
  app.get("/api/quality/feedback", (_req, res) => {
    res.json({ items: store.db.items.filter((i) => i.imageQualityStatus === "quarantined" || (i.qualityRating != null && i.qualityRating <= 4)) });
  });
  app.post("/api/quality/cleanup-textless", (_req, res) => {
    let fixed = 0;
    const quotes = loadQuotes();
    for (const item of store.db.items) {
      if (item.status === "queue" && !item.quote) { item.quote = quotes[item.id % Math.max(quotes.length, 1)]?.text || ""; fixed++; }
    }
    store.saveDb();
    res.json({ ok: true, fixed, rule: "Textless covers never sit in the queue. Each one got a stock quote, matching the original app rule." });
  });

  // Embedded text detection is a vision job. In Muse that was an app action;
  // portably, the creator's Muse looks at the photo and records the result here.
  app.post("/api/items/:id/embedded-text", (req, res) => {
    const item = mustItem(req, res); if (!item) return;
    item.embeddedText = { hasText: Boolean(req.body.hasText), text: String(req.body.text || ""), checkedAt: Date.now(), checkedBy: "claude-vision" };
    store.saveDb();
    res.json({ item });
  });

  // Image repair flow: completeimagerepair in the original.
  app.post("/api/items/:id/repair", (req, res) => {
    const item = mustItem(req, res); if (!item) return;
    item.repairStatus = String(req.body.status || "ready");
    if (req.body.imageUrl) item.imageUrl = String(req.body.imageUrl);
    if (item.repairStatus === "ready") item.imageQualityStatus = "passed";
    store.saveDb();
    res.json({ item });
  });
}
