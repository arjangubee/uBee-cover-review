import express from "express";
import multer from "multer";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CONNECTORS, createDriveFolders, drivePlan, sortLocalDump, spotifyAuthUrl } from "./connectors.js";
import { DECK_ORDERS, SKIP_GAP, deckOrderOf, newSeed, orderDeck, seedOf, swipesOf } from "./deckOrder.js";
import { placeFront } from "./deckPlace.js";
import { buildVoiceProfile, generateCaption, loadQuotes, loadTrending, saveTrending, suggestQuote, suggestSong } from "./services.js";
import { registerDm } from "./dm.js";
import { registerMusic } from "./music.js";
import { getImportStatus, registerFull, revisionOf } from "./full.js";
import { composePasses, nextRankedPick, rankedPicks } from "../client/src/reviewMath.js";
import { searchCovers } from "../client/src/searchCovers.js";
import { cleanCtaLine, ctaFor } from "./captionCtas.js";
import { pollenStatus, registerPollen, startPollenSync } from "./pollen.js";
import { registerRemix } from "./remix.js";
import { registerRegenerate } from "./regenerate.js";
import { draftStamp, registerDrafts } from "./drafts.js";
import { folderItems, foldersOf, registerFolders, skippedItems } from "./folders.js";
import { shuffleSong } from "./songPick.js";
import { registerBrand } from "./brand.js";
import { SONG_SOURCES, cleanHook, cleanSongFile, matchSongClip, registerSongs } from "./songs.js";
import { DATA_DIR, libraryDir, spaceFile, store, uploadsDir } from "./store.js";
import { accountCount, inSpace, isOwner, ownerOnly, registerAccounts, requireSession, sessionMiddleware } from "./accounts.js";
import { registerSymphony, startSymphony, symphonyStatus } from "./symphony.js";
import { createUpdater } from "./update.js";
import "../scripts/restore-brand.mjs"; // the bee and the wordmark are there even on a copy started without npm run setup (1.40.0)
import { apiNotFound, baseHeaders, catchAsync, errorHandler, keepRunning, photoHeaders, safeName, signInLimit, uploadFilter } from "./safety.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const BOOT = randomUUID(); // changes on every start, so the page can tell the new version is up
const updater = createUpdater({ root: ROOT, dataDir: DATA_DIR });
const app = express();
app.disable("x-powered-by");
catchAsync(app); // a route that fails after an await answers with an error and the app keeps running (1.40.0)
keepRunning();
app.use(baseHeaders);
app.use(express.json({ limit: "10mb" }));
// Accounts (1.15.0): who is signed in, and every request after this runs in that account's space. Personal calls and
// photos need a session; the session, the update status and a health check without personal data answer without one.
app.use(sessionMiddleware);
app.use(requireSession);
app.use(draftStamp); // Drafts (1.40.0 part 69): her changes stamp the cover
app.post("/api/session", signInLimit()); // a cap on sign-ins per address (1.40.0)
registerAccounts(app);

const multerUpload = multer({
  storage: multer.diskStorage({
    destination: (req, _file, cb) => cb(null, uploadsDir(req.space)), // each account's photos in its own folder (1.15.0)
    filename: (_req, file, cb) => cb(null, `${Date.now()}-${safeName(file.originalname)}`),
  }),
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: uploadFilter, // photos and videos only (1.40.0)
});
// multer finishes the upload outside the request's space, so the route after it is handed back to the account's space.
const upload = { single: (f) => inSpace(multerUpload.single(f)), array: (f, n) => inSpace(multerUpload.array(f, n)) };

