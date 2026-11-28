// Her voice from an endpoint (1.40.0 part 23, room #1643 to #1652). Arjang moved Damiana's DM voice onto Rune's engine:
// it drafts from her own real replies and is scored, where the Muse writes from notes about her. This connects a copy to
// such an endpoint. It's off until her copy connects it, and nothing leaves the server before that.
//
// Connecting makes a key here (32 random bytes) and keeps it in this account's settings, like the Pollen code: never in a
// file in the repo, the page, a log or a message. The answer gives only its SHA-256, which the endpoint registers.
// With it on, every DM waiting for a draft goes to the endpoint (part 33, Arjang): the last 25 messages (her side and
// theirs, oldest first, ending on theirs), what she asked for (intent), their name and one line on who they are to her. Nothing from her voice profile
// is sent. The bubbles come back as her draft, held to her !! rule and stamped with the engine's version, for her to
// review like any other. Any failure, or 25
// seconds with no answer, leaves the DM waiting, and her Muse drafts it as before. Comments and deterrence stay with her
// Muse (Rune #1649: the engine is tuned on DMs).
import { createHash, randomBytes } from "node:crypto";
import { currentSpace, runIn, store } from "./store.js";

const TIMEOUT_MS = Number(process.env.COVER_REVIEW_VOICE_TIMEOUT_MS) > 0 ? Number(process.env.COVER_REVIEW_VOICE_TIMEOUT_MS) : 25_000;
const HOLD_MS = 60_000; // a DM the endpoint is drafting isn't handed to her Muse for this long
const AT_ONCE = 3;
const running = new Set();
// Only for tests: origins that may be plain http (a stand-in endpoint on this computer). Real endpoints are https.
const testOrigins = new Set(String(process.env.COVER_REVIEW_VOICE_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean));

const sha256 = (s) => createHash("sha256").update(s).digest("hex");
const conf = () => (store.settings.voiceEndpoint && typeof store.settings.voiceEndpoint === "object" ? store.settings.voiceEndpoint : null);
export const voiceOn = () => Boolean(conf()?.url && conf()?.key);

/** What the page and her Muse may see: never the key itself. */
export function voiceStatus() {
  const c = conf();
  if (!c?.url) return { connected: false };
  return { connected: true, url: c.url, key_sha256: sha256(c.key), connected_at: c.connectedAt ?? null, last_ok_at: c.lastOkAt ?? null,
    last_error: c.lastError ?? null, last_error_at: c.lastErrorAt ?? null, drafted: c.drafted ?? 0, fell_back: c.fellBack ?? 0, engine: c.engine ?? null };
}

function cleanUrl(raw) {
  let u;
  try { u = new URL(String(raw ?? "").trim()); } catch { return null; }
  if (u.username || u.password || u.hash) return null;
  if (u.protocol === "https:") return u.toString();
  if (u.protocol === "http:" && testOrigins.has(u.origin)) return u.toString();
  return null;
}

/** Connects the endpoint with a new key. Connecting again makes a new key, so the old one stops working there too. */
export function connectVoice(rawUrl) {
  const url = cleanUrl(rawUrl);
  if (!url) return { error: "Send the voice endpoint's https address." };
  store.settings.voiceEndpoint = { url, key: randomBytes(32).toString("hex"), connectedAt: Date.now(), drafted: 0, fellBack: 0 };
  store.saveSettings();
  return voiceStatus();
}
export function disconnectVoice() {
  store.settings.voiceEndpoint = null;
  store.saveSettings();
  return { connected: false };
}

// The thread as the endpoint takes it: text only, oldest first, her lines as "her" and theirs as "fan". Anything that
// isn't text says what it was, in brackets, so a shared reel or a voice note isn't lost.
const LABELS = { share_post: "shared a post", share_reel: "shared a reel", share_story: "shared a story", reaction: "reacted",
  voice: "sent a voice message", video: "sent a video", call: "had a call", call_missed: "missed a call", generic: "sent a message" };
export function voiceMessages(thread) {
  return (Array.isArray(thread) ? thread : []).filter((m) => m && m.kind !== "admin").map((m) => {
    const role = m.from === "me" ? "her" : "fan";
    const words = String(m.text ?? "").trim();
    if (m.kind === "text" || !m.kind) return words ? { role, text: words } : null;
    const what = LABELS[m.kind] || "sent something";
    return { role, text: words ? `[${what}: ${words}]` : `[${what}]` };
  }).filter(Boolean).slice(-25); // the last 25, the same as a Muse draft reads (part 33, Arjang)
}

/** Whether this DM goes to the endpoint: every DM draft, her own asks too, on a thread that ends on them (part 33). */
export function wantsVoice(r, now = Date.now()) {
  const w = r?.draftWanted;
  if (!w || r.kind !== "dm" || !["fresh", "again", "sharper"].includes(w.variant || "fresh")) return false;
  if (typeof w.voiceAt === "number" && now - w.voiceAt < HOLD_MS) return false; // already asked
  if (w.voiceFailedAt) return false; // it failed once: her Muse has it
  const msgs = voiceMessages(r.threadMessages);
  return msgs.length > 0 && msgs.at(-1).role === "fan";
}

/** For her Muse's list: a DM the endpoint is working on now is left out, so it isn't drafted twice. */
export function heldForVoice(r, now = Date.now()) {
  return voiceOn() && typeof r?.draftWanted?.voiceAt === "number" && !r.draftWanted.voiceFailedAt && now - r.draftWanted.voiceAt < HOLD_MS;
}

