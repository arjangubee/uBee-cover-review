// Regenerate (1.40.0 part 64, Arjang Nov 29 item 29, call 46): her prompt goes to Higgsfield's Soul 2 with the creator's
// Soul ID, as 8 new photos. They're made in the background while she keeps working; the cover's slide marker glows until
// they're ready. She picks any of the 8 and each joins the carousel at once, then is Pressure-Washed (every bit of
// metadata off, a random name) and quietly swapped in for the temporary copy.
//
// The Higgsfield API is its own product with its own prepaid balance (a website plan doesn't cover it), and it only takes a
// Soul ID trained in the same API account. Both live in the space's secrets, never in a file or a message:
//   HF_API_KEY_ID, HF_API_KEY_SECRET  the API key
//   HIGGSFIELD_SOUL_ID                the creator's Soul 2 ID on that API account
// HIGGSFIELD_API_URL points somewhere else for tests. Images are made at 720p, the API's cheapest size.
// Connect Higgsfield (1.40.0 part 85, call 46 path 2): or the owner pastes the key and the Soul 2 ID into the app
// (POST /api/connectors/higgsfield). The key is checked with Higgsfield first (a request that doesn't exist: a key it knows
// gets 404, any other key 401, and no photo is made). The three are kept in settings.higgsfield { keyId, keySecret, soulId },
// take over from the secrets, and no endpoint ever answers with them.
//
// Her words, her template (part 74, Arjang Nov 29 3:29 PM): Make 8 sends her plain request to regen-fill first, which
// fills her prompt template's blanks (regenFill.js), then sends the filled prompt here.

import { existsSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { currentSpace, store, uploadsDir } from "./store.js";
import { CAROUSEL_MAX } from "./full.js";
import { fetchPhoto } from "./safety.js";
import { pressureWash, washedName, imageKind } from "./pressureWash.js";
import { DEFAULT_BANK, DEFAULT_TEMPLATE, cleanBank, regenFillPrompt, slotsOf, templateFill, templateProblem } from "./regenFill.js";

const API = () => String(process.env.HIGGSFIELD_API_URL || "https://api.higgsfield.ai").replace(/\/+$/, "");
const MODEL = "higgsfield-ai/soul/v2/standard";
const COUNT = 8, BATCH = 4; // the API makes 1 or 4 at a time, so 8 is two requests of 4
const POLL_MS = Number(process.env.COVER_REVIEW_REGEN_POLL_MS || 3000);
const GIVE_UP_MS = 10 * 60 * 1000;
const RATIOS = { "9:16": 9 / 16, "3:4": 3 / 4, "2:3": 2 / 3, "1:1": 1, "4:3": 4 / 3, "3:2": 3 / 2, "16:9": 16 / 9 };

const saved = () => (store.settings.higgsfield && typeof store.settings.higgsfield === "object" ? store.settings.higgsfield : {});
const creds = () => {
  const h = saved();
  const [a, b] = h.keyId && h.keySecret ? [h.keyId, h.keySecret] : [process.env.HF_API_KEY_ID, process.env.HF_API_KEY_SECRET];
  const id = String(a || "").trim(), secret = String(b || "").trim();
  return id && secret ? `Key ${id}:${secret}` : null;
};
const soulId = () => String(saved().soulId || process.env.HIGGSFIELD_SOUL_ID || "").trim() || null;

/** The API's nearest shape to the photo's (width over height). */
export function nearestRatio(aspect) {
  const a = Number(aspect);
  if (!(a > 0)) return "3:4";
  return Object.entries(RATIOS).sort((x, y) => Math.abs(Math.log(x[1] / a)) - Math.abs(Math.log(y[1] / a)))[0][0];
}

/** Whether Regenerate can run here, and about how long it takes. Never says the key or the Soul ID. */
export function regenStatus() {
  const s = store.shared?.regenTimes || [];
  const avg = s.length ? Math.round(s.reduce((a, b) => a + b, 0) / s.length / 1000) : 45;
  const h = saved();
  return {
    ready: Boolean(creds() && soulId()),
    connected: Boolean(h.keyId && h.keySecret && h.soulId), // pasted into the app (part 85), not the space's secrets
    keySet: Boolean(creds()),
    soulSet: Boolean(soulId()),
    etaSeconds: Math.max(15, avg),
    problem: !creds() ? "Regenerate needs a Higgsfield API key. Connect Higgsfield with the key from console.higgsfield.ai."
      : !soulId() ? "Regenerate needs her Soul 2 ID from the same Higgsfield API account. Connect Higgsfield to add it." : null,
  };
}

const TOKEN = /^[\x21-\x7e]{4,300}$/; // a key ID, a secret or a Soul ID: printable, no spaces
const NO_REQUEST = "00000000-0000-4000-8000-000000000000";
const refused = (status, message) => Object.assign(new Error(message), { status });

/** Checks the pasted key with Higgsfield, then keeps the key and the Soul 2 ID. Answers the status, never the key. */
export async function connectHiggsfield(body = {}) {
  const keyId = String(body.keyId ?? "").trim(), keySecret = String(body.keySecret ?? "").trim(), soul = String(body.soulId ?? "").trim();
  if (!keyId || !keySecret || !soul) throw refused(400, "Paste all three: the API key ID, its secret and the Soul 2 ID.");
  if (![keyId, keySecret, soul].every((x) => TOKEN.test(x))) throw refused(400, "That doesn't look like a Higgsfield key. Copy it again from console.higgsfield.ai, with no spaces.");
  let r;
  try {
    r = await fetch(`${API()}/requests/${NO_REQUEST}/status`, { headers: { Authorization: `Key ${keyId}:${keySecret}`, Accept: "application/json" },
      signal: AbortSignal.timeout(15000) });
  } catch { throw refused(502, "Higgsfield didn't answer. Try again in a minute."); }
  if (r.status === 401 || r.status === 403) throw refused(400, "Higgsfield didn't accept that key. Check the key ID and its secret at console.higgsfield.ai.");
  if (r.status !== 404 && !r.ok) throw refused(502, `Higgsfield answered ${r.status}. Try again in a minute.`);
  store.settings.higgsfield = { keyId, keySecret, soulId: soul, connectedAt: Date.now() };
  store.saveSettings();
  return regenStatus();
}

export function disconnectHiggsfield() {
  delete store.settings.higgsfield;
  store.saveSettings();
  return regenStatus();
}

async function hf(path, init = {}) {
  const auth = creds();
  const r = await fetch(path.startsWith("http") ? path : `${API()}/${path}`, {
    ...init, headers: { Authorization: auth, "Content-Type": "application/json", Accept: "application/json", ...(init.headers || {}) },
    signal: AbortSignal.timeout(30000),
  });
  let body = null;
  try { body = await r.json(); } catch { /* not JSON */ }
  if (!r.ok) {
    const why = body?.detail || body?.error || body?.message || `Higgsfield answered ${r.status}`;
    throw new Error(r.status === 401 || r.status === 403 ? "Higgsfield didn't accept the API key." : r.status === 402 ? "The Higgsfield API balance is empty. Top it up at console.higgsfield.ai." : String(why));
  }
  return body || {};
}

const statusUrl = (req) => req.status_url || `${API()}/requests/${req.request_id}/status`;
const imagesOf = (body) => (Array.isArray(body?.images) ? body.images : []).map((x) => (typeof x === "string" ? x : x?.url)).filter((u) => /^https?:\/\//i.test(String(u || "")));

// Her prompt template and its bank (part 74): her Muse saves them; until then the generic ones in regenFill.js.
export const regenTemplate = () => String(store.settings.regenTemplate || "").trim() || DEFAULT_TEMPLATE;
export const regenBank = () => ({ ...DEFAULT_BANK, ...cleanBank(store.settings.regenBank) });

/** Starts 8 photos for a cover. Answers the cover's regen record. `ask` is her own words when the prompt was filled from
 * her template (part 74), and `enhance` turns on Higgsfield's prompt enhance, which the offline fill asks for. */
export async function startRegen(item, { prompt, aspect, ask, enhance, source }) {
  const st = regenStatus();
  if (!st.ready) { const e = new Error(st.problem); e.status = 409; throw e; }
  const text = String(prompt || "").trim().slice(0, 1500);
  if (text.length < 3) { const e = new Error("Write what the new photos should show."); e.status = 400; throw e; }
  if (item.regen?.status === "running") { const e = new Error("New photos for this cover are already on their way."); e.status = 409; throw e; }
  const ratio = nearestRatio(aspect);
  const input = { prompt: text, custom_reference_id: soulId(), custom_reference_strength: 1, batch_size: BATCH, resolution: "720p", aspect_ratio: ratio, enhance_prompt: enhance === true };
  const requests = [];
  for (let n = 0; n < COUNT / BATCH; n += 1) {
    const body = await hf(MODEL, { method: "POST", body: JSON.stringify(input) });
    requests.push({ request_id: body.request_id, status_url: body.status_url || null, status: body.status || "queued", images: [] });
  }
  const words = String(ask ?? "").trim().slice(0, 1500);
  item.regen = { id: `rg-${Date.now()}`, status: "running", prompt: text, ask: words || null, promptSource: ["model", "template"].includes(source) ? source : null,
    enhanced: enhance === true, ratio, startedAt: Date.now(), eta: st.etaSeconds, requests, images: [], picked: [], error: null };
  store.saveDb();
  watch(item.id);
  return item.regen;
}

// Polls Higgsfield for a cover's photos until each request is done, in the space it started in (timers keep the space).
const watching = new Set();
function watch(id) {
  const key = `${currentSpace()}:${id}`;
  if (watching.has(key)) return;
  watching.add(key);
  const tick = async () => {
    const item = store.getItem(id);
    const rg = item?.regen;
    if (!rg || rg.status !== "running") { watching.delete(key); return; }
    try {
      for (const req of rg.requests.filter((r) => !["completed", "failed", "nsfw", "canceled", "cancelled"].includes(r.status))) {
        const body = await hf(statusUrl(req));
        req.status = String(body.status || req.status);
        if (req.status === "completed") req.images = imagesOf(body);
      }
    } catch (e) { rg.lastPollError = e.message; }
    const done = rg.requests.every((r) => ["completed", "failed", "nsfw", "canceled", "cancelled"].includes(r.status));
    const late = Date.now() - rg.startedAt > GIVE_UP_MS;
    if (done || late) {
      rg.images = rg.requests.flatMap((r) => r.images).slice(0, COUNT).map((url, i) => ({ n: i + 1, url }));
      rg.status = rg.images.length ? "ready" : "failed";
      rg.error = rg.images.length ? null : late ? "Higgsfield took too long. Try again." : rg.requests.some((r) => r.status === "nsfw") ? "Higgsfield held these photos back. Try a different prompt." : "Higgsfield couldn't make the photos. Try again.";
      rg.readyAt = Date.now();
      if (rg.images.length) {
        const times = [...(store.shared.regenTimes || []), rg.readyAt - rg.startedAt].slice(-10);
        store.shared.regenTimes = times;
        store.saveShared();
      }
      store.saveDb();
      watching.delete(key);
      return;
    }
    store.saveDb();
    setTimeout(tick, POLL_MS);
  };
  setTimeout(tick, POLL_MS);
}

/** Picks: each chosen photo joins the carousel right away as a temporary copy, then is washed and swapped in. */
export async function pickRegen(item, ns) {
  const rg = item.regen;
  if (!rg || rg.status !== "ready") { const e = new Error("There are no new photos to pick yet."); e.status = 409; throw e; }
  const want = [...new Set((Array.isArray(ns) ? ns : []).map(Number))].map((n) => rg.images.find((x) => x.n === n)).filter(Boolean);
  if (!want.length) { const e = new Error("Pick one or more of the new photos."); e.status = 400; throw e; }
  const active = (item.slides || []).filter((s) => !s.deletedAt).length;
  const room = CAROUSEL_MAX - 1 - active;
  if (want.length > room) { const e = new Error(room > 0 ? `A carousel holds ${CAROUSEL_MAX} photos. This one has room for ${room} more.` : `A carousel holds ${CAROUSEL_MAX} photos, and this one is full.`); e.status = 409; throw e; }
  const dir = uploadsDir();
  const got = [];
  for (const img of want) {
    const r = await fetchPhoto(img.url).catch(() => null);
    if (!r?.ok) { const e = new Error(`New photo ${img.n} didn't come through. Try again.`); e.status = 502; throw e; }
    const buf = Buffer.from(await r.arrayBuffer());
    const kind = imageKind(buf);
    if (!kind) { const e = new Error(`New photo ${img.n} isn't a photo.`); e.status = 502; throw e; }
    const temp = `wash-${randomName()}.${kind}`;
    writeFileSync(join(dir, temp), buf);
    got.push({ img, temp, buf });
  }
  item.slides = item.slides || [];
  const ats = [];
  for (const g of got) {
    item.slides.push({ mediaUrl: `/uploads/${g.temp}`, mediaType: "image", title: "new photo", generated: true, washing: true,
      position: active + ats.length, deletedAt: null });
    ats.push(item.slides.length - 1);
    rg.picked = [...new Set([...(rg.picked || []), g.img.n])];
  }
  store.saveDb();
  // The wash, a moment later: the temporary copy is swapped for the clean one without a step for Undo.
  setTimeout(() => {
    const fresh = store.getItem(item.id);
    got.forEach((g, i) => {
      const slide = fresh?.slides?.[ats[i]];
      try {
        const { buf, ext } = pressureWash(g.buf);
        const name = washedName(ext);
        writeFileSync(join(dir, `${name}.tmp`), buf);
        renameSync(join(dir, `${name}.tmp`), join(dir, name));
        if (slide && slide.mediaUrl === `/uploads/${g.temp}`) { slide.mediaUrl = `/uploads/${name}`; delete slide.washing; slide.washedAt = Date.now(); }
        else rmSync(join(dir, name), { force: true }); // the slide moved on meanwhile
      } catch (e) {
        if (slide) { slide.washing = false; slide.washError = e.message; }
      }
      if (existsSync(join(dir, g.temp)) && slide?.mediaUrl !== `/uploads/${g.temp}`) rmSync(join(dir, g.temp), { force: true });
    });
    store.saveDb();
  }, Number(process.env.COVER_REVIEW_WASH_DELAY_MS || 50));
  return { item, ats };
}

const randomName = () => Math.random().toString(36).slice(2, 12);

/** Done with these photos: the marker stops glowing. */
export function clearRegen(item) {
  if (item.regen?.status === "running") { const e = new Error("They're still on their way."); e.status = 409; throw e; }
  delete item.regen;
  store.saveDb();
  return item;
}

export function registerRegenerate(app) {
  const fail = (res, e) => res.status(e.status || 502).json({ error: e.message });
  const itemOf = (req, res) => {
    const item = store.getItem(req.params.id);
    if (!item) { res.status(404).json({ error: "item not found" }); return null; }
    return item;
  };
  app.get("/api/regen/status", (_req, res) => res.json(regenStatus()));
  app.post("/api/connectors/higgsfield", async (req, res) => {
    try { res.json(await connectHiggsfield(req.body || {})); } catch (e) { fail(res, e); }
  });
  app.delete("/api/connectors/higgsfield", (_req, res) => res.json(disconnectHiggsfield()));
  // Her prompt template (part 74). Her Muse saves it with a bank of choices per blank: { template, bank } or { reset: true }.
  const templateState = () => ({ template: regenTemplate(), slots: slotsOf(regenTemplate()), bank: regenBank(), custom: Boolean(String(store.settings.regenTemplate || "").trim()) });
  app.get("/api/settings/regen-template", (_req, res) => res.json(templateState()));
  app.post("/api/settings/regen-template", (req, res) => {
    const b = req.body || {};
    if (b.reset === true) { delete store.settings.regenTemplate; delete store.settings.regenBank; store.saveSettings(); return res.json(templateState()); }
    if (b.template != null) {
      const why = templateProblem(b.template);
      if (why) return res.status(400).json({ error: why });
      store.settings.regenTemplate = String(b.template).trim();
    }
    if (b.bank != null) store.settings.regenBank = cleanBank(b.bank);
    store.saveSettings();
    res.json(templateState());
  });
  // What a model outside the server is asked, to fill her template from her words.
  app.get("/api/items/:id/regen-prompt", (req, res) => {
    const item = itemOf(req, res); if (!item) return;
    const ask = String(req.query.ask || "").slice(0, 1500);
    res.json({ prompt: regenFillPrompt(ask, { template: regenTemplate(), bank: regenBank(), description: String(item.description ?? "") }), template: regenTemplate(), imageUrl: item.imageUrl });
  });
  // Make 8 asks here first with her words (part 74). This server has no model, so it fills her template by word match
  // and asks Higgsfield to enhance the prompt. A space with a model maps regen-fill to its model call with regenFillPrompt,
  // gives it a few seconds, and answers { prompt, source: "model", enhance: false } when regenPromptProblems finds nothing
  // wrong, falling back to this fill otherwise. It saves nothing: the prompt goes to POST /regen next.
  app.post("/api/items/:id/regen-fill", (req, res) => {
    const item = itemOf(req, res); if (!item) return;
    const ask = String(req.body?.ask ?? "").trim().slice(0, 1500);
    if (ask.length < 3) return res.status(400).json({ error: "Write what the new photos should show." });
    const { prompt, slots } = templateFill(ask, { template: regenTemplate(), bank: regenBank() });
    res.json({ prompt, slots, source: "template", enhance: true });
  });
  // Asked while they're on their way, it also makes sure they're being watched (after a restart, say).
  app.get("/api/items/:id/regen", (req, res) => {
    const item = itemOf(req, res); if (!item) return;
    if (item.regen?.status === "running") watch(item.id);
    res.json({ regen: item.regen || null, slides: item.slides || [] });
  });
  app.post("/api/items/:id/regen", async (req, res) => {
    const item = itemOf(req, res); if (!item) return;
    try { res.json({ item, regen: await startRegen(item, req.body || {}) }); } catch (e) { fail(res, e); }
  });
  app.post("/api/items/:id/regen/pick", async (req, res) => {
    const item = itemOf(req, res); if (!item) return;
    try { const r = await pickRegen(item, req.body?.picks); res.json({ item: r.item, ats: r.ats }); } catch (e) { fail(res, e); }
  });
  app.post("/api/items/:id/regen/clear", (req, res) => {
    const item = itemOf(req, res); if (!item) return;
    try { res.json({ item: clearRegen(item) }); } catch (e) { fail(res, e); }
  });
}