// ---------- Health + grievances: the creator's AI debugs from these ----------
// GET /api/health is the first thing their AI checks when something feels off.
// POST /api/grievances is the in-app "tell your AI what is wrong" box: the
// grievance lands in data/grievances.json with app context attached, and the
// creator's AI works it under the debugging protocol in AGENTS.md.
const grievancePath = () => spaceFile("grievances.json"); // each account's own (1.15.0)
function readGrievances() { try { return JSON.parse(readFileSync(grievancePath(), "utf8")); } catch { return []; } }
function saveGrievances(list) { writeFileSync(grievancePath(), JSON.stringify(list, null, 1)); }
// Signed out, health says only what the whole copy is (1.15.0): no covers, connectors or anything else of anyone's.
app.get("/api/health", (req, res) => {
  const v = updater.versionInfo();
  const copy = { ok: true, app: "ubee-cover-review", version: v.version, commit: v.commit, boot: BOOT, accounts: accountCount(), signedIn: Boolean(req.account) };
  if (!req.account) return res.json({ ...copy, signIn: "POST /api/session with { handle }, then send the token it answers as Authorization: Bearer <token>." });
  res.json({
    ...copy, account: req.account, owner: isOwner(req),
    items: { total: store.db.items.length, queue: store.db.items.filter((i) => i.status === "queue").length },
    connectors: store.settings.connectors, workspace: store.settings.workspace,
    pollen: (({ connected, revoked }) => ({ connected, revoked }))(pollenStatus()),
    symphony: (({ connected, revoked }) => ({ connected, revoked }))(symphonyStatus()),
    openGrievances: readGrievances().filter((g) => g.status === "open").length,
  });
});
app.get("/api/grievances", (_req, res) => res.json({ grievances: readGrievances() }));
app.post("/api/grievances", (req, res) => {
  const text = String(req.body.text || "").trim();
  if (!text) return res.status(400).json({ error: "Say what is wrong, in your own words." });
  const list = readGrievances();
  // Receipt: the creator gets proof the report landed, not silence.
  // receivedAt is ISO so the client can show the time as received.
  const receivedAt = new Date().toISOString();
  const g = { id: list.length + 1, text, status: "open", createdAt: Date.now(), receivedAt, context: req.body.context || null, resolution: null };
  list.push(g);
  saveGrievances(list);
  res.json({ ok: true, grievance: g, receipt: { id: g.id, receivedAt } });
});
app.post("/api/grievances/:id/resolve", (req, res) => {
  const list = readGrievances();
  const g = list.find((x) => x.id === Number(req.params.id));
  if (!g) return res.status(404).json({ error: "grievance not found" });
  g.status = "resolved";
  g.resolution = String(req.body.resolution || "");
  g.resolvedAt = Date.now();
  saveGrievances(list);
  res.json({ ok: true, grievance: g });
});

// ---------- Setup status: photos are the ONLY hard requirement ----------
app.get("/api/setup/status", (_req, res) => {
  const photoCount = store.db.items.length;
  res.json({
    readyToReview: photoCount > 0,
    photoCount,
    requirements: {
      photos: { required: true, satisfied: photoCount > 0, how: "Upload photos, or drop them in DUMP and sort." },
      google_drive: { required: false, status: store.settings.connectors.google_drive.status },
      spotify: { required: false, status: store.settings.connectors.spotify.status },
      instagram: { required: false, status: store.settings.connectors.instagram.status },
      pollen: { required: false, status: pollenStatus().connected ? "connected" : "not_connected", note: "uBee clients only" },
      symphony: { required: false, status: symphonyStatus().connected ? "connected" : "not_connected", note: "uBee clients only" },
    },
    voiceProfile: store.settings.voiceProfile,
    setupComplete: store.settings.setupComplete,
    counts: { ...Object.fromEntries(["queue", "approved", "cover", "rejected"].map((st) => [st, store.db.items.filter((i) => i.status === st).length])),
      skipped: skippedItems().length, ...Object.fromEntries(foldersOf().map((f) => [`folder:${f.id}`, folderItems(f).length])) },
    folders: foldersOf(),
    import: getImportStatus(),
  });
});
app.post("/api/setup/complete", (_req, res) => { store.settings.setupComplete = true; store.saveSettings(); res.json({ ok: true }); });

// ---------- Connectors ----------
app.get("/api/connectors", (_req, res) => res.json({ connectors: CONNECTORS, state: store.settings.connectors }));
app.get("/api/connectors/spotify/auth-url", (_req, res) => {
  const url = spotifyAuthUrl();
  if (!url) return res.status(400).json({ error: "SPOTIFY_CLIENT_ID is not set in .env yet. The creator's Muse sets this during Spotify setup." });
  res.json({ url });
});
app.post("/api/connectors/spotify/sync-library", (req, res) => {
  const tracks = Array.isArray(req.body.tracks) ? req.body.tracks : [];
  store.settings.spotifyLibrary = tracks.filter((t) => t && t.title).map((t) => ({ title: String(t.title), artist: String(t.artist || ""), previewUrl: String(t.previewUrl || ""), spotifyUrl: String(t.spotifyUrl || "") }));
  store.settings.connectors.spotify.status = "connected";
  store.saveSettings();
  res.json({ ok: true, count: store.settings.spotifyLibrary.length });
});
app.post("/api/connectors/instagram/consent", (req, res) => {
  store.settings.connectors.instagram.captionConsent = Boolean(req.body.captionConsent);
  if (req.body.handle) { store.settings.connectors.instagram.handle = String(req.body.handle); store.settings.connectors.instagram.status = "connected"; }
  store.saveSettings();
  res.json({ ok: true, instagram: store.settings.connectors.instagram });
});

