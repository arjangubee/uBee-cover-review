// All covers' folders (1.40.0 part 50, Damiana via Rose #1989): Queue, Approved, Skipped and Rejected, plus folders she
// makes herself. A folder of hers has a name and keywords; it holds every cover that matches any of its keywords (the
// same match Search uses), best match first, and never a Rejected one. Her saved search keywords live here too, and the
// seed tags Search suggests: emotions, then words from the photos, the quotes and the songs.
import { randomUUID } from "node:crypto";
import { searchScore } from "../client/src/searchCovers.js";
import { store } from "./store.js";

const clip = (v, n) => String(v ?? "").trim().slice(0, n);
export const foldersOf = () => (Array.isArray(store.settings.coverFolders) ? store.settings.coverFolders : []);
const keywordsOf = (f) => String(f.keywords || "").split(/[,\n;]+/).map((k) => k.trim()).filter(Boolean).slice(0, 40);

/** The covers in one of her folders: any keyword matches; more keywords matched comes first. Never Rejected. */
export function folderItems(folder) {
  const keys = keywordsOf(folder);
  if (!keys.length) return [];
  return store.db.items.filter((i) => i.status !== "rejected")
    .map((i) => ({ i, hits: keys.filter((k) => searchScore(i, k) > 0).length }))
    .filter((x) => x.hits > 0)
    .sort((a, b) => b.hits - a.hits || a.i.id - b.i.id)
    .map((x) => x.i);
}
/** Skipped: queued covers with a skip on them, the newest skip first. */
export const skippedItems = () => store.db.items.filter((i) => i.status === "queue" && i.skippedAt).sort((a, b) => b.skippedAt - a.skippedAt);

const EMOTIONS = ["happy", "joy", "love", "calm", "peace", "cozy", "playful", "confident", "grateful", "hopeful", "romantic", "dreamy",
  "free", "proud", "sad", "lonely", "moody", "angry", "tired", "nostalgic", "excited", "brave", "soft", "strong", "kind", "wild"];
const STOP = new Set("a an the and or but of to in on at by for with from as is are was were be been it its this that these those her his their my your our i you we they she he me us them not no so very just into over under up down out off then than there here what who when where why how all any some more most can will would could should do does did have has had about after before while also only own same such too again".split(" "));
const words = (t) => String(t ?? "").toLowerCase().match(/[a-z']{3,}/g) || [];
function top(texts, n, keep = () => true) {
  const count = new Map();
  for (const t of texts) for (const w of new Set(words(t))) if (!STOP.has(w) && keep(w)) count.set(w, (count.get(w) || 0) + 1);
  return [...count].filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n).map(([w]) => w);
}
/** Search's seed tags, from her own covers: emotions found in them, then photo words (things and actions), quote words, artists. */
export function seedTags() {
  const live = store.db.items.filter((i) => i.status !== "rejected");
  const all = live.map((i) => [i.description, i.quote, i.song, i.title].join(" ").toLowerCase()).join(" ");
  // Artists whole ("Billie Eilish", not "billie" and "eilish"), the ones on two covers or more.
  const byArtist = new Map();
  for (const i of live) { const a = String(i.song || "").split(" - ")[0].trim(); if (a && a !== i.song) byArtist.set(a, (byArtist.get(a) || 0) + 1); }
  const artists = [...byArtist].filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 10).map(([a]) => a);
  const feel = new Set(EMOTIONS);
  return {
    emotions: EMOTIONS.filter((e) => all.includes(e)).slice(0, 14),
    things: top(live.map((i) => i.description), 14, (w) => !w.endsWith("ing") && !feel.has(w)),
    actions: top(live.map((i) => i.description), 10, (w) => w.endsWith("ing")),
    quotes: top(live.map((i) => i.quote), 10),
    songs: artists,
  };
}

export function registerFolders(app) {
  app.get("/api/folders", (_req, res) => res.json({ folders: foldersOf().map((f) => ({ ...f, count: folderItems(f).length })) }));
  app.post("/api/folders", (req, res) => {
    const name = clip(req.body?.name, 40), keywords = clip(req.body?.keywords, 1000);
    if (!name) return res.status(400).json({ error: "Give the folder a name." });
    if (!keywords) return res.status(400).json({ error: "Add a keyword or two, so the folder knows which covers go in it." });
    if (foldersOf().length >= 30) return res.status(409).json({ error: "That's 30 folders, the most there can be. Remove one first." });
    const folder = { id: randomUUID().slice(0, 8), name, keywords, createdAt: Date.now() };
    store.settings.coverFolders = [...foldersOf(), folder];
    store.saveSettings();
    res.json({ folder: { ...folder, count: folderItems(folder).length } });
  });
  app.put("/api/folders/:id", (req, res) => {
    const f = foldersOf().find((x) => x.id === req.params.id);
    if (!f) return res.status(404).json({ error: "folder not found" });
    if (req.body?.name !== undefined) { const n = clip(req.body.name, 40); if (!n) return res.status(400).json({ error: "Give the folder a name." }); f.name = n; }
    if (req.body?.keywords !== undefined) { const k = clip(req.body.keywords, 1000); if (!k) return res.status(400).json({ error: "Add a keyword or two." }); f.keywords = k; }
    store.saveSettings();
    res.json({ folder: { ...f, count: folderItems(f).length } });
  });
  app.delete("/api/folders/:id", (req, res) => {
    const before = foldersOf().length;
    store.settings.coverFolders = foldersOf().filter((x) => x.id !== req.params.id);
    if (store.settings.coverFolders.length === before) return res.status(404).json({ error: "folder not found" });
    store.saveSettings();
    res.json({ ok: true }); // the covers stay where they are; a folder only shows them
  });
  // Saved keywords for Search: a chip each, until she taps its x.
  const saved = () => (Array.isArray(store.settings.savedKeywords) ? store.settings.savedKeywords : []);
  app.get("/api/search/keywords", (_req, res) => res.json({ keywords: saved() }));
  app.post("/api/search/keywords", (req, res) => {
    const k = clip(req.body?.keyword, 60).toLowerCase();
    if (!k) return res.status(400).json({ error: "Type a keyword to save." });
    store.settings.savedKeywords = [...saved().filter((x) => x !== k), k].slice(-40);
    store.saveSettings();
    res.json({ keywords: store.settings.savedKeywords });
  });
  app.delete("/api/search/keywords", (req, res) => {
    const k = clip(req.query?.keyword ?? req.body?.keyword, 60).toLowerCase();
    store.settings.savedKeywords = saved().filter((x) => x !== k);
    store.saveSettings();
    res.json({ keywords: store.settings.savedKeywords });
  });
  app.get("/api/search/tags", (_req, res) => res.json(seedTags()));
}