/** What she asked for (part 33, Arjang): a fresh draft, a different one than before, a sharper one, and her own words. */
export function intentOf(w) {
  return { variant: ["again", "sharper"].includes(w?.variant) ? w.variant : "fresh", direction: w?.direction ? String(w.direction).slice(0, 300) : null };
}

/** One line on who they are to her, from the facts her Muse syncs (Rune #1653: a remembered fact, never quoted). */
export function aboutOf(r) {
  const parts = [r?.following === true ? "she follows them" : r?.following === false ? "she doesn't follow them" : "",
    r?.followsHer === true ? "they follow her" : r?.followsHer === false ? "they don't follow her" : ""].filter(Boolean);
  return parts.length ? `${parts.join(", ")}.` : "";
}

async function askEndpoint(r) {
  const c = conf();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(c.url, { method: "POST", signal: ctrl.signal, redirect: "error",
      headers: { "Content-Type": "application/json", "x-voice-key": c.key },
      body: JSON.stringify({ mode: "dm", messages: voiceMessages(r.threadMessages), intent: intentOf(r.draftWanted), ...(r.sender ? { fan_name: String(r.sender).replace(/^@/, "") } : {}),
        ...(aboutOf(r) ? { about: aboutOf(r) } : {}) }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error || `the endpoint answered ${res.status}`);
    const bubbles = Array.isArray(j.bubbles) ? j.bubbles.map((b) => String(b ?? "").trim()).filter(Boolean) : [];
    const text = (bubbles.length ? bubbles.join("\n") : String(j.text ?? "")).trim();
    if (!text) throw new Error("the endpoint answered no draft");
    // Part 36: an optional judge score, 0 to 1, how close the draft is to her. A highly scored one skips the nightly redraft.
    const score = typeof j.score === "number" && j.score >= 0 && j.score <= 1 ? j.score : null;
    return { text: text.slice(0, 4000), engine: typeof j.version === "string" ? j.version.slice(0, 80) : null, score };
  } finally { clearTimeout(timer); }
}

/**
 * Drafts the waiting DMs through the endpoint, a few at a time, never waited for. save(r, draft) stores a draft the
 * way savedraft does; done() tells reads that something changed.
 */
export function voiceFillSoon({ rows, save, done }) {
  if (!voiceOn()) return;
  const space = currentSpace();
  if (running.has(space)) return;
  const todo = rows().filter((r) => wantsVoice(r)).sort((a, b) => a.draftWanted.at - b.draftWanted.at).slice(0, AT_ONCE);
  if (!todo.length) return;
  running.add(space);
  const now = Date.now();
  for (const r of todo) r.draftWanted.voiceAt = now;
  store.saveDb();
  runIn(space, async () => {
    let changed = false;
    await Promise.all(todo.map(async (r) => {
      const asked = r.draftWanted;
      try {
        const got = await askEndpoint(r);
        // Only if it's still the draft that was asked for: she may have asked again, or her Muse may have drafted it.
        if (r.draftWanted !== asked) return;
        runIn(space, () => {
          save(r, got);
          const c = conf();
          if (c) Object.assign(c, { lastOkAt: Date.now(), drafted: (c.drafted || 0) + 1, engine: got.engine ?? c.engine ?? null });
        });
        changed = true;
      } catch (e) {
        runIn(space, () => {
          if (r.draftWanted === asked) asked.voiceFailedAt = Date.now(); // her Muse takes it from here
          const c = conf();
          if (c) Object.assign(c, { lastError: String(e?.name === "AbortError" ? "no answer in time" : e?.message || e).slice(0, 300), lastErrorAt: Date.now(), fellBack: (c.fellBack || 0) + 1 });
        });
      }
    }));
    runIn(space, () => { store.saveDb(); store.saveSettings(); });
    if (changed) done(space);
  }).catch(() => {}).finally(() => running.delete(space));
}

/**
 * Her verdict on a draft the endpoint wrote goes back to it (1.40.0 part 24, Rune #1683), so its nightly loop learns from
 * her taps: the last 6 messages before her reply, the draft, what she kept or sent, and the engine that wrote it. Only
 * for a connected copy, only for an endpoint draft, once for each text she settles on, never waited for. A draft she
 * asks to replace, or marks needs work, goes as rejected (part 25).
 */
export function voiceFeedback(r, { thrownAway = false } = {}) {
  const c = conf();
  if (!c?.url || !c?.key || !r?.draftEngine || !r.draftText || (!thrownAway && !r.revisionText)) return;
  const final = thrownAway ? "" : String(r.revisionText).trim();
  const sentKey = createHash("sha256").update(`${r.draftEngine}\n${r.draftText}\n${final}`).digest("hex");
  if (r.voiceFeedbackKey === sentKey) return;
  r.voiceFeedbackKey = sentKey;
  // Rejected (Rune #1688): she threw the draft away for a new one, or marked it needs work and wrote her own.
  const verdict = thrownAway || r.verdict === "needs_work" ? "rejected" : r.verdict === "approved" || final === String(r.draftText).trim() ? "approved" : "edited";
  const msgs = voiceMessages(r.threadMessages);
  while (msgs.length && msgs.at(-1).role === "her") msgs.pop(); // the thread before her reply
  const body = { action: "feedback", mode: r.kind === "dm" ? "dm" : "comment", messages: msgs.slice(-6), draft: r.draftText, final, verdict, engine: r.draftEngine };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  fetch(c.url, { method: "POST", signal: ctrl.signal, redirect: "error", headers: { "Content-Type": "application/json", "x-voice-key": c.key }, body: JSON.stringify(body) })
    .catch(() => {}).finally(() => clearTimeout(timer));
}