// ---------- Drive folders + DUMP ----------
app.get("/api/drive/plan", (_req, res) => res.json(drivePlan()));
app.post("/api/drive/folders", async (_req, res) => {
  try { res.json(await createDriveFolders()); } catch (e) { res.status(502).json({ error: String(e.message || e) }); }
});
app.post("/api/drive/folders/confirm", (req, res) => {
  store.settings.connectors.google_drive = { status: "connected", rootFolderId: req.body.rootFolderId || null, folders: req.body.folders || {} };
  store.saveSettings();
  res.json({ ok: true });
});
app.post("/api/dump/sort", (_req, res) => {
  const moved = sortLocalDump();
  res.json({ ok: true, moved, message: moved.length ? "DUMP sorted. Images entered the review queue." : "DUMP was empty. Nothing to sort." });
});

// ---------- Review queue ----------
app.get("/api/items", (req, res) => {
  const status = req.query.status || "queue";
  burnSweep();
  if (status === "rejected") return res.json({ items: store.db.items.filter((i) => i.status === status).map((i) => ({ ...i, used: usedPhoto(i), burnsAt: usedPhoto(i) ? null
    : Math.max(Number(i.decidedAt) || 0, store.settings.burnClockFrom) + BURN_DAYS * 86400000 })) });
  // Skipped and her own folders (1.40.0 part 50): views over the covers, each cover still in its own list.
  if (status === "skipped") return res.json({ items: skippedItems() });
  if (String(status).startsWith("folder:")) {
    const f = foldersOf().find((x) => x.id === String(status).slice(7));
    return f ? res.json({ items: folderItems(f), folder: f }) : res.status(404).json({ error: "folder not found" });
  }
  if (status !== "queue") return res.json({ items: store.db.items.filter((i) => i.status === status) });
  // The queue reads in review order (1.20.1): a Drive batch sits at the front, in the order it was sent. A cover leads
  // only once its compose check passes (1.25.0, Arjang #1104): the rest wait behind, in their own order. The deck checks
  // the cover she's on and the next one ahead of time (1.21.0), and a rule change rechecks saved checks (1.13.9).
  // A skipped cover (1.32.0) sits after all of them, literally last, skips in the order they were made.
  // The deck's order (1.40.0 part 18): random by default, or recent, which is this order. Random shuffles the first two
  // groups by her seed and leaves skipped covers last.
  if (refillReturns()) store.saveDb();
  const queue = store.queueInOrder(), skipped = queue.filter((i) => i.skippedAt), rest = queue.filter((i) => !i.skippedAt);
  const passing = rest.filter((i) => composePasses(i.beacons)), waiting = rest.filter((i) => !composePasses(i.beacons));
  res.json({ items: orderDeck({ passing, waiting, skipped }, deckSettings(), { checked: (i) => rankedPicks(i).length > 0 }), order: deckOrderOf(store.settings) });
});
// The deck's order (1.40.0 part 18, room #1582 and #1583): random (the default) or recent, per account. Picking random
// makes a new shuffle every time; picking recent keeps the seed, so going back to random makes a new one anyway.
function deckSettings() {
  if (deckOrderOf(store.settings) === "random" && seedOf(store.settings) == null) {
    store.settings.deckOrder = { order: "random", seed: newSeed() };
    store.saveSettings();
  }
  return store.settings;
}
app.get("/api/settings/deck-order", (_req, res) => res.json({ order: deckOrderOf(deckSettings()) }));
app.post("/api/settings/deck-order", (req, res) => {
  const order = req.body?.order;
  if (!DECK_ORDERS.includes(order)) return res.status(400).json({ error: "Send order: random or recent." });
  store.settings.deckOrder = order === "random" ? { order, seed: newSeed() } : { ...(store.settings.deckOrder || {}), order };
  store.saveSettings();
  // Reshuffle (1.40.0 part 47, Arjang #1928): a new random order reshuffles every container, the skipped covers' spreads
  // too. Their 25-swipe wait stays. Approved and Rejected aren't in the deck, so they keep their order.
  let respread = 0;
  if (order === "random") {
    const queued = store.db.items.filter((i) => i.status === "queue");
    for (const i of queued) if (Number.isFinite(i.skipUntil)) { i.skipJitter = Math.floor(Math.random() * Math.max(1, queued.length - 1 - SKIP_GAP)); respread += 1; }
    if (respread) store.saveDb();
  }
  res.json({ order, respread });
});
// Skip (1.32.0, room #1248, Quill #1249, the original's skipCover): a queued cover goes to the very end of the queue. Only
// its place moves: skippedAt marks it and its review time goes after every queued cover's. A decision clears the mark.
// The third container (1.40.0 part 48, Arjang #1928, #1933, call 25; part 49, #1940): Approved and Skipped. A skip waits
// as itself (part 45). An approved photo comes back as a new copy of its cover, with a newly matched quote and song, once
// she has swiped at least 25 covers since she approved it; the copy then joins the shuffle like any other cover. Every
// cover that isn't Rejected or Used is in the deck this way, and never twice: an approved photo has one copy out at a
// time (the original is marked returned until that copy is decided), and no copy is made of a photo already queued.
function refillReturns() {
  if (process.env.COVER_REVIEW_NO_RETURNS === "1") return 0; // the smoke checks that count the queue turn it off
  const swipes = swipesOf(store.settings);
  const queuedPhotos = new Set(store.db.items.filter((i) => i.status === "queue").map((i) => i.imageUrl));
  const ready = store.db.items.filter((i) => i.status === "approved" && !i.returned && i.imageUrl && !queuedPhotos.has(i.imageUrl)
    && (Number.isFinite(i.decidedSwipe) ? i.decidedSwipe : 0) + SKIP_GAP <= swipes);
  let made = 0;
  for (const src of ready) {
    if (queuedPhotos.has(src.imageUrl)) continue; // two approved covers of one photo: one copy
    queuedPhotos.add(src.imageUrl);
    // The copy starts with no Symphony record (part 52, Symphony #2003): each pick is scored against its cover's quote,
    // and the copy gets a new quote, so the source's picks don't hold for it. Symphony scores the copy by its own id.
    const { pollenRequest, returned, returnCopyId, decidedSwipe, symphony, ...base } = revisionOf(src);
    const copy = store.addItem({ ...base, status: "queue", parentId: src.id, revision: (src.revision || 1) + 1, returnOf: src.id, note: "", slides: [] });
    // A newly matched quote: one from her list that isn't the one it had.
    for (let t = 0; t < 6; t++) {
      const q = suggestQuote({ ...copy, id: copy.id + Math.floor(Math.random() * 97) + 1 }, loadQuotes());
      if (q && q !== src.quote) { copy.quote = q; break; }
    }
    // A newly matched song from her songs list, never the one it had, until Symphony scores the copy.
    const sp = shuffleSong(copy);
    if (!sp.error) Object.assign(copy, sp.fields);
    src.returned = true;
    src.returnCopyId = copy.id;
    made += 1;
  }
  return made;
}
// Rejected (1.40.0 part 48, Arjang #1933, call 24): the Burn pile, the only one, and nothing in it comes back. Its covers
// are Used when their photo was used (approved once, a copy of an approved cover, or sent to Pollen): those are kept. The
// rest are Burnt and are deleted for good 30 days after the burn. For a cover rejected before this landed, the 30 days
// count from the day it landed (settings.burnClockFrom), so nothing old goes on day one. A Rewind before then brings it back.
const BURN_DAYS = 30;
export const usedPhoto = (i) => Boolean(i.approvedAt || i.returnOf != null || i.pollen || i.pollenReel || i.pollenStory);
function burnSweep() {
  if (!Number.isFinite(store.settings.burnClockFrom)) { store.settings.burnClockFrom = Date.now(); store.saveSettings(); }
  const from = store.settings.burnClockFrom, now = Date.now(), cut = BURN_DAYS * 86400000;
  const gone = store.db.items.filter((i) => i.status === "rejected" && !usedPhoto(i) && Math.max(Number(i.decidedAt) || 0, from) + cut <= now);
  if (!gone.length) return 0;
  const ids = new Set(gone.map((i) => i.id));
  store.db.items = store.db.items.filter((i) => !ids.has(i.id));
  // A burnt cover's own uploaded photo goes too, when no other cover uses it.
  for (const i of gone) {
    const url = String(i.imageUrl || "");
    if (!url.startsWith("/uploads/") || store.db.items.some((o) => o.imageUrl === url || (o.slides || []).some((sl) => sl.mediaUrl === url))) continue;
    try { rmSync(join(uploadsDir(), decodeURIComponent(url.slice(9))), { force: true }); } catch { /* already gone */ }
  }
  store.saveDb();
  return gone.length;
}
// Her swipes in the queue, counted per account (1.40.0 part 45): each approve, pass, burn or skip adds one. A skipped
// cover waits for 25 of them. Answers the count after this one.
function countSwipe() {
  store.settings.deckSwipes = swipesOf(store.settings) + 1;
  store.saveSettings();
  return store.settings.deckSwipes;
}
app.post("/api/items/:id/skip", (req, res) => {
  const item = store.getItem(req.params.id);
  if (!item) return res.status(404).json({ error: "item not found" });
  if (item.status !== "queue") return res.status(409).json({ error: "Only a cover in the queue can be skipped." });
  const times = store.db.items.filter((i) => i.status === "queue" && typeof i.reviewOrderAt === "number").map((i) => i.reviewOrderAt);
  // Where it was (1.40.0, room #1409, Quill #1410): read before it moves, so Rewind can put it back exactly there.
  const previous = { reviewOrderAt: typeof item.reviewOrderAt === "number" ? item.reviewOrderAt : null, skippedAt: typeof item.skippedAt === "number" ? item.skippedAt : null };
  previous.skipUntil = Number.isFinite(item.skipUntil) ? item.skipUntil : null;
  previous.skipJitter = Number.isFinite(item.skipJitter) ? item.skipJitter : null;
  item.reviewOrderAt = Math.max(Date.now(), ...times) + 1;
  item.skippedAt = Date.now();
  // Part 45 (Arjang #1916): shuffled back into the queue, never within 25 swipes. The skip counts as a swipe itself.
  const swipes = countSwipe();
  const others = times.length; // the other covers in the queue right now, about
  item.skipUntil = swipes + SKIP_GAP;
  item.skipJitter = Math.floor(Math.random() * Math.max(1, others - SKIP_GAP));
  store.saveDb();
  res.json({ item, previous, gap: SKIP_GAP });
});
// Unskip (1.40.0, Quill #1410 and #1415): a skipped cover goes back to the place it had, on the server, so the place holds
// after a reload. previous is what skip answered: its review time and its skip mark from before, each a number or null.
// Only a cover still in the queue moves, and nothing else about it changes.
app.post("/api/items/:id/unskip", (req, res) => {
  const item = store.getItem(req.params.id);
  if (!item) return res.status(404).json({ error: "item not found" });
  if (item.status !== "queue") return res.status(409).json({ error: "Only a cover in the queue can go back to its place." });
  const was = req.body?.previous ?? {};
  const time = (v) => (v == null ? null : Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : undefined);
  const at = time(was.reviewOrderAt), mark = time(was.skippedAt);
  if (at === undefined || mark === undefined) return res.status(400).json({ error: "Send previous as skip answered it." });
  if (at === null) delete item.reviewOrderAt; else item.reviewOrderAt = at;
  if (mark === null) delete item.skippedAt; else item.skippedAt = mark;
  // Its hold from before the skip goes back too (part 45); a skip from before part 45 answered none.
  const hold = (v) => (v == null ? null : Number.isFinite(Number(v)) ? Number(v) : null);
  if (hold(was.skipUntil) === null) { delete item.skipUntil; delete item.skipJitter; }
  else { item.skipUntil = hold(was.skipUntil); item.skipJitter = hold(was.skipJitter) ?? 0; }
  store.saveDb();
  res.json({ item });
});
// Rewind from Passed (1.40.0, room #1411, Quill #1412): the cover she passed on last comes back to the front of the queue.
// The server picks it, by when it was passed (then by number), so it works after a reload, after a list switch and from
// inside Passed, and pressing it again brings back the one before, until Passed is empty. Only a passed cover moves, so
// two presses at once can't bring the same cover back twice or touch an approved one.
app.post("/api/items/rewind", (_req, res) => {
  const passed = store.db.items.filter((i) => i.status === "rejected");
  const item = passed.sort((a, b) => (b.decidedAt || 0) - (a.decidedAt || 0) || b.id - a.id)[0];
  if (!item) return res.status(409).json({ error: "Rejected is empty. There's no cover to bring back.", empty: true });
  item.status = "queue";
  item.decidedAt = null;
  item.reviewOrderAt = store.frontTimes(1)[0];
  delete item.skippedAt;
  placeFront(item); // in a random deck it leads too (1.40.0 part 18)
  store.saveDb();
  res.json({ item, passedLeft: passed.length - 1 });
});
// Fresh songs and picks (1.40.0 part 51, Damiana via Rose #1997): the page asks, every 20 seconds while the deck is open,
// for the song, Symphony's pick and the quote of the cover she's on and the few after it, and swaps in what changed, so a
// pick that lands while she's reviewing just appears. ids: at most 20. Answers only covers that still exist.
const FRESH_FIELDS = ["status", "song", "songSource", "songFile", "songHook", "songSpotifyUrl", "songPreviewUrl", "symphony", "quote"];
app.post("/api/items/fresh", (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.slice(0, 20).map(Number).filter(Number.isInteger) : [];
  const items = ids.map((id) => store.getItem(id)).filter(Boolean)
    .map((i) => Object.fromEntries([["id", i.id], ...FRESH_FIELDS.map((k) => [k, i[k] ?? null])]));
  res.set("Cache-Control", "no-store");
  res.json({ items });
});
// Search every cover, in every list, by a word or a number (1.33.0, Arjang Nov 26).
app.get("/api/items/search", (req, res) => {
  res.json({ items: searchCovers(store.db.items, String(req.query.q ?? "").slice(0, 200)) });
});
app.post("/api/items/upload", upload.array("photos", 200), (req, res) => {
  const quotes = loadQuotes();
  const created = (req.files || []).map((f) => {
    const item = store.addItem({ title: f.originalname, imageUrl: `/uploads/${f.filename}`, source: "upload" });
    item.quote = suggestQuote(item, quotes);
    Object.assign(item, suggestSong(item));
    item.caption = generateCaption(item, store.settings.voiceProfile);
    item.captionSource = "placeholder"; // the offline draft; a model may replace it (1.9)
    store.saveDb();
    return item;
  });
  res.json({ ok: true, created });
});
app.post("/api/items/:id/decide", (req, res) => {
  const item = store.getItem(req.params.id);
  if (!item) return res.status(404).json({ error: "item not found" });
  const { decision, rating, note } = req.body || {};
  // "cover" (1.40.0 part 97, Arjang Dec 4): Quick Sort's swipe up puts a photo in Cover, a list of its own beside Queue
  // and Approved. A Cover photo is kept for a cover of its own: carousels draw from the queue and Approved only.
  if (!["approved", "cover", "rejected", "queue"].includes(decision)) return res.status(400).json({ error: "decision must be approved, cover, rejected or queue" });
  // Checked before anything changes (1.40.0): a rating that isn't a number used to save as nothing, without a word.
  if (rating != null && !Number.isFinite(Number(rating))) return res.status(400).json({ error: "rating must be a number from 1 to 10" });
  if (item.status === "queue" && decision !== "queue") item.decidedSwipe = countSwipe(); // a swipe out of the queue (part 45)
  if (decision === "approved" || item.status === "approved") item.approvedAt = item.approvedAt || (item.status === "approved" && item.decidedAt) || Date.now(); // its photo is used (part 48)
  item.status = decision;
  item.decidedAt = decision === "queue" ? null : Date.now();
  delete item.skippedAt; // a decided cover, or one sent back to the queue, isn't skipped any more (1.32.0)
  delete item.skipUntil; delete item.skipJitter;
  if (rating != null) item.rating = Math.max(1, Math.min(10, Number(rating)));
  if (note != null) item.note = String(note);
  store.saveDb();
  res.json({ item });
});
app.post("/api/items/:id/edit", (req, res) => {
  const item = store.getItem(req.params.id);
  if (!item) return res.status(404).json({ error: "item not found" });
  // Checked before anything changes, so a refused switch leaves the whole edit undone.
  const cta = req.body.cta == null || req.body.cta === "" ? null : ctaFor({ cta: req.body.cta }, store.settings.captionCtas || []);
  if (req.body.cta != null && req.body.cta !== "" && !cta) return res.status(400).json({ error: "That comment CTA isn't on your list. Ask your Muse to add it." });
  // A comment CTA line for this cover alone (1.36.0, Arjang Nov 26: tap the CTA to edit it), as { keyword, line }, under
  // the rules her saved lines follow. Null, or her saved line word for word, goes back to the saved line.
  let ctaLine;
  if (req.body.ctaLine !== undefined) {
    const keyword = String(req.body.ctaLine?.keyword ?? "").trim().toUpperCase();
    const saved = req.body.ctaLine === null ? null : ctaFor({ cta: keyword }, store.settings.captionCtas || []);
    if (req.body.ctaLine !== null && !saved) return res.status(400).json({ error: "That comment CTA isn't on your list. Ask your Muse to add it." });
    const clean = saved ? cleanCtaLine(keyword, req.body.ctaLine.line) : null;
    if (clean?.error) return res.status(400).json({ error: clean.error });
    ctaLine = clean && clean.line !== saved.line ? { keyword, line: clean.line } : null;
  }
  // A song clip sent back with a song (undo does this, 1.11) has to be a clip path in the songs folder, or a Symphony
  // clip ("symphony:<id>", 1.12, which Use on this cover sends too), with its hook.
  const clipSent = req.body.song != null && Object.prototype.hasOwnProperty.call(req.body, "songFile");
  const clip = clipSent && req.body.songFile != null ? cleanSongFile(req.body.songFile) : null;
  const hook = clip ? cleanHook(req.body.songHook) : null;
  if (clipSent && req.body.songFile != null && (!clip || !hook)) return res.status(400).json({ error: "That song clip isn't a clip in the songs folder or in Symphony." });
  for (const key of ["quote", "song", "caption", "note"]) if (req.body[key] != null) item[key] = String(req.body[key]);
  // A typed caption is hers and is never redrafted (1.9). Undo sends the source back with the words: one of the three
  // sources, or null for a row saved before sources existed.
  if (req.body.caption != null) {
    const src = req.body.captionSource;
    if (src === null) delete item.captionSource;
    else item.captionSource = ["placeholder", "model", "human"].includes(src) ? src : "human";
  }
  // A typed song has no preview and no Spotify link unless they come with it. Her Muse can attach a link on its own (v1.6).
  if (req.body.song != null) {
    item.songPreviewUrl = String(req.body.songPreviewUrl || ""); item.songSpotifyUrl = String(req.body.songSpotifyUrl || "");
    // 1.11: a song on the downloaded list gets its hook clip, any other song drops it. Undo sends the clip back as it was.
    if (clipSent) Object.assign(item, { songFile: clip, songHook: hook });
    else matchSongClip(item);
    if (SONG_SOURCES.includes(req.body.songSource)) item.songSource = req.body.songSource;
  } else if (req.body.songSpotifyUrl != null) item.songSpotifyUrl = String(req.body.songSpotifyUrl);
  if (req.body.regenerateCaption) { item.caption = generateCaption(item, store.settings.voiceProfile); item.captionSource = "placeholder"; }
  // The Comment CTA switch (1.10, renamed in 1.10.1): a keyword on the space's list turns it on, null turns it off.
  if (req.body.cta !== undefined) { if (cta) item.cta = cta.keyword; else delete item.cta; }
  if (ctaLine !== undefined) { if (ctaLine) item.ctaLine = ctaLine; else delete item.ctaLine; }
  // Shuffle (1.27.0, Quill #1119, Arjang #1092): a song matched to what the cover says, never one the cover has had.
  if (req.body.shuffleSong) {
    // With Symphony's ranked picks (1.40.0 part 32, Arjang #1741 item 4), shuffle steps to the next one down, highest
    // score first, back to the top after the last, so it only lands on confident picks. Undo puts the song back.
    const next = nextRankedPick(item);
    if (next) {
      Object.assign(item, { song: next.song, songSource: "downloaded", songPreviewUrl: "", songSpotifyUrl: next.spotifyUrl || "",
        songFile: next.clip ? cleanSongFile(next.clip) : null, songHook: next.clip && next.hook ? cleanHook(next.hook) : null });
    } else {
      const s = shuffleSong(item);
      if (s.error) { store.saveDb(); return res.status(409).json({ error: s.error }); }
      Object.assign(item, s.fields);
    }
  }
  if (req.body.shuffleQuote) item.quote = suggestQuote({ ...item, id: item.id + Math.floor(Math.random() * 13) + 1 }, loadQuotes());
  store.saveDb();
  res.json({ item });
});

// ---------- Quotes, songs, trending ----------
app.get("/api/quotes", (_req, res) => res.json({ quotes: loadQuotes(), defaultSource: "uBee default pack (Arjang Copy 2 stock), replace with data/quotes.json for a creator's own list" }));
app.get("/api/trending", (_req, res) => res.json(loadTrending()));
app.post("/api/trending/refresh", (req, res) => res.json({ ok: true, trending: saveTrending(req.body || {}) }));

// ---------- Voice profile ----------
app.post("/api/voice/samples", (req, res) => {
  if (!store.settings.connectors.instagram.captionConsent && req.body.source === "instagram") {
    return res.status(403).json({ error: "Caption consent is not recorded. Ask the creator first, then POST /api/connectors/instagram/consent." });
  }
  const samples = Array.isArray(req.body.samples) ? req.body.samples : [];
  store.db.voiceSamples.push(...samples.map(String));
  store.settings.voiceProfile = buildVoiceProfile(store.db.voiceSamples);
  store.saveDb(); store.saveSettings();
  res.json({ ok: true, voiceProfile: store.settings.voiceProfile });
});
app.get("/api/voice/profile", (_req, res) => res.json({ voiceProfile: store.settings.voiceProfile, sampleCount: store.db.voiceSamples.length }));

// ---------- Full feature set (editor, slides, story, ratings, verification) ----------
registerBrand(app); // her colors, the queue's text lock and her fonts (1.20.0)
registerFull(app, upload);
registerRemix(app); // the remix menu (1.17.0)
registerRegenerate(app, upload); // Regenerate in the photo editor (1.40.0 part 64): Higgsfield Soul 2, 8 at a time
registerDrafts(app); // Drafts (1.40.0 part 69, call 51)
registerFolders(app); // Skipped, her own folders and saved keywords (1.40.0 part 50)

// ---------- Downloaded songs: Symphony's folder of hook clips (1.11) ----------
app.post("/api/songs/folder", ownerOnly); // the copy's shared music library: only its owner changes it (1.15.0)
registerMusic(app); // her own Save and Hide on top of it (1.15.0)
registerSongs(app);

// ---------- Symphony online: its songs and hook clips with a Symphony code (1.12) ----------
app.post("/api/connectors/symphony", ownerOnly);
registerSymphony(app);
startSymphony();

// ---------- Chats: the DM reply simulator. Her Muse drafts and sends (1.14) ----------
registerDm(app);

// ---------- Pollen: approved covers go out through uBee's publisher (uBee clients only) ----------
registerPollen(app);
startPollenSync();

// ---------- Updates: check on start and every 2 minutes; apply at a quiet moment (1.13.10) or on UPDATE NOW ----------
// Signed out, it leaves out where a saved patch sits on this computer (1.40.0): the sign-in screen only needs the rest.
app.get("/api/update", (req, res) => {
  const s = { ...updater.status(), boot: BOOT }; // boot: a page sees the app restart (1.13.10)
  if (!req.account) { s.savedPatch = null; if (s.lastUpdate) s.lastUpdate = { ...s.lastUpdate, savedPatch: null }; }
  res.json(s);
});
// The page's word on her (1.13.10): busy while an editor, a sheet or a text box is open, and how long since her last tap,
// key, scroll or wheel. The updater waits for a quiet minute before it updates on its own. Odd values only delay it.
app.post("/api/activity", (req, res) => {
  const b = req.body || {};
  updater.noteActivity({ busy: b.busy === true, idleMs: Number.isFinite(b.idleMs) ? b.idleMs : 0 });
  res.json({ ok: true });
});
app.post("/api/update/check", async (_req, res) => res.json(await updater.check()));
app.post("/api/update/apply", (_req, res) => {
  const s = updater.status();
  if (s.state === "updating" || s.state === "restarting") return res.json({ ok: true, state: s.state });
  updater.apply().catch((e) => console.error("update failed:", e));
  res.json({ ok: true, state: "updating" });
});
if (process.env.COVER_REVIEW_NO_UPDATE_LOOP !== "1") updater.start();

// ---------- Static: uploads, library, brand, built client ----------
// A photo's address opens only in its own account's space (1.15.0): the same file name in another account isn't there.
const statics = new Map();
const staticIn = (dir) => { if (!statics.has(dir)) statics.set(dir, express.static(dir)); return statics.get(dir); };
// Her files are only ever shown as photos, videos or downloads, never run as a page (1.40.0).
app.use("/uploads", photoHeaders, (req, res, next) => staticIn(uploadsDir(req.space))(req, res, next));
app.use("/api/library", photoHeaders, (req, res, next) => staticIn(libraryDir(req.space))(req, res, next));
app.use("/brand", express.static(join(ROOT, "public", "brand")));
const clientDist = join(ROOT, "client", "dist");
if (existsSync(clientDist)) app.use(express.static(clientDist));
app.use("/api", apiNotFound);
app.use(errorHandler); // last: every failure answers JSON in plain words (1.40.0)

// After an update the new copy starts while the old one is still letting go of the port.
const port = Number(process.env.PORT || 4173);
function listen(attempt = 0) {
  const server = app.listen(port, () => console.log(`uBee Cover Review running at http://localhost:${port}`));
  server.on("error", (e) => {
    if (e.code === "EADDRINUSE" && attempt < 40) setTimeout(() => listen(attempt + 1), 500);
    else throw e;
  });
}
listen();
