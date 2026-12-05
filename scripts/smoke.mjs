// Smoke test: boots the API on a test port and walks the photos-only flow.
// Run with the server stopped: node scripts/smoke.mjs
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import http from "node:http";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { captionProblems } from "../server/captionRules.js";
import { nextOpacity } from "../server/styleRules.js";
import { canDraft, captionPrompt, draftProblems, needsDescription } from "../server/captionDrafts.js";
import { bakedCta, cleanCtas, ctaFor, plainCaption, postedCaption } from "../server/captionCtas.js";
import * as sharedCall from "../client/src/captionCall.js";
import { bangRuleOf, capEndings, storyCapture, voiceVersion } from "../server/dmRules.js";
import { askCss, fmt, pokeReach, why } from "../client/src/beeline/beelineText.js";
import { SYMPHONY_REASONS, composePasses, hookRange, rankedPicks, symphonyPick, symphonyWhy } from "../client/src/reviewMath.js";
import { deckKey, frontPlace, inRandomOrder, placeAfter } from "../server/deckOrder.js";
import { overlayTextOf, rankPhotos } from "../server/photoMatch.js";
import { draftsOf } from "../server/draftRules.js";
import { offlineQuote, quoteDraftProblems, quotePrompt, stockText } from "../server/quoteFill.js";
import { callsFolded, cleanKey, decide, fileUrl, forgetDevice, looksLikeKey, saveDevice, savedDevice, setCallsFolded } from "../client/src/beeline/beelineApi.js";

// Smoke runs in a throwaway data folder, so it never touches a creator's real photos,
// decisions, workspace or settings.
const REPO_DATA = new URL("../data/", import.meta.url).pathname;
const DATA = mkdtempSync(join(tmpdir(), "cr-smoke-"));
for (const f of ["default-quotes.json", "quiz-quotes.json", "trending-instagram.json"]) copyFileSync(join(REPO_DATA, f), join(DATA, f));
const repoDataBefore = execFileSync("git", ["status", "--porcelain", "--", "data"], { cwd: join(REPO_DATA, "..") }).toString();
const seedBefore = readFileSync(join(DATA, "trending-instagram.json"), "utf8");

// A songs folder in Symphony's shape (1.11): manifest.json at the top, hook clips under hooks/. Three usable songs (one
// written in snake_case), plus entries the app must leave out: a path outside the folder, hook times that don't make
// sense, a clip that isn't there, and a file that isn't audio.
const SONGS = mkdtempSync(join(tmpdir(), "cr-songs-"));
const NO_MANIFEST = mkdtempSync(join(tmpdir(), "cr-nosongs-"));
mkdirSync(join(SONGS, "hooks"));
const CLIP_A = Buffer.from("fake-aac-clip-for-song-a-0123456789"), CLIP_B = Buffer.from("fake-mp3-clip-for-song-b"), CLIP_C = Buffer.from("fake-clip-c");
writeFileSync(join(SONGS, "hooks", "artist-a--song-a.m4a"), CLIP_A);
writeFileSync(join(SONGS, "hooks", "artist-b--song-b.mp3"), CLIP_B);
writeFileSync(join(SONGS, "hooks", "artist-c--song-c.m4a"), CLIP_C);
writeFileSync(join(SONGS, "hooks", "notes.txt"), "not audio");
writeFileSync(join(SONGS, "manifest.json"), JSON.stringify({ updatedAt: "2026-11-20T00:00:00Z", songs: [
  { id: "artist-a--song-a", artist: "Artist A", title: "Song A", hookStart: 44.2, hookEnd: 59.1, previewStart: { apple: 30, deezer: 41.5, spotify: 30 }, replayPeak: 47, hookFile: "hooks/artist-a--song-a.m4a", spotifyUrl: "https://open.spotify.com/track/aaaaaaaaaaaaaaaaaaaaaa", isrc: "XX0000000001", hookLabel: "0:44 to 0:59" },
  { id: "artist-b--song-b", artist: "Artist B", title: "Song B", hookStart: 12, hookEnd: 27, hookFile: "hooks/artist-b--song-b.mp3" },
  { id: "artist-c--song-c", artist: "Artist C", title: "Song C", hook_start: 5, hook_end: 20, hook_file: "hooks/artist-c--song-c.m4a" },
  { id: "outside", artist: "Artist D", title: "Song D", hookStart: 1, hookEnd: 9, hookFile: "../outside.m4a" },
  { id: "backwards", artist: "Artist E", title: "Song E", hookStart: 30, hookEnd: 20, hookFile: "hooks/artist-a--song-a.m4a" },
  { id: "missing", artist: "Artist F", title: "Song F", hookStart: 1, hookEnd: 9, hookFile: "hooks/not-there.m4a" },
  { id: "text", artist: "Artist G", title: "Song G", hookStart: 1, hookEnd: 9, hookFile: "hooks/notes.txt" },
] }));
writeFileSync(join(SONGS, "..", "outside.m4a"), "outside the folder");

// A fake Bee Hive: the same four actions the real one answers, plus the signed upload URL and a
// remote photo for the same-origin image route. It records everything so checks can count calls.
const TINY_JPEG = Buffer.from("/9j/4AAQSkZJRgABAgAAAQABAAD//gAQTGF2YzYwLjMxLjEwMgD/2wBDAAgKCgsKCw0NDQ0NDRAPEBAQEBAQEBAQEBASEhIVFRUSEhIQEBISFBQVFRcXFxUVFRUXFxkZGR4eHBwjIyQrKzP/xAClAAADAQEBAQAAAAAAAAAAAAAHBQQGAwIAAQADAQEBAAAAAAAAAAAAAAAHBQQDBgIQAAADBgAKBAwHAQAAAAAAAAIBAwAREgUTBDRBgYKyMjFCISKxwkMURQaTwcMzgweEVFEV0VLSFlXTo2IRAAIBAgMCCAwHAQEAAAAAAAECAxEEBRIAMSETs0FCMgYzInSysXKChIFxNTRRIxQHwbQ2Q3NiYf/AABEIADIAKAMBIgACEQADEQD/2gAMAwEAAhEDEQA/ABcI7xW5USQ4whjN8BBAEgkYhCGNwQhL6iMixNqLeZz5G6CEKrhkA1SFBbmCmYT544TTgdvPc/htZdbiAP7khBWGp3QYUHmESwERENQITLegxFzflI3NogKJFYFZU3LcVu6RHHTr1KcW2Onu+sdxhZRjOKPiMlZYVZQxyJIeF4NZVViwzEdwdE91QadLTy/wuF7leFfMYHmaNmHOSQAIlQ2VmoCKNXduU6ynjJMppdCtg3qsZgIYk+REihUg4hEkEiERuLi89jJ5YrfCEoG3PjDGPgmQQhARmYhCHyhIvqZkTPpwIwHKU0zBbKpqKjIhieVvUVAJM1BCI9UnGKInkW0m4y0dQpsioYLpZRRFSBMTiuSSWENWmIJFrBeYYSiMuISZxY39xa4TGkJMaLWiIzKihrkqXyKQgXeZD3x7+XU8MXB3qlXYMOcNzAmGuXMO9Xm9H2cmm6EwnyMKAVHOAapctsYKZvFUqQmCD/qJz+G1u/3aefN2/lLD8WqAJMpaVnSct67ucRx0u8VacW2Olu+sdxhZdAl/CXHlLn9DQrilzIXLSLHR2AzEfcA/sGa4TutyUzD/AKOk97gti1w8hgFy0rNJIwSpDuxLK5FvLVwd7FiG37xrGX2EqZuiTUpa5Zehpr7CVM3RJqUtcsvQ057JPM/TTfHvn/WJuMGpZl2Wd1WgQ3snna+ZdlndVoEN7J526Ky+ST0vHOoYu3Ht8XTdPULL0t0bmnqFl6W6N5O0+/SG47eX/R/GOvru0XVXGIIHkbnG8JbpFjNn1v4vzVVUIQ2zzN7iqoliM8ajemLssw1LP0BNwN7iE1vEMqxmiNtDc0D6MNdh11UWF/hXBd78ZcTcJn35fuQ9CmWnTO2vJoHT+TzCXd37yhSqVIOdMT4YH6gxOc8trJLOyuFo6YInQv5gltf9TJjH7x/BnxXoGwUk7f2fWYs9WLKLEerdreyl1kk4aoQgJ3bmRBQMrHYPrt1hh8Sz4pHA1QrZt46W6Itygjb/AOa928gmiiQRBt3kb3HURLGZY1Go/bs3+W/1R/sYpyzA0s/TEzJs5LONXcVfcxG0fX3aFGL4zc2uKX8CJCVhuriJSwYsQkrKK0cCtBvoBoMMXZZhqWfoCYRMXZZhqWfoCYMYr2XoSeQaMP5h/P8AV3wibjLXWW94/gz4r0DYKSdv7PrNvfeP4M+K9A2Cknb+z6zHrqT/AA2w9Y/ey6zwn45D6fENovSzA0s/TEzJlsswNLP0xMybKbtZPOby6A3WD45ivh93x76//9k=", "base64");
const CH_IG = "11111111-1111-4111-8111-111111111111";
const CH_SUBSTACK = "22222222-2222-4222-8222-222222222222";
const hive = { code: "smoke-pollen-code-0123456789-abcdefghijklmnop", revoked: false, dropSubmitOnce: false,
  uploads: {}, uploadTypes: {}, requests: [], submits: 0, songs: false, postNow: false, scheduleAt: false, stories: false,
  inboxOn: false, inbox: [], inboxCalls: 0, // 1.40.0: arrivals from the Bee Hive's Instagram webhook
  voiceKeyHash: null, voiceCalls: 0, voiceFail: false, lastVoice: null }; // 1.40.0 part 23: a stand-in voice endpoint
const CH_YT = "33333333-3333-4333-8333-333333333333";
const hiveServer = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks);
  const send = (code, obj) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(obj)); };
  const url = new URL(req.url, "http://hive");
  if (req.method === "GET" && url.pathname === "/photo.jpg") { res.writeHead(200, { "Content-Type": "image/jpeg" }); return res.end(TINY_JPEG); }
  if (req.method === "PUT" && url.pathname.startsWith("/upload/")) {
    if (url.searchParams.get("token") !== "t0k") return send(400, { error: "no token" });
    hive.uploads[decodeURIComponent(url.pathname.slice(8))] = raw;
    hive.uploadTypes[decodeURIComponent(url.pathname.slice(8))] = req.headers["content-type"];
    return send(200, { Key: url.pathname.slice(8) });
  }
  if (req.method === "POST" && /^\/functions\/v1\/[a-z-]*voice$/.test(url.pathname)) { // 1.40.0 part 23 (part 99: any name ending in voice)
    const key = String(req.headers["x-voice-key"] || "");
    if (!hive.voiceKeyHash || createHash("sha256").update(key).digest("hex") !== hive.voiceKeyHash) return send(401, { error: "bad key" });
    hive.voiceCalls += 1;
    hive.lastVoice = JSON.parse(raw.toString() || "{}");
    if (hive.lastVoice.action === "feedback") { hive.voiceCalls -= 1; (hive.voiceFeedback ||= []).push(hive.lastVoice); return send(200, { ok: true }); }
    // Part 99: answers to play in order (fail, empty, slow past the timeout, ok), then the usual one.
    const step = (hive.voiceScript || []).shift();
    if (step === "fail") return send(502, { error: "use your fallback" });
    if (step === "empty") return send(200, { bubbles: [], text: "", ms: 5 });
    if (step === "slow") { await wait(1500); return send(200, { bubbles: ["too late"], text: "too late", ms: 1500 }); }
    if (hive.voiceFail) return send(502, { error: "use your fallback" });
    return send(200, { bubbles: ["heyy", "what u up to"], text: "heyy what u up to", version: "damiana-voice 1", ms: 5 });
  }
  if (hive.revoked || req.headers.authorization !== `Bearer ${hive.code}`) return send(401, { error: "That Pollen code doesn't work anymore. Ask uBee for a new one." });
  const body = JSON.parse(raw.toString() || "{}");
  if (body.action === "hello") {
    const features = { ...(hive.songs ? { songs: true } : {}), ...(hive.postNow ? { post_now: true } : {}),
      ...(hive.scheduleAt ? { schedule_at: true, reels: true, slides: true } : {}), ...(hive.inboxOn ? { inbox: true } : {}),
      ...(hive.stories ? { stories: true } : {}) }; // 1.40.0 part 83: a Bee Hive that takes stories marks the channels that do
    // 1.38.0: a Bee Hive that takes times also says which channels take reels, and which can run a trial reel.
    const reels = hive.scheduleAt;
    return send(200, { ok: true, creator: { id: "cr-1", display_name: "Test Creator" }, ...(Object.keys(features).length ? { features } : {}), channels: [
      { id: CH_IG, platform: "instagram", handle: "@smoke_ig", photo: true, ready: true, default_on: true, ...(reels ? { video: true, trial: true } : {}), ...(hive.stories ? { story: true } : {}) },
      { id: CH_SUBSTACK, platform: "substack", handle: "smoke", photo: true, ready: true, default_on: false, ...(reels ? { video: false } : {}) },
      ...(reels ? [{ id: CH_YT, platform: "youtube", handle: "smoke-yt", photo: false, video: true, ready: true, default_on: true }] : [])] });
  }
  if (body.action === "upload_url") {
    if (!/^[A-Za-z0-9_-]{8,80}$/.test(body.client_key || "")) return send(400, { error: "bad client_key" });
    if (body.kind === "slide") {
      if (!hive.scheduleAt || !Number.isInteger(body.index)) return send(400, { error: "unknown kind" });
      return send(200, { ok: true, path: `cr-1/${body.client_key}-slide-${body.index}.jpg`, signed_url: `${hiveBase}/upload/cr-1/${body.client_key}-slide-${body.index}.jpg?token=t0k`, token: "t0k" });
    }
    if (body.kind === "song") {
      if (!hive.songs) return send(400, { error: "unknown kind" });
      const ext = { "audio/mp4": "m4a", "audio/mpeg": "mp3" }[body.content_type] || "bin";
      return send(200, { ok: true, path: `cr-1/${body.client_key}-song.${ext}`, signed_url: `${hiveBase}/upload/cr-1/${body.client_key}-song.${ext}?token=t0k`, token: "t0k" });
    }
    return send(200, { ok: true, path: `cr-1/${body.client_key}.jpg`, signed_url: `${hiveBase}/upload/cr-1/${body.client_key}.jpg?token=t0k`, token: "t0k" });
  }
  if (body.action === "submit") {
    hive.submits += 1;
    if (!hive.uploads[body.image_path]) return send(400, { error: "the image must be uploaded first" });
    if (body.song && (!hive.songs || !hive.uploads[body.song.path])) return send(400, { error: "the song must be uploaded first" });
    let r = hive.requests.find((x) => x.client_key === body.client_key);
    if (!r) {
      r = { id: `${String(hive.requests.length + 1).padStart(8, "0")}-aaaa-4aaa-8aaa-aaaaaaaaaaaa`, client_key: body.client_key, caption: body.caption,
        channel_ids: body.channel_ids, width: body.width, height: body.height, has_slides: body.has_slides, status: "waiting", booked_day: null, posts: [], error: null,
        ...(body.song ? { song: body.song } : {}), ...(body.post_now ? { post_now: true } : {}),
        ...(body.format ? { format: body.format, scheduled_at: body.scheduled_at, trial: body.trial ?? null, slides: body.slides || [] } : {}) };
      hive.requests.push(r);
    }
    if (hive.dropSubmitOnce) { hive.dropSubmitOnce = false; return req.socket.destroy(); }
    return send(200, { ok: true, request: { id: r.id, status: r.status } });
  }
  if (body.action === "inbox") {
    hive.inboxCalls += 1;
    const from = body.after == null ? 0 : Number(String(body.after).split("|")[1]);
    hive.lastInboxAsk = body; // 1.40.0: the real Bee Hive hands self replies only to a caller that asks (self_replies: true)
    if (!Number.isInteger(from)) return send(400, { error: "bad cursor" });
    const page = hive.inbox.slice(from, from + Math.min(Number(body.limit) || 100, 2));
    const end = from + page.length;
    return send(200, { ok: true, events: page, cursor: page.length ? `t|${end}` : (body.after ?? null), more: end < hive.inbox.length });
  }
  if (body.action === "status") {
    return send(200, { ok: true, requests: hive.requests.filter((r) => (body.ids || []).includes(r.id))
      .map(({ id, status, booked_day, posts, error }) => ({ id, status, booked_day, posts, error, updated_at: new Date().toISOString() })) });
  }
  return send(400, { error: "unknown action" });
});
await new Promise((r) => hiveServer.listen(0, "127.0.0.1", r));
const hiveBase = `http://127.0.0.1:${hiveServer.address().port}`;

// A stand-in Symphony feed (1.12): the real feed's answer for one read code, clip links on its own origin that serve
// audio, and a count of reads so checks can see when the app reads the feed again. Besides two playable songs it lists
// entries the app must leave out or can't play: a song with no hook, one whose clip points elsewhere, a bad id and a
// song with no title.
const SYM_CODE = "smoke-symphony-read-code-0123456789-abcdefgh";
const SYM_CLIP_1 = Buffer.from("fake-symphony-hook-clip-one"), SYM_CLIP_2 = Buffer.from("fake-symphony-part-two"), SYM_CLIP_3 = Buffer.from("fake-symphony-hook-two");
const sym = { reads: 0, revoked: false, expiresIn: 24 * 3600 * 1000 };
const symSongs = (link) => [
  { id: "sym-a--song-one", artist: "Sym Artist A", title: "Song One", artwork: "https://is1-ssl.mzstatic.com/a.jpg", genre: "Pop", durationSec: 180,
    addedAt: "2026-11-18T10:00:00Z", analyzed: true, popularity: 88, watch: "https://www.youtube.com/watch?v=aaaaaaaaaaa&t=44s", isrc: "XX0000000101",
    links: { apple: "https://music.apple.com/us/album/a?i=1", spotify: "https://open.spotify.com/track/symaaaaaaaaaaaaaaaaaaa", youtube: "https://www.youtube.com/watch?v=aaaaaaaaaaa" },
    today: { shazam: { rank: 3, move: "NEW" } }, hookStart: 44.4, hookEnd: 59.4, hookLabel: "0:44 to 0:59", level: "high", agree: ["apple", "replay"],
    parts: [{ start: 44.4, end: 59.4 }, { start: 90, end: 105 }], lines: ["first hook line", "second hook line"],
    previewStart: { apple: 44, deezer: 41.5, spotify: null }, previewUrl: { apple: "https://audio-ssl.itunes.apple.com/a.m4a", spotify: "javascript:alert(1)" },
    replayPeak: 47, replay: [0, 10, 99, 120, -5], depth: { score: 6, max: 8, signals: { applePreview: true, replayGraph: true, "bad key!": true } },
    chorusCount: 3, views: 1200000, clipUrls: [link("hooks/sym-a--song-one.m4a"), link("hooks/sym-a--song-one-2.m4a")] },
  { id: "sym-b--song-two", artist: "Sym Artist B", title: "Song Two", artwork: "javascript:alert(1)", genre: "Rap", durationSec: 150,
    addedAt: "2026-11-19T10:00:00Z", analyzed: true, popularity: 40, hookStart: 12, hookEnd: 27, level: "medium",
    clipUrls: [link("hooks/sym-b--song-two.m4a")] },
  { id: "sym-c--no-hook", artist: "Sym Artist C", title: "No Hook Yet", analyzed: false, popularity: 99 },
  { id: "sym-d--elsewhere", artist: "Sym Artist D", title: "Elsewhere", hookStart: 5, hookEnd: 20, clipUrls: ["https://evil.example/x.m4a"] },
  { id: "Bad Id!", artist: "Sym Artist E", title: "Bad", hookStart: 5, hookEnd: 20 },
  { id: "sym-f--no-title", artist: "Sym Artist F", title: "", hookStart: 5, hookEnd: 20 },
];
const symServer = http.createServer((req, res) => {
  const url = new URL(req.url, "http://sym");
  const send = (code, obj) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(obj)); };
  if (url.pathname.startsWith("/storage/")) {
    const bytes = { "/storage/hooks/sym-a--song-one.m4a": SYM_CLIP_1, "/storage/hooks/sym-a--song-one-2.m4a": SYM_CLIP_2, "/storage/hooks/sym-b--song-two.m4a": SYM_CLIP_3 }[url.pathname];
    if (!bytes || url.searchParams.get("token") !== "signed") return send(400, { error: "bad link" });
    res.writeHead(200, { "Content-Type": "audio/mp4" });
    return res.end(bytes);
  }
  if (url.pathname !== "/functions/v1/symphony/feed") return send(404, { error: "not found" });
  if (sym.revoked || req.headers.authorization !== `Bearer ${SYM_CODE}`) return send(401, { error: "That code doesn't work." });
  sym.reads += 1;
  return send(200, { version: 1, updatedAt: "2026-11-20T05:06:34.622Z", day: "2026-11-19", linksExpireAt: new Date(Date.now() + sym.expiresIn).toISOString(),
    hot: { date: "2026-11-19", rows: [{ id: "sym-b--song-two", badges: [{ platform: "shazam", text: "New on Shazam" }, { platform: "x" }] }, { id: "ghost", badges: [] }] },
    songs: symSongs((p) => `${symBase}/storage/${p}?token=signed`) });
});
await new Promise((r) => symServer.listen(0, "127.0.0.1", r));
const symBase = `http://127.0.0.1:${symServer.address().port}`;

const PORT = 4199;
const base = `http://localhost:${PORT}`;

// 1.15.0: every call to a copy of the app goes out signed in as that copy's owner, the way the page and her Muse do it
// (POST /api/session, then the token as Authorization: Bearer). scripts/accounts-test.mjs checks the accounts themselves.
const realFetch = globalThis.fetch;
const owners = new Map(); // a copy's address -> the handle its owner signs in with
const tokens = new Map();
async function ownerToken(origin) {
  if (!tokens.has(origin)) {
    const r = await realFetch(`${origin}/api/session`, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ handle: owners.get(origin), claim: true }) });
    const j = await r.json();
    if (!j.token || !j.owner) throw new Error(`smoke couldn't sign in as the owner on ${origin}: ${JSON.stringify(j)}`);
    tokens.set(origin, j.token);
    // Most checks read the queue's own order, so each copy's deck reads recent (1.40.0 part 18: random is the default).
    // The deck order check turns random on and off itself.
    await realFetch(`${origin}/api/settings/deck-order`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${j.token}` },
      body: JSON.stringify({ order: "recent" }) });
  }
  return tokens.get(origin);
}
globalThis.fetch = async (url, opts = {}) => {
  const origin = new URL(String(url)).origin;
  if (!owners.has(origin) || new URL(String(url)).pathname === "/api/session") return realFetch(url, opts);
  const headers = new Headers(opts.headers || {});
  if (!headers.has("authorization")) headers.set("Authorization", `Bearer ${await ownerToken(origin)}`);
  return realFetch(url, { ...opts, headers });
};
owners.set(new URL(base).origin, "smoke_owner");
const server = spawn("node", ["server/index.js"], { env: { ...process.env, PORT: String(PORT), COVER_REVIEW_NO_UPDATE_LOOP: "1", COVER_REVIEW_DATA_DIR: DATA, COVER_REVIEW_NO_RETURNS: "1", COVER_REVIEW_RETURN_MS: "0",
  COVER_REVIEW_BEE_HIVE_URL: `${hiveBase}/api/public/cover-review`, COVER_REVIEW_POLLEN_SYNC_MS: "3600000", COVER_REVIEW_DM_SYNC_STUCK_MS: "2500",
  COVER_REVIEW_SYMPHONY_URL: `${symBase}/functions/v1/symphony`,
  COVER_REVIEW_PHOTO_ORIGINS: hiveBase, // 1.40.0: the stand-in "remote" photo lives on this computer
  COVER_REVIEW_DM_PULL_MS: "9000000000000000" }, stdio: "pipe" }); // pulls here start on Refresh only; a copy below checks the open-Chats ones // 1.40.0: the stand-in "remote" photo lives on this computer
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function check(name, fn) {
  if (process.env.SMOKE_ONLY && !name.includes(process.env.SMOKE_ONLY)) return; // one check while building (part 89)
  try { await fn(); console.log(`PASS ${name}`); }
  catch (e) { console.error(`FAIL ${name}: ${e.message}`); process.exitCode = 1; }
}
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };
const PNG_1PX = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=", "base64");
async function postJson(path, body) {
  const r = await fetch(`${base}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
  if (!r.ok) throw new Error(`${path} answered ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.json();
}
// A PNG whose header says it's w by h (part 89): the app reads a photo's shape from its header and never draws these.
function pngSized(w, h) {
  const b = Buffer.from(PNG_1PX);
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(h, 20);
  return b;
}
async function newItem(name) {
  const form = new FormData();
  form.append("photos", new Blob([PNG_1PX], { type: "image/png" }), name);
  return (await (await fetch(`${base}/api/items/upload`, { method: "POST", body: form })).json()).created[0];
}
// Another copy on its own server and its own data folder, for checks that need data an older version saved, or quotes
// still locked (1.13.9). fill(dir) writes its data before the server starts.
async function withCopy(port, fill, fn, env = {}) {
  const dir = mkdtempSync(join(tmpdir(), "cr-copy-"));
  for (const f of ["default-quotes.json", "quiz-quotes.json", "trending-instagram.json"]) copyFileSync(join(REPO_DATA, f), join(dir, f));
  fill(dir);
  const at = `http://localhost:${port}`;
  // Its owner: the handle in its Instagram connector, if the data it starts with has one, else the first sign-in.
  let connector = null;
  try { connector = JSON.parse(readFileSync(join(dir, "settings.json"), "utf8")).connectors?.instagram?.handle || null; } catch { /* none */ }
  owners.set(new URL(at).origin, String(connector || "smoke_owner").replace(/^@+/, "").toLowerCase());
  tokens.delete(new URL(at).origin);
  const child = spawn("node", ["server/index.js"], { env: { ...process.env, PORT: String(port), COVER_REVIEW_NO_UPDATE_LOOP: "1", COVER_REVIEW_DATA_DIR: dir,
    COVER_REVIEW_POLLEN_SYNC_MS: "3600000", COVER_REVIEW_NO_RETURNS: "1", COVER_REVIEW_RETURN_MS: "0", ...env }, stdio: "ignore" });
  try {
    for (let i = 0; i < 50; i++) { try { if ((await fetch(`${at}/api/health`)).ok) break; } catch {} await wait(200); }
    await fn({ dir,
      get: async (p) => (await fetch(`${at}${p}`)).json(),
      post: async (p, body) => (await fetch(`${at}${p}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) })).json() });
  } finally {
    child.kill();
    rmSync(dir, { recursive: true, force: true });
  }
}

try {
  // Wait for the server to answer (up to 10 seconds) instead of guessing how long it takes to start.
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(`${base}/api/health`)).ok) break; } catch {}
    await wait(200);
  }
  await check("setup status responds, photos are the only requirement", async () => {
    const s = await (await fetch(`${base}/api/setup/status`)).json();
    assert(s.requirements.photos.required === true, "photos should be required");
    assert(s.requirements.spotify.required === false, "spotify must be optional");
    assert(s.requirements.google_drive.required === false, "drive must be optional");
  });
  await check("default quotes are the uBee pack with real stock", async () => {
    const q = await (await fetch(`${base}/api/quotes`)).json();
    assert(q.quotes.length > 300, `expected 300+ default quotes, got ${q.quotes.length}`);
  });
  await check("connectors registry lists drive, spotify, instagram, pollen, Higgsfield, the songs folder and Symphony with Muse steps", async () => {
    const c = await (await fetch(`${base}/api/connectors`)).json();
    const ids = c.connectors.map((x) => x.id).sort().join(",");
    assert(ids === "google_drive,higgsfield,instagram,pollen,songs,spotify,symphony", `unexpected connectors: ${ids}`);
    assert(c.connectors.find((x) => x.id === "songs").claudeSteps.some((t) => t.includes("/api/songs/folder")), "the songs folder steps say how to connect it");
    assert(c.connectors.find((x) => x.id === "symphony").claudeSteps.some((t) => t.includes("/api/connectors/symphony")), "the Symphony steps say how to connect it");
    assert(c.connectors.every((x) => x.claudeSteps.length >= 3), "each connector needs Muse steps");
  });
  await check("drive plan has DUMP and every bucket", async () => {
    const p = await (await fetch(`${base}/api/drive/plan`)).json();
    for (const f of ["DUMP", "Images", "Videos", "Quotes", "Music", "Voice Profile", "Captions", "Approved", "Rejected"]) assert(p.folders.includes(f), `missing folder ${f}`);
  });
  await check("caption consent gates instagram voice samples", async () => {
    const r = await fetch(`${base}/api/voice/samples`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ source: "instagram", samples: ["test caption one two three"] }) });
    assert(r.status === 403, `expected 403 without consent, got ${r.status}`);
    await fetch(`${base}/api/connectors/instagram/consent`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ captionConsent: true, handle: "@smoketest" }) });
    const ok = await fetch(`${base}/api/voice/samples`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ source: "instagram", samples: ["just a girl and her camera, posting for fun again", "soft launch of the new era, we move"] }) });
    assert(ok.ok, "samples should pass after consent");
    const v = await (await ok.json());
    assert(v.voiceProfile && v.voiceProfile.sampleCount >= 2, "voice profile should build");
  });
  await check("upload, approve with note and rating, caption present", async () => {
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=", "base64");
    const form = new FormData();
    form.append("photos", new Blob([png], { type: "image/png" }), "smoke-test-photo.png");
    const up = await (await fetch(`${base}/api/items/upload`, { method: "POST", body: form })).json();
    assert(up.created.length === 1, "one item should be created");
    const item = up.created[0];
    assert(item.quote.length > 0, "item should carry a default quote");
    assert(typeof item.caption === "string", "item should carry a caption draft");
    const decided = await (await fetch(`${base}/api/items/${item.id}/decide`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ decision: "approved", rating: 9, note: "thicker thighs on the edit please" }) })).json();
    assert(decided.item.status === "approved" && decided.item.note.includes("thicker thighs"), "decision and note should save");
    const approved = await (await fetch(`${base}/api/items?status=approved`)).json();
    assert(approved.items.some((i) => i.id === item.id), "approved list should contain the item");
  });
  await check("full editor: style, per-part ratings, verify beacons, remix, slides, story framing", async () => {
    const form = new FormData();
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=", "base64");
    form.append("photos", new Blob([png], { type: "image/png" }), "full-test.png");
    const up = await (await fetch(`${base}/api/items/upload`, { method: "POST", body: form })).json();
    const item = up.created[0];
    const styled = await (await fetch(`${base}/api/items/${item.id}/style`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ textColor: "#FB0909", textFont: "serif", fontSize: 72, opacity: 90, horizontalPosition: 30, verticalPosition: 40 }) })).json();
    assert(styled.item.textColor === "#FB0909" && styled.item.textFont === "serif", "style should save");
    const badColor = await (await fetch(`${base}/api/items/${item.id}/style`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ textColor: "red" }) })).json();
    assert(badColor.item.textColor === "#FB0909", "a color that isn't #RRGGBB must be rejected");
    const rated = await (await fetch(`${base}/api/items/${item.id}/rate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ qualityRating: 8, songRating: 7, quoteRating: 9 }) })).json();
    assert(rated.item.quoteRating === 9, "per-part ratings should save");
    const verified = await (await fetch(`${base}/api/items/${item.id}/verify`, { method: "POST" })).json();
    assert(verified.beacons.QUOTE_IN_STOCK === null, "quotes start locked, so no quote is drawn and the stock check doesn't apply (1.13.9, Quill #725)");
    const slideForm = new FormData();
    slideForm.append("slide", new Blob([png], { type: "image/png" }), "slide1.png");
    const withSlide = await (await fetch(`${base}/api/items/${item.id}/slides`, { method: "POST", body: slideForm })).json();
    assert(withSlide.item.slides.length === 1, "slide should attach");
    const framed = await (await fetch(`${base}/api/items/${item.id}/story-framing`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ storyPanX: 20, storyPanY: 80 }) })).json();
    assert(framed.item.storyPanY === 80, "story framing should save");
    // 1.21.0 (room #960, "It should never duplicate."): a remix changes the cover on the spot, one version newer.
    const remix = (await postJson(`/api/items/${item.id}/remix-now`, { quote: { on: true } })).item;
    const queueNow = (await (await fetch(`${base}/api/items?status=queue`)).json()).items;
    assert(remix.id === item.id && remix.revision === 2 && queueNow.filter((i) => i.imageUrl === item.imageUrl).length === 1, "remix should change the cover on the spot, with no copy");
    const enq = await (await fetch(`${base}/api/items/enqueue`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items: [{ imageUrl: "https://example.com/drive-photo.jpg", driveId: "drive123", title: "drive photo" }, { imageUrl: "https://example.com/blurry.jpg", driveId: "drive999", imageQualityStatus: "quarantined" }] }) })).json();
    assert(enq.created.length === 2 && enq.created[0].quote.length > 0, "drive enqueue should assign a stock quote, never textless");
    assert(enq.created[1].status === "rejected", "quarantined photo must not enter the queue");
    const search = await (await fetch(`${base}/api/photos/search?q=full`)).json();
    assert(search.results.length >= 1, "photo search should find the uploaded photo");
    const cleanup = await (await fetch(`${base}/api/quality/cleanup-textless`, { method: "POST" })).json();
    assert(cleanup.ok === true, "cleanup should run");
  });
  await check("v1.4 style: Lines, text width and height, justify, clamped to their ranges", async () => {
    const item = await newItem("quill-style.png");
    const st = await postJson(`/api/items/${item.id}/style`, { lineCount: 2, textWidth: 60, textHeight: 120, textAlign: "justify" });
    assert(st.item.lineCount === 2 && st.item.textWidth === 60 && st.item.textHeight === 120 && st.item.textAlign === "justify", JSON.stringify(st.item).slice(0, 300));
    // Lines' sanity bound went from 99 to 999 in part 57 (Arjang Nov 29 item 8: Lines follow the words, not a cap).
    const wild = await postJson(`/api/items/${item.id}/style`, { lineCount: 5000, textWidth: 500, textHeight: 5, textAlign: "diagonal" });
    assert(wild.item.lineCount === 999 && wild.item.textWidth === 100 && wild.item.textHeight === 60 && wild.item.textAlign === "justify", `clamps: ${wild.item.lineCount} ${wild.item.textWidth} ${wild.item.textHeight} ${wild.item.textAlign}`);
    assert(item.textWidth === 84 && item.textHeight === 100 && Array.isArray(item.extraTexts) && item.extraTexts.length === 0, "new covers get the defaults");
  });
  await check("v1.5 style: Text width and height stretch (10 to 50, default 30) and Lines past 4 save", async () => {
    const item = await newItem("v15-stretch.png");
    assert(item.widthScale === 30 && item.heightScale === 30, `new covers start unstretched: ${item.widthScale} ${item.heightScale}`);
    const st = await postJson(`/api/items/${item.id}/style`, { widthScale: 45, heightScale: 12, lineCount: 7 });
    assert(st.item.widthScale === 45 && st.item.heightScale === 12 && st.item.lineCount === 7, JSON.stringify(st.item).slice(0, 300));
    const wild = await postJson(`/api/items/${item.id}/style`, { widthScale: 80, heightScale: 2 });
    assert(wild.item.widthScale === 50 && wild.item.heightScale === 10, `clamps: ${wild.item.widthScale} ${wild.item.heightScale}`);
    const boxes = await postJson(`/api/items/${item.id}/style`, { extraTexts: [{ quote: "x", widthScale: 40, heightScale: 99 }] });
    assert(boxes.item.extraTexts[0].widthScale === 40 && boxes.item.extraTexts[0].heightScale === 50, JSON.stringify(boxes.item.extraTexts[0]));
  });
  await check("v1.4 colors: a custom color saves and joins her custom colors; palette colors don't", async () => {
    const item = await newItem("quill-color.png");
    const c = await postJson(`/api/items/${item.id}/style`, { textColor: "#123456" });
    assert(c.item.textColor === "#123456", "custom color should save");
    await postJson(`/api/items/${item.id}/style`, { textColor: "#FB0909" });
    const pal = await (await fetch(`${base}/api/palette`)).json();
    assert(pal.palette.length === 11 && pal.customColors[0] === "#123456" && !pal.customColors.includes("#FB0909"), JSON.stringify(pal.customColors));
  });
  await check("v1.4 extra text boxes save cleaned up, at most 5", async () => {
    const item = await newItem("quill-boxes.png");
    const boxes = Array.from({ length: 7 }, (_, i) => ({ quote: `box ${i} ${"x".repeat(i === 0 ? 400 : 0)}`, textColor: "#FB0909", fontSize: 40, horizontalPosition: 20, bogus: "nope" }));
    const r = await postJson(`/api/items/${item.id}/style`, { extraTexts: boxes });
    assert(r.item.extraTexts.length === 5, `kept ${r.item.extraTexts.length}`);
    assert(!("bogus" in r.item.extraTexts[0]) && r.item.extraTexts[0].quote.length <= 300 && r.item.extraTexts[1].textColor === "#FB0909", JSON.stringify(r.item.extraTexts[1]));
    const cleared = await postJson(`/api/items/${item.id}/style`, { extraTexts: [] });
    assert(cleared.item.extraTexts.length === 0, "clearing works");
  });
  await check("v1.4 image edit: contrast and face mosaic boxes are kept clean, other notes stay", async () => {
    const item = await newItem("quill-edit.png");
    const r = await postJson(`/api/items/${item.id}/image-edit`, { contrast: "bw", mosaics: [{ x: 10, y: 10, w: 20, h: 20 }, { x: "a" }], note: "crop tighter" });
    assert(r.item.imageEdit.contrast === "bw" && r.item.imageEdit.mosaics.length === 1 && r.item.imageEdit.note === "crop tighter", JSON.stringify(r.item.imageEdit));
    const bad = await postJson(`/api/items/${item.id}/image-edit`, { contrast: "sepia" });
    assert(bad.item.imageEdit.contrast === "bw", "an unknown contrast keeps the last good one");
    // Part 91 (Arjang Dec 2, 1:44 PM): a box is a mosaic or a blur. A mosaic keeps no kind, so older boxes read the same.
    const kinds = await postJson(`/api/items/${item.id}/image-edit`, { mosaics: [{ x: 1, y: 1, w: 9, h: 9, kind: "blur" }, { x: 2, y: 2, w: 9, h: 9, kind: "mosaic" }, { x: 3, y: 3, w: 9, h: 9, kind: "melt" }] });
    const m = kinds.item.imageEdit.mosaics;
    assert(m.length === 3 && m[0].kind === "blur" && !("kind" in m[1]) && !("kind" in m[2]), `blur is kept, the rest are mosaics: ${JSON.stringify(m)}`);
    // Part 92 (Arjang Dec 2, 2:44 PM): strokes she paints with a finger, each a mosaic or a blur at her size and strength.
    const long = Array.from({ length: 700 }, (_, i) => [i / 7, 50]);
    const painted = await postJson(`/api/items/${item.id}/image-edit`, { strokes: [
      { kind: "blur", size: 8, strength: 0.6, points: [[10.04, 20.06], [12, 22]] },
      { kind: "mosaic", size: 400, strength: 7, points: [[-5, 150]] },
      { kind: "melt", size: 5, strength: 0.5, points: [[1, 1]] },
      { kind: "blur", size: 5, strength: 0.5, points: [] },
      { kind: "blur", size: 5, strength: 0.5, points: long },
    ] });
    const st = painted.item.imageEdit.strokes;
    assert(st.length === 4, `a stroke with no points is dropped: ${st.length}`);
    assert(st[0].kind === "blur" && st[0].size === 8 && st[0].strength === 0.6 && JSON.stringify(st[0].points) === "[[10,20.1],[12,22]]", `kept, rounded to a tenth: ${JSON.stringify(st[0])}`);
    assert(st[1].kind === "mosaic" && st[1].size === 40 && st[1].strength === 1 && JSON.stringify(st[1].points) === "[[0,100]]", `size, strength and points held in range: ${JSON.stringify(st[1])}`);
    assert(st[2].kind === "mosaic", `an unknown kind paints a mosaic: ${st[2].kind}`);
    assert(st[3].points.length === 400, `a stroke keeps at most 400 points: ${st[3].points.length}`);
    assert(painted.item.imageEdit.mosaics.length === 3, "the boxes are left as they were");
  });
  await check("v1.4 why it matches: her Muse records it, enqueue can carry it", async () => {
    const item = await newItem("quill-why.png");
    const r = await postJson(`/api/items/${item.id}/why`, { text: "The photo is the room itself.", tags: ["intimate", "hook ~0:30", 7], audience: "rug followers", source: "Act 1 #16" });
    assert(r.item.why.text === "The photo is the room itself." && r.item.why.tags.join("|") === "intimate|hook ~0:30|7" && r.item.why.audience === "rug followers", JSON.stringify(r.item.why));
    const empty = await fetch(`${base}/api/items/${item.id}/why`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: " " }) });
    assert(empty.status === 400, `empty why should be refused, got ${empty.status}`);
    const enq = await postJson(`/api/items/enqueue`, { items: [{ imageUrl: "https://example.com/why.jpg", driveId: "smoke-why-1", title: "why", why: { text: "Because.", tags: ["a"] } }] });
    assert(enq.created[0].why && enq.created[0].why.text === "Because.", JSON.stringify(enq.created[0].why));
  });
  await check("v1.4 setup status counts the queue, approved and rejected", async () => {
    const s2 = await (await fetch(`${base}/api/setup/status`)).json();
    const all = await Promise.all(["queue", "approved", "rejected"].map(async (st) => (await (await fetch(`${base}/api/items?status=${st}`)).json()).items.length));
    assert(s2.counts && s2.counts.queue === all[0] && s2.counts.approved === all[1] && s2.counts.rejected === all[2], JSON.stringify(s2.counts));
  });
  await check("v1.4 a song with a preview in the pool brings its preview along", async () => {
    await postJson(`/api/trending/refresh`, { songs: [{ title: "Preview Song", artist: "Tester", previewUrl: "https://example.com/preview.mp3" }], source: "smoke" });
    const item = await newItem("quill-song.png");
    assert(item.song === "Tester - Preview Song" && item.songPreviewUrl === "https://example.com/preview.mp3", `${item.song} ${item.songPreviewUrl}`);
    const shuffled = await postJson(`/api/items/${item.id}/edit`, { song: "Someone - Else" });
    assert(shuffled.item.songPreviewUrl === "", "a typed song drops the old preview");
  });
  await check("v1.6 a song's Spotify link travels with it from the pool; a typed song drops it; her Muse can attach one", async () => {
    const link = "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC";
    await postJson(`/api/trending/refresh`, { songs: [{ title: "Linked Song", artist: "Tester", spotifyUrl: link }], source: "smoke" });
    const item = await newItem("spotify-song.png");
    assert(item.song === "Tester - Linked Song" && item.songSpotifyUrl === link, `${item.song} ${item.songSpotifyUrl}`);
    const typed = await postJson(`/api/items/${item.id}/edit`, { song: "Someone - Else" });
    assert(typed.item.songSpotifyUrl === "", "a typed song drops the old link");
    const attached = await postJson(`/api/items/${item.id}/edit`, { songSpotifyUrl: link });
    assert(attached.item.songSpotifyUrl === link && attached.item.song === "Someone - Else", "a link can be attached without changing the song");
    await postJson(`/api/connectors/spotify/sync-library`, { tracks: [{ title: "Lib Song", artist: "Her", spotifyUrl: link }] });
    const shuffled = await postJson(`/api/items/${item.id}/edit`, { shuffleSong: true });
    assert(shuffled.item.song === "Her - Lib Song" && shuffled.item.songSpotifyUrl === link, `${shuffled.item.song} ${shuffled.item.songSpotifyUrl}`);
    await postJson(`/api/connectors/spotify/sync-library`, { tracks: [] });
  });
  await check("v1.28 new covers and new text boxes start in TikTok Sans Medium (room #1194, #1199); a weight she sets is marked hers and stays", async () => {
    const item = await newItem("regular.png");
    assert(item.textFont === "tiktok" && item.fontWeight === 500 && !item.fontWeightSet, `${item.textFont} ${item.fontWeight} ${item.fontWeightSet}`);
    const styled = await postJson(`/api/items/${item.id}/style`, { extraTexts: [{ quote: "mine" }] });
    assert(styled.item.extraTexts[0].fontWeight === 500 && styled.item.extraTexts[0].textFont === "tiktok", JSON.stringify(styled.item.extraTexts[0]));
    assert(!styled.item.fontWeightSet, "a new box at the default isn't her pick");
    const boxBold = await postJson(`/api/items/${item.id}/style`, { extraTexts: [{ ...styled.item.extraTexts[0], fontWeight: 700 }] });
    assert(boxBold.item.extraTexts[0].fontWeight === 700 && boxBold.item.fontWeightSet === true, "a box's weight she changed marks the cover");
    const other = await newItem("regular-2.png");
    const bold = await postJson(`/api/items/${other.id}/style`, { fontWeight: 700 });
    assert(bold.item.fontWeight === 700 && bold.item.fontWeightSet === true, "a saved weight stays, marked hers");
  });
  await check("v1.8.1 opacity runs 25 to 100 like the original; a stored value under 25 stays until her opacity changes", async () => {
    assert(nextOpacity(10, 100) === 25 && nextOpacity(120, 100) === 100 && nextOpacity(60, 100) === 60, "new values clamp to 25 to 100");
    assert(nextOpacity(22, 22) === 22 && nextOpacity(23, 22) === 25 && nextOpacity(40, 22) === 40, "an unchanged old value passes through as stored");
    const item = await newItem("opacity.png");
    const low = await postJson(`/api/items/${item.id}/style`, { opacity: 10 });
    assert(low.item.opacity === 25, `floor ${low.item.opacity}`);
    const high = await postJson(`/api/items/${item.id}/style`, { opacity: 140 });
    assert(high.item.opacity === 100, `ceiling ${high.item.opacity}`);
    const boxes = await postJson(`/api/items/${item.id}/style`, { extraTexts: [{ quote: "a", opacity: 5 }, { quote: "b", opacity: 70 }] });
    assert(boxes.item.extraTexts[0].opacity === 25 && boxes.item.extraTexts[1].opacity === 70, JSON.stringify(boxes.item.extraTexts.map((b) => b.opacity)));
  });
  // ---------- v1.9: captions in the space's voice (Quill #269, #276, #284, #292) ----------
  await check("v1.9 the caption prompt is the original's word for word with no voice, and on the cover's own text with one", async () => {
    const cover = { quote: "slow mornings", description: "a girl on a balcony", showQuote: true, extraTexts: [] };
    const original = "Write one Instagram caption for this cover. Make it a short unexpected curveball that still clicks with the image and quote. Sound like a person typing with caveman-level brevity: one fragment, one blunt observation, or a few raw words. One to eight words. Lowercase is fine. Mild profanity is fine when it genuinely fits, but do not force it. No emoji, hashtags, explanations, marketing language, polished prose, or full setup. Never use an antithesis formula such as \"it's not this, it's that,\" \"not x but y,\" or any close variation. Avoid repeating the cover quote.\n\nCover quote: slow mornings\nImage description: a girl on a balcony";
    assert(captionPrompt(cover, "") === original, captionPrompt(cover, ""));
    const voiced = captionPrompt({ ...cover, extraTexts: [{ quote: "part two" }] }, "Short and warm. Ends with two exclamation marks.");
    assert(voiced.includes("slow mornings") && voiced.includes("part two") && voiced.includes("Ends with two exclamation marks.") && !voiced.includes("One to eight words"), voiced);
    const hidden = captionPrompt({ ...cover, showQuote: false, extraTexts: [{ quote: "only this" }] }, "warm");
    assert(hidden.includes("only this") && !hidden.includes("slow mornings"), "the quote isn't on the cover, so the box text is the topic");
    assert(voiced.includes("first person"), "with a voice, the caption is written as her");
  });
  await check("v1.9.2 a cover that shows no text gets a caption about its photo, never its hidden quote", async () => {
    // Quill #327: when nothing shows, the photo governs; the hidden quote is not visible text and not her words.
    const cover = { quote: "slow mornings", description: "a woman laughing on a sunlit balcony", showQuote: false, extraTexts: [] };
    const photo = captionPrompt(cover, "warm");
    assert(!photo.includes("slow mornings"), `the hidden quote must stay out: ${photo}`);
    assert(photo.includes("no text on this cover") && photo.includes("a woman laughing on a sunlit balcony"), photo);
    const noVoice = captionPrompt(cover, "");
    assert(noVoice.includes("Cover quote: slow mornings") && noVoice.includes("Image description: a woman laughing"), "the no-voice prompt stays the original's");
    const item = await newItem("photo-only.png");
    await postJson(`/api/items/${item.id}/quote-toggle`, { showQuote: false }); // quotes show by default since 1.13.9
    await postJson(`/api/settings/caption-voice`, { voice: "Warm and short." });
    try {
      const before = await (await fetch(`${base}/api/items/${item.id}/caption-prompt`)).json();
      assert(before.needsDescription === true && before.imageUrl === item.imageUrl && !before.prompt.includes(item.quote || "@@"), JSON.stringify(before));
      const early = await postJson(`/api/items/${item.id}/caption-draft`, { caption: "Yayyy a red door!!", basedOn: before.basedOn });
      assert(early.saved === false && early.reason === "no-description", `a draft needs what the photo shows first: ${JSON.stringify(early)}`);
      const described = await postJson(`/api/items/${item.id}/description`, { text: "  a red door in the rain  " });
      assert(described.item.description === "a red door in the rain", JSON.stringify(described.item.description));
      const after = await (await fetch(`${base}/api/items/${item.id}/caption-prompt`)).json();
      assert(after.needsDescription === false && after.prompt.includes("a red door in the rain"), JSON.stringify(after));
      await postJson(`/api/items/${item.id}/style`, { extraTexts: [{ quote: "a box line" }] });
      const onText = await (await fetch(`${base}/api/items/${item.id}/caption-prompt`)).json();
      // 1.10 (Arjang #435): with text showing, the text stays the topic and the photo comes along.
      assert(onText.needsDescription === false && onText.prompt.includes("a box line") && onText.prompt.includes("a red door"), "with text showing, the text is the topic and the photo comes too");
    } finally {
      await postJson(`/api/settings/caption-voice`, { voice: "" });
    }
  });
  await check("v1.9 a model draft is checked like the original's output with no voice; with a voice only Pollen's rules apply", async () => {
    assert(draftProblems("slow coffee wins", { voice: "" }).length === 0, "a good short draft");
    assert(draftProblems("one two three four five six seven eight nine", { voice: "" }).length === 1, "nine words");
    assert(draftProblems("x".repeat(81), { voice: "" }).length === 1, "81 characters");
    assert(draftProblems("mood #sunday", { voice: "" }).length === 1, "a hashtag");
    assert(draftProblems("  ", { voice: "" }).length === 1, "empty");
    assert(draftProblems("Yayyy this whole long sentence in her voice has many more words than eight!!", { voice: "warm" }).length === 0, "a voice has no length rule of its own");
    assert(draftProblems("so good \u2728", { voice: "warm" }).length === 1, "Pollen's rules still apply");
  });
  await check("v1.9 a model may draft blank captions, and offline placeholders on covers made after the release", async () => {
    const opts = { offlineDraft: "slow mornings", fillFrom: 1000 };
    const at = (o) => ({ status: "queue", caption: "slow mornings", quote: "slow mornings", createdAt: 2000, ...o });
    assert(canDraft(at({ captionSource: "placeholder" }), opts), "a new placeholder");
    assert(!canDraft(at({ captionSource: "placeholder", createdAt: 500 }), opts), "an older cover waits for backfill");
    assert(canDraft(at({ captionSource: "placeholder", createdAt: 500 }), { ...opts, fillFrom: 0 }), "backfill opens it");
    assert(canDraft(at({ caption: " ", captionSource: "human", createdAt: 500 }), opts), "a blank caption always gets a draft");
    assert(!canDraft(at({ captionSource: "human" }), opts) && !canDraft(at({ captionSource: "model" }), opts), "typed and model captions are locked");
    assert(canDraft(at({}), opts), "an old row that matches its offline draft is a placeholder");
    assert(!canDraft(at({ caption: "my own words" }), opts), "an old row with other words is locked");
    assert(!canDraft(at({ caption: "", status: "rejected" }), opts), "passed covers are left alone");
    // 1.21.0: a remix on the spot gives an older cover a new quote and a fresh placeholder, which a model may draft, as it
    // could draft 1.17's remix copy.
    assert(canDraft(at({ captionSource: "placeholder", createdAt: 500, remixedAt: 3000 }), opts), "a cover remixed since drafting started");
    assert(!canDraft(at({ captionSource: "placeholder", createdAt: 500, remixedAt: 800 }), opts), "a remix from before drafting started waits for backfill");
  });
  await check("v1.9 captions keep their source; upstream has no model, so its fill keeps the offline draft", async () => {
    const item = await newItem("source.png");
    assert(item.captionSource === "placeholder" && item.caption, JSON.stringify(item));
    const want = await (await fetch(`${base}/api/captions/wanted`)).json();
    assert(want.ids.includes(item.id), `a new placeholder is wanted: ${JSON.stringify(want)}`);
    const fill = await postJson(`/api/items/${item.id}/caption-fill`, {});
    assert(fill.drafted === false && fill.reason === "no-model" && fill.item.caption === item.caption, JSON.stringify(fill));
    const typed = await postJson(`/api/items/${item.id}/edit`, { caption: "my own" });
    assert(typed.item.captionSource === "human", typed.item.captionSource);
    const want2 = await (await fetch(`${base}/api/captions/wanted`)).json();
    assert(!want2.ids.includes(item.id), "a typed caption is not wanted");
    await postJson(`/api/items/${item.id}/edit`, { caption: "" });
    const refill = await postJson(`/api/items/${item.id}/caption-fill`, {});
    assert(refill.drafted === true && refill.item.caption && refill.item.captionSource === "placeholder", JSON.stringify(refill));
    const redo = await postJson(`/api/items/${item.id}/edit`, { caption: "mine again" });
    const again = await postJson(`/api/items/${redo.item.id}/edit`, { regenerateCaption: true });
    assert(again.item.captionSource === "placeholder", again.item.captionSource);
  });
  await check("v1.9 a model's draft saves only while the caption is unchanged and draftable, then it's locked", async () => {
    const item = await newItem("draft.png");
    const p = await (await fetch(`${base}/api/items/${item.id}/caption-prompt`)).json();
    assert(p.canDraft === true && p.voice === false && p.basedOn === item.caption && p.prompt.startsWith("Write one Instagram caption"), JSON.stringify(p));
    const bad = await postJson(`/api/items/${item.id}/caption-draft`, { caption: "one two three four five six seven eight nine", basedOn: p.basedOn });
    assert(bad.saved === false && bad.reason === "rules" && bad.problems.length === 1, JSON.stringify(bad));
    const stale = await postJson(`/api/items/${item.id}/caption-draft`, { caption: "slow coffee", basedOn: "something else" });
    assert(stale.saved === false && stale.reason === "changed", JSON.stringify(stale));
    const ok = await postJson(`/api/items/${item.id}/caption-draft`, { caption: "slow coffee", basedOn: p.basedOn });
    assert(ok.saved === true && ok.item.caption === "slow coffee" && ok.item.captionSource === "model", JSON.stringify(ok));
    const again = await postJson(`/api/items/${item.id}/caption-draft`, { caption: "another", basedOn: "slow coffee" });
    assert(again.saved === false && again.reason === "locked", JSON.stringify(again));
  });
  await check("v1.9 undo can put a caption's source back with its words", async () => {
    const item = await newItem("undo-source.png");
    const typed = await postJson(`/api/items/${item.id}/edit`, { caption: "mine" });
    assert(typed.item.captionSource === "human", "typed");
    const back = await postJson(`/api/items/${item.id}/edit`, { caption: item.caption, captionSource: "placeholder" });
    assert(back.item.captionSource === "placeholder" && back.item.caption === item.caption, JSON.stringify(back.item));
    const none = await postJson(`/api/items/${item.id}/edit`, { caption: "old words", captionSource: null });
    assert(!("captionSource" in none.item), "null clears the source, so an old row reads as it did");
    const odd = await postJson(`/api/items/${item.id}/edit`, { caption: "x", captionSource: "robot" });
    assert(odd.item.captionSource === "human", "anything else counts as typed");
  });
  await check("v1.9 the caption voice is the space's own setting; empty means none; backfill opens older covers", async () => {
    const before = await (await fetch(`${base}/api/settings/caption-voice`)).json();
    assert(before.voice === "" && before.fillFrom > 0, JSON.stringify(before));
    const set = await postJson(`/api/settings/caption-voice`, { voice: "  Warm and short.  " });
    assert(set.voice === "Warm and short." && set.fillFrom === before.fillFrom, JSON.stringify(set));
    assert(readFileSync(join(DATA, "settings.json"), "utf8").includes("Warm and short."), "the voice lives in the space's own data");
    const item = await newItem("voiced.png");
    const p = await (await fetch(`${base}/api/items/${item.id}/caption-prompt`)).json();
    assert(p.voice === true && p.prompt.includes("Warm and short.") && !p.prompt.includes("One to eight words"), JSON.stringify(p));
    const back = await postJson(`/api/settings/caption-voice`, { backfill: true });
    assert(back.fillFrom === 0 && back.voice === "Warm and short.", JSON.stringify(back));
    const cleared = await postJson(`/api/settings/caption-voice`, { voice: "" });
    assert(cleared.voice === "" && cleared.fillFrom === 0, JSON.stringify(cleared));
  });
  await check("v1.9.1 a custom color can be removed from her list; the 11 colors stay", async () => {
    const item = await newItem("custom-remove.png");
    await postJson(`/api/items/${item.id}/style`, { textColor: "#ABCDEF" });
    const before = await (await fetch(`${base}/api/palette`)).json();
    assert(before.customColors.includes("#ABCDEF"), JSON.stringify(before.customColors));
    const removed = await postJson(`/api/palette/custom-colors/remove`, { hex: "#abcdef" });
    assert(!removed.customColors.includes("#ABCDEF") && removed.palette.length === 11, JSON.stringify(removed));
    const again = await postJson(`/api/palette/custom-colors/remove`, { hex: "#ABCDEF" });
    assert(JSON.stringify(again.customColors) === JSON.stringify(removed.customColors), "removing it twice changes nothing");
    const bad = await fetch(`${base}/api/palette/custom-colors/remove`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ hex: "red" }) });
    assert(bad.status === 400, `a bad color answers 400, got ${bad.status}`);
    const cover = await (await fetch(`${base}/api/items?status=queue`)).json();
    assert(cover.items.find((i) => i.id === item.id).textColor === "#ABCDEF", "covers keep their color");
  });
  // ---------- v1.10: the comment call switch (Arjang #435) ----------
  const CALLS = [{ keyword: "SLOW", line: "Comment SLOW and I'll send you my practice!!" }, { keyword: "EFFORT", line: "Comment EFFORT and I'll send you where I start!!" }];
  await check("v1.10 a cover posts its comment call only when its switch is on", async () => {
    assert(postedCaption({ caption: "golden hour" }, CALLS) === "golden hour", "off by default");
    assert(postedCaption({ caption: "golden hour", cta: "EFFORT" }, CALLS) === "Comment EFFORT and I'll send you where I start!! golden hour", "on puts the call first");
    assert(postedCaption({ caption: "golden hour", cta: "slow" }, CALLS).startsWith("Comment SLOW"), "keywords match in any case");
    assert(postedCaption({ caption: "golden hour", cta: "GONE" }, CALLS) === "golden hour", "a call no longer on her list adds nothing");
    assert(postedCaption({ caption: "  ", cta: "SLOW" }, CALLS) === "Comment SLOW and I'll send you my practice!!", "a call with no caption posts alone");
    assert(ctaFor({ cta: "slow" }, CALLS).keyword === "SLOW" && ctaFor({}, CALLS) === null, "lookup");
    const good = cleanCtas([{ keyword: " slow ", line: "  Comment SLOW and I'll send you my practice!!  " }]);
    assert(!good.error && good.ctas[0].keyword === "SLOW" && good.ctas[0].line === "Comment SLOW and I'll send you my practice!!", JSON.stringify(good));
    assert(cleanCtas([{ keyword: "SLOW", line: "Comment FAST to get it!!" }]).error, "the line must carry its keyword");
    assert(cleanCtas([{ keyword: "two words", line: "Comment two words!!" }]).error, "a keyword is one word");
    assert(cleanCtas([{ keyword: "SLOW", line: "Comment SLOW ✨" }]).error, "a line Pollen would refuse is refused");
    assert(cleanCtas([{ keyword: "SLOW", line: "Comment SLOW!!" }, { keyword: "slow", line: "Comment SLOW now!!" }]).error, "one line per keyword");
    assert(/comment CTAs/.test(cleanCtas(Array.from({ length: 7 }, (_, i) => ({ keyword: `K${i}`, line: `Comment K${i}!!` }))).error || ""), "six at most, named comment CTAs");
    assert(!cleanCtas([]).error && cleanCtas([]).ctas.length === 0, "an empty list clears them");
    assert(bakedCta("Comment SLOW and I'll send you my practice!! golden hour", CALLS), "her line baked in");
    assert(bakedCta("golden hour!! comment slow for the practice!!", CALLS), "her keyword's call anywhere, any case");
    assert(bakedCta("Comment WORD and I'll send it!! hi", []), "a call at the start, even with no list");
    assert(!bakedCta("I comment on the slow river!!", CALLS) && !bakedCta("golden hour", []), "her words are fine");
  });
  // ---------- v1.10.1: Comment CTA, and off really hides it (Arjang #453, Quill #458) ----------
  await check("v1.10.1 one helper decides what shows and what posts, shared by the page and the server", async () => {
    assert(plainCaption === sharedCall.plainCaption && postedCaption === sharedCall.postedCaption && ctaFor === sharedCall.ctaFor, "the server uses the page's helper");
  });
  await check("v1.10.1 off leaves a call written into the caption out, and on adds her line once", async () => {
    const baked = `${CALLS[0].line} golden hour with you`;
    assert(plainCaption(baked, CALLS) === "golden hour with you", `her line at the start: ${plainCaption(baked, CALLS)}`);
    assert(postedCaption({ caption: baked }, CALLS) === "golden hour with you", "off posts the plain caption");
    assert(postedCaption({ caption: baked, cta: "SLOW" }, CALLS) === `${CALLS[0].line} golden hour with you`, "on adds her line once");
    assert(postedCaption({ caption: baked, cta: "EFFORT" }, CALLS) === `${CALLS[1].line} golden hour with you`, "the other call replaces the written one");
    assert(plainCaption(`${CALLS[0].line.toUpperCase()} golden hour`, CALLS) === "golden hour", "her line in any case");
    assert(plainCaption(`golden hour!! ${CALLS[1].line}`, CALLS) === "golden hour!!", "her line at the end");
    assert(plainCaption(`golden hour!!\n\n${CALLS[1].line}\n\nslow mornings`, CALLS) === "golden hour!!\n\nslow mornings", "the rest keeps its shape");
    assert(plainCaption("Comment WORD and I'll send it!! golden hour", []) === "golden hour", "a Comment WORD sentence at the start, even with no list");
    assert(plainCaption("Comment WORD for my 3.5 minute practice!! golden hour", []) === "golden hour", "a decimal doesn't end the call early");
    assert(plainCaption("Comment below if you feel it!!", CALLS) === "Comment below if you feel it!!", "an ordinary word after comment stays");
    assert(plainCaption("I comment on the slow river!!", CALLS) === "I comment on the slow river!!", "her words stay");
    assert(plainCaption("golden hour", CALLS) === "golden hour" && plainCaption("", CALLS) === "" && plainCaption(undefined, CALLS) === "", "nothing to cut");
    assert(plainCaption(CALLS[0].line, CALLS) === "" && postedCaption({ caption: CALLS[0].line }, CALLS) === "", "a caption that is only a call is empty when off");
    assert(postedCaption({ caption: CALLS[0].line, cta: "SLOW" }, CALLS) === CALLS[0].line, "and her line alone when on");
  });
  await check("v1.10 the space keeps its comment calls, and a cover's switch is off until she turns it on", async () => {
    const empty = await (await fetch(`${base}/api/settings/caption-ctas`)).json();
    assert(Array.isArray(empty.ctas) && empty.ctas.length === 0, `upstream ships none: ${JSON.stringify(empty)}`);
    const set = await postJson(`/api/settings/caption-ctas`, { ctas: [{ keyword: "slow", line: CALLS[0].line }, CALLS[1]] });
    assert(set.ctas.length === 2 && set.ctas[0].keyword === "SLOW", JSON.stringify(set));
    assert(readFileSync(join(DATA, "settings.json"), "utf8").includes("Comment SLOW"), "her calls live in the space's own data");
    try {
      const bad = await fetch(`${base}/api/settings/caption-ctas`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ctas: [{ keyword: "SLOW", line: "no keyword here" }] }) });
      assert(bad.status === 400 && /keyword/i.test((await bad.json()).error), `a bad list answers 400, got ${bad.status}`);
      const still = await (await fetch(`${base}/api/settings/caption-ctas`)).json();
      assert(still.ctas.length === 2, "a refused list changes nothing");
      const item = await newItem("cta.png");
      assert(item.cta == null, `off by default: ${item.cta}`);
      const on = await postJson(`/api/items/${item.id}/edit`, { cta: "effort" });
      assert(on.item.cta === "EFFORT" && on.item.caption === item.caption, `on, with the caption untouched: ${JSON.stringify(on.item)}`);
      const other = await postJson(`/api/items/${item.id}/edit`, { note: "hi" });
      assert(other.item.cta === "EFFORT", "other edits leave the switch alone");
      const unknown = await fetch(`${base}/api/items/${item.id}/edit`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cta: "NOPE" }) });
      assert(unknown.status === 400 && /comment CTA/.test((await unknown.json()).error), `a call that isn't on her list answers 400 and says comment CTA, got ${unknown.status}`);
      const off = await postJson(`/api/items/${item.id}/edit`, { cta: null });
      assert(!("cta" in off.item), `off clears it: ${JSON.stringify(off.item.cta)}`);
    } finally {
      await postJson(`/api/settings/caption-ctas`, { ctas: [] });
    }
  });
  await check("v1.10 a draft with a comment call baked in is refused, so the switch stays the only way in", async () => {
    await postJson(`/api/settings/caption-ctas`, { ctas: [CALLS[0]] });
    try {
      const item = await newItem("cta-draft.png");
      const p = await (await fetch(`${base}/api/items/${item.id}/caption-prompt`)).json();
      const baked = await postJson(`/api/items/${item.id}/caption-draft`, { caption: `${CALLS[0].line} slow coffee`, basedOn: p.basedOn });
      assert(baked.saved === false && baked.reason === "rules" && baked.problems.some((x) => /comment CTA/.test(x)), JSON.stringify(baked));
      assert(draftProblems("Comment WORD and get it!! hi", { voice: "warm", ctas: [] }).some((x) => /comment CTA/.test(x)), "a call is refused even with no list");
      assert(draftProblems("slow coffee", { voice: "", ctas: [CALLS[0]] }).length === 0, "a plain draft still passes");
    } finally {
      await postJson(`/api/settings/caption-ctas`, { ctas: [] });
    }
  });
  await check("v1.10 a voiced caption always carries the photo, text covers too, and leaves the comment call out", async () => {
    const text = { quote: "slow mornings", description: "a woman on a balcony", showQuote: true, extraTexts: [] };
    const voiced = captionPrompt(text, "warm");
    assert(voiced.includes("slow mornings") && voiced.includes("a woman on a balcony") && /something specific in the photo/i.test(voiced), voiced);
    assert(/subtext/i.test(voiced) && /curiosity loops/i.test(voiced) && /the more open loops, the better/i.test(voiced), `#453's standard: ${voiced}`);
    assert(/leave out any call to comment/i.test(voiced), `the switch adds the call: ${voiced}`);
    assert(needsDescription({ ...text, description: "" }, "warm") === true, "a text cover needs its photo described too");
    assert(needsDescription({ ...text, description: "" }, "") === false, "with no voice nothing is needed");
    assert(!/allude|call to comment|subtext|curiosity/i.test(captionPrompt(text, "")), "the no-voice prompt stays the original's");
  });
  // ---------- v1.11: downloaded songs (Arjang #477, #480; Quill #482; Symphony #481, #491) ----------
  let before111;
  await check("v1.11 the songs folder is empty by default, and a folder the app can't use is refused with the reason", async () => {
    before111 = await newItem("songs-before.png");
    const empty = await (await fetch(`${base}/api/songs`)).json();
    assert(empty.connected === false && empty.folder === null && Array.isArray(empty.songs) && empty.songs.length === 0, `nothing connected: ${JSON.stringify(empty)}`);
    for (const [folder, why] of [["relative/songs", /full path/i], [join(SONGS, "nope"), /isn't there|not a folder/i], [NO_MANIFEST, /manifest\.json/]]) {
      const r = await fetch(`${base}/api/songs/folder`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ folder }) });
      const b = await r.json();
      assert(r.status === 400 && why.test(b.error || ""), `${folder}: ${r.status} ${JSON.stringify(b)}`);
    }
    assert((await (await fetch(`${base}/api/songs`)).json()).connected === false, "a refused folder connects nothing");
    assert(!before111.songFile && before111.songSource !== "downloaded", `no clip before a folder is connected: ${JSON.stringify(before111)}`);
  });
  await check("v1.11 connecting reads Symphony's manifest and leaves out songs it can't play", async () => {
    const r = await postJson(`/api/songs/folder`, { folder: SONGS });
    assert(r.ok && r.connected && r.folder === SONGS && r.songs.length === 3, `three usable songs: ${JSON.stringify(r)}`);
    const list = await (await fetch(`${base}/api/songs`)).json();
    const a = list.songs.find((x) => x.id === "artist-a--song-a"), c = list.songs.find((x) => x.id === "artist-c--song-c");
    assert(a && a.artist === "Artist A" && a.title === "Song A" && a.hookStart === 44.2 && a.hookEnd === 59.1 && a.hookFile === "hooks/artist-a--song-a.m4a", JSON.stringify(a));
    assert(a.clipUrl === "/api/songs/clips/hooks/artist-a--song-a.m4a" && a.spotifyUrl.includes("open.spotify.com"), JSON.stringify(a));
    assert(c && c.hookStart === 5 && c.hookEnd === 20 && c.hookFile === "hooks/artist-c--song-c.m4a", `snake_case is read too: ${JSON.stringify(c)}`);
    assert(!list.songs.some((x) => ["outside", "backwards", "missing", "text"].includes(x.id)), `left out: ${list.songs.map((x) => x.id)}`);
    assert(readFileSync(join(DATA, "settings.json"), "utf8").includes(SONGS), "the folder lives in this copy's own settings");
  });
  await check("v1.11 the app serves a hook clip from its own address, and nothing else from the folder", async () => {
    const r = await fetch(`${base}/api/songs/clips/hooks/artist-a--song-a.m4a`);
    assert(r.ok && r.headers.get("content-type").startsWith("audio/mp4") && Buffer.from(await r.arrayBuffer()).equals(CLIP_A), `the clip: ${r.status} ${r.headers.get("content-type")}`);
    const mp3 = await fetch(`${base}/api/songs/clips/hooks/artist-b--song-b.mp3`);
    assert(mp3.ok && mp3.headers.get("content-type").startsWith("audio/mpeg"), `an mp3: ${mp3.headers.get("content-type")}`);
    const part = await fetch(`${base}/api/songs/clips/hooks/artist-a--song-a.m4a`, { headers: { Range: "bytes=0-3" } });
    assert(part.status === 206 && (await part.arrayBuffer()).byteLength === 4, `a range, so the player can seek: ${part.status}`);
    for (const path of ["manifest.json", "hooks/notes.txt", "hooks/not-there.m4a", "..%2Foutside.m4a", "hooks%2F..%2F..%2Foutside.m4a", "%2Fetc%2Fpasswd.m4a"]) {
      const bad = await fetch(`${base}/api/songs/clips/${path}`);
      assert(bad.status === 404, `${path} answered ${bad.status}`);
    }
  });
  await check("v1.11 with the folder connected, new covers and Shuffle pick downloaded songs, and older covers keep theirs", async () => {
    const fresh = await newItem("songs-new.png");
    assert(fresh.songSource === "downloaded" && /^hooks\//.test(fresh.songFile) && fresh.songPreviewUrl === `/api/songs/clips/${fresh.songFile}`, `a new cover: ${JSON.stringify(fresh)}`);
    assert(fresh.songHook && fresh.songHook.end > fresh.songHook.start && / - /.test(fresh.song), `with its hook: ${JSON.stringify(fresh.songHook)} ${fresh.song}`);
    const old = (await (await fetch(`${base}/api/items?status=queue`)).json()).items.find((i) => i.id === before111.id);
    assert(old.song === before111.song && !old.songFile, `an older cover keeps its song: ${JSON.stringify(old)}`);
    const shuffled = (await postJson(`/api/items/${before111.id}/edit`, { shuffleSong: true })).item;
    assert(shuffled.songSource === "downloaded" && shuffled.songFile && shuffled.songPreviewUrl === `/api/songs/clips/${shuffled.songFile}`, `shuffle picks from the list: ${JSON.stringify(shuffled)}`);
  });
  await check("v1.11 a typed song on the list gets its clip, any other typed song drops it, and undo puts the clip back", async () => {
    const item = await newItem("songs-typed.png");
    const onList = (await postJson(`/api/items/${item.id}/edit`, { song: "artist b - song b" })).item;
    assert(onList.songFile === "hooks/artist-b--song-b.mp3" && onList.songHook.start === 12 && onList.songHook.end === 27 && onList.songPreviewUrl === "/api/songs/clips/hooks/artist-b--song-b.mp3", JSON.stringify(onList));
    const other = (await postJson(`/api/items/${item.id}/edit`, { song: "Someone - Else" })).item;
    assert(!other.songFile && !other.songHook && other.songPreviewUrl === "" && other.song === "Someone - Else", `any other song drops the clip: ${JSON.stringify(other)}`);
    await postJson(`/api/items/${item.id}/edit`, { song: "Artist B - Song B" });
    const withLink = (await postJson(`/api/items/${item.id}/edit`, { song: "Someone - Else", songPreviewUrl: "https://example.com/preview.mp3" })).item;
    assert(!withLink.songFile && withLink.songPreviewUrl === "https://example.com/preview.mp3", `a preview sent with another song stays: ${JSON.stringify(withLink)}`);
    const undo = (await postJson(`/api/items/${item.id}/edit`, { song: onList.song, songPreviewUrl: onList.songPreviewUrl, songSpotifyUrl: "", songFile: onList.songFile, songHook: onList.songHook })).item;
    assert(undo.songFile === onList.songFile && undo.songHook.start === 12 && undo.songPreviewUrl === onList.songPreviewUrl, `undo: ${JSON.stringify(undo)}`);
    const sneaky = await fetch(`${base}/api/items/${item.id}/edit`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ song: "x", note: "changed", songFile: "../../etc/passwd" }) });
    assert(sneaky.status === 400, `a clip outside the folder is refused, got ${sneaky.status}`);
    const after = (await (await fetch(`${base}/api/items?status=queue`)).json()).items.find((i) => i.id === item.id);
    assert(after.song === onList.song && after.note !== "changed", "a refused edit changes nothing");
  });
  await check("v1.11 the Compose check counts a downloaded song as in the pool, and a song on no list as not", async () => {
    const item = await newItem("songs-verify.png");
    assert(item.songSource === "downloaded", `picked from the list: ${item.songSource}`);
    await postJson(`/api/items/${item.id}/edit`, { song: "Someone - Else" });
    const no = await postJson(`/api/items/${item.id}/verify`, {});
    assert(no.item.beacons.SONG_IN_POOL === false && no.item.songSource !== "downloaded", `on no list: ${JSON.stringify(no.item.beacons)} ${no.item.songSource}`);
    await postJson(`/api/items/${item.id}/edit`, { song: "Artist C - Song C" });
    const yes = await postJson(`/api/items/${item.id}/verify`, {});
    assert(yes.item.beacons.SONG_IN_POOL === true && yes.item.songSource === "downloaded", JSON.stringify(yes.item.beacons));
  });
  await check("v1.11 disconnecting stops the clips and the picks, and covers keep their song names", async () => {
    const item = await newItem("songs-disconnect.png");
    const off = await postJson(`/api/songs/folder`, { folder: null });
    assert(off.connected === false, JSON.stringify(off));
    assert((await fetch(`${base}/api/songs/clips/${item.songFile}`)).status === 404, "no folder, no clip");
    const later = await newItem("songs-after.png");
    assert(later.songSource !== "downloaded" && !later.songFile, `back to the old picks: ${JSON.stringify(later)}`);
    const kept = (await (await fetch(`${base}/api/items?status=queue`)).json()).items.find((i) => i.id === item.id);
    assert(kept.song === item.song && kept.songFile === item.songFile, "nothing stored is rewritten");
  });
  // ---------- v1.12: Symphony online (Arjang #477, #480, #483; Quill #497, #500; Symphony #496) ----------
  const symConnect = (code) => fetch(`${base}/api/connectors/symphony`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) });
  const getJson = async (path) => (await fetch(`${base}${path}`)).json();
  let symCover;
  await check("v1.12 Symphony is off by default, and a code that doesn't work is refused with the reason and stores nothing", async () => {
    const off = await getJson("/api/connectors/symphony");
    assert(off.connected === false && off.revoked === false, JSON.stringify(off));
    const page = await getJson("/api/symphony");
    assert(page.connected === false && page.songs.length === 0 && page.hot.rows.length === 0, `no songs: ${JSON.stringify(page).slice(0, 200)}`);
    assert((await fetch(`${base}/api/symphony/clips/sym-b--song-two`)).status === 404, "no code, no clip");
    const short = await symConnect("short");
    assert(short.status === 400 && /didn't work/.test((await short.json()).error), "a short code is refused");
    const wrong = await symConnect("x".repeat(43));
    assert(wrong.status === 401 && /didn't work/.test((await wrong.json()).error), `a wrong code is refused: ${wrong.status}`);
    assert(!readFileSync(join(DATA, "settings.json"), "utf8").includes('"symphony"'), "a refused code stores nothing");
    const songs = await getJson("/api/songs");
    assert(songs.source === null && songs.songs.length === 0, `no picks: ${JSON.stringify(songs)}`);
  });
  await check("v1.12 connecting reads the feed, the code stays in this copy's settings, and no endpoint answers with it", async () => {
    const r = await symConnect(SYM_CODE);
    const body = await r.json();
    assert(r.ok && body.ok && body.connected && body.songs === 4 && body.withClips === 2 && body.day === "2026-11-19", `connected: ${JSON.stringify(body)}`);
    assert(readFileSync(join(DATA, "settings.json"), "utf8").includes(SYM_CODE), "the code lives in this copy's own settings");
    for (const path of ["/api/connectors/symphony", "/api/symphony", "/api/health", "/api/setup/status", "/api/songs", "/api/connectors"]) {
      const text = await (await fetch(`${base}${path}`)).text();
      assert(!text.includes(SYM_CODE) && !text.includes("token=signed"), `${path} answers with the code or a signed link`);
    }
    const health = await getJson("/api/health");
    assert(health.symphony.connected === true, JSON.stringify(health.symphony));
  });
  await check("v1.12 the Songs data: New hot in order, playable parts marked, and anything unsafe or unusable left out", async () => {
    const page = await getJson("/api/symphony");
    assert(page.connected && page.stale === false && page.hot.date === "2026-11-19", JSON.stringify({ ...page, songs: page.songs.length }));
    assert(JSON.stringify(page.hot.rows) === JSON.stringify([{ id: "sym-b--song-two", badges: [{ text: "New on Shazam" }] }]), `hot rows: ${JSON.stringify(page.hot.rows)}`);
    assert(page.songs.map((s) => s.id).join(",") === "sym-a--song-one,sym-b--song-two,sym-c--no-hook,sym-d--elsewhere", `songs: ${page.songs.map((s) => s.id)}`);
    const [a, b, c, d] = page.songs;
    assert(a.hook.start === 44.4 && a.hook.label === "0:44 to 0:59" && a.hook.parts.length === 2 && a.hook.lines.length === 2 && JSON.stringify(a.clips) === "[true,true]", JSON.stringify(a.hook));
    assert(a.previewUrl.apple === "https://audio-ssl.itunes.apple.com/a.m4a" && a.previewUrl.spotify === null && a.previewStart.deezer === 41.5, `previews: ${JSON.stringify(a.previewUrl)}`);
    assert(JSON.stringify(a.replay) === "[0,10,99,99,0]" && a.depth.signals.applePreview === true && !("bad key!" in a.depth.signals), `replay and depth: ${JSON.stringify(a.replay)}`);
    assert(a.today.shazam.rank === 3 && a.links.spotify.includes("open.spotify.com") && !("clipLinks" in a) && !("clipUrls" in a), "today, links, and no signed links");
    assert(b.artwork === null && b.hook.label === "0:12 to 0:27" && JSON.stringify(b.hook.parts) === JSON.stringify([{ start: 12, end: 27 }]), `a javascript: link becomes nothing: ${JSON.stringify(b)}`);
    assert(c.hook === null && JSON.stringify(c.clips) === "[]", JSON.stringify(c));
    assert(d.hook.start === 5 && JSON.stringify(d.clips) === "[false]", `a clip link that points elsewhere is dropped: ${JSON.stringify(d.clips)}`);
  });
  await check("v1.12 a clip's stable address redirects to its signed link on Symphony's storage, and nothing else", async () => {
    const r = await fetch(`${base}/api/symphony/clips/sym-a--song-one`, { redirect: "manual" });
    assert(r.status === 302 && r.headers.get("location") === `${symBase}/storage/hooks/sym-a--song-one.m4a?token=signed` && r.headers.get("cache-control") === "no-store", `the hook: ${r.status} ${r.headers.get("location")}`);
    const two = await fetch(`${base}/api/symphony/clips/sym-a--song-one?part=1`, { redirect: "manual" });
    assert(two.status === 302 && two.headers.get("location").includes("sym-a--song-one-2.m4a"), `part 2: ${two.headers.get("location")}`);
    const audio = await fetch(`${base}/api/symphony/clips/sym-a--song-one`);
    assert(audio.ok && audio.headers.get("content-type") === "audio/mp4" && Buffer.from(await audio.arrayBuffer()).equals(SYM_CLIP_1), "following it plays the clip");
    for (const path of ["sym-a--song-one?part=2", "sym-a--song-one?part=-1", "sym-a--song-one?part=x", "nope", "sym-c--no-hook", "sym-d--elsewhere", "..%2Fetc", "Bad%20Id!"]) {
      const bad = await fetch(`${base}/api/symphony/clips/${path}`, { redirect: "manual" });
      assert(bad.status === 404, `${path} answered ${bad.status}`);
    }
  });
  await check("v1.13.2 the page asks where a clip plays from: this app's own clip address, which doesn't expire, never the code or a signed link", async () => {
    const hook = await fetch(`${base}/api/symphony/clip-url?id=sym-a--song-one`);
    assert(hook.ok && hook.headers.get("cache-control") === "no-store", `the hook: ${hook.status}`);
    assert(JSON.stringify(await hook.json()) === JSON.stringify({ found: true, url: "/api/symphony/clips/sym-a--song-one" }), "the hook's address");
    const two = await getJson("/api/symphony/clip-url?id=sym-a--song-one&part=1");
    assert(JSON.stringify(two) === JSON.stringify({ found: true, url: "/api/symphony/clips/sym-a--song-one?part=1" }), `part 2, with no expiresAt: ${JSON.stringify(two)}`);
    for (const q of ["id=sym-a--song-one&part=2", "id=sym-a--song-one&part=-1", "id=sym-a--song-one&part=x", "id=nope", "id=sym-c--no-hook", "id=sym-d--elsewhere", "id=..%2Fetc", "id=Bad%20Id!", ""]) {
      const r = await fetch(`${base}/api/symphony/clip-url?${q}`);
      const text = await r.text();
      assert(r.status === 404 && text === JSON.stringify({ found: false, url: "", error: "clip not found" }) && !text.includes("token=") && !text.includes(SYM_CODE), `${q} answered ${r.status} ${text}`);
    }
  });
  await check("v1.12 with no songs folder, new covers and Shuffle pick Symphony's songs, New hot first, each with its hook clip", async () => {
    const list = await getJson("/api/songs");
    assert(list.connected === false && list.source === "symphony" && list.songs.map((s) => s.id).join(",") === "sym-b--song-two,sym-a--song-one", `picks: ${JSON.stringify(list)}`);
    const a = list.songs.find((s) => s.id === "sym-a--song-one");
    assert(a.hookFile === "symphony:sym-a--song-one" && a.clipUrl === "/api/symphony/clips/sym-a--song-one" && a.spotifyUrl.includes("open.spotify.com") && a.replayPeak === 47, JSON.stringify(a));
    symCover = await newItem("symphony-new.png");
    assert(symCover.songSource === "downloaded" && /^symphony:sym-/.test(symCover.songFile) && symCover.songPreviewUrl === `/api/symphony/clips/${symCover.songFile.slice(9)}`, `a new cover: ${JSON.stringify(symCover)}`);
    assert(symCover.songHook && symCover.songHook.end > symCover.songHook.start && / - /.test(symCover.song), `with its hook: ${JSON.stringify(symCover.songHook)}`);
    const shuffled = (await postJson(`/api/items/${symCover.id}/edit`, { shuffleSong: true })).item;
    assert(/^symphony:sym-/.test(shuffled.songFile) && shuffled.songSource === "downloaded", `shuffle: ${JSON.stringify(shuffled)}`);
  });
  await check("v1.12 a typed song on Symphony's list gets its clip, Use on this cover and undo send it whole, and a bad id is refused", async () => {
    const typed = (await postJson(`/api/items/${symCover.id}/edit`, { song: "sym artist a - song one" })).item;
    assert(typed.songFile === "symphony:sym-a--song-one" && typed.songHook.start === 44.4 && typed.songHook.end === 59.4 && typed.songPreviewUrl === "/api/symphony/clips/sym-a--song-one", JSON.stringify(typed));
    const use = { song: "Sym Artist B - Song Two", songFile: "symphony:sym-b--song-two", songHook: { start: 12, end: 27 }, songPreviewUrl: "/api/symphony/clips/sym-b--song-two", songSpotifyUrl: "", songSource: "downloaded" };
    const used = (await postJson(`/api/items/${symCover.id}/edit`, use)).item;
    assert(used.song === use.song && used.songFile === use.songFile && used.songHook.end === 27 && used.songPreviewUrl === use.songPreviewUrl && used.songSource === "downloaded", `use on this cover: ${JSON.stringify(used)}`);
    const back = (await postJson(`/api/items/${symCover.id}/edit`, { song: typed.song, songFile: typed.songFile, songHook: typed.songHook, songPreviewUrl: typed.songPreviewUrl, songSpotifyUrl: typed.songSpotifyUrl, songSource: "downloaded" })).item;
    assert(back.songFile === "symphony:sym-a--song-one" && back.songHook.start === 44.4, `undo: ${JSON.stringify(back)}`);
    for (const songFile of ["symphony:../x", "symphony:", "symphony:Bad Id!"]) {
      const bad = await fetch(`${base}/api/items/${symCover.id}/edit`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ song: "x", songFile, songHook: { start: 1, end: 2 }, note: "changed" }) });
      assert(bad.status === 400, `${songFile} answered ${bad.status}`);
    }
    const noHook = await fetch(`${base}/api/items/${symCover.id}/edit`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ song: "x", songFile: "symphony:sym-a--song-one" }) });
    assert(noHook.status === 400, `a clip with no hook answered ${noHook.status}`);
    const after = (await getJson("/api/items?status=queue")).items.find((i) => i.id === symCover.id);
    assert(after.songFile === "symphony:sym-a--song-one" && after.note !== "changed", "a refused edit changes nothing");
  });
  await check("v1.12 the Compose check counts a Symphony song as in the pool", async () => {
    const yes = await postJson(`/api/items/${symCover.id}/verify`, {});
    assert(yes.item.beacons.SONG_IN_POOL === true, JSON.stringify(yes.item.beacons));
  });
  await check("v1.12 a connected songs folder wins over Symphony, and disconnecting it brings Symphony's picks back", async () => {
    await postJson(`/api/songs/folder`, { folder: SONGS });
    try {
      const list = await getJson("/api/songs");
      assert(list.source === "folder" && list.songs.every((s) => s.hookFile.startsWith("hooks/")), `the folder's songs: ${JSON.stringify(list.songs.map((s) => s.hookFile))}`);
      const fromFolder = await newItem("symphony-folder.png");
      assert(/^hooks\//.test(fromFolder.songFile), `the folder wins: ${fromFolder.songFile}`);
      const r = await fetch(`${base}/api/symphony/clips/sym-a--song-one`, { redirect: "manual" });
      assert(r.status === 302, "a cover's Symphony clip still plays");
    } finally {
      await postJson(`/api/songs/folder`, { folder: null });
    }
    assert((await getJson("/api/songs")).source === "symphony", "Symphony's picks are back");
  });
  await check("v1.12 the feed is read at most once per 30 minutes, and again before a redirect when its links are about to expire", async () => {
    const reads = sym.reads;
    for (let i = 0; i < 3; i++) { await getJson("/api/symphony"); await fetch(`${base}/api/symphony/clips/sym-b--song-two`, { redirect: "manual" }); await newItem(`symphony-cache-${i}.png`); }
    assert(sym.reads === reads, `read ${sym.reads - reads} more times`);
    sym.expiresIn = 5 * 60 * 1000; // inside the 10 minute margin
    try {
      assert((await symConnect(SYM_CODE)).ok, "reconnected");
      const before = sym.reads;
      const r = await fetch(`${base}/api/symphony/clips/sym-b--song-two`, { redirect: "manual" });
      assert(r.status === 302 && sym.reads === before + 1, `links about to expire are read again first: ${r.status}, ${sym.reads - before} reads`);
    } finally {
      sym.expiresIn = 24 * 3600 * 1000;
      await symConnect(SYM_CODE);
    }
  });
  await check("v1.12 a code that stops working disconnects Symphony with the reason, and covers keep their songs", async () => {
    sym.expiresIn = 5 * 60 * 1000;
    await symConnect(SYM_CODE);
    sym.revoked = true;
    try {
      const r = await fetch(`${base}/api/symphony/clips/sym-a--song-one`, { redirect: "manual" });
      assert(r.status === 404, `no clip once the code fails: ${r.status}`);
      const st = await getJson("/api/connectors/symphony");
      assert(st.connected === false && st.revoked === true && /doesn't work anymore/.test(st.message), JSON.stringify(st));
      assert(!readFileSync(join(DATA, "settings.json"), "utf8").includes(SYM_CODE), "the dead code is gone from settings");
      const kept = (await getJson("/api/items?status=queue")).items.find((i) => i.id === symCover.id);
      assert(kept.songFile === "symphony:sym-a--song-one" && / - /.test(kept.song), "covers keep their songs");
      const later = await newItem("symphony-revoked.png");
      assert(!String(later.songFile || "").startsWith("symphony:"), `no Symphony picks: ${later.songFile}`);
    } finally {
      sym.revoked = false;
      sym.expiresIn = 24 * 3600 * 1000;
    }
  });
  await check("v1.12 disconnecting removes the code, the Songs data and the picks, and covers keep their songs", async () => {
    assert((await symConnect(SYM_CODE)).ok, "connected again");
    const off = await (await symConnect(null)).json();
    assert(off.ok && off.connected === false && off.revoked === false, JSON.stringify(off));
    assert(!readFileSync(join(DATA, "settings.json"), "utf8").includes(SYM_CODE), "the code is gone");
    const page = await getJson("/api/symphony");
    assert(page.connected === false && page.songs.length === 0, "no Songs data");
    assert((await fetch(`${base}/api/symphony/clips/sym-a--song-one`, { redirect: "manual" })).status === 404, "no clips");
    assert((await fetch(`${base}/api/symphony/clip-url?id=sym-a--song-one`)).status === 404, "no clip addresses");
    const kept = (await getJson("/api/items?status=queue")).items.find((i) => i.id === symCover.id);
    assert(kept.songFile === "symphony:sym-a--song-one", "nothing stored is rewritten");
  });
  await check("v1.13.1 undo can put back a song source a ported space keeps, such as manual", async () => {
    const item = await newItem("source-manual.png");
    const back = (await postJson(`/api/items/${item.id}/edit`, { song: "Someone - Else", songPreviewUrl: "", songSpotifyUrl: "", songFile: null, songHook: null, songSource: "manual" })).item;
    assert(back.songSource === "manual", `manual comes back with undo: ${back.songSource}`);
    const odd = (await postJson(`/api/items/${item.id}/edit`, { song: "Someone - Else", songSource: "made-up" })).item;
    assert(odd.songSource === "manual", `a source that isn't known is ignored: ${odd.songSource}`);
  });
  await check("v1.4 a rating can be cleared, so undo can take back a first rating", async () => {
    const item = await newItem("quill-rate.png");
    const r = await postJson(`/api/items/${item.id}/rate`, { songRating: 6 });
    assert(r.item.songRating === 6, "rated");
    const cleared = await postJson(`/api/items/${item.id}/rate`, { songRating: null });
    assert(cleared.item.songRating === null, `cleared to ${cleared.item.songRating}`);
  });
  // 1.21.0: a remix makes no copy any more, so Reject and revise is what makes a new version now.
  await check("v1.4 a revision is its own cover: removing its slide keeps the original's, and it isn't booked with Pollen", async () => {
    const item = await newItem("quill-remix.png");
    const form = new FormData();
    form.append("slide", new Blob([PNG_1PX], { type: "image/png" }), "remix-slide.png");
    await (await fetch(`${base}/api/items/${item.id}/slides`, { method: "POST", body: form })).json();
    await postJson(`/api/items/${item.id}/verify`); // a checked cover: its check and its stamp stay with it (1.13.9)
    const remix = (await postJson(`/api/items/${item.id}/reject-revise`, { note: "again" })).item;
    assert(remix.parentId === item.id && remix.revision === 2, `a new version: ${JSON.stringify([remix.parentId, remix.revision])}`);
    await postJson(`/api/items/${remix.id}/slides/0/remove`, {});
    const original = (await (await fetch(`${base}/api/items?status=rejected`)).json()).items.find((i) => i.id === item.id);
    assert(!original.slides[0].deletedAt, "removing the remix's slide removed the original's too");
    assert(remix.pollen == null && remix.pollenRender == null && remix.beacons == null && remix.composeAttestedAt == null && remix.beaconsVersion == null
      && remix.rationale == null, // 1.21.0: the check's caveman lines are check state too
      `remix carries Pollen or check state: ${JSON.stringify([remix.pollen, remix.pollenRender, remix.beacons, remix.composeAttestedAt, remix.beaconsVersion, remix.rationale])}`);
  });
  await check("trending refresh saves", async () => {
    const r = await (await fetch(`${base}/api/trending/refresh`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ songs: [{ title: "Smoke Song", artist: "Tester" }], source: "smoke" }) })).json();
    assert(r.trending.songs[0].title === "Smoke Song", "trending should save");
    assert(readFileSync(join(DATA, "trending-instagram.json"), "utf8") === seedBefore, "the shipped trending seed must stay untouched so updates never collide with it");
    assert(existsSync(join(DATA, "trending.json")), "refreshed trending should live in data/trending.json");
    const t = await (await fetch(`${base}/api/trending`)).json();
    assert(t.songs[0].title === "Smoke Song", "the refreshed list should be the one in use");
  });
  await check("quote toggle locked, quiz generalized, steal unlocks", async () => {
    const items = await (await fetch(`${base}/api/items?status=queue`)).json();
    const id = items.items[0].id;
    const st0 = await (await fetch(`${base}/api/quotes/status`)).json();
    assert(st0.unlocked === false, "quotes should start locked");
    const quiz = await (await fetch(`${base}/api/quiz/quotes`)).json();
    assert(quiz.quotes.length > 100, "quiz pool should be large");
    assert(!quiz.quotes.some((q) => /arjang|firerugs|modeling contract/i.test(q.text)), "quiz pool must exclude Arjang specific quotes");
    const locked = await fetch(`${base}/api/items/${id}/quote-toggle`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ showQuote: true }) });
    assert(locked.status === 403, "toggle on should be refused while locked");
    assert(st0.quoteOverlay === null, `the one switch for every cover starts unset: ${st0.quoteOverlay}`);
    const lockedAll = await fetch(`${base}/api/settings/quote-overlay`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ on: true }) });
    assert(lockedAll.status === 403, `the one switch can't turn quotes on while they're locked: ${lockedAll.status}`);
    // 1.13.9 (Quill #725): while locked the server checks no quote; the first quote she keeps rechecks every checked cover.
    const lockedCover = await newItem("lock-quiz.png");
    const lockedCheck = (await postJson(`/api/items/${lockedCover.id}/verify`)).item;
    assert(lockedCheck.beacons.QUOTE_IN_STOCK === null, `locked: NOT NEEDED: ${JSON.stringify(lockedCheck.beacons)}`);
    await fetch(`${base}/api/quiz/decide`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: quiz.quotes[0].text, keep: true }) });
    const st1 = await (await fetch(`${base}/api/quotes/status`)).json();
    assert(st1.unlocked === true && st1.creatorQuoteCount >= 1, "stealing one quote should unlock");
    const unlockedCheck = (await (await fetch(`${base}/api/items?status=queue`)).json()).items.find((i) => i.id === lockedCover.id);
    assert(unlockedCheck.beacons.QUOTE_IN_STOCK !== null && unlockedCheck.showQuote === lockedCheck.showQuote && unlockedCheck.showQuoteSet === lockedCheck.showQuoteSet,
      `keeping her first quote rechecks a checked cover, beacons only: ${JSON.stringify(unlockedCheck.beacons)}`);
    const on = await (await fetch(`${base}/api/items/${id}/quote-toggle`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ showQuote: true }) })).json();
    assert(on.item.showQuote === true, "toggle should save once unlocked");
  });
  await check("v1.5.1 connect merges by default; with replace her list becomes exactly the quotes sent", async () => {
    const before = await (await fetch(`${base}/api/quotes/status`)).json();
    const merged = await postJson("/api/quotes/connect", { quotes: ["Old line one", "Old line two"] });
    assert(merged.creatorQuoteCount === before.creatorQuoteCount + 2, `connect without replace should still merge: ${merged.creatorQuoteCount}`);
    const replaced = await postJson("/api/quotes/connect", { quotes: ["New line A", "New line B", " New line C ", "New line B"], replace: true });
    assert(replaced.creatorQuoteCount === 3, `replace should leave exactly the 3 distinct quotes sent: ${replaced.creatorQuoteCount}`);
    const list = (await (await fetch(`${base}/api/quotes`)).json()).quotes.map((q) => q.text);
    assert(JSON.stringify(list) === JSON.stringify(["New line A", "New line B", "New line C"]), `her list should be only the new quotes, in order: ${list}`);
    assert(replaced.unlocked === true && replaced.quizRemaining === before.quizRemaining, "replace leaves the quiz verdicts and the unlock as they were");
    const empty = await fetch(`${base}/api/quotes/connect`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ quotes: [], replace: true }) });
    assert(empty.status === 400, `an empty replace must be refused, not wipe her list: ${empty.status}`);
    assert((await (await fetch(`${base}/api/quotes/status`)).json()).creatorQuoteCount === 3, "a refused replace changes nothing");
  });
  await check("v1.5.2 a cover with the quote off doesn't need a quote in stock; flipping the quote rechecks a checked cover", async () => {
    const item = await newItem("quote-off.png");
    await postJson(`/api/items/${item.id}/edit`, { quote: "i just logged onto instagram" });
    await postJson(`/api/items/${item.id}/quote-toggle`, { showQuote: false }); // quotes show by default since 1.13.9
    const off = (await postJson(`/api/items/${item.id}/verify`)).beacons;
    assert(off.QUOTE_IN_STOCK === null, `quote off: the stock check doesn't apply: ${JSON.stringify(off)}`);
    assert(off.STEPS_VERIFIED === (off.SONG_IN_POOL === true), `quote off: the steps rest on the image and the song: ${JSON.stringify(off)}`);
    const on = (await postJson(`/api/items/${item.id}/quote-toggle`, { showQuote: true })).item;
    assert(on.beacons?.QUOTE_IN_STOCK === false && on.beacons.STEPS_VERIFIED === false, `turning the quote on rechecks it: ${JSON.stringify(on.beacons)}`);
    const stock = (await (await fetch(`${base}/api/quotes`)).json()).quotes[0].text;
    await postJson(`/api/items/${item.id}/edit`, { quote: stock });
    assert((await postJson(`/api/items/${item.id}/verify`)).beacons.QUOTE_IN_STOCK === true, "quote on and from her list: in stock");
    const back = (await postJson(`/api/items/${item.id}/quote-toggle`, { showQuote: false })).item;
    assert(back.beacons?.QUOTE_IN_STOCK === null, `turning the quote off rechecks it too: ${JSON.stringify(back.beacons)}`);
    const fresh = await newItem("never-checked.png");
    const flipped = (await postJson(`/api/items/${fresh.id}/quote-toggle`, { showQuote: true })).item;
    assert(flipped.beacons == null && flipped.composeAttestedAt == null, "a cover nobody checked stays unchecked when its quote flips");
  });
  // ---------- v1.13: her last choice on Quote on the cover carries over (Arjang via Rose #559 and #567, Quill #562 and #569) ----------
  // ---------- v1.13.9: quotes on by default, a tap per post, hold for global hide (Arjang via Rose #693 and #694, Quill #695 and #696) ----------
  await check("v1.13.9 quotes show unless a post was turned off; a tap marks only that post, undo can unmark it, and the old carry-over is gone", async () => {
    const stock = (await (await fetch(`${base}/api/quotes`)).json()).quotes[0].text;
    const [a, b] = [await newItem("tq-a.png"), await newItem("tq-b.png")];
    for (const c of [a, b]) await postJson(`/api/items/${c.id}/edit`, { quote: stock, description: "a beach at dusk" });
    const promptOf = async (id) => (await (await fetch(`${base}/api/items/${id}/caption-prompt`)).json()).prompt;
    const voiceBefore = (await (await fetch(`${base}/api/settings/caption-voice`)).json()).voice;
    await postJson("/api/settings/caption-voice", { voice: "short and warm" }); // with a voice, a hidden quote stays out of the prompt
    try {
      assert(!a.showQuoteSet && (await promptOf(a.id)).includes(stock), "an unmarked cover shows its quote, so its caption is about it");
      const checked = (await postJson(`/api/items/${a.id}/verify`)).item;
      assert(checked.beacons.QUOTE_IN_STOCK === true, `an unmarked cover's quote is checked: ${JSON.stringify(checked.beacons)}`);
      const off = await postJson(`/api/items/${a.id}/quote-toggle`, { showQuote: false });
      assert(off.item.showQuote === false && off.item.showQuoteSet === true && off.item.beacons.QUOTE_IN_STOCK === null, `a tap turns that post off, marked, NOT NEEDED: ${JSON.stringify(off.item.beacons)}`);
      assert(!(await promptOf(a.id)).includes(stock) && (await promptOf(b.id)).includes(stock), "only that post: the other cover still shows its quote");
      const back = await postJson(`/api/items/${a.id}/quote-toggle`, { showQuote: false, set: false });
      assert(back.item.showQuoteSet === false && back.item.beacons.QUOTE_IN_STOCK === true && (await promptOf(a.id)).includes(stock), "undo can unmark it: it shows and is checked again");
      const old = await postJson(`/api/items/${b.id}/quote-toggle`, { from: "default" });
      assert(old.applied === false && !old.item.showQuoteSet, `the 1.13.0 carry-over is gone: an old page's call changes nothing: ${JSON.stringify(old).slice(0, 200)}`);
      assert(!("quoteDefault" in (await (await fetch(`${base}/api/quotes/status`)).json())), "no learned default any more");
    } finally {
      await postJson("/api/settings/caption-voice", { voice: voiceBefore || "" });
    }
  });
  // ---------- v1.13.9: the one-time recheck of saved compose checks (Quill #706, #707 and #719) ----------
  // A copy saved before 1.13.9: its checks were made when every post started with its quote off.
  await check("v1.13.9 recheck: each cover with a saved check is rechecked once, beacons only, a cover still verified keeps when it was, and the tally counts covers and values", async () => {
    const stock = "soft light on slow water";
    const before = { QUOTE_IN_STOCK: null, SONG_IN_POOL: true, STEPS_VERIFIED: true }; // checked with the quote off
    const cover = (id, more) => ({ id, status: "queue", quote: stock, song: "Someone - Something", songSource: "trending", imageUrl: `/uploads/old-${id}.png`,
      showQuote: false, beacons: { ...before }, composeAttestedAt: 1000, ...more });
    const rows = [
      cover(1), // unmarked: it shows its quote now, and the quote is on her list
      cover(2, { quote: "words that are not on her list" }), // unmarked: it shows a quote that isn't on her list
      cover(3, { status: "approved", showQuoteSet: true }), // she turned it off: it stays NOT NEEDED
      cover(4, { status: "rejected", showQuote: true, beacons: { QUOTE_IN_STOCK: true, SONG_IN_POOL: true, STEPS_VERIFIED: true } }), // already right
      cover(5, { beacons: null, composeAttestedAt: null }), // never checked: left alone
    ];
    await withCopy(4198, (dir) => {
      writeFileSync(join(dir, "quotes.json"), JSON.stringify([{ text: stock, source: "connected" }])); // her own quotes: unlocked
      writeFileSync(join(dir, "db.json"), JSON.stringify({ items: rows, voiceSamples: [], nextId: 6 }));
    }, async ({ dir, get, post }) => {
      const all = async () => Object.fromEntries((await Promise.all(["queue", "approved", "rejected"].map((s) => get(`/api/items?status=${s}`)))).flatMap((r) => r.items).map((i) => [i.id, i]));
      const first = await get("/api/beacons/wanted");
      assert(first.ids?.join(",") === "1,2,3,4", `every cover with a saved check is wanted, whatever its status: ${JSON.stringify(first).slice(0, 200)}`);
      assert(JSON.stringify(first.recheck) === JSON.stringify({ rechecked: 0, coversChanged: 0, valuesChanged: 0 }), `the tally starts at zero: ${JSON.stringify(first.recheck)}`);
      const r1 = await post("/api/items/1/recheck");
      assert(r1.rechecked === true && r1.changed?.join(",") === "QUOTE_IN_STOCK,WHY_WRITTEN" && r1.item.beacons.QUOTE_IN_STOCK === true && r1.item.beacons.STEPS_VERIFIED === true,
        `an unmarked cover's quote is checked now: ${JSON.stringify(r1).slice(0, 300)}`);
      assert(r1.item.composeAttestedAt === 1000 && r1.item.beaconsVersion === 2, `still verified, so it keeps when it was, and it's stamped: ${r1.item.composeAttestedAt} ${r1.item.beaconsVersion}`);
      const r2 = await post("/api/items/2/recheck");
      assert(r2.changed?.join(",") === "QUOTE_IN_STOCK,STEPS_VERIFIED,WHY_WRITTEN" && r2.item.beacons.QUOTE_IN_STOCK === false && r2.item.composeAttestedAt === null,
        `a quote that isn't on her list fails the check now: ${JSON.stringify(r2).slice(0, 300)}`);
      const [r3, r4] = [await post("/api/items/3/recheck"), await post("/api/items/4/recheck")];
      assert(r3.rechecked === true && r3.changed?.join(",") === "WHY_WRITTEN" && r3.item.beacons.QUOTE_IN_STOCK === null, `a post she turned off stays NOT NEEDED: ${JSON.stringify(r3).slice(0, 300)}`);
      assert(r4.rechecked === true && r4.changed?.join(",") === "WHY_WRITTEN", `a check that was already right is rechecked and stays, and gains the 4th check (1.25.0): ${JSON.stringify(r4).slice(0, 300)}`);
      const r5 = await post("/api/items/5/recheck");
      assert(r5.rechecked === false && r5.reason === "done" && r5.item.beacons == null, `a cover nobody checked is left alone: ${JSON.stringify(r5).slice(0, 300)}`);
      const again = await post("/api/items/1/recheck");
      assert(again.rechecked === false && again.reason === "done", "a cover is rechecked once");
      const after = await get("/api/beacons/wanted");
      assert(after.ids.length === 0 && JSON.stringify(after.recheck) === JSON.stringify({ rechecked: 4, coversChanged: 4, valuesChanged: 7 }), `the tally (1.25.0: each gains Why it matches): ${JSON.stringify(after)}`);
      const now = await all();
      for (const row of rows) {
        const n = now[row.id];
        assert(n.showQuote === row.showQuote && n.showQuoteSet === row.showQuoteSet && n.status === row.status && n.quote === row.quote,
          `beacons only, never her choices: ${JSON.stringify(n).slice(0, 300)}`);
      }
      assert(!("beaconsVersion" in now[5]), "a cover nobody checked gets no stamp");
      const saved = JSON.parse(readFileSync(join(dir, "db.json"), "utf8")).items;
      assert(saved.filter((i) => i.beaconsVersion === 2).map((i) => i.id).join(",") === "1,2,3,4", "the stamps are saved");
      const checked = await post("/api/items/5/verify");
      assert(checked.item.beaconsVersion === 2 && (await get("/api/beacons/wanted")).ids.length === 0, "a check made now is stamped, so it's never wanted");
    });
  });
  // ---------- v1.13.9: the quote lock on the server (Quill #725) ----------
  await check("v1.13.9 quote lock: while quotes are locked the server checks no quote and the caption reads none; connecting quotes rechecks every checked cover, beacons only", async () => {
    const stock = "soft light on slow water";
    const plain = { status: "queue", quote: stock, song: "Someone - Something", songSource: "trending", showQuote: false, beacons: null, composeAttestedAt: null };
    await withCopy(4197, (dir) => {
      writeFileSync(join(dir, "db.json"), JSON.stringify({ items: [{ id: 1, imageUrl: "/uploads/lock-1.png", ...plain }, { id: 2, imageUrl: "/uploads/lock-2.png", ...plain }],
        voiceSamples: [], nextId: 3 }));
    }, async ({ get, post }) => {
      const status = await get("/api/quotes/status");
      assert(status.unlocked === false, "a fresh copy starts locked");
      const locked = await post("/api/items/1/verify");
      assert(locked.beacons.QUOTE_IN_STOCK === null && locked.beacons.STEPS_VERIFIED === true, `locked: no quote is drawn, so NOT NEEDED: ${JSON.stringify(locked.beacons)}`);
      await post("/api/settings/caption-voice", { voice: "Warm and short." });
      const lockedPrompt = (await get("/api/items/1/caption-prompt")).prompt;
      assert(!lockedPrompt.includes(stock) && lockedPrompt.includes("no text on this cover"), `locked: the caption reads no text on the cover: ${lockedPrompt.slice(0, 300)}`);
      const when = locked.item.composeAttestedAt;
      const connected = await post("/api/quotes/connect", { quotes: [stock] });
      assert(connected.unlocked === true, "connecting her quotes unlocks them");
      const items = (await get("/api/items?status=queue")).items;
      const [one, two] = [items.find((i) => i.id === 1), items.find((i) => i.id === 2)];
      assert(one.beacons.QUOTE_IN_STOCK === true && one.composeAttestedAt === when, `unlocking rechecks a checked cover, and a cover still verified keeps when it was: ${JSON.stringify(one.beacons)}`);
      assert(one.showQuote === false && !("showQuoteSet" in one), "beacons only: her choices stay as they were");
      assert(two.beacons == null, "a cover nobody checked stays unchecked");
      assert((await get("/api/items/1/caption-prompt")).prompt.includes(stock), "unlocked: the caption is about the quote again");
    });
  });
  // ---------- v1.13.8: default text placement (Arjang #559 item 6, Quill #685 and #687) ----------
  await check("v1.13.8 placement: unstamped queue covers are wanted, this copy has no model, and an answer moves only center, align, size and lines, then stamps", async () => {
    const [p, q, r] = [await newItem("place-p.png"), await newItem("place-q.png"), await newItem("place-r.png")];
    const wanted = async () => (await (await fetch(`${base}/api/placements/wanted`)).json()).ids.filter((id) => [p.id, q.id, r.id].includes(id)).join(",");
    assert(p.textPlacementVersion === 0, `a new cover starts unstamped: ${p.textPlacementVersion}`);
    assert(await wanted() === [p.id, q.id, r.id].join(","), `every unstamped queue cover is wanted: ${await wanted()}`);
    const fill = await postJson(`/api/items/${p.id}/placement-fill`, {});
    assert(fill.placed === false && fill.reason === "no-model", `this copy has no model: ${JSON.stringify(fill).slice(0, 200)}`);
    const ask = await (await fetch(`${base}/api/items/${p.id}/placement-prompt`)).json();
    assert(/face or a head/.test(ask.prompt) && /needsChange/.test(ask.prompt) && /15\.625/.test(ask.prompt) && ask.imageUrl === p.imageUrl, `the prompt carries the rules and the photo: ${JSON.stringify(ask).slice(0, 300)}`);
    await postJson(`/api/items/${p.id}/edit`, { quote: "soft light on the water" });
    await postJson(`/api/items/${p.id}/style`, { textColor: "#FB0909", textFont: "serif" });
    const moved = await postJson(`/api/items/${p.id}/placement`, { fields: { horizontalPosition: 22, verticalPosition: 71, textAlign: "left", fontSize: 44, lineCount: 3,
      textColor: "#FFFFFF", textFont: "tiktok", quote: "not hers", opacity: 40 } });
    const m = moved.item;
    assert(moved.saved === true && moved.changed === true && m.textPlacementVersion === 1, `an answer saves and stamps: ${JSON.stringify(moved).slice(0, 200)}`);
    assert(m.horizontalPosition === 22 && m.verticalPosition === 71 && m.textAlign === "left" && m.fontSize === 44 && m.lineCount === 3, "center, align, size and lines land");
    assert(m.textColor === "#FB0909" && m.textFont === "serif" && m.quote === "soft light on the water" && m.opacity === 100, "color, font, quote and the rest are never touched");
    assert(!(await wanted()).split(",").includes(String(p.id)), "a stamped cover isn't wanted again");
    const twice = await postJson(`/api/items/${p.id}/placement`, { fields: { horizontalPosition: 80 } });
    assert(twice.saved === false && twice.reason === "done" && twice.item.horizontalPosition === 22, "a stamped cover keeps its placement");
    assert((await postJson(`/api/items/${p.id}/placement-fill`, {})).reason === "done", "a stamped cover needs no fill");
    const ready = await postJson(`/api/items/${q.id}/placement`, { fields: null });
    assert(ready.saved === true && ready.changed === false && ready.item.textPlacementVersion === 1 && ready.item.horizontalPosition === 50 && ready.item.lineCount === 0,
      `ready: only the stamp advances: ${JSON.stringify(ready).slice(0, 200)}`);
    await postJson(`/api/items/${r.id}/decide`, { decision: "approved" });
    assert(!(await wanted()).split(",").includes(String(r.id)), "an approved cover isn't wanted");
    const late = await postJson(`/api/items/${r.id}/placement`, { fields: { horizontalPosition: 10 } });
    assert(late.saved === false && late.reason === "done" && late.item.horizontalPosition === 50, "only queue covers take a placement");
    await postJson(`/api/items/${r.id}/decide`, { decision: "queue" });
    const wild = await postJson(`/api/items/${r.id}/placement`, { fields: { horizontalPosition: 140, verticalPosition: -5, textAlign: "diagonal", fontSize: 300, lineCount: 12 } });
    const w = wild.item;
    assert(w.horizontalPosition === 100 && w.verticalPosition === 0 && w.textAlign === "center" && w.fontSize === 110 && w.lineCount === 8, `out of range answers are held to the ranges: ${JSON.stringify(w).slice(0, 200)}`);
    const tiny = await newItem("place-s.png");
    const low = await postJson(`/api/items/${tiny.id}/placement`, { fields: { fontSize: 2, lineCount: 0 } });
    assert(low.item.fontSize === 8 && low.item.lineCount === 1, `size 8 to 110, and the pass writes 1 to 8 lines: ${low.item.fontSize} ${low.item.lineCount}`);
  });
  // ---------- v1.13.3, as 1.13.9 reads it: false is global hide (Arjang #621 and #630, Quill #624, #695 and #696) ----------
  await check("v1.13.3 global hide: false hides every quote without touching a post, unset gives each post its own back, and true no longer forces quotes on", async () => {
    const status = async () => (await fetch(`${base}/api/quotes/status`)).json();
    const stock = (await (await fetch(`${base}/api/quotes`)).json()).quotes[0].text;
    const [x, y] = [await newItem("all-x.png"), await newItem("all-y.png")];
    for (const c of [x, y]) await postJson(`/api/items/${c.id}/edit`, { quote: stock, description: "a beach at dusk" });
    await postJson(`/api/items/${x.id}/quote-toggle`, { showQuote: false });
    for (const c of [x, y]) await postJson(`/api/items/${c.id}/verify`);
    const fresh = await newItem("all-z.png");
    const voiceBefore = (await (await fetch(`${base}/api/settings/caption-voice`)).json()).voice;
    await postJson("/api/settings/caption-voice", { voice: "short and warm" });
    const shownOf = async (id) => (await (await fetch(`${base}/api/items?status=queue`)).json()).items.find((i) => i.id === id);
    const stockOf = async (id) => (await shownOf(id)).beacons?.QUOTE_IN_STOCK;
    const ids = (r) => (r.items || []).map((i) => i.id).filter((id) => [x.id, y.id, fresh.id].includes(id)).sort((a, b) => a - b).join(",");
    const yWhen = (await shownOf(y.id)).composeAttestedAt;
    const promptOf = async (id) => (await (await fetch(`${base}/api/items/${id}/caption-prompt`)).json()).prompt;
    try {
      assert(await stockOf(x.id) === null && await stockOf(y.id) === true, "unset: x is turned off, y shows by default");
      const on = await postJson("/api/settings/quote-overlay", { on: true });
      assert(on.quoteOverlay === true && ids(on) === "", `true changes no cover's check: ${ids(on)}`);
      assert(await stockOf(x.id) === null && !(await promptOf(x.id)).includes(stock), "true doesn't force a post she turned off back on");
      const hide = await postJson("/api/settings/quote-overlay", { on: false });
      assert(hide.quoteOverlay === false && (await status()).quoteOverlay === false, "global hide is on");
      assert(await stockOf(x.id) === null && await stockOf(y.id) === null && ids(hide) === String(y.id), `hidden: no cover needs its quote in stock, and only y's check changed: ${ids(hide)}`);
      assert(!(await promptOf(y.id)).includes(stock) && !(await promptOf(x.id)).includes(stock), "hidden: no caption is about a quote");
      assert((await shownOf(fresh.id)).beacons == null, "a cover nobody checked isn't checked by global hide");
      assert((await shownOf(y.id)).composeAttestedAt === yWhen, "a cover that stays verified keeps when it was");
      assert((await shownOf(x.id)).showQuote === false && (await shownOf(x.id)).showQuoteSet === true && !(await shownOf(y.id)).showQuoteSet, "global hide never writes a post");
      const lift = await postJson("/api/settings/quote-overlay", { on: null });
      assert(lift.quoteOverlay === null && await stockOf(x.id) === null && await stockOf(y.id) === true && ids(lift) === String(y.id), "lifting it gives each post its own back");
      assert((await promptOf(y.id)).includes(stock) && !(await promptOf(x.id)).includes(stock), "captions follow each post again");
      for (const bad of [{ on: "yes" }, { on: 1 }, {}]) {
        const r = await fetch(`${base}/api/settings/quote-overlay`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(bad) });
        assert(r.status === 400, `${JSON.stringify(bad)} answered ${r.status}`);
      }
    } finally {
      await postJson("/api/settings/quote-overlay", { on: null }).catch(() => {});
      await postJson("/api/settings/caption-voice", { voice: voiceBefore || "" });
    }
  });
  await check("ubee client workspace plan", async () => {
    await fetch(`${base}/api/workspace/configure`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode: "ubee_shared", clientName: "Test Creator" }) });
    const plan = await (await fetch(`${base}/api/drive/plan`)).json();
    assert(plan.mode === "ubee_shared" && plan.root.includes("Test Creator"), "plan should point at her creator folder");
    assert(plan.folders.includes("Approved - Her Picks") && plan.folders.includes("DUMP"), "client folders should be friendly and complete");
    await fetch(`${base}/api/workspace/configure`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode: "own_drive" }) });
  });
  await check("update status reports the version and the update state", async () => {
    const u = await (await fetch(`${base}/api/update`)).json();
    assert(typeof u.current?.version === "string" && u.current.version.length > 0, "current version missing");
    assert(["idle", "checking", "updating", "restarting", "failed"].includes(u.state), `unexpected state ${u.state}`);
    assert(typeof u.available === "boolean" && Array.isArray(u.whatsNew), "available and whatsNew expected");
  });
  await check("v1.13.10 the page tells the app when she's busy or idle, so it can update itself at a quiet moment", async () => {
    const said = await postJson("/api/activity", { busy: true, idleMs: 1200 });
    assert(said.ok === true, `the app hears the page: ${JSON.stringify(said)}`);
    const odd = await fetch(`${base}/api/activity`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ busy: "yes", idleMs: -5 }) });
    assert(odd.ok, `odd values never fail; at most they put an update off a minute: ${odd.status}`);
    const u = await (await fetch(`${base}/api/update`)).json();
    assert("failed" in u, `status carries the last failure, or null: ${JSON.stringify(u).slice(0, 200)}`);
  });
  await check("health reports the real version from package.json", async () => {
    const h = await (await fetch(`${base}/api/health`)).json();
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
    assert(h.version === pkg.version, `health says ${h.version}, package.json says ${pkg.version}`);
    assert(typeof h.boot === "string" && h.boot.length >= 8, "health needs a per-start boot id so the page reloads only once the new version answers");
  });
  await check("release.json carries the same version as package.json, with what's new", async () => {
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
    const rel = JSON.parse(readFileSync(new URL("../release.json", import.meta.url), "utf8"));
    assert(rel.version === pkg.version, `release.json says ${rel.version}, package.json says ${pkg.version}. Bump both together.`);
    assert(Array.isArray(rel.whatsNew) && rel.whatsNew.length >= 1 && rel.whatsNew.length <= 3, "release.json needs 1 to 3 lines of what's new");
  });
  await check("health and grievance loop", async () => {
    const health = await (await fetch(`${base}/api/health`)).json();
    assert(health.ok === true, "health should respond");
    const g = await (await fetch(`${base}/api/grievances`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "smoke grievance", context: { smoke: true } }) })).json();
    assert(g.grievance.status === "open", "grievance should open");
    assert(g.receipt && g.receipt.id === g.grievance.id, "grievance should return a receipt with the same id");
    assert(typeof g.receipt.receivedAt === "string" && !Number.isNaN(Date.parse(g.receipt.receivedAt)), "receipt should carry an ISO receivedAt time");
    assert(g.grievance.receivedAt === g.receipt.receivedAt, "grievance should store the same receivedAt");
    const resolved = await (await fetch(`${base}/api/grievances/${g.grievance.id}/resolve`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ resolution: "smoke resolved" }) })).json();
    assert(resolved.grievance.status === "resolved", "grievance should resolve");
  });
  const post = (path, body) => fetch(`${base}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const approvedItem = async (name, caption) => {
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=", "base64");
    const form = new FormData();
    form.append("photos", new Blob([png], { type: "image/png" }), name);
    const item = (await (await fetch(`${base}/api/items/upload`, { method: "POST", body: form })).json()).created[0];
    await post(`/api/items/${item.id}/decide`, { decision: "approved" });
    if (caption != null) await post(`/api/items/${item.id}/edit`, { caption });
    return item;
  };
  const render = async (id) => {
    const form = new FormData();
    form.append("image", new Blob([TINY_JPEG], { type: "image/jpeg" }), "cover.jpg");
    return (await fetch(`${base}/api/items/${id}/render`, { method: "POST", body: form })).json();
  };
  const pollenOf = async (id) => (await (await fetch(`${base}/api/items?status=approved`)).json()).items.find((i) => i.id === id)?.pollen;

  await check("caption rules match Pollen's: emoji, dash pivots, antithesis, banned words, length", async () => {
    assert(captionProblems("golden hour again").length === 0, "a plain caption should pass");
    assert(captionProblems("a well-known spot, 10-15 minutes away").length === 0, "hyphens inside words are fine");
    assert(captionProblems("golden hour \u2728").some((p) => /emoji/i.test(p)), "emoji should be flagged");
    assert(captionProblems("golden hour - soft energy today").some((p) => /dash/i.test(p)), "a dash pivot should be flagged");
    assert(captionProblems("golden hour \u2014 again").some((p) => /dash/i.test(p)), "an em dash should be flagged");
    assert(captionProblems("it's not a phase, it's a lifestyle").some((p) => /rewrite/i.test(p)), "antithesis should be flagged");
    assert(captionProblems("good vibes only").some((p) => p.includes("vibes")), "banned words should be flagged");
    assert(captionProblems("x".repeat(2201)).some((p) => p.includes("2,200")), "over 2,200 characters should be flagged");
  });
  await check("uBee clients get captions without emoji or a dash tail", async () => {
    await post("/api/voice/samples", { source: "instagram", samples: ["sunset glow \u2728\u2728", "beach glow \u2728", "glow up \u2728"] });
    const own = await approvedItem("own-voice.png");
    assert(/\u2728/.test(own.caption) && own.caption.includes(" - "), `the creator's own style should still apply outside uBee: ${own.caption}`);
    await post("/api/workspace/configure", { mode: "ubee_shared", clientName: "Test Creator" });
    const client = await approvedItem("client-voice.png");
    assert(client.caption && captionProblems(client.caption).length === 0, `uBee client caption breaks Pollen's rules: ${client.caption}`);
    await post("/api/workspace/configure", { mode: "own_drive" });
  });
  await check("pollen: a wrong code is refused with a plain reason and nothing is saved", async () => {
    const r = await post("/api/connectors/pollen", { code: "not-the-right-code-not-the-right-code-0000" });
    const body = await r.json();
    assert(r.status === 401 && /pollen code/i.test(body.error || ""), `expected a plain refusal, got ${r.status} ${JSON.stringify(body)}`);
    const ch = await (await fetch(`${base}/api/pollen/channels`)).json();
    assert(ch.connected === false, "a refused code must not connect");
  });
  await check("pollen: connect lists her channels and the code never comes back out", async () => {
    const r = await (await post("/api/connectors/pollen", { code: hive.code })).json();
    assert(r.ok && r.creator.display_name === "Test Creator" && r.channels.length === 2, `connect failed: ${JSON.stringify(r)}`);
    const ch = await (await fetch(`${base}/api/pollen/channels`)).json();
    assert(ch.connected === true && ch.channels.find((c) => c.id === CH_SUBSTACK).default_on === false, "channels should keep the on/off defaults");
    for (const path of ["/api/health", "/api/pollen/channels", "/api/setup/status", "/api/connectors", "/api/items?status=approved"]) {
      const text = await (await fetch(`${base}${path}`)).text();
      assert(!text.includes(hive.code), `${path} leaked the Pollen code`);
    }
  });
  let first;
  await check("pollen: schedule sends good covers and refuses a caption Pollen would reject, before any upload", async () => {
    first = await approvedItem("cover-a.png", "golden hour again");
    const bad = await approvedItem("cover-b.png", "golden hour \u2728");
    const rendered = await render(first.id);
    assert(rendered.ok && rendered.render.width === 40 && rendered.render.height === 50, `render should save with its real size: ${JSON.stringify(rendered)}`);
    await render(bad.id);
    const out = await (await post("/api/pollen/schedule", { itemIds: [first.id, bad.id], channelIds: [CH_IG] })).json();
    const a = out.results.find((x) => x.itemId === first.id), b = out.results.find((x) => x.itemId === bad.id);
    assert(a.status === "waiting", `good cover should be waiting: ${JSON.stringify(a)}`);
    assert(b.status === "refused" && /emoji/i.test(b.error), `emoji caption should be refused with the reason: ${JSON.stringify(b)}`);
    assert(Object.keys(hive.uploads).length === 1 && hive.requests.length === 1, "only the good cover should reach the Bee Hive");
    const req = hive.requests[0];
    assert(req.caption === "golden hour again" && req.width === 40 && req.height === 50 && req.channel_ids.join() === CH_IG, `request body wrong: ${JSON.stringify(req)}`);
    assert(!(await pollenOf(bad.id)), "a refused cover keeps no Pollen state, so it can be fixed and sent");
  });
  await check("pollen: scheduling the same cover again never sends it twice", async () => {
    const before = hive.submits;
    const out = await (await post("/api/pollen/schedule", { itemIds: [first.id], channelIds: [CH_IG] })).json();
    assert(out.results[0].status === "waiting", `already scheduled cover should report its status: ${JSON.stringify(out.results[0])}`);
    assert(hive.submits === before && hive.requests.length === 1, "no second submit for a cover that is already waiting");
  });
  await check("pollen: a lost answer is retried with the same key and lands once", async () => {
    const c = await approvedItem("cover-c.png", "second light");
    await render(c.id);
    hive.dropSubmitOnce = true;
    const out1 = await (await post("/api/pollen/schedule", { itemIds: [c.id], channelIds: [CH_IG] })).json();
    assert(out1.results[0].status === "not_sent" && out1.results[0].error, `a lost answer should say not sent: ${JSON.stringify(out1.results[0])}`);
    const key = (await pollenOf(c.id)).clientKey;
    const out2 = await (await post("/api/pollen/schedule", { itemIds: [c.id], channelIds: [CH_IG] })).json();
    assert(out2.results[0].status === "waiting", `retry should land: ${JSON.stringify(out2.results[0])}`);
    assert(hive.requests.filter((r) => r.client_key === key).length === 1 && hive.requests.length === 2, "the retry must reuse the key, one request");
  });
  await check("pollen: two taps at once still send a cover only once", async () => {
    const e = await approvedItem("cover-e.png", "double tap");
    await render(e.id);
    const before = hive.requests.length;
    const outs = await Promise.all([1, 2].map(() => post("/api/pollen/schedule", { itemIds: [e.id], channelIds: [CH_IG] }).then((r) => r.json())));
    assert(hive.requests.length === before + 1, `expected one new request, got ${hive.requests.length - before}`);
    assert(outs.some((o) => o.results[0].status === "waiting"), `one tap should land: ${JSON.stringify(outs)}`);
  });
  await check("pollen: a cover needs its render before it can go", async () => {
    const d = await approvedItem("cover-d.png", "no render yet");
    const out = await (await post("/api/pollen/schedule", { itemIds: [d.id], channelIds: [CH_IG] })).json();
    assert(out.results[0].status === "refused" && /render/i.test(out.results[0].error), `expected a render refusal: ${JSON.stringify(out.results[0])}`);
  });
  await check("pollen: status sync fills in the booked day", async () => {
    Object.assign(hive.requests[0], { status: "booked", booked_day: "2026-11-25" });
    await post("/api/pollen/sync", {});
    const p = await pollenOf(first.id);
    assert(p.status === "booked" && p.bookedDay === "2026-11-25", `expected booked 2026-11-25, got ${JSON.stringify(p)}`);
  });
  await check("v1.10 pollen gets the comment call and the caption together, and checks them together", async () => {
    await postJson(`/api/settings/caption-ctas`, { ctas: [CALLS[0]] });
    try {
      const on = await approvedItem("cta-on.png", "golden hour with you");
      await postJson(`/api/items/${on.id}/edit`, { cta: "SLOW" });
      const off = await approvedItem("cta-off.png", "golden hour alone");
      const long = await approvedItem("cta-long.png", "a".repeat(2180));
      await postJson(`/api/items/${long.id}/edit`, { cta: "SLOW" });
      for (const c of [on, off, long]) await render(c.id);
      const checked = await (await post("/api/pollen/check", { itemIds: [on.id, long.id] })).json();
      const cOn = checked.items.find((x) => x.itemId === on.id), cLong = checked.items.find((x) => x.itemId === long.id);
      assert(cOn.problems.length === 0 && cLong.problems.some((p) => p.includes("2,200")), `the call counts toward the limit: ${JSON.stringify(checked)}`);
      assert(cOn.caption === `${CALLS[0].line} golden hour with you`, `the check answers with what posts: ${cOn.caption}`);
      const out = await (await post("/api/pollen/schedule", { itemIds: [on.id, off.id, long.id], channelIds: [CH_IG] })).json();
      assert(out.results.find((x) => x.itemId === long.id).status === "refused", "over the limit with the call is refused before upload");
      const keyOn = (await pollenOf(on.id)).clientKey, keyOff = (await pollenOf(off.id)).clientKey;
      const rOn = hive.requests.find((r) => r.client_key === keyOn), rOff = hive.requests.find((r) => r.client_key === keyOff);
      assert(rOn && rOn.caption === `${CALLS[0].line} golden hour with you`, `on: ${rOn && rOn.caption}`);
      assert(rOff && rOff.caption === "golden hour alone", `off: ${rOff && rOff.caption}`);
    } finally {
      await postJson(`/api/settings/caption-ctas`, { ctas: [] });
    }
  });
  await check("v1.10.1 pollen posts the plain caption when the switch is off, and her line once when it's on", async () => {
    await postJson(`/api/settings/caption-ctas`, { ctas: [CALLS[0]] });
    try {
      const off = await approvedItem("cta-baked-off.png", `${CALLS[0].line} soft rain`);
      const on = await approvedItem("cta-baked-on.png", `${CALLS[0].line} soft sun`);
      await postJson(`/api/items/${on.id}/edit`, { cta: "SLOW" });
      for (const c of [off, on]) await render(c.id);
      const checked = await (await post("/api/pollen/check", { itemIds: [off.id, on.id] })).json();
      const cOff = checked.items.find((x) => x.itemId === off.id), cOn = checked.items.find((x) => x.itemId === on.id);
      assert(cOff.caption === "soft rain", `off: the check answers with the plain caption: ${cOff.caption}`);
      assert(cOn.caption === `${CALLS[0].line} soft sun`, `on: her line once: ${cOn.caption}`);
      await (await post("/api/pollen/schedule", { itemIds: [off.id, on.id], channelIds: [CH_IG] })).json();
      const keyOff = (await pollenOf(off.id)).clientKey, keyOn = (await pollenOf(on.id)).clientKey;
      const rOff = hive.requests.find((r) => r.client_key === keyOff), rOn = hive.requests.find((r) => r.client_key === keyOn);
      assert(rOff && rOff.caption === "soft rain", `off posts the plain caption: ${rOff && rOff.caption}`);
      assert(rOn && rOn.caption === `${CALLS[0].line} soft sun`, `on posts her line once: ${rOn && rOn.caption}`);
      const all = (await (await fetch(`${base}/api/items?status=approved`)).json()).items;
      assert(all.find((i) => i.id === off.id).caption === `${CALLS[0].line} soft rain`, "the build rewrites no stored caption");
    } finally {
      await postJson(`/api/settings/caption-ctas`, { ctas: [] });
    }
  });
  await check("v1.11 while the Bee Hive doesn't take songs, a cover with a clip goes out as before and the check says so", async () => {
    await postJson(`/api/songs/folder`, { folder: SONGS });
    try {
      const cover = await approvedItem("song-off.png", "hook in the dark");
      await postJson(`/api/items/${cover.id}/edit`, { song: "Artist A - Song A" });
      await render(cover.id);
      const c = (await (await post("/api/pollen/check", { itemIds: [cover.id] })).json()).items[0];
      assert(c.hasSongClip === true && c.songGoes === false && c.problems.length === 0, `the check: ${JSON.stringify(c)}`);
      const uploadsBefore = Object.keys(hive.uploads).length;
      await (await post("/api/pollen/schedule", { itemIds: [cover.id], channelIds: [CH_IG] })).json();
      const key = (await pollenOf(cover.id)).clientKey;
      const r = hive.requests.find((x) => x.client_key === key);
      assert(r && !r.song && Object.keys(hive.uploads).length === uploadsBefore + 1, `the cover alone: ${JSON.stringify(r)}`);
    } finally {
      await postJson(`/api/songs/folder`, { folder: null });
    }
  });
  await check("v1.11 once the Bee Hive takes songs, the hook clip goes with the cover, and covers without one go as before", async () => {
    hive.songs = true;
    await postJson(`/api/songs/folder`, { folder: SONGS });
    try {
      await (await fetch(`${base}/api/pollen/channels?refresh=1`)).json();
      const withSong = await approvedItem("song-on.png", "hook in the light");
      await postJson(`/api/items/${withSong.id}/edit`, { song: "Artist A - Song A" });
      const plain = await approvedItem("song-none.png", "no hook here");
      await postJson(`/api/items/${plain.id}/edit`, { song: "Someone - Else" });
      for (const c of [withSong, plain]) await render(c.id);
      const checked = (await (await post("/api/pollen/check", { itemIds: [withSong.id, plain.id] })).json()).items;
      assert(checked[0].songGoes === true && checked[1].hasSongClip === false && checked[1].songGoes === false, JSON.stringify(checked));
      await (await post("/api/pollen/schedule", { itemIds: [withSong.id, plain.id], channelIds: [CH_IG] })).json();
      const keySong = (await pollenOf(withSong.id)).clientKey, keyPlain = (await pollenOf(plain.id)).clientKey;
      const rSong = hive.requests.find((x) => x.client_key === keySong), rPlain = hive.requests.find((x) => x.client_key === keyPlain);
      assert(rSong && rSong.song && rSong.song.artist === "Artist A" && rSong.song.title === "Song A" && rSong.song.hook_start === 44.2 && rSong.song.hook_end === 59.1 && rSong.song.content_type === "audio/mp4", `the request carries the hook: ${JSON.stringify(rSong)}`);
      assert(hive.uploads[rSong.song.path] && hive.uploads[rSong.song.path].equals(CLIP_A) && hive.uploadTypes[rSong.song.path] === "audio/mp4", "the exact clip is uploaded");
      assert(rPlain && !rPlain.song, `a cover without a clip goes as before: ${JSON.stringify(rPlain)}`);
    } finally {
      await postJson(`/api/songs/folder`, { folder: null });
    }
  });
  await check("v1.11 when the Bee Hive takes songs, a cover whose clip is gone is flagged before anything is sent", async () => {
    await (await fetch(`${base}/api/pollen/channels?refresh=1`)).json();
    await postJson(`/api/songs/folder`, { folder: SONGS });
    const cover = await approvedItem("song-gone.png", "hook gone");
    await postJson(`/api/items/${cover.id}/edit`, { song: "Artist B - Song B" });
    await render(cover.id);
    await postJson(`/api/songs/folder`, { folder: null });
    try {
      const c = (await (await post("/api/pollen/check", { itemIds: [cover.id] })).json()).items[0];
      assert(c.hasSongClip === true && c.songGoes === false && c.problems.some((p) => /song clip/i.test(p)), `flagged: ${JSON.stringify(c)}`);
      const before = hive.submits;
      const out = (await (await post("/api/pollen/schedule", { itemIds: [cover.id], channelIds: [CH_IG] })).json()).results[0];
      assert(out.status === "refused" && /song clip/i.test(out.error) && hive.submits === before, `refused before sending: ${JSON.stringify(out)}`);
    } finally {
      hive.songs = false;
      await (await fetch(`${base}/api/pollen/channels?refresh=1`)).json();
    }
  });
  await check("v1.12 once the Bee Hive takes songs, a Symphony clip goes with its cover, fetched from Symphony, and a gone one is flagged", async () => {
    hive.songs = true;
    const r = await fetch(`${base}/api/connectors/symphony`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: SYM_CODE }) });
    assert(r.ok, `connected: ${r.status}`);
    try {
      await (await fetch(`${base}/api/pollen/channels?refresh=1`)).json();
      const cover = await approvedItem("symphony-song-on.png", "hook online");
      await postJson(`/api/items/${cover.id}/edit`, { song: "Sym Artist B - Song Two" });
      const gone = await approvedItem("symphony-song-gone.png", "hook offline");
      await postJson(`/api/items/${gone.id}/edit`, { song: "Sym Artist B - Song Two", songFile: "symphony:sym-zz--not-there", songHook: { start: 1, end: 9 }, songPreviewUrl: "", songSpotifyUrl: "" });
      for (const c of [cover, gone]) await render(c.id);
      const checked = (await (await post("/api/pollen/check", { itemIds: [cover.id, gone.id] })).json()).items;
      assert(checked[0].hasSongClip && checked[0].songGoes === true && checked[0].problems.length === 0, `the clip goes: ${JSON.stringify(checked[0])}`);
      assert(checked[1].hasSongClip && checked[1].songGoes === false && checked[1].problems.some((p) => /isn't in Symphony/.test(p)), `a gone clip is flagged: ${JSON.stringify(checked[1])}`);
      const results = (await (await post("/api/pollen/schedule", { itemIds: [cover.id, gone.id], channelIds: [CH_IG] })).json()).results;
      const key = (await pollenOf(cover.id)).clientKey;
      const req = hive.requests.find((x) => x.client_key === key);
      assert(req && req.song && req.song.artist === "Sym Artist B" && req.song.title === "Song Two" && req.song.hook_start === 12 && req.song.hook_end === 27 && req.song.content_type === "audio/mp4", `the request carries the hook: ${JSON.stringify(req)}`);
      assert(hive.uploads[req.song.path] && hive.uploads[req.song.path].equals(SYM_CLIP_3), "Symphony's exact clip is uploaded");
      assert(results.find((x) => x.itemId === gone.id).status === "refused", `the gone one is refused: ${JSON.stringify(results)}`);
    } finally {
      hive.songs = false;
      await (await fetch(`${base}/api/pollen/channels?refresh=1`)).json();
      await fetch(`${base}/api/connectors/symphony`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: null }) });
    }
  });
  await check("v1.38 Schedule Post waits for a Bee Hive that takes times, and says so before sending anything", async () => {
    const cover = await approvedItem("sp-old.png", "golden hour");
    await render(cover.id);
    const before = hive.submits;
    const r = await post("/api/pollen/schedule-post", { itemId: cover.id, channelIds: [CH_IG], post: { at: new Date(Date.now() + 86400000).toISOString() } });
    assert(r.status === 409 && /time you pick/.test((await r.json()).error) && hive.submits === before, `refused: ${r.status}`);
    const ch = await (await fetch(`${base}/api/pollen/channels`)).json();
    assert(ch.features && ch.features.scheduleAt === false && ch.channels.every((c) => c.photo === true && c.video === false), JSON.stringify(ch).slice(0, 300));
  });
  await check("v1.38 Schedule Post sends a post and a reel, each at its time, approving a cover from the queue as the final step", async () => {
    hive.scheduleAt = true;
    hive.songs = true;
    await postJson(`/api/songs/folder`, { folder: SONGS });
    try {
      const ch = await (await fetch(`${base}/api/pollen/channels?refresh=1`)).json();
      assert(ch.features.scheduleAt && ch.features.reels && ch.features.slides, JSON.stringify(ch.features));
      const yt = ch.channels.find((c) => c.id === CH_YT), ig = ch.channels.find((c) => c.id === CH_IG);
      assert(yt && yt.photo === false && yt.video === true && ig.video === true && ig.trial === true, `channels say what they take: ${JSON.stringify(ch.channels)}`);
      const form = new FormData();
      form.append("photos", new Blob([PNG_1PX], { type: "image/png" }), "sp-queue.png");
      const item = (await (await fetch(`${base}/api/items/upload`, { method: "POST", body: form })).json()).created[0];
      await postJson(`/api/items/${item.id}/edit`, { caption: "slow light", song: "Artist A - Song A" });
      const slideForm = new FormData();
      slideForm.append("slide", new Blob([PNG_1PX], { type: "image/png" }), "sp-slide.png");
      await fetch(`${base}/api/items/${item.id}/slides`, { method: "POST", body: slideForm });
      await render(item.id);
      const at = (h) => new Date(Date.now() + h * 3600000).toISOString();
      const send = (body) => post("/api/pollen/schedule-post", { itemId: item.id, channelIds: [CH_IG, CH_YT], ...body });
      const notDrawn = await send({ post: { at: at(24) } });
      assert(notDrawn.status === 409 && /photos weren't drawn/.test((await notDrawn.json()).error), `the carousel's photos are drawn first: ${notDrawn.status}`);
      const sf = new FormData();
      sf.append("image", new Blob([TINY_JPEG], { type: "image/jpeg" }), "slide.jpg");
      const sr = await (await fetch(`${base}/api/items/${item.id}/render-slide/0`, { method: "POST", body: sf })).json();
      assert(sr.ok && sr.render.width > 0, JSON.stringify(sr));
      const past = await send({ post: { at: at(-1) } });
      assert(past.status === 400 && /5 minutes from now/.test((await past.json()).error), "a time in the past is refused");
      const none = await send({});
      assert(none.status === 400 && /a Post, a Reel or a Story/.test((await none.json()).error), "nothing picked is refused");
      const ytOnlyPost = await post("/api/pollen/schedule-post", { itemId: item.id, channelIds: [CH_YT], post: { at: at(24) } });
      assert(ytOnlyPost.status === 400 && /photo post/.test((await ytOnlyPost.json()).error), "a post needs a photo channel");
      const queued = (await (await fetch(`${base}/api/items?status=queue`)).json()).items.find((i) => i.id === item.id);
      assert(queued, "a refused send leaves the cover in the queue");
      const reelSf = new FormData(), reelCf = new FormData(); // a reel of more than one photo goes with its own drawings (part 71)
      reelCf.append("image", new Blob([TINY_JPEG], { type: "image/jpeg" }), "reel.jpg");
      reelSf.append("image", new Blob([TINY_JPEG], { type: "image/jpeg" }), "reel-slide.jpg");
      const reelFirst = await send({ reel: { at: at(27), trial: true } });
      assert(reelFirst.status === 409 && /reel wasn't drawn/.test((await reelFirst.json()).error), "a reel of more than one photo is drawn first");
      await fetch(`${base}/api/items/${item.id}/render?kind=reel`, { method: "POST", body: reelCf });
      await fetch(`${base}/api/items/${item.id}/render-slide/0?kind=reel`, { method: "POST", body: reelSf });
      const before = hive.submits;
      const out = await (await send({ post: { at: at(26) }, reel: { at: at(27), trial: true } })).json();
      assert(out.ok && out.approved === true && out.item.status === "approved", `her final approval: ${JSON.stringify(out).slice(0, 300)}`);
      assert(out.results.post.status === "waiting" && out.results.reel.status === "waiting" && hive.submits === before + 2, JSON.stringify(out.results));
      const fresh = (await (await fetch(`${base}/api/items?status=approved`)).json()).items.find((i) => i.id === item.id);
      const rp = hive.requests.find((x) => x.client_key === fresh.pollen.clientKey), rr = hive.requests.find((x) => x.client_key === fresh.pollenReel.clientKey);
      assert(rp.format === "post" && rp.trial === null && rp.channel_ids.join() === CH_IG && Math.abs(Date.parse(rp.scheduled_at) - Date.parse(at(26))) < 120000, `the post: ${JSON.stringify(rp)}`);
      assert(rp.slides.length === 1 && hive.uploads[rp.slides[0].path] && !rp.song, `the post carries its photos, not the song: ${JSON.stringify(rp)}`);
      assert(rr.format === "reel" && rr.trial === true && rr.channel_ids.join() === [CH_IG, CH_YT].join() && rr.song && rr.song.title === "Song A" && hive.uploads[rr.song.path]
        && rr.slides.length === 1, `the reel: ${JSON.stringify(rr)}`);
      assert(fresh.pollen.format === "post" && fresh.pollenReel.format === "reel" && fresh.pollenReel.trial === true, "each format is kept on the cover");
      const again = await send({ post: { at: at(30) } });
      assert(again.status === 409 && /already with Pollen/.test((await again.json()).error) && hive.submits === before + 2, "a post with Pollen isn't sent twice");
      hive.requests.find((x) => x.id === fresh.pollenReel.requestId).status = "booked";
      hive.requests.find((x) => x.id === fresh.pollenReel.requestId).booked_day = "2026-12-01";
      await post("/api/pollen/sync", {});
      const synced = (await (await fetch(`${base}/api/items?status=approved`)).json()).items.find((i) => i.id === item.id);
      assert(synced.pollenReel.status === "booked" && synced.pollenReel.bookedDay === "2026-12-01" && synced.pollen.status === "waiting", "sync fills in each format on its own");
      const noClip = await approvedItem("sp-noclip.png", "no clip here");
      await postJson(`/api/items/${noClip.id}/edit`, { song: "Someone - Else" });
      await render(noClip.id);
      const reelNoClip = await post("/api/pollen/schedule-post", { itemId: noClip.id, channelIds: [CH_IG], reel: { at: at(24), trial: false } });
      assert(reelNoClip.status === 400 && /song's clip/.test((await reelNoClip.json()).error), "a reel needs the song's clip");
      // 1.38.1: a song whose clip has gone from the folder says so, before anything is sent.
      const gone = await approvedItem("sp-gone.png", "clip gone");
      await postJson(`/api/items/${gone.id}/edit`, { song: "Artist C - Song C" });
      await render(gone.id);
      const submitsBefore = hive.submits;
      rmSync(join(SONGS, "hooks", "artist-c--song-c.m4a"));
      let goneBody;
      try {
        const reelGone = await post("/api/pollen/schedule-post", { itemId: gone.id, channelIds: [CH_IG], reel: { at: at(24), trial: false } });
        goneBody = { status: reelGone.status, ...(await reelGone.json()) };
      } finally { writeFileSync(join(SONGS, "hooks", "artist-c--song-c.m4a"), CLIP_C); }
      assert(goneBody.status === 400 && /isn't in the songs folder/.test(goneBody.error) && hive.submits === submitsBefore,
        `a missing clip says so and sends nothing: ${JSON.stringify(goneBody)}`);
      const prefs = await postJson(`/api/pollen/prefs`, { on: [CH_SUBSTACK, CH_SUBSTACK], off: [CH_YT], trial: false, postTime: "18:30", reelTime: "25:00", post: true, reel: false });
      assert(prefs.on.join() === CH_SUBSTACK && prefs.off.join() === CH_YT && prefs.trial === false && prefs.postTime === "18:30" && prefs.reelTime === null && prefs.reel === false, JSON.stringify(prefs));
      const kept = await (await fetch(`${base}/api/pollen/channels`)).json();
      assert(kept.prefs.on.join() === CH_SUBSTACK && kept.prefs.off.join() === CH_YT && kept.prefs.postTime === "18:30", "her choices come back with her channels");
      await postJson(`/api/pollen/prefs`, { on: [], off: [], trial: true });
    } finally {
      hive.scheduleAt = false;
      hive.songs = false;
      await postJson(`/api/songs/folder`, { folder: null });
      await (await fetch(`${base}/api/pollen/channels?refresh=1`)).json();
    }
  });
  await check("v1.40 part60 a reel with its own text: Post edits never touch it, and Pollen gets the reel's own drawings (Arjang Nov 29 items 26, 27)", async () => {
    hive.scheduleAt = true;
    hive.songs = true;
    await postJson(`/api/songs/folder`, { folder: SONGS });
    try {
      await (await fetch(`${base}/api/pollen/channels?refresh=1`)).json();
      const form = new FormData();
      form.append("photos", new Blob([PNG_1PX], { type: "image/png" }), "reel60.png");
      const item = (await (await fetch(`${base}/api/items/upload`, { method: "POST", body: form })).json()).created[0];
      await postJson(`/api/items/${item.id}/edit`, { caption: "two places", song: "Artist A - Song A", quote: "the post's words" });
      await postJson(`/api/items/${item.id}/style`, { textColor: "#FAFFB4", fontSize: 90, extraTexts: [{ quote: "a box" }] });
      const u = await postJson(`/api/items/${item.id}/reel-unlink`, {});
      assert(u.unlinked === true && u.item.reel.unlinked && u.item.reel.quote === "the post's words" && u.item.reel.textColor === "#FAFFB4" && u.item.reel.fontSize === 90
        && u.item.reel.extraTexts.length === 1 && u.item.reel.extraTexts[0].quote === "a box", `the reel starts as a copy of the post: ${JSON.stringify(u.item.reel)}`);
      const s = await postJson(`/api/items/${item.id}/reel-style`, { textColor: "#3d2be6", fontSize: 140, quote: "the reel's words", extraTexts: [] });
      assert(s.item.reel.textColor === "#3D2BE6" && s.item.reel.fontSize === 140 && s.item.reel.quote === "the reel's words" && s.item.reel.extraTexts.length === 0,
        `the reel changes: ${JSON.stringify(s.item.reel)}`);
      assert(s.item.textColor === "#FAFFB4" && s.item.fontSize === 90 && s.item.quote === "the post's words" && s.item.extraTexts.length === 1, "the post doesn't");
      await postJson(`/api/items/${item.id}/style`, { textColor: "#E94151" });
      await postJson(`/api/items/${item.id}/edit`, { quote: "the post changed" });
      const again = await postJson(`/api/items/${item.id}/reel-unlink`, {});
      assert(again.unlinked === false && again.item.reel.textColor === "#3D2BE6" && again.item.reel.quote === "the reel's words", "Post edits never reach the reel, and a second unlink keeps it");
      const slideForm = new FormData();
      slideForm.append("slide", new Blob([PNG_1PX], { type: "image/png" }), "reel60-slide.png");
      await fetch(`${base}/api/items/${item.id}/slides`, { method: "POST", body: slideForm });
      const REEL_JPEG = Buffer.concat([TINY_JPEG, Buffer.from("reel")]);
      const up = (path, buf) => { const f = new FormData(); f.append("image", new Blob([buf], { type: "image/jpeg" }), "x.jpg"); return fetch(`${base}${path}`, { method: "POST", body: f }).then((r) => r.json()); };
      await up(`/api/items/${item.id}/render`, TINY_JPEG);
      await up(`/api/items/${item.id}/render-slide/0`, TINY_JPEG);
      const at = (h) => new Date(Date.now() + h * 3600000).toISOString();
      const send = () => post("/api/pollen/schedule-post", { itemId: item.id, channelIds: [CH_IG], post: { at: at(40) }, reel: { at: at(41), trial: false } });
      const before = hive.submits;
      const notDrawn = await send();
      assert(notDrawn.status === 409 && /reel wasn't drawn/.test((await notDrawn.json()).error) && hive.submits === before, "the reel's own drawing comes first");
      const rr0 = await up(`/api/items/${item.id}/render?kind=reel`, REEL_JPEG);
      assert(rr0.ok && /-reel\.jpg$/.test(rr0.render.file), JSON.stringify(rr0));
      const noSlides = await send();
      assert(noSlides.status === 409 && /reel's photos weren't drawn/.test((await noSlides.json()).error) && hive.submits === before, "and its photos too");
      await up(`/api/items/${item.id}/render-slide/0?kind=reel`, REEL_JPEG);
      const out = await (await send()).json();
      assert(out.ok && out.results.post.status === "waiting" && out.results.reel.status === "waiting" && hive.submits === before + 2, JSON.stringify(out).slice(0, 300));
      const rp = hive.requests.find((x) => x.client_key === out.item.pollen.clientKey), rr = hive.requests.find((x) => x.client_key === out.item.pollenReel.clientKey);
      const cover = (r) => hive.uploads[`cr-1/${r.client_key}.jpg`];
      assert(cover(rp)?.equals(TINY_JPEG) && hive.uploads[rp.slides[0].path]?.equals(TINY_JPEG), "the post goes with the post's drawings");
      assert(cover(rr)?.equals(REEL_JPEG) && hive.uploads[rr.slides[0].path]?.equals(REEL_JPEG), "the reel goes with its own");
    } finally {
      hive.scheduleAt = false;
      hive.songs = false;
      await postJson(`/api/songs/folder`, { folder: null });
      await (await fetch(`${base}/api/pollen/channels?refresh=1`)).json();
    }
  });
  await check("v1.40 part83 Pollenate: Post Now, a story on the channels she held, and a reel in its own 9:16 drawing (Arjang Dec 2)", async () => {
    hive.scheduleAt = true;
    hive.songs = true;
    await postJson(`/api/songs/folder`, { folder: SONGS });
    try {
      await (await fetch(`${base}/api/pollen/channels?refresh=1`)).json();
      const up = (path, buf) => { const f = new FormData(); f.append("image", new Blob([buf], { type: "image/jpeg" }), "x.jpg"); return fetch(`${base}${path}`, { method: "POST", body: f }).then((r) => r.json()); };
      const at = (h) => new Date(Date.now() + h * 3600000).toISOString();
      // Post Now: no 5-minute floor; the request is timed at the moment it's sent, which Pollen posts as soon as it picks it up.
      const nowItem = await approvedItem("p83-now.png", "right now please");
      await up(`/api/items/${nowItem.id}/render`, TINY_JPEG);
      const t0 = Date.now();
      const sent = await (await post("/api/pollen/schedule-post", { itemId: nowItem.id, channelIds: [CH_IG], post: { now: true } })).json();
      assert(sent.ok && sent.results.post.status === "waiting", `Post Now goes: ${JSON.stringify(sent).slice(0, 300)}`);
      const rn = hive.requests.find((x) => x.client_key === sent.item.pollen.clientKey);
      assert(rn.format === "post" && Math.abs(Date.parse(rn.scheduled_at) - t0) < 15000 && Math.abs(Date.parse(sent.item.pollen.scheduledAt) - t0) < 15000, `timed now: ${JSON.stringify(rn)}`);
      const past = await post("/api/pollen/schedule-post", { itemId: (await approvedItem("p83-past.png", "too soon")).id, channelIds: [CH_IG], post: { at: at(-1) } });
      assert(past.status === 400 || past.status === 409, "a time already gone is still refused when it isn't Post Now");
      // A single photo's reel goes with its own 9:16 drawing when there is one (part 83: every reel is drawn in the Reel's frame).
      const REEL_JPEG = Buffer.concat([TINY_JPEG, Buffer.from("reel916")]);
      const one = await approvedItem("p83-reel.png", "one photo reel");
      await postJson(`/api/items/${one.id}/edit`, { song: "Artist A - Song A" });
      await up(`/api/items/${one.id}/render`, TINY_JPEG);
      await up(`/api/items/${one.id}/render?kind=reel`, REEL_JPEG);
      const reelOut = await (await post("/api/pollen/schedule-post", { itemId: one.id, channelIds: [CH_IG], reel: { at: at(30), trial: false } })).json();
      assert(reelOut.ok && reelOut.results.reel.status === "waiting", JSON.stringify(reelOut).slice(0, 300));
      const rr = hive.requests.find((x) => x.client_key === reelOut.item.pollenReel.clientKey);
      assert(hive.uploads[`cr-1/${rr.client_key}.jpg`]?.equals(REEL_JPEG), "the reel goes with its 9:16 drawing, not the post's");
      // A story waits for a Bee Hive that takes stories, and says so before sending anything.
      const st = await approvedItem("p83-story.png", "a story too");
      await up(`/api/items/${st.id}/render`, TINY_JPEG);
      const STORY_JPEG = Buffer.concat([TINY_JPEG, Buffer.from("story916")]);
      const story = (body) => post("/api/pollen/schedule-post", { itemId: st.id, channelIds: [CH_IG], ...body });
      const before = hive.submits;
      const notYet = await story({ story: { at: at(20) }, storyChannelIds: [CH_IG] });
      assert(notYet.status === 409 && /can't post stories yet/.test((await notYet.json()).error) && hive.submits === before, "no stories yet");
      hive.stories = true;
      const ch = await (await fetch(`${base}/api/pollen/channels?refresh=1`)).json();
      assert(ch.features.stories === true && ch.channels.find((c) => c.id === CH_IG).story === true && ch.channels.find((c) => c.id === CH_SUBSTACK).story === false, JSON.stringify(ch.channels));
      const noRender = await story({ story: { at: at(20) }, storyChannelIds: [CH_IG] });
      assert(noRender.status === 409 && /story wasn't drawn/.test((await noRender.json()).error), "the story is drawn first");
      const drawn = await up(`/api/items/${st.id}/render?kind=story`, STORY_JPEG);
      assert(drawn.ok && /-story\.jpg$/.test(drawn.render.file), JSON.stringify(drawn));
      const noChannel = await story({ story: { at: at(20) }, storyChannelIds: [CH_SUBSTACK] });
      assert(noChannel.status === 400 && /takes stories/.test((await noChannel.json()).error) && hive.submits === before, "only channels that take a story");
      const both = await (await story({ post: { at: at(21) }, story: { at: at(20) }, storyChannelIds: [CH_IG, CH_SUBSTACK] })).json();
      assert(both.ok && both.results.post.status === "waiting" && both.results.story.status === "waiting" && hive.submits === before + 2, JSON.stringify(both).slice(0, 300));
      const rs = hive.requests.find((x) => x.client_key === both.item.pollenStory.clientKey);
      assert(rs.format === "story" && rs.channel_ids.join() === CH_IG && !rs.song && (rs.slides || []).length === 0 && hive.uploads[`cr-1/${rs.client_key}.jpg`]?.equals(STORY_JPEG),
        `the story: the cover's 9:16 drawing alone, on the channels held for it: ${JSON.stringify(rs)}`);
      assert(both.item.pollenStory.format === "story" && both.item.pollen.format === "post", "each format is kept on the cover");
      hive.requests.find((x) => x.id === both.item.pollenStory.requestId).status = "booked";
      hive.requests.find((x) => x.id === both.item.pollenStory.requestId).booked_day = "2026-12-03";
      await post("/api/pollen/sync", {});
      const synced = (await (await fetch(`${base}/api/items?status=approved`)).json()).items.find((i) => i.id === st.id);
      assert(synced.pollenStory.status === "booked" && synced.pollenStory.bookedDay === "2026-12-03", "sync fills in the story too");
      const again = await story({ story: { at: at(22) }, storyChannelIds: [CH_IG] });
      assert(again.status === 409 && /story is already with Pollen/.test((await again.json()).error), "a story with Pollen isn't sent twice");
    } finally {
      hive.scheduleAt = false;
      hive.songs = false;
      hive.stories = false;
      await postJson(`/api/songs/folder`, { folder: null });
      await (await fetch(`${base}/api/pollen/channels?refresh=1`)).json();
    }
  });
  await check("v1.40 part87 Post Now on the Reel: the reel goes at the moment it's sent, with its trial setting (Arjang Dec 2, 1:44 PM)", async () => {
    hive.scheduleAt = true;
    hive.songs = true;
    await postJson(`/api/songs/folder`, { folder: SONGS });
    try {
      await (await fetch(`${base}/api/pollen/channels?refresh=1`)).json();
      const up = (path, buf) => { const f = new FormData(); f.append("image", new Blob([buf], { type: "image/jpeg" }), "x.jpg"); return fetch(`${base}${path}`, { method: "POST", body: f }).then((r) => r.json()); };
      const one = await approvedItem("p87-reel-now.png", "a reel right now");
      await postJson(`/api/items/${one.id}/edit`, { song: "Artist A - Song A" });
      await up(`/api/items/${one.id}/render`, TINY_JPEG);
      await up(`/api/items/${one.id}/render?kind=reel`, Buffer.concat([TINY_JPEG, Buffer.from("reel916")]));
      const t0 = Date.now();
      const out = await (await post("/api/pollen/schedule-post", { itemId: one.id, channelIds: [CH_IG], reel: { now: true, trial: true } })).json();
      assert(out.ok && out.results.reel.status === "waiting", `the reel goes now: ${JSON.stringify(out).slice(0, 300)}`);
      const rr = hive.requests.find((x) => x.client_key === out.item.pollenReel.clientKey);
      assert(rr.format === "reel" && rr.trial === true && Math.abs(Date.parse(rr.scheduled_at) - t0) < 15000, `timed now, trial kept: ${JSON.stringify(rr)}`);
    } finally {
      hive.scheduleAt = false;
      hive.songs = false;
      await postJson(`/api/songs/folder`, { folder: null });
      await (await fetch(`${base}/api/pollen/channels?refresh=1`)).json();
    }
  });
  await check("v1.21 Post now waits until the Bee Hive says Pollen can post right away, and Schedule goes as before", async () => {
    // Big Edit item 28: the sheet's Schedule switch is on by default; off, the button posts now. Like songs in 1.11, a
    // cover goes out right away only once the Bee Hive's hello says Pollen takes it (features.post_now).
    let ch = await (await fetch(`${base}/api/pollen/channels?refresh=1`)).json();
    assert(ch.connected && ch.postNow === false, `not yet: ${JSON.stringify(ch)}`);
    const now1 = await approvedItem("post-now-1.png", "right now");
    await render(now1.id);
    const before = hive.submits;
    const refused = await post("/api/pollen/schedule", { itemIds: [now1.id], channelIds: [CH_IG], now: true });
    const body = await refused.json();
    assert(refused.status === 400 && /right away/i.test(body.error || "") && hive.submits === before, `refused before sending: ${refused.status} ${JSON.stringify(body)}`);
    hive.postNow = true;
    try {
      ch = await (await fetch(`${base}/api/pollen/channels?refresh=1`)).json();
      assert(ch.postNow === true, `now it can: ${JSON.stringify(ch)}`);
      const out = (await (await post("/api/pollen/schedule", { itemIds: [now1.id], channelIds: [CH_IG], now: true })).json()).results[0];
      assert(out.status === "waiting", `sent: ${JSON.stringify(out)}`);
      const key1 = (await pollenOf(now1.id)).clientKey;
      const r1 = hive.requests.find((x) => x.client_key === key1);
      assert(r1?.post_now === true, `the request asks to post now: ${JSON.stringify(r1)}`);
      const later = await approvedItem("post-later.png", "on a free day");
      await render(later.id);
      await (await post("/api/pollen/schedule", { itemIds: [later.id], channelIds: [CH_IG] })).json();
      const key2 = (await pollenOf(later.id)).clientKey;
      const r2 = hive.requests.find((x) => x.client_key === key2);
      assert(r2 && !r2.post_now, `Schedule books a day as before: ${JSON.stringify(r2)}`);
    } finally {
      hive.postNow = false;
      await (await fetch(`${base}/api/pollen/channels?refresh=1`)).json();
    }
  });
  await check("pollen: the image route serves local and remote photos from this app's own address", async () => {
    const local = await fetch(`${base}/api/items/${first.id}/image`);
    assert(local.ok && local.headers.get("content-type").startsWith("image/png"), `local photo: ${local.status} ${local.headers.get("content-type")}`);
    const enq = await (await post("/api/items/enqueue", { items: [{ imageUrl: `${hiveBase}/photo.jpg`, driveId: "drive-remote", title: "remote" }] })).json();
    const remote = await fetch(`${base}/api/items/${enq.created[0].id}/image`);
    const bytes = Buffer.from(await remote.arrayBuffer());
    assert(remote.ok && bytes.equals(TINY_JPEG) && remote.headers.get("content-type") === "image/jpeg", "remote photo should come through this app");
  });
  await check("pollen: a revoked code says so", async () => {
    hive.revoked = true;
    const ch = await (await fetch(`${base}/api/pollen/channels?refresh=1`)).json();
    assert(ch.connected === false && ch.revoked === true && /doesn't work anymore/.test(ch.message), `expected the revoked message: ${JSON.stringify(ch)}`);
    hive.revoked = false;
  });
  await check("import status and repeat enqueue returns inFlight without duplicates", async () => {
    const batch = { items: [
      { imageUrl: "https://example.com/import-a.jpg", driveId: "smoke-import-a", title: "import a" },
      { imageUrl: "https://example.com/import-b.jpg", driveId: "smoke-import-b", title: "import b" },
    ] };
    const enqueue = async () => (await fetch(`${base}/api/items/enqueue`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(batch) })).json();
    let first = await enqueue();
    if (first.inFlight) {
      // An earlier enqueue in this run is still inside the 30s window; wait it out, then retry once.
      await wait(31000);
      first = await enqueue();
    }
    assert(first.started === true && first.inFlight === false, `first enqueue should start, got ${JSON.stringify(first).slice(0, 200)}`);
    assert(first.created.length === 2, `first enqueue should create 2 items, got ${first.created.length}`);
    const queueCount = async () => (await (await fetch(`${base}/api/items?status=queue`)).json()).items.length;
    const before = await queueCount();
    const st = await (await fetch(`${base}/api/import/status`)).json();
    assert(st.importState === "ready", `import state should be ready after a batch, got ${st.importState}`);
    assert(typeof st.importStartedAt === "string" && !Number.isNaN(Date.parse(st.importStartedAt)), "import status should carry an ISO importStartedAt");
    assert(st.lastBatchSize === 2, `last batch size should be 2, got ${st.lastBatchSize}`);
    assert(st.totalEnqueued >= 2, "total enqueued should count the batch");
    assert(typeof st.importPending === "number", "import status should carry an importPending count");
    const repeat = await enqueue();
    assert(repeat.inFlight === true && repeat.started === false, "repeat enqueue inside the window should return inFlight, not start");
    assert(repeat.created.length === 0, "repeat enqueue should create nothing");
    assert((await queueCount()) === before, "repeat enqueue must not create duplicate items");
    // The next chunk is a different batch, so it must go through even inside the window.
    const nextChunk = await (await fetch(`${base}/api/items/enqueue`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items: [{ imageUrl: "https://example.com/import-c.jpg", driveId: "smoke-import-c", title: "import c" }] }) })).json();
    assert(nextChunk.started === true && nextChunk.inFlight === false, `next chunk with different Drive ids should start, got ${JSON.stringify(nextChunk).slice(0, 200)}`);
    assert(nextChunk.created.length === 1, "next chunk should create its item");
    const setup = await (await fetch(`${base}/api/setup/status`)).json();
    assert(setup.import && typeof setup.import.importState === "string", "setup status should carry import state");
  });
  // 1.20.1 (Arjang #965, Quill #970): a Drive enqueue puts its new covers at the front of the queue, in the order sent, the
  // way the original's frontQueueTimes does. Everything already queued moves back behind them, in its own order.
  await check("v1.20.1 a Drive enqueue lands at the front of the queue, in the order sent", async () => {
    const queueIds = async () => (await (await fetch(`${base}/api/items?status=queue`)).json()).items.map((i) => i.id);
    const before = await queueIds();
    assert(before.length >= 2, `needs a queue to push back, got ${before.length}`);
    const sent = await postJson(`/api/items/enqueue`, { items: [
      { imageUrl: "https://example.com/front-1.jpg", driveId: "smoke-front-1", title: "front 1" },
      { imageUrl: "https://example.com/front-2.jpg", driveId: "smoke-front-2", title: "front 2" },
      { imageUrl: "https://example.com/front-bad.jpg", driveId: "smoke-front-bad", imageQualityStatus: "quarantined" },
      { imageUrl: "https://example.com/front-3.jpg", driveId: "smoke-front-3", title: "front 3" }] });
    const ids = sent.created.filter((i) => i.status === "queue").map((i) => i.id);
    assert(ids.length === 3, `three new covers, got ${ids.length}`);
    const after = await queueIds();
    assert(after.slice(0, 3).join(",") === ids.join(","), `the front should be ${ids} in order, got ${after.slice(0, 5)}`);
    assert(after.slice(3).join(",") === before.join(","), "the rest keep their order behind them");
    // The order is data a ported space can keep in a column: review times, earliest first (the original's reviewOrderAt).
    const times = sent.created.filter((i) => i.status === "queue").map((i) => i.reviewOrderAt);
    assert(times.every((t, n) => typeof t === "number" && (n === 0 || t > times[n - 1])), `review times rise in the order sent: ${times}`);
    assert(sent.created.find((i) => i.status !== "queue").reviewOrderAt == null, "a quarantined photo gets no review time");
    const next = await postJson(`/api/items/enqueue`, { items: [{ imageUrl: "https://example.com/front-4.jpg", driveId: "smoke-front-4", title: "front 4" }] });
    const again = await queueIds();
    assert(again[0] === next.created[0].id && again.slice(1, 4).join(",") === ids.join(","), `a later batch goes first: ${again.slice(0, 5)}`);
    const dup = await postJson(`/api/items/enqueue`, { items: [{ imageUrl: "https://example.com/front-2.jpg", driveId: "smoke-front-2" }] });
    assert(dup.created.length === 0, "a Drive id already in the queue makes nothing");
    assert((await queueIds()).join(",") === again.join(","), "and the queue order doesn't move");
  });
  // 1.38.2 (Quill #1367): a photo a space imported before its batch was enqueued has a bare row with no review time, so
  // the enqueue skips it. The one-off recovery gives it the time the enqueue would have given it as the batch's first
  // photo, writes nothing else, and refuses before the batch, on a composed or placed cover, and a second time.
  await check("v1.38.2 a bare photo imported before its batch goes in front of that batch, at the time the batch would have given it, once", async () => {
    const row = (id, more) => ({ id, imageUrl: `https://example.com/row-${id}.jpg`, title: `row ${id}`, source: "drive", driveId: `smoke-row-${id}`, status: "queue", quote: "A quote.", ...more });
    await withCopy(4196, (dir) => writeFileSync(join(dir, "db.json"), JSON.stringify({ voiceSamples: [], nextId: 6, items: [
      row(1, { reviewOrderAt: 1000 }), row(2, { reviewOrderAt: 2000 }), row(3, { song: "Artist A - Song A", why: null, description: "" }),
      row(4, { why: { text: "Because.", tags: [] } }), row(5, { description: "A photo." })] })), async ({ dir, get, post }) => {
      const saved = (id) => JSON.parse(readFileSync(join(dir, "db.json"), "utf8")).items.find((i) => i.id === id);
      const sorted = (o) => JSON.stringify(Object.keys(o).sort().map((k) => [k, o[k]]));
      const early = await post("/api/items/3/recover-front", { driveId: "smoke-row-3" });
      assert(/batch first/.test(early.error || ""), `before its batch it should refuse, got ${JSON.stringify(early).slice(0, 200)}`);
      const sent = await post("/api/items/enqueue", { items: ["smoke-row-3", "smoke-new-1", "smoke-new-2"].map((driveId) => ({ imageUrl: `https://example.com/${driveId}.jpg`, driveId })) });
      assert(sent.created.length === 2, `the enqueue skips the bare row's Drive id, got ${sent.created.length} new`);
      assert(sent.created.map((i) => i.reviewOrderAt).join(",") === "998,999", `the two new ones take the batch's 2nd and 3rd times, got ${sent.created.map((i) => i.reviewOrderAt)}`);
      const [n1, n2] = sent.created.map((i) => i.id);
      for (const [id, driveId, words] of [[3, "smoke-new-1", "Drive id"], [4, "smoke-row-4", "bare import"], [5, "smoke-row-5", "bare import"], [n1, "smoke-new-1", "already has its place"], [999, "smoke-row-3", "not found"]]) {
        const no = await post(`/api/items/${id}/recover-front`, { driveId });
        assert((no.error || "").includes(words), `cover ${id} should be refused with "${words}", got ${JSON.stringify(no).slice(0, 200)}`);
      }
      const before = saved(3);
      const done = await post("/api/items/3/recover-front", { driveId: "smoke-row-3" });
      assert(done.item?.reviewOrderAt === 997, `it takes 997, the first photo's time in a batch of three in front of 1000, got ${done.item?.reviewOrderAt}`);
      const after = saved(3);
      assert(after.reviewOrderAt === 997, "the time is saved");
      delete after.reviewOrderAt;
      assert(sorted(after) === sorted(before), `nothing else on the row changes: ${sorted(after).slice(0, 300)}`);
      const order = (await get("/api/items")).items.map((i) => i.id);
      assert(order.slice(0, 5).join(",") === [3, n1, n2, 1, 2].join(","), `the batch leads in its order, then the rest: ${order}`);
      const twice = await post("/api/items/3/recover-front", { driveId: "smoke-row-3" });
      assert((twice.error || "").includes("already has its place") && saved(3).reviewOrderAt === 997, "a second call is refused and moves nothing");
    });
  });
  // The Chats simulator (1.14, Arjang #570 and #575, Quill #581 and #584): practice replies to DMs and comments, her Muse
  // drafts and sends. One POST route per action under /api/dm/, the same names and answers as a Muse space's dm_ actions.
  const dm = (name, body) => postJson(`/api/dm/${name}`, body || {});
  async function dmFails(name, body, status, words) {
    const r = await fetch(`${base}/api/dm/${name}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
    const text = await r.text();
    assert(r.status === status, `${name} ${JSON.stringify(body)} answered ${r.status}: ${text.slice(0, 200)}`);
    if (words) assert(JSON.parse(text).error.includes(words), `${name}: ${text.slice(0, 200)}`);
  }
  const dmItem = async (id) => (await dm("listitems")).items.find((i) => i.id === id);
  await check("v1.14 the Chats simulator starts empty: no items, no voice, no account, nothing waiting for her Muse", async () => {
    const list = await dm("listitems");
    assert(list.items.length === 0, `items: ${list.items.length}`);
    assert(JSON.stringify(list.stats) === JSON.stringify({ total: 0, pending: 0, reviewed: 0, approved: 0, edited: 0, needs_work: 0, ready: 0, published: 0 }), `stats: ${JSON.stringify(list.stats)}`);
    const voice = await dm("getvoiceprofile");
    assert(Array.isArray(voice.sections) && voice.sections.length === 0 && voice.is_custom === false, `voice: ${JSON.stringify(voice)}`);
    const source = await dm("getvoicesource");
    assert(JSON.stringify(source) === JSON.stringify({ rules: { voice: "", listening: "", deterrence: "", dm: "", offers: "" }, starting_profile: [] }), `voice source: ${JSON.stringify(source)}`);
    assert((await dm("draftswanted")).items.length === 0 && (await dm("publishwanted")).items.length === 0, "nothing wanted");
  });
  const dmIds = {};
  await check("v1.14 items are added, listed oldest first, and a holdout's real reply stays sealed", async () => {
    dmIds.live = (await dm("createitem", { kind: "dm", sender: "@test.person", incoming_text: "  hi there, how do I start?  ", thread_id: "t-1",
      thread_messages: [{ from: "them", text: "first message" }, { from: "me", kind: "reaction" }, { from: "them", kind: "share_reel", url: "https://example.com/r/1", at: "2026-11-20T01:00:00-08:00" },
        { from: "them", kind: "text", text: "   " }, { from: "them", kind: "made-up", text: "kept as text", reply_to: "story" }] })).id;
    dmIds.holdout = (await dm("createitem", { kind: "dm", sender: "other", incoming_text: "old message", source: "holdout", actual_reply: "What I really said" })).id;
    dmIds.comment = (await dm("createitem", { kind: "comment", incoming_text: "love this post", context_text: "post caption", media_id: "m-1", comment_id: "c-1", actual_reply: "ignored, not a holdout" })).id;
    assert(dmIds.live < dmIds.holdout && dmIds.holdout < dmIds.comment, `ids: ${JSON.stringify(dmIds)}`);
    const list = await dm("listitems");
    assert(list.items.map((i) => i.id).join(",") === [dmIds.live, dmIds.holdout, dmIds.comment].join(","), "oldest first");
    const live = list.items[0];
    assert(live.incoming_text === "hi there, how do I start?" && live.sender === "@test.person" && live.source === "live" && live.verdict === "pending", `live: ${JSON.stringify(live).slice(0, 300)}`);
    assert(live.publish_status === "unpublished" && live.has_target === true && live.draft_text === null && live.draft_wanted === false, "a fresh live item");
    // 1.22.0: a text with no words is kept as a generic message (the simulator's rule), and each message carries its picture and caption.
    assert(JSON.stringify(live.thread_messages) === JSON.stringify([
      { from: "them", kind: "text", text: "first message", url: null, media_url: null, caption: null, reply_to: null, at: null },
      { from: "me", kind: "reaction", text: null, url: null, media_url: null, caption: null, reply_to: null, at: null },
      { from: "them", kind: "share_reel", text: null, url: "https://example.com/r/1", media_url: null, caption: null, reply_to: null, at: "2026-11-20T01:00:00-08:00" },
      { from: "them", kind: "generic", text: null, url: null, media_url: null, caption: null, reply_to: null, at: null },
      { from: "them", kind: "text", text: "kept as text", url: null, media_url: null, caption: null, reply_to: "story", at: null }]), `thread: ${JSON.stringify(live.thread_messages)}`);
    const holdout = list.items[1];
    assert(holdout.has_actual === true && holdout.actual_reply === null && holdout.revealed === false, `holdout: ${JSON.stringify(holdout).slice(0, 300)}`);
    const comment = list.items[2];
    assert(comment.has_actual === false && comment.sender === "" && comment.context_text === "post caption", "a comment keeps no real reply unless it's a holdout");
    assert(list.stats.total === 3 && list.stats.pending === 3 && list.stats.ready === 0, `stats: ${JSON.stringify(list.stats)}`);
    assert((await dm("listitems", { filter: "comment" })).items.length === 1 && (await dm("listitems", { filter: "dm" })).items.length === 2, "kind filters");
    await dmFails("createitem", { kind: "dm", incoming_text: "   " }, 400);
    await dmFails("createitem", { kind: "story", incoming_text: "hi" }, 400);
    await dmFails("createitem", { kind: "dm", incoming_text: "x".repeat(4001) }, 400);
    await dmFails("listitems", { filter: "nope" }, 400);
    await dmFails("nosuchaction", {}, 404);
  });
  // 1.18.0 (Arjang in the build chat, room #840): a chat's label is saved with her account, so every device shows it.
  await check("v1.18 a chat's label is saved with her account: listitems answers it, null clears it, only the six labels are taken, and a device's old labels fill only chats with none", async () => {
    assert((await dmItem(dmIds.live)).label === null, "no label yet");
    assert((await dm("setlabel", { id: dmIds.live, label: "Booked" })).label === "Booked", "saved");
    assert((await dmItem(dmIds.live)).label === "Booked", "every device reads it");
    await dmFails("setlabel", { id: dmIds.live, label: "Maybe" }, 400, "label must be one of");
    await dmFails("setlabel", { id: dmIds.live }, 400, "label is missing");
    await dmFails("setlabel", { id: 9999, label: "Flag" }, 404);
    await dmFails("importlabels", { labels: ["Flag"] }, 400);
    const moved = await dm("importlabels", { labels: { [dmIds.live]: "Paid", [dmIds.comment]: "Lead", 9999: "Flag", [dmIds.holdout]: "Nope", x: "Flag" } });
    assert(moved.imported === 1, `only the chat with no label takes one: ${JSON.stringify(moved)}`);
    assert((await dmItem(dmIds.live)).label === "Booked" && (await dmItem(dmIds.comment)).label === "Lead" && (await dmItem(dmIds.holdout)).label === null,
      "a saved label stays, an empty chat fills, and a wrong label or chat is skipped");
    await dm("setlabel", { id: dmIds.live, label: null });
    await dm("setlabel", { id: dmIds.comment, label: "" });
    assert((await dmItem(dmIds.live)).label === null && (await dmItem(dmIds.comment)).label === null, "cleared");
  });
  await check("v1.14 Draft asks her Muse: the item is marked waiting, the prompt never holds a sealed reply, and her Muse's draft lands", async () => {
    await dm("savevoicesource", { rules: { voice: "VOICE-RULES", listening: "LISTEN-RULES", deterrence: "DETER-RULES", dm: "DM-RULES", offers: "OFFERS-LIST" } });
    const asked = await dm("generatedraft", { id: dmIds.holdout, mode: "listening" });
    assert(asked.wanted === true && asked.draft_text === "" && asked.draft_mode === "dm", `a DM always drafts in dm mode: ${JSON.stringify(asked)}`);
    assert((await dmItem(dmIds.holdout)).draft_wanted === true, "the item shows it's waiting for a draft");
    await dm("generatedraft", { id: dmIds.comment, mode: "deterrence", variant: "sharper" });
    const wanted = (await dm("draftswanted")).items;
    assert(wanted.map((w) => w.id).join(",") === [dmIds.holdout, dmIds.comment].join(","), `wanted: ${JSON.stringify(wanted).slice(0, 200)}`);
    const h = wanted[0], c = wanted[1];
    assert(h.mode === "dm" && h.variant === "fresh" && c.mode === "deterrence" && c.variant === "sharper", "mode and variant");
    assert(h.prompt.includes("Their message: old message") && h.prompt.includes("From: @other") && !h.prompt.includes("What I really said") && !h.system.includes("What I really said"), "the sealed reply never reaches the prompt");
    assert(h.system.includes("VOICE-RULES") && h.system.includes("DM-RULES") && h.system.includes("OFFERS-LIST") && !h.system.includes("LISTEN-RULES"), `a DM's system: ${h.system.slice(0, 200)}`);
    assert(c.system.includes("LISTEN-RULES") && c.system.includes("DETER-RULES") && !c.system.includes("OFFERS-LIST"), "a comment's deterrence system");
    assert(c.prompt.includes("Context (post caption or thread so far): post caption") && c.prompt.includes("SHARPER"), `comment prompt: ${c.prompt}`);
    await dmFails("savedraft", { id: dmIds.holdout, draft_text: "   " }, 400);
    await dmFails("generatedraft", { id: 99999 }, 404, "no longer exists");
    // A draft follows the !! rule in her voice profile (1.14, Rose #770): this copy's profile has none, so it ends with none.
    const landed = await dm("savedraft", { id: dmIds.holdout, draft_text: "  Something tells me you started already!!  " });
    assert(landed.draft_text === "Something tells me you started already" && landed.draft_mode === "dm", `landed: ${JSON.stringify(landed)}`);
    const item = await dmItem(dmIds.holdout);
    assert(item.draft_text === "Something tells me you started already" && item.draft_wanted === false, "the draft is on the item and nothing waits");
    assert((await dm("draftswanted")).items.map((w) => w.id).join(",") === String(dmIds.comment), "only the comment still waits");
    await dm("generatedraft", { id: dmIds.live });
    const live = (await dm("draftswanted")).items.find((w) => w.id === dmIds.live);
    assert(live.prompt.includes("Thread so far, oldest first:\nThem: first message\nthe creator: [reacted to a message]\nThem: [shared a reel]\nThem: [sent a message]\nThem: kept as text"), `thread in the prompt: ${live.prompt}`);
    assert(live.prompt.includes("Do not start your reply the same way as these recent drafts: Something tells"), "recent openings");
    await dm("savedraft", { id: dmIds.live, draft_text: "Yayyy welcome in!!" });
  });
  await check("v1.14 review: approving with no edit keeps the draft word for word, and a sealed reply opens only after", async () => {
    await dmFails("revealactual", { id: dmIds.holdout }, 409, "Save your revision first");
    await dmFails("savereview", { id: dmIds.comment, verdict: "approved" }, 409, "no draft to approve");
    await dmFails("savereview", { id: dmIds.holdout, verdict: "maybe" }, 400);
    assert((await dm("savereview", { id: dmIds.holdout, verdict: "approved", feedback: " good " })).ok === true, "saved");
    const saved = await dmItem(dmIds.holdout);
    assert(saved.revision_text === "Something tells me you started already" && saved.verdict === "approved" && saved.feedback === "good" && saved.reviewed_at, `saved: ${JSON.stringify({ r: saved.revision_text, v: saved.verdict, f: saved.feedback, at: saved.reviewed_at })}`);
    const opened = await dm("revealactual", { id: dmIds.holdout });
    assert(opened.actual_reply === "What I really said", "the real reply");
    const after = await dmItem(dmIds.holdout);
    assert(after.revealed === true && after.actual_reply === "What I really said", "it stays open");
    await dmFails("revealactual", { id: dmIds.live }, 409, "no actual reply stored");
    await dm("savereview", { id: dmIds.live, revision_text: "Yayyy welcome in", verdict: "edited" });
    assert((await dmItem(dmIds.live)).verdict === "approved", "an unchanged draft counts as approved");
  });
  await check("v1.30 Dismiss hides a chat for now and their next message brings it back; reply links live in settings (room #1193)", async () => {
    let r = await dm("dismissitem", { id: dmIds.live });
    assert(r.item.dismissed === true && (await dmItem(dmIds.live)).dismissed === true, "dismissed, still here");
    await dm("updatethread", { id: dmIds.live, thread_messages: [{ from: "them", text: "hey again", at: new Date(Date.now() + 1000).toISOString() }] });
    assert((await dmItem(dmIds.live)).dismissed === false, `their next message brings it back: ${JSON.stringify(await dmItem(dmIds.live)).slice(0, 200)}`);
    await dm("dismissitem", { id: dmIds.live });
    r = await dm("dismissitem", { id: dmIds.live, on: false });
    assert(r.item.dismissed === false, "and it comes back by hand");
    assert((await dm("getreplylinks")).links.length === 0, "no links until she sets them");
    await dmFails("savereplylinks", { links: [{ label: "Channel", url: "http://not-secure.example" }] }, 400, "start with https://");
    const saved = await dm("savereplylinks", { links: [{ label: "Channel", url: "https://example.com/join" }] });
    assert(saved.links.length === 1 && (await dm("getreplylinks")).links[0].url === "https://example.com/join", "kept in her settings");
    await dm("savereplylinks", { links: [] });
  });
  await check("v1.14 Send hands the approved text to her Muse, and only her Muse's report marks it sent", async () => {
    await dmFails("publishitem", { id: dmIds.holdout }, 409, "blind holdout");
    await dmFails("publishitem", { id: dmIds.comment, verdict: "approved" }, 409, "nothing to publish yet");
    const sent = await dm("publishitem", { id: dmIds.live, revision_text: "Yayyy welcome in!!\nLemme know how it lands", verdict: "edited" });
    assert(sent.ok === true && sent.status === "publishing" && sent.text === "Yayyy welcome in!!\nLemme know how it lands", `sent: ${JSON.stringify(sent)}`);
    await dmFails("publishitem", { id: dmIds.live }, 409, "already on its way");
    const wanted = (await dm("publishwanted")).items;
    assert(wanted.length === 1 && wanted[0].id === dmIds.live && wanted[0].text === sent.text && wanted[0].kind === "dm" && wanted[0].sender === "@test.person" && wanted[0].thread_id === "t-1", `wanted: ${JSON.stringify(wanted)}`);
    assert(wanted[0].incoming_text === "hi there, how do I start?" && !("actual_reply" in wanted[0]), "what to find, and nothing sealed");
    // 1.30.0 (room #1193 item 6): each line is a part, with the pause to hold before it, longer after a longer part.
    const parts = wanted[0].parts;
    assert(parts.length === 2 && parts[0].text === "Yayyy welcome in!!" && parts[0].delay_ms === 0 && parts[1].text === "Lemme know how it lands"
      && parts[1].delay_ms === Math.max(1500, 1000 + 40 * "Yayyy welcome in!!".length), `parts: ${JSON.stringify(parts)}`);
    await dm("confirmpublish", { id: dmIds.live, ok: false, detail: "thread not found" });
    let item = await dmItem(dmIds.live);
    assert(item.publish_status === "publish_failed" && item.publish_error === "thread not found", `failed: ${JSON.stringify(item).slice(0, 300)}`);
    assert((await dm("listitems", { filter: "ready" })).items.map((i) => i.id).join(",") === String(dmIds.live), "a failed send is ready to try again");
    assert((await dm("publishwanted")).items.length === 0, "nothing waits after a report");
    await dm("publishitem", { id: dmIds.live, revision_text: "Yayyy welcome in!!\nLemme know how it lands", verdict: "edited" });
    await dm("confirmpublish", { id: dmIds.live, ok: true });
    item = await dmItem(dmIds.live);
    assert(item.publish_status === "published" && item.published_text === "Yayyy welcome in!!\nLemme know how it lands" && item.published_at && item.publish_error === null, "published");
    const stats = (await dm("listitems")).stats;
    assert(stats.published === 1 && stats.reviewed === 2 && stats.ready === 0, `stats: ${JSON.stringify(stats)}`);
    await dmFails("confirmpublish", { id: 99999, ok: true }, 404);
  });
  await check("v1.14 training export, the voice tab, the account and delete", async () => {
    const out = await dm("exporttraining");
    assert(out.count === 2 && out.items.map((i) => i.id).join(",") === [dmIds.live, dmIds.holdout].join(",") && out.exported_at, `export: ${JSON.stringify(out).slice(0, 300)}`);
    assert(out.items[1].actual_reply === "What I really said" && out.items[0].actual_reply === null, "only an opened holdout gives its real reply");
    await dm("savevoicesource", { starting_profile: [{ title: "Openers", body: "Warm guess first" }] });
    let voice = await dm("getvoiceprofile");
    assert(voice.sections.length === 1 && voice.sections[0].title === "Openers" && voice.is_custom === false, `starting profile: ${JSON.stringify(voice)}`);
    await dmFails("savevoiceprofile", { sections: [{ title: " ", body: "x" }] }, 400);
    await dmFails("savevoiceprofile", { sections: [] }, 400);
    await dm("savevoiceprofile", { sections: [{ title: "Openers", body: "Warm guess first\nNo pet names" }, { title: "Closers", body: "!! at the end" }] });
    voice = await dm("getvoiceprofile");
    assert(voice.is_custom === true && voice.sections.length === 2, "her edits");
    await dm("generatedraft", { id: dmIds.comment });
    const c = (await dm("draftswanted")).items.find((w) => w.id === dmIds.comment);
    assert(c.system.includes("## Closers\n!! at the end") && c.system.includes("her notes win"), `notes in the system: ${c.system.slice(-300)}`);
    const reset = await dm("resetvoiceprofile");
    assert(reset.ok === true && reset.sections.length === 1 && reset.sections[0].title === "Openers", "back to the starting profile");
    assert((await dm("getvoiceprofile")).is_custom === false, "no edits after a reset");
    assert((await dm("getaccount")).handle === null || typeof (await dm("getaccount")).handle === "string", "an account handle or none");
    await postJson("/api/connectors/instagram/consent", { captionConsent: true, handle: "@smoke.creator" });
    assert((await dm("getaccount")).handle === "smoke.creator", "the account comes from the Instagram connector");
    assert((await dm("deleteitem", { id: dmIds.comment })).ok === true && !(await dmItem(dmIds.comment)), "deleted");
    assert((await dm("draftswanted")).items.length === 0, "a deleted item waits for nothing");
    const db = JSON.parse(readFileSync(join(DATA, "db.json"), "utf8"));
    assert(db.dmItems.length === 2 && db.dmItems.every((i) => i.id && i.kind), "the items are in this copy's own data");
  });
  // ---------- v1.14: the standalone simulator's fixes, folded in (Quill #725, Rose #738 and #770) ----------
  await check("v1.14 the voice version stamps each draft, Muse's drafts follow the profile's !! rule, a stale pending draft is asked for again when its thread opens, and story replies keep their own words", async () => {
    assert(voiceVersion([]) === "v0059765d" && voiceVersion([{ title: "Punctuation and emoji", body: "Hardly any commas." }]) === "v84161010", "djb2 over the saved sections, v plus 8 hex");
    const rule = [{ title: "Punctuation and emoji", body: "Hardly any commas.\n~1 in 5 replies end with !! or one matching emoji" }];
    assert(bangRuleOf([{ title: "A", body: "No pet names" }]) === null, "no line with !! means no rule");
    assert(JSON.stringify(bangRuleOf(rule)) === '{"per":1,"outOf":5}' && JSON.stringify(bangRuleOf([{ title: "P", body: "2 in 3 end with !!" }])) === '{"per":2,"outOf":3}', "the fraction on the !! line");
    assert(JSON.stringify(bangRuleOf([{ title: "P", body: "Replies end with !! about 1 time in 5" }])) === '{"per":1,"outOf":5}', "stated with no fraction it reads 1 in 5");
    assert(capEndings("Thank you!!", rule) === "Thank you", "one line: floor(1 x 1 / 5) is 0");
    const ten = Array.from({ length: 10 }, (_, i) => `Line ${i + 1}!!`).join("\n");
    assert(capEndings(ten, rule) === ["Line 1!!", "Line 2!!", ...Array.from({ length: 8 }, (_, i) => `Line ${i + 3}`)].join("\n"), `ten lines keep two, the earliest: ${capEndings(ten, rule)}`);
    assert(capEndings("Hi!\nSo good \u{1F602}\n\u{1F602}", rule) === "Hi!\nSo good \u{1F602}\n\u{1F602}", "a single ! isn't a mark, and emoji endings stay (1.21.1)");
    assert(capEndings("Yesss!!!\nAmazing \u{1F483}\u{1F483}", [{ title: "A", body: "No pet names" }]) === "Yesss\nAmazing \u{1F483}\u{1F483}", "no rule: every !! goes and an emoji stays");
    assert(capEndings("A!!\nB!!\nC!!", [{ title: "P", body: "1 in 1 end with !!" }]) === "A!!\nB!!\nC", "never on every line of a longer draft");
    assert(capEndings("Wow!!\n\nOkay!!", rule) === "Wow\n\nOkay", "empty lines stay and don't count");
    // 1.21.1 (room #934, Quill #942): emoji endings are hers and never held to the !! rule. Her comment
    // replies end on emoji about 6 in 10 and her DM texts about 1 in 5, and a skin tone is part of its emoji. The !! cap
    // still holds every !! ending, and only !! endings use up what it allows.
    for (const r of [rule, [{ title: "Punctuation and emoji", body: "~1 in 7 replies end with !!" }]]) {
      const one = "Something tells me today was a big one \u{1F979}\u{1F979}\u{1F979}";
      assert(capEndings(one, r) === one, `a one-line draft keeps its emoji: ${capEndings(one, r)}`);
      const two = "@name thank youuuu \u{1F970}\u{1F64F}\u{1F3FD}\u{1F49E}";
      assert(capEndings(two, r) === two, `a run with a skin tone stays whole: ${capEndings(two, r)}`);
      assert(capEndings("Yayyyy!!!\nwould love to hear what you feel \u{1F64F}\u{1F3FD}\u{1F497}", r) === "Yayyyy\nwould love to hear what you feel \u{1F64F}\u{1F3FD}\u{1F497}",
        `the !! goes by the rule, the emoji line stays whole: ${capEndings("Yayyyy!!!\nwould love to hear what you feel \u{1F64F}\u{1F3FD}\u{1F497}", r)}`);
    }
    const mixed = ["A!!", "B \u{1F483}", "C!!", "D \u{1F483}", "E!!", "F \u{1F483}", "G!!", "H \u{1F483}", "I!!", "J \u{1F483}"].join("\n");
    assert(capEndings(mixed, rule) === ["A!!", "B \u{1F483}", "C!!", "D \u{1F483}", "E", "F \u{1F483}", "G", "H \u{1F483}", "I", "J \u{1F483}"].join("\n"),
      `ten lines keep two !! endings, the earliest, and every emoji: ${capEndings(mixed, rule)}`);
    const story = (text) => [{ from: "them", kind: "share_story", reply_to: "story", text }];
    assert(JSON.stringify(storyCapture(story("So good"), "replied to your story")) === '{"incomingText":"So good","notCaptured":false}', "the reply's own words");
    assert(JSON.stringify(storyCapture(story(null), " Replied to your story ")) === '{"incomingText":" Replied to your story ","notCaptured":true}', "no words and the placeholder: not captured");
    assert(storyCapture([{ from: "them", kind: "text", text: "hey" }], "replied to your story").notCaptured === false, "only a story reply counts");

    await dm("savevoiceprofile", { sections: rule });
    const id = (await dm("createitem", { kind: "dm", sender: "voice.test", incoming_text: "How do you stay so calm?" })).id;
    await dm("generatedraft", { id });
    const drafted = await dm("savedraft", { id, draft_text: "Breathing first!!\nThen tea!!" });
    assert(drafted.draft_text === "Breathing first\nThen tea", `two lines at 1 in 5 keep none: ${drafted.draft_text}`);
    let it = await dmItem(id);
    assert(it.draft_voice_version === voiceVersion(rule) && it.voice_stale === false, `stamped with the voice it was drafted under: ${JSON.stringify(it).slice(0, 300)}`);
    const calm = [{ title: "Punctuation and emoji", body: "Hardly any commas." }];
    await dm("savevoiceprofile", { sections: calm });
    it = await dmItem(id);
    assert(it.voice_stale === true && it.draft_wanted === false, "the voice changed: the draft is stale, and listing asks for nothing");
    const opened = await dm("openthread", { id });
    assert(opened.regenerated === false && opened.wanted === true && opened.item.draft_wanted === true && opened.item.draft_text === "Breathing first\nThen tea",
      `pending and stale: her Muse is asked once, and the old draft shows until the new one lands: ${JSON.stringify(opened).slice(0, 300)}`);
    const asked = (await dm("draftswanted")).items.filter((w) => w.id === id);
    assert(asked.length === 1 && asked[0].variant === "fresh" && asked[0].mode === "dm", `asked for a fresh draft: ${JSON.stringify(asked).slice(0, 200)}`);
    const twice = await dm("openthread", { id });
    assert(twice.wanted === true && (await dm("draftswanted")).items.filter((w) => w.id === id)[0].asked_at === asked[0].asked_at, "opening it again asks nothing new");
    await dm("savedraft", { id, draft_text: "Breathing first then tea" });
    it = await dmItem(id);
    assert(it.voice_stale === false && it.draft_voice_version === voiceVersion(calm), "the new draft carries the new voice");
    await dm("savereview", { id, verdict: "approved" });
    await dm("savevoiceprofile", { sections: rule });
    const kept = await dm("openthread", { id });
    assert(kept.wanted === false && kept.item.voice_stale === true && kept.item.verdict === "approved" && kept.item.draft_text === "Breathing first then tea" && !kept.item.draft_wanted,
      `approved: never redrafted on its own, only marked: ${JSON.stringify(kept).slice(0, 300)}`);

    const caught = (await dm("createitem", { kind: "dm", sender: "story.fan", incoming_text: "replied to your story", thread_messages: story("This made my whole morning") })).id;
    let s = await dmItem(caught);
    assert(s.incoming_text === "This made my whole morning" && s.story_reply_not_captured === false, `a story reply keeps its own words: ${JSON.stringify(s).slice(0, 300)}`);
    const lost = (await dm("createitem", { kind: "dm", sender: "story.fan2", incoming_text: "Replied to your story", thread_messages: story(null) })).id;
    s = await dmItem(lost);
    assert(s.story_reply_not_captured === true, "no words captured: flagged");
    await dm("generatedraft", { id: lost });
    const p = (await dm("draftswanted")).items.find((w) => w.id === lost);
    assert(!p.prompt.includes("Their message: Replied to your story") && p.prompt.includes("weren't captured") && p.prompt.includes("Don't invent"), `the prompt never passes the placeholder off as her words: ${p.prompt}`);
    const back = await dm("updatethread", { id: lost, thread_messages: story("Where was this taken?") });
    s = await dmItem(lost);
    assert(back.ok === true && s.incoming_text === "Where was this taken?" && s.story_reply_not_captured === false, `a later import with the words recovers them: ${JSON.stringify(s).slice(0, 300)}`);
    await dmFails("openthread", { id: 99999 }, 404);
    await dmFails("updatethread", { id: lost, thread_messages: "nope" }, 400);
  });
  // ---------- 1.22.0: Chats, aligned to the reply practice simulator (Big Edit #20 to #24 and 14.1, room #1030) ----------
  // The facts her Muse brings with each chat: where it came from, who follows whom, Instagram's read mark, whether it
  // needs her reply, when it last moved, and for a comment the post it sits under.
  const chat122 = {};
  await check("v1.22 a chat carries where it came from, who follows whom, its read mark and its post; old chats read as before", async () => {
    chat122.dm = (await dm("createitem", { kind: "dm", sender: "@friend.one", incoming_text: "hey you", thread_id: "t-122",
      folder: "requests", following: true, follows_her: false, ig_read: true, needs_reply: true, last_activity_timestamp_ms: Date.parse("2026-11-20T10:00:00Z"),
      thread_messages: [{ from: "them", kind: "video", url: "https://example.com/v.mp4", at: "2026-11-20T09:00:00Z" },
        { from: "them", kind: "call_missed", at: "2026-11-20T09:30:00Z" }, { from: "them", kind: "text", text: "hey you", at: "2026-11-20T10:00:00Z" }] })).id;
    chat122.comment = (await dm("createitem", { kind: "comment", sender: "fan.two", incoming_text: "so pretty", media_id: "m-122", comment_id: "c-122",
      media_preview_url: "https://example.com/p.jpg", media_permalink: "https://www.instagram.com/p/abc/", following: false, follows_her: true })).id;
    const d = await dmItem(chat122.dm);
    assert(d.folder === "requests" && d.following === true && d.follows_her === false && d.ig_read === true && d.needs_reply === true, `facts: ${JSON.stringify(d).slice(0, 400)}`);
    assert(d.section === "main" && d.build_read_at === null && d.edit_status === "none" && d.pending_edit_line === null && d.leftover_text === null, "the rest start plain");
    assert(d.last_activity_at === "2026-11-20T10:00:00.000Z", `last activity: ${d.last_activity_at}`);
    assert(d.thread_messages.map((m) => m.kind).join() === "video,call_missed,text" && d.thread_messages[0].url === "https://example.com/v.mp4", `kinds: ${JSON.stringify(d.thread_messages)}`);
    const c = await dmItem(chat122.comment);
    assert(c.media_id === "m-122" && c.media_preview_url === "https://example.com/p.jpg" && c.media_permalink === "https://www.instagram.com/p/abc/" && c.follows_her === true, `post: ${JSON.stringify(c).slice(0, 400)}`);
    const old = await dmItem(dmIds.live);
    assert(old.folder === null && old.following === false && old.follows_her === null && old.ig_read === false && old.needs_reply === true && old.section === "main", `an older chat: ${JSON.stringify(old).slice(0, 300)}`);
    await dmFails("createitem", { kind: "dm", incoming_text: "hi", folder: "archive" }, 400, "folder");
    await dmFails("createitem", { kind: "dm", incoming_text: "hi", following: "yes" }, 400, "following");
    await dmFails("createitem", { kind: "dm", incoming_text: "hi", last_activity_timestamp_ms: "not a time" }, 400, "last_activity_timestamp_ms");
  });
  await check("v1.22 a thread reads the way the simulator keeps it: oldest first, a call label is a call, a reaction keeps only its emoji, and a message with no words shows as its type", async () => {
    const id = (await dm("createitem", { kind: "dm", sender: "caller.one", incoming_text: "Liked a message", thread_messages: [
      { from: "them", kind: "text", text: "later", at: "2026-11-21T10:00:00Z" }, { from: "them", kind: "text", text: "earlier", at: "2026-11-21T09:00:00Z" },
      { from: "them", text: "You missed an audio call", at: "2026-11-21T09:10:00Z" }, { from: "me", kind: "generic", text: "Audio call ended", at: "2026-11-21T09:20:00Z" },
      { from: "them", kind: "reaction", text: "Liked a message", at: "2026-11-21T09:30:00Z" }, { from: "me", kind: "reaction", text: "Reacted \u{1F602} to your message", at: "2026-11-21T09:40:00Z" },
      { from: "them", kind: "text", at: "2026-11-21T09:50:00Z" },
      { from: "them", kind: "share_story", media_url: "https://example.com/s.jpg", caption: "sunrise", at: "2026-11-21T09:55:00Z" }] })).id;
    const d = await dmItem(id);
    assert(d.thread_messages.map((m) => `${m.kind}:${m.text}`).join("|") === "text:earlier|call_missed:You missed an audio call|call:Audio call ended|reaction:\u{2764}\u{FE0F}|reaction:\u{1F602}|generic:null|share_story:null|text:later",
      `kinds: ${JSON.stringify(d.thread_messages)}`);
    assert(d.thread_messages[6].media_url === "https://example.com/s.jpg" && d.thread_messages[6].caption === "sunrise", "a story share keeps its picture and caption");
    assert(d.incoming_text === "" && d.last_activity_at === "2026-11-21T10:00:00.000Z", `a reaction is no message, and the newest message sets the time: ${JSON.stringify(d).slice(0, 300)}`);
    await dm("generatedraft", { id });
    const p = (await dm("draftswanted")).items.find((w) => w.id === id);
    assert(p.prompt.includes('Them: [missed a call, "You missed an audio call"]') && p.prompt.includes('the creator: [had a call, "Audio call ended"]') && p.prompt.includes('Them: [shared a story, caption: "sunrise"]'),
      `the prompt names each kind: ${p.prompt}`);
    await dm("savedraft", { id, draft_text: "Hahaha I saw that" });
  });
  await check("v1.22 a chat that needs no reply stays out of Pending, opening it never redrafts it, and a chat with history can come in with no message from them", async () => {
    const id = (await dm("createitem", { kind: "dm", sender: "done.one", incoming_text: "thank you so much", needs_reply: false })).id;
    assert((await dmItem(id)).needs_reply === false && !(await dm("listitems", { filter: "pending" })).items.some((i) => i.id === id), "not pending");
    const all = await dm("listitems");
    assert(all.stats.pending === all.items.filter((i) => i.verdict === "pending" && i.needs_reply).length, `the pending count leaves it out: ${JSON.stringify(all.stats)}`);
    await dm("generatedraft", { id });
    await dm("savedraft", { id, draft_text: "Thank you for being here" });
    await dm("savevoiceprofile", { sections: [{ title: "Punctuation and emoji", body: "Hardly any commas." }] });
    const opened = await dm("openthread", { id });
    assert(opened.item.voice_stale === true && opened.wanted === false, `stale, and nothing asked: ${JSON.stringify(opened).slice(0, 200)}`);
    await dm("savevoiceprofile", { sections: [{ title: "Punctuation and emoji", body: "~1 in 5 replies end with !!" }] });
    const mine = (await dm("createitem", { kind: "dm", sender: "only.me", incoming_text: "", needs_reply: false, thread_messages: [{ from: "me", text: "Alohaaa!!" }] })).id;
    assert((await dmItem(mine)).incoming_text === "", "a chat with history and no message from them");
    await dmFails("createitem", { kind: "dm", incoming_text: "" }, 400, "Their message");
  });
  await check("v1.22 a send takes only the texts she approved: the rest stay as drafts, a later send joins what went out, and a failed later send leaves the first ones sent", async () => {
    const id = (await dm("createitem", { kind: "dm", sender: "two.texts", incoming_text: "what do you offer?", thread_id: "t-two" })).id;
    const before = Date.now();
    await dm("publishitem", { id, revision_text: "Lemme share my yummy menu", remaining_text: "And a sweet treat for you" });
    let d = await dmItem(id);
    assert(d.leftover_text === "And a sweet treat for you" && (await dm("publishwanted")).items.find((w) => w.id === id).text === "Lemme share my yummy menu", `only the approved text goes: ${JSON.stringify(d).slice(0, 300)}`);
    await dm("confirmpublish", { id, ok: true });
    d = await dmItem(id);
    assert(d.published_text === "Lemme share my yummy menu" && Date.parse(d.last_activity_at) >= before, `sent, and the chat moved: ${d.last_activity_at}`);
    await dm("publishitem", { id, revision_text: "And a sweet treat for you", remaining_text: "" });
    d = await dmItem(id);
    assert(d.publish_status === "publishing" && d.leftover_text === null && (await dm("publishwanted")).items.find((w) => w.id === id).text === "And a sweet treat for you", `the rest goes later: ${JSON.stringify(d).slice(0, 300)}`);
    await dm("confirmpublish", { id, ok: true });
    d = await dmItem(id);
    assert(d.published_text === "Lemme share my yummy menu\nAnd a sweet treat for you" && d.revision_text === d.published_text, `it joins what went out: ${JSON.stringify(d).slice(0, 300)}`);
    await dm("publishitem", { id, revision_text: "Hahaha one more" });
    await dm("confirmpublish", { id, ok: false, detail: "thread not found" });
    d = await dmItem(id);
    assert(d.publish_status === "published" && d.publish_error === "thread not found" && d.published_text === "Lemme share my yummy menu\nAnd a sweet treat for you", `a failed later send leaves the first ones sent: ${JSON.stringify(d).slice(0, 300)}`);
    await dm("editpublished", { id, line_index: 0, text: "Lemme share my menu" });
    await dmFails("publishitem", { id, revision_text: "More" }, 409, "Let it land");
    await dm("confirmedit", { id, ok: false, detail: "can't edit" });
  });
  await check("v1.22 a later sync updates the facts, and a newer message from them brings a General chat back to the inbox", async () => {
    // The simulator's rule: a chat she moved to General comes back once their newest message is newer than her move.
    await dm("setchatsection", { id: chat122.dm, section: "general" });
    assert((await dmItem(chat122.dm)).section === "general", "moved to General");
    await dm("updatethread", { id: chat122.dm, thread_messages: [{ from: "them", kind: "text", text: "hey you", at: "2026-11-20T10:00:00Z" }] });
    assert((await dmItem(chat122.dm)).section === "general", "an older message from them doesn't move it back");
    const later = new Date(Date.now() + 60_000).toISOString(), later2 = new Date(Date.now() + 120_000).toISOString();
    await dm("updatethread", { id: chat122.dm, folder: "primary", ig_read: false, follows_her: true, thread_messages: [
      { from: "them", kind: "text", text: "hey you", at: "2026-11-20T10:00:00Z" }, { from: "them", kind: "text", text: "you there?", at: later }] });
    const d = await dmItem(chat122.dm);
    assert(d.folder === "primary" && d.ig_read === false && d.follows_her === true && d.following === true, `facts updated, the rest kept: ${JSON.stringify(d).slice(0, 300)}`);
    assert(d.section === "main" && d.last_activity_at === later, `back in the inbox: ${d.section} ${d.last_activity_at}`);
    await dm("setchatsection", { id: chat122.dm, section: "general" });
    await dm("updatethread", { id: chat122.dm, thread_messages: [{ from: "them", kind: "text", text: "you there?", at: later },
      { from: "me", kind: "text", text: "Yesss!!", at: later2 }] });
    assert((await dmItem(chat122.dm)).section === "general", "her own message doesn't move it back");
    await dm("setchatsection", { id: chat122.dm, section: "main" });
    await dmFails("setchatsection", { id: chat122.dm, section: "requests" }, 400, "section");
  });
  await check("v1.22 opening a chat in the app marks it read here, apart from Instagram's own read mark", async () => {
    const r = await dm("markreadinbuild", { id: chat122.comment });
    const c = await dmItem(chat122.comment);
    assert(r.ok === true && typeof c.build_read_at === "string" && c.ig_read === false, `read here only: ${JSON.stringify(c).slice(0, 200)}`);
  });
  await check("v1.22 Refresh with a direction asks her Muse with it, and an empty direction asks for a fresh one", async () => {
    await dm("generatedraft", { id: chat122.comment, variant: "again", direction: "  warmer, and ask about the dress  " });
    let w = (await dm("draftswanted")).items.find((i) => i.id === chat122.comment);
    assert(w && w.variant === "again" && w.direction === "warmer, and ask about the dress" && w.prompt.includes("warmer, and ask about the dress"), `with a direction: ${JSON.stringify(w).slice(0, 400)}`);
    await dm("savedraft", { id: chat122.comment, draft_text: "Thank you for being here!!" });
    await dm("generatedraft", { id: chat122.comment, variant: "again", direction: "" });
    w = (await dm("draftswanted")).items.find((i) => i.id === chat122.comment);
    assert(w && w.direction === null && !w.prompt.includes("Her direction"), `no direction: ${JSON.stringify(w).slice(0, 300)}`);
    await dmFails("generatedraft", { id: chat122.comment, direction: "x".repeat(301) }, 400, "direction");
    await dm("savedraft", { id: chat122.comment, draft_text: "Thank you for being here!!" });
  });
  await check("v1.22 a sent line can be edited: her Muse is asked, and only its report changes what shows as sent", async () => {
    const id = chat122.comment;
    await dmFails("editpublished", { id, line_index: 0, text: "Thank you so much!!" }, 409, "gone out");
    await dm("publishitem", { id, revision_text: "Thank you for being here!!\nYour dress is a dream!!" });
    await dm("confirmpublish", { id, ok: true });
    await dmFails("editpublished", { id, line_index: 1, text: "Your dress is a dream!!" }, 400, "same text");
    await dmFails("editpublished", { id, line_index: 5, text: "Hi!!" }, 409, "no longer there");
    const r = await dm("editpublished", { id, line_index: 1, text: "That dress is a dream!!" });
    let c = await dmItem(id);
    assert(r.status === "editing" && c.edit_status === "editing" && c.pending_edit_line === 1 && c.published_text.endsWith("Your dress is a dream!!"), `editing: ${JSON.stringify(c).slice(0, 300)}`);
    await dmFails("editpublished", { id, line_index: 0, text: "Thank you!!" }, 409, "already on its way");
    const want = (await dm("editswanted")).items.find((i) => i.id === id);
    assert(want && want.old_text === "Your dress is a dream!!" && want.new_text === "That dress is a dream!!" && want.line_index === 1 && want.comment_id === "c-122", `asked: ${JSON.stringify(want)}`);
    await dm("confirmedit", { id, ok: false, detail: "Instagram doesn't let a comment reply be edited." });
    c = await dmItem(id);
    assert(c.edit_status === "edit_failed" && c.edit_error.includes("doesn't let") && c.published_text.endsWith("Your dress is a dream!!"), "a failed edit changes nothing sent");
    assert(!(await dm("editswanted")).items.some((i) => i.id === id), "and isn't asked again");
    await dm("editpublished", { id, line_index: 1, text: "That dress is a dream!!" });
    await dm("confirmedit", { id, ok: true });
    c = await dmItem(id);
    assert(c.edit_status === "none" && c.published_text === "Thank you for being here!!\nThat dress is a dream!!" && c.edited_line_index === 1 && typeof c.edited_at === "string", `edited: ${JSON.stringify(c).slice(0, 300)}`);
    await dmFails("confirmedit", { id, ok: true }, 409, "no edit");
  });
  await check("v1.22 her edits are kept: the lines she's working on are saved with the chat until a new draft or a send replaces them", async () => {
    const id = (await dm("createitem", { kind: "dm", sender: "keep.edits", incoming_text: "can I book a call?" })).id;
    await dm("generatedraft", { id });
    await dm("savedraft", { id, draft_text: "Yesss lemme send you my link\nSomething tells me this is your week" });
    assert((await dmItem(id)).work_lines === null, "nothing kept yet");
    const kept = [{ text: "Yesss lemme send you the link", approved: true }, { text: "Something tells me this is your week", approved: false }];
    assert((await dm("savework", { id, lines: kept })).ok === true, "saved");
    let d = await dmItem(id);
    assert(JSON.stringify(d.work_lines) === JSON.stringify(kept) && d.verdict === "pending" && d.draft_text.startsWith("Yesss lemme send you my link"), `kept, and the draft and verdict stay: ${JSON.stringify(d).slice(0, 300)}`);
    await dm("savework", { id, lines: [{ text: "  Trimmed  ", approved: true }] });
    assert((await dmItem(id)).work_lines[0].text === "Trimmed", "trimmed");
    await dmFails("savework", { id, lines: [{ text: "  ", approved: true }] }, 400, "text");
    await dmFails("savework", { id, lines: [{ text: "Hi", approved: "yes" }] }, 400, "approved");
    await dmFails("savework", { id, lines: "nope" }, 400, "lines");
    await dm("savework", { id, lines: [] });
    assert(JSON.stringify((await dmItem(id)).work_lines) === "[]", "she deleted every line: kept as none, not as untouched");
    await dm("savework", { id, lines: null });
    assert((await dmItem(id)).work_lines === null, "null clears it");
    await dm("savework", { id, lines: kept });
    await dm("generatedraft", { id, variant: "again" });
    await dm("savedraft", { id, draft_text: "Alohaaa yes!!" });
    assert((await dmItem(id)).work_lines === null, "a new draft replaces what she was working on");
    await dm("savework", { id, lines: kept });
    await dm("publishitem", { id, revision_text: "Yesss lemme send you the link", remaining_text: "Something tells me this is your week" });
    d = await dmItem(id);
    assert(d.work_lines === null && d.leftover_text === "Something tells me this is your week", `a send splits it into what went and what's left: ${JSON.stringify(d).slice(0, 300)}`);
    await dm("confirmpublish", { id, ok: true });
  });
  await check("v1.22 a chat Instagram keeps in General starts in her General, and only a change on Instagram moves it again", async () => {
    const id = (await dm("createitem", { kind: "dm", sender: "gen.folder", incoming_text: "hi there", folder: "general" })).id;
    let d = await dmItem(id);
    assert(d.section === "general" && d.folder === "general", `starts in General: ${d.section}`);
    const later = new Date(Date.now() + 60_000).toISOString();
    await dm("updatethread", { id, folder: "general", thread_messages: [{ from: "them", kind: "text", text: "hi there", at: later }] });
    assert((await dmItem(id)).section === "general", "a newer message doesn't move a chat Instagram keeps in General");
    await dm("setchatsection", { id, section: "main" });
    await dm("updatethread", { id, folder: "general" });
    assert((await dmItem(id)).section === "main", "her own move holds while Instagram's folder stays the same");
    await dm("updatethread", { id, folder: "primary" });
    await dm("setchatsection", { id, section: "general" });
    await dm("updatethread", { id, folder: "general" });
    d = await dmItem(id);
    assert(d.section === "general", "Instagram moving it to General moves it here too");
    await dm("updatethread", { id, folder: "primary" });
    assert((await dmItem(id)).section === "main", "and moving it out brings it back to the inbox");
    const req = (await dm("createitem", { kind: "dm", sender: "req.folder", incoming_text: "hello", folder: "requests" })).id;
    assert((await dmItem(req)).section === "main", "a request isn't General");
  });
  // ---------- 1.23.0: Refresh pulls from Instagram (Arjang in room #1048: "a LIVE SYNC ... It should be RELIABLE") ----------
  await check("v1.25 Why it matches is the compose check's 4th check, a new why rechecks at once, and only covers that pass lead the queue", async () => {
    const a = await newItem("why-a.png"), b = await newItem("why-b.png");
    const reason = "Her open hands in the window light carry the quote's letting go, and the song's slow build lands it";
    await postJson(`/api/items/${b.id}/why`, { text: reason });
    await postJson(`/api/items/${a.id}/verify`); // the deck checks a cover ahead of time
    await postJson(`/api/items/${b.id}/verify`);
    const list = (await (await fetch(`${base}/api/items`)).json()).items;
    const A = list.find((i) => i.id === a.id), B = list.find((i) => i.id === b.id);
    assert(A.beacons && B.beacons && A.beaconsVersion === 2, `a check has the 4th check: ${JSON.stringify(A.beacons)}`);
    assert(A.beacons.WHY_WRITTEN === false && B.beacons.WHY_WRITTEN === true, `the why is checked: ${JSON.stringify([A.beacons, B.beacons])}`);
    assert(B.beacons.STEPS_VERIFIED === true, `the uploaded cover's quote and song are in stock: ${JSON.stringify(B.beacons)}`);
    const order = list.map((i) => i.id);
    assert(order.indexOf(b.id) < order.indexOf(a.id), "a cover that passes comes before one that doesn't");
    const bad = await fetch(`${base}/api/items/enqueue`, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: [{ imageUrl: "https://example.com/composed.jpg", driveId: "smoke-why-composed", quote: "a quote", song: "Artist - Song" }] }) });
    assert(bad.status === 400 && /why/i.test((await bad.json()).error), "a composed match can't enter the queue without its why");
  });
  await check("v1.23 an import finds a chat by its thread id and a comment by its comment id, so a pull never makes a copy", async () => {
    const t1 = new Date(Date.now() - 3_600_000).toISOString();
    const made = await dm("importitem", { kind: "dm", sender: "live.one", incoming_text: "are you around?", thread_id: "live-t1", folder: "primary",
      thread_messages: [{ from: "them", kind: "text", text: "are you around?", at: t1 }] });
    assert(made.created === true && Number.isInteger(made.id), `created: ${JSON.stringify(made)}`);
    const again = await dm("importitem", { kind: "dm", sender: "live.one", incoming_text: "are you around?", thread_id: "live-t1", folder: "primary",
      thread_messages: [{ from: "them", kind: "text", text: "are you around?", at: t1 }] });
    assert(again.created === false && again.id === made.id, `the same chat: ${JSON.stringify(again)}`);
    assert((await dm("listitems")).items.filter((i) => i.sender === "live.one").length === 1, "one row, however often it's pulled");
    const t2 = new Date(Date.now() - 1_800_000).toISOString();
    await dm("importitem", { kind: "dm", sender: "live.one", incoming_text: "are you around?\nfor a call", thread_id: "live-t1",
      thread_messages: [{ from: "them", kind: "text", text: "are you around?", at: t1 }, { from: "them", kind: "text", text: "for a call", at: t2 }] });
    const fresh = await dmItem(made.id);
    assert(fresh.incoming_text === "are you around?\nfor a call" && fresh.last_activity_at === t2, `a chat she hasn't touched takes their latest words: ${JSON.stringify(fresh).slice(0, 300)}`);
    const c = await dm("importitem", { kind: "comment", sender: "live.fan", incoming_text: "obsessed", comment_id: "live-c1", media_id: "live-m1",
      media_preview_url: "https://example.com/live.jpg", following: true });
    const c2 = await dm("importitem", { kind: "comment", sender: "live.fan", incoming_text: "obsessed", comment_id: "live-c1", media_id: "live-m1",
      media_preview_url: "https://example.com/live2.jpg", following: true });
    assert(c.created === true && c2.created === false && c2.id === c.id && (await dmItem(c.id)).media_preview_url === "https://example.com/live2.jpg",
      "a comment is the same comment, and its fresh preview lands");
    await dmFails("importitem", { kind: "dm", sender: "x", incoming_text: "hi" }, 400, "thread_id");
    await dmFails("importitem", { kind: "comment", sender: "x", incoming_text: "hi" }, 400, "comment_id");
    await dmFails("importitem", { kind: "dm", sender: "x", incoming_text: "hi", thread_id: "h-1", source: "holdout", actual_reply: "x" }, 400, "source");
  });
  await check("v1.23 a pull never touches her drafts, kept edits, reviews or sends, and their new message after her reply is what the next draft answers", async () => {
    const id = (await dm("listitems")).items.find((i) => i.sender === "live.one").id;
    await dm("generatedraft", { id });
    await dm("savedraft", { id, draft_text: "Yesss for a bit" });
    await dm("savework", { id, lines: [{ text: "Yesss for a little bit", approved: true }] });
    await dm("publishitem", { id, revision_text: "Yesss for a little bit" });
    await dm("confirmpublish", { id, ok: true });
    const before = await dmItem(id);
    const t1 = before.thread_messages[0].at, mine = new Date(Date.now() - 60_000).toISOString(), theirs = new Date(Date.now() + 60_000).toISOString();
    const pulled = await dm("importitem", { kind: "dm", sender: "live.one", incoming_text: "are you around?", thread_id: "live-t1", ig_read: true,
      thread_messages: [{ from: "them", kind: "text", text: "are you around?", at: t1 }, { from: "me", kind: "text", text: "Yesss for a little bit", at: mine },
        { from: "them", kind: "text", text: "can I call you later?", at: theirs }] });
    const after = await dmItem(id);
    for (const k of ["draft_text", "revision_text", "verdict", "publish_status", "published_text", "published_at", "incoming_text", "label"]) {
      assert(JSON.stringify(after[k]) === JSON.stringify(before[k]), `${k} changed: ${JSON.stringify(before[k])} -> ${JSON.stringify(after[k])}`);
    }
    assert(pulled.created === false && after.ig_read === true && after.thread_messages.length === 3, `the facts and the thread move: ${JSON.stringify(after).slice(0, 300)}`);
    await dm("generatedraft", { id, variant: "again" });
    const w = (await dm("draftswanted")).items.find((i) => i.id === id);
    assert(w.prompt.includes("Their message: can I call you later?"), `the next draft answers their new message: ${w.prompt}`);
    await dm("savedraft", { id, draft_text: "Ooooh yes after six" });
  });
  await check("v1.23 a chat brought in for its history comes back to Needs Reply when they write again", async () => {
    const t0 = Date.now() - 3600_000;
    const at = (m) => new Date(t0 + m * 60_000).toISOString();
    const two = [{ kind: "text", from: "them", text: "hi", at: at(0) }, { kind: "text", from: "me", text: "Hello!!", at: at(1) }];
    const three = [...two, { kind: "text", from: "them", text: "you there?", at: at(2) }];
    const { id } = await dm("importitem", { kind: "dm", thread_id: "t-hist-1230", sender: "hist.person", incoming_text: "", needs_reply: false, thread_messages: two });
    const get = async () => (await dm("listitems")).items.find((i) => i.id === id);
    assert((await get()).needs_reply === false, "history only at first");
    await dm("importitem", { kind: "dm", thread_id: "t-hist-1230", incoming_text: "you there?", thread_messages: three });
    assert((await get()).needs_reply === true, "their new message makes it need a reply");
    await dm("importitem", { kind: "dm", thread_id: "t-hist-1230", needs_reply: false, thread_messages: three });
    assert((await get()).needs_reply === false, "a fact her Muse sends still wins");
  });
  await check("v1.23 a DM brought in before thread ids were kept is matched by its handle once, never copied", async () => {
    const { id } = await dm("createitem", { kind: "dm", sender: "@old.friend", incoming_text: "long time" });
    const r = await dm("importitem", { kind: "dm", thread_id: "t-old-1230", sender: "old.friend", incoming_text: "long time" });
    assert(r.id === id && r.created === false, `the chat she has is the one the pull finds: ${JSON.stringify(r)}`);
    const again = await dm("importitem", { kind: "dm", thread_id: "t-old-1230", sender: "old.friend", incoming_text: "long time" });
    assert(again.id === id, "and its thread id finds it from then on");
    assert((await dm("listitems")).items.filter((i) => i.sender.replace(/^@/, "") === "old.friend").length === 1, "one chat, no copy");
  });
  await check("v1.23 Refresh asks for one pull at a time, her Muse reads what's asked and since when, and its report says what changed", async () => {
    let s = await dm("getsync");
    assert(s.state === "off" && s.last_synced_at === null && s.asked_at === null, `no pull is set up until her Muse reads syncwanted: ${JSON.stringify(s)}`);
    assert((await dm("requestsync")).state === "off" && (await dm("getsync")).asked_at === null, "Refresh asks nothing of a copy with no pull");
    assert((await dm("syncwanted")).wanted === false, "nothing asked");
    s = await dm("getsync");
    assert(s.state === "idle" && s.last_synced_at === null && s.asked_at === null, `her Muse is there now: ${JSON.stringify(s)}`);
    await dmFails("confirmsync", { ok: true }, 409, "no pull");
    const asked = await dm("requestsync");
    assert(asked.state === "syncing" && typeof asked.asked_at === "string", `asked: ${JSON.stringify(asked)}`);
    const twice = await dm("requestsync");
    assert(twice.asked_at === asked.asked_at, "a second tap while it runs asks nothing new");
    const want = await dm("syncwanted");
    assert(want.wanted === true && want.asked_at === asked.asked_at && want.since === null, `her Muse reads it: ${JSON.stringify(want)}`);
    await dmFails("confirmsync", { ok: true, imported: -1 }, 400, "imported");
    await dm("confirmsync", { ok: true, imported: 3, updated: 5, skipped: 1, detail: "1 thread couldn't be read" });
    s = await dm("getsync");
    assert(s.state === "idle" && typeof s.last_synced_at === "string" && s.asked_at === null && s.last_error === null, `done: ${JSON.stringify(s)}`);
    assert(JSON.stringify(s.last_result) === JSON.stringify({ imported: 3, updated: 5, skipped: 1 }) && s.note === "1 thread couldn't be read", `what changed: ${JSON.stringify(s)}`);
    await dm("requestsync");
    assert((await dm("syncwanted")).since === asked.asked_at, "the next pull asks only for what changed since the last good one started");
    await dm("confirmsync", { ok: false, detail: "Instagram said wait a minute", imported: 120, updated: 4 });
    s = await dm("getsync");
    assert(s.state === "failed" && s.last_error === "Instagram said wait a minute" && s.last_synced_at !== null, `a failed pull says why: ${JSON.stringify(s)}`);
    assert(JSON.stringify(s.failed_result) === JSON.stringify({ imported: 120, updated: 4, skipped: 0 }), `a pull that stopped partway says what it brought in: ${JSON.stringify(s)}`);
    assert(JSON.stringify(s.last_result) === JSON.stringify({ imported: 3, updated: 5, skipped: 1 }), "the last good pull's counts stay as they were");
    await dm("requestsync");
    assert((await dm("syncwanted")).since === asked.asked_at, "a failed pull leaves the cursor where the last good one put it");
    await dm("confirmsync", { ok: true, imported: 0, updated: 0 });
  });
  await check("v1.23 a pull that hasn't reported back in time shows as stuck, and Refresh starts a new one", async () => {
    const first = await dm("requestsync");
    await new Promise((r) => setTimeout(r, 2700));
    const s = await dm("getsync");
    assert(s.state === "stuck" && s.asked_at === first.asked_at, `stuck: ${JSON.stringify(s)}`);
    const next = await dm("requestsync");
    assert(next.state === "syncing" && next.asked_at !== first.asked_at, `a new pull: ${JSON.stringify(next)}`);
    await dmFails("confirmsync", { ok: true, asked_at: first.asked_at }, 409, "newer");
    await dm("confirmsync", { ok: true, asked_at: next.asked_at, imported: 0, updated: 2 });
    assert((await dm("getsync")).state === "idle", "the new one reports");
  });
  await check("v1.14 every class the Chats screen uses has a rule in its stylesheet (after changing classes: node scripts/dm-css.mjs)", async () => {
    const dir = new URL("../client/src/dm/", import.meta.url).pathname;
    const css = readFileSync(join(dir, "dm-tw.css"), "utf8") + readFileSync(join(dir, "dm.css"), "utf8");
    const have = new Set([...css.matchAll(/\.((?:\\.|[\w-])+)/g)].map((m) => m[1].replace(/\\(.)/g, "$1")));
    // The words inside className="..." and the strings inside className={...}, template literals included.
    const used = new Set();
    const add = (text) => { for (const t of text.split(/\s+/)) if (t) used.add(t); };
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".jsx"))) {
      const src = readFileSync(join(dir, f), "utf8");
      for (let i = src.indexOf("className="); i !== -1; i = src.indexOf("className=", i)) {
        i += 10;
        if (src[i] === '"') { const end = src.indexOf('"', i + 1); add(src.slice(i + 1, end)); i = end + 1; continue; }
        if (src[i] !== "{") continue;
        let depth = 0, j = i;
        for (; j < src.length; j++) {
          const c = src[j];
          if (c === '"' || c === "'") { const end = src.indexOf(c, j + 1); add(src.slice(j + 1, end)); j = end; continue; }
          if (c === "`") {
            let k = j + 1, chunk = "";
            while (k < src.length && src[k] !== "`") {
              if (src[k] === "$" && src[k + 1] === "{") {
                add(chunk); chunk = "";
                let d = 1; k += 2;
                while (d > 0) {
                  const ch = src[k];
                  if (ch === "{") d++;
                  else if (ch === "}") d--;
                  else if (ch === '"' || ch === "'") { const end = src.indexOf(ch, k + 1); add(src.slice(k + 1, end)); k = end; }
                  k++;
                }
                continue;
              }
              chunk += src[k]; k++;
            }
            add(chunk); j = k; continue;
          }
          if (c === "{") depth++;
          else if (c === "}" && --depth === 0) break;
        }
        i = j + 1;
      }
    }
    const missing = [...used].filter((t) => !have.has(t));
    assert(used.size > 200, `found only ${used.size} classes`);
    assert(!missing.length, `classes with no rule: ${missing.join(" ")}`);
  });
  // The Beeline screen (1.16): its text rules, its key handling and its styles. The screen itself is checked in a
  // browser against a stand-in Beeline; these hold the rules that don't need one.
  await check("v1.16 Beeline: ==words== and his name are yellow, an open ask's words carry its number, code stays plain", async () => {
    const h = fmt("Ask ==#3 Push now?== for Arjang, ==npm test 182== and `==#4 not a mark==`", { agent: true, owner: "Arjang" });
    assert(h.includes('<mark class="blAsk" data-ask="3"><span class="blAskN">3</span>Push now?</mark>'), h);
    assert(h.includes('<mark class="blHl">Arjang</mark>') && h.includes('<mark class="blHl">npm test 182</mark>'), h);
    assert(h.includes("<code>==#4 not a mark==</code>"), h);
    const mine = fmt("Arjang here ==hi==", { agent: false, owner: "Arjang" });
    assert(!mine.includes('<mark class="blHl">Arjang</mark>') && mine.includes('<mark class="blHl">hi</mark>'), mine);
    const poss = fmt("It's Arjang's call", { agent: true, owner: "Arjang" });
    assert(poss.includes('<mark class="blHl">Arjang&#39;s</mark>'), poss);
    assert(!fmt("Arjangs and Arjang2", { agent: true, owner: "Arjang" }).includes("<mark"), "a longer word isn't his name");
  });
  await check("v1.16 Beeline: links stop before ==, open safely, a highlight can hold one, and no raw HTML gets through", async () => {
    const h = fmt("==see https://example.com/x== and https://example.com/a==b", {});
    assert(h.includes('<mark class="blHl">see <a href="https://example.com/x" target="_blank" rel="noopener noreferrer">https://example.com/x</a></mark>'), h);
    assert(h.includes('href="https://example.com/a"'), h);
    const x = fmt('<img src=x onerror="alert(1)"> **bold** javascript:alert(1)', {});
    assert(!x.includes("<img") && x.includes("&lt;img") && x.includes("<strong>bold</strong>") && !x.includes('href="javascript'), x);
  });
  await check("v1.16 Beeline: an open ask gets a color rule, a closed ask or a bad color gets none", async () => {
    const css = askCss([{ n: 2, color: "#FB923C" }, { n: 4, color: "red;}body{display:none" }, { n: 0, color: "#000000" }]);
    assert(css.includes('mark.blAsk[data-ask="2"]{--ask:#FB923C;') && !css.includes('data-ask="4"') && !css.includes('data-ask="0"'), css);
    assert(askCss([]) === "" && askCss(null) === "", "no asks, no rules");
  });
  await check("v1.16 Beeline: a poke says how it reaches the agent", async () => {
    const fresh = { ago: 5, problem: null };
    assert(pokeReach({ wake: "live", live: true }, "Quill", false, fresh) === "Poked Quill. It's in the room, so it sees it right away.");
    assert(pokeReach({ wake: "queued" }, "Claude", false, fresh) === "Poked Claude. Starting its chat from your Mac.");
    assert(pokeReach({ wake: "queued" }, "Claude", true, fresh) === "Poked Claude again. Starting its chat from your Mac.");
    assert(pokeReach({ wake: "queued" }, "Claude", false, { ago: 5, problem: "signin" }).includes("needs Claude signed in again"));
    assert(pokeReach({ wake: "queued" }, "Claude", false, { ago: 900, problem: null }).includes("when your Mac wakes up"));
    assert(pokeReach({ wake: "queued" }, "Claude", false, null).includes("once the relay on your Mac is set up"));
    assert(pokeReach({ wake: null, checkin_every: 900 }, "Bee", false, fresh) === "Poked Bee. It sees it at its next check-in, about every 15 min.");
    assert(pokeReach({ wake: null }, "Bee", false, fresh).includes("sees it when it comes back"));
  });
  await check("v1.16 Beeline: Beeline's own refusals show once, and its codes in plain words", async () => {
    assert(why("Not sent: it's over the 8000-character limit.") === "it's over the 8000-character limit.");
    assert(why("bad_key") === "this device was disconnected" && why("no_ask") === "it's already closed" && why("") === "something went wrong");
  });
  await check("v1.16 Beeline: device keys, and file links that carry no key", async () => {
    const key = "bld_" + "ab".repeat(32);
    assert(looksLikeKey(" " + key.slice(0, 20) + "\n" + key.slice(20) + " ") && cleanKey(" " + key + "\n") === key, "a pasted key with spaces and a line break");
    assert(!looksLikeKey("bl_" + "a".repeat(64)) && !looksLikeKey(key + "0") && !looksLikeKey(key.toUpperCase()), "not keys");
    const u = fileUrl("demo", "1795204800.0123456789abcdef0123456789abcdef", 72, true);
    assert(u.endsWith("/app/file/72?r=demo&t=1795204800.0123456789abcdef0123456789abcdef&thumb=1"), u);
    assert(fileUrl("demo", "", 72) === "" && fileUrl("", "t", 72) === "", "no link without a room and a token");
  });
  await check("v1.16 Beeline: a device key belongs to the account signed in on this browser, so another account there never gets it", async () => {
    const kept = new Map();
    const was = globalThis.localStorage;
    globalThis.localStorage = { getItem: (k) => (kept.has(k) ? kept.get(k) : null), setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) };
    try {
      const key = "bld_" + "cd".repeat(32);
      saveDevice({ key, name: "Mac" }, "arjang");
      assert(savedDevice("arjang")?.key === key, "her own account finds it");
      assert(savedDevice("someone.else") === null && savedDevice(null) === null, "another account, or no account, finds nothing");
      forgetDevice("someone.else");
      assert(savedDevice("arjang")?.key === key, "another account's disconnect leaves hers alone");
      forgetDevice("arjang");
      assert(savedDevice("arjang") === null, "her disconnect forgets it");
    } finally { globalThis.localStorage = was; }
  });
  await check("v1.16 Beeline: the key stays in this browser and goes only in a header, and the switch opens the screen", async () => {
    const dir = new URL("../client/src/", import.meta.url).pathname;
    const screen = readFileSync(join(dir, "beeline/BeelineScreen.jsx"), "utf8");
    const api = readFileSync(join(dir, "beeline/beelineApi.js"), "utf8");
    const main = readFileSync(join(dir, "main.jsx"), "utf8");
    assert(!/localStorage|x-beeline-key/.test(screen), "only beelineApi.js touches the key");
    assert((api.match(/x-beeline-key/g) || []).length === 1 && api.includes('headers: { ...(options.headers || {}), "x-beeline-key": key }'), "the key goes in one header");
    assert(!/[?&]key=|\/app\/[^"]*\$\{key\}/.test(api), "the key is never in an address");
    const serverFiles = execFileSync("git", ["ls-files", "server"], { cwd: join(dir, "../..") }).toString();
    assert(!/beeline/i.test(serverFiles), "the server takes no part");
    assert(main.includes('lazy(() => import("./beeline/BeelineScreen.jsx"))') && main.includes('tab("beeline", "Beeline")') && main.includes('active={screen === "beeline"}'), "the switch opens it");
  });
  await check("v1.16 Beeline: every class the screen uses has a rule in beeline.css", async () => {
    const dir = new URL("../client/src/beeline/", import.meta.url).pathname;
    const code = readFileSync(join(dir, "BeelineScreen.jsx"), "utf8") + readFileSync(join(dir, "beelineText.js"), "utf8");
    const css = readFileSync(join(dir, "beeline.css"), "utf8");
    const used = new Set();
    for (const m of code.matchAll(/className=(\{[^}]*\}|"[^"]*")|class=\\?"([^"\\]*)|classList\.(?:add|remove)\("([^"]+)"\)/g)) {
      for (const t of String(m[1] || m[2] || m[3]).matchAll(/\bbl[A-Z][A-Za-z0-9]*\b/g)) used.add(t[0]);
    }
    const have = new Set([...css.matchAll(/\.(bl[A-Z][A-Za-z0-9]*)/g)].map((m) => m[1]));
    const missing = [...used].filter((c) => !have.has(c));
    assert(used.size > 60, `found only ${used.size} classes`);
    assert(!missing.length, `classes with no rule: ${missing.join(" ")}`);
  });
  // Open calls as cards (1.19): Arjang approves, rejects or edits each one, and his answer goes to Beeline's decide route.
  await check("v1.19 Beeline: his answer to a call goes to Beeline's decide route with his words, and its refusals read plain", async () => {
    const was = globalThis.fetch;
    const seen = [];
    globalThis.fetch = async (url, opts) => {
      seen.push({ url: String(url), opts });
      return new Response(JSON.stringify({ ok: true, n: 7, outcome: "edited", agent: "Quill" }), { status: 200, headers: { "content-type": "application/json" } });
    };
    try {
      const key = "bld_" + "ef".repeat(32);
      const r = await decide(key, 7, "edited", "Use 4:5 for feed posts");
      assert(r.outcome === "edited" && seen.length === 1, JSON.stringify(r));
      const body = JSON.parse(seen[0].opts.body);
      assert(seen[0].url.endsWith("/app/ask/decide") && seen[0].opts.method === "POST" && seen[0].opts.headers["x-beeline-key"] === key, seen[0].url);
      assert(body.n === 7 && body.outcome === "edited" && body.text === "Use 4:5 for feed posts", seen[0].opts.body);
      await decide(key, 8, "approved");
      assert(JSON.parse(seen[1].opts.body).text === null && JSON.parse(seen[1].opts.body).outcome === "approved", seen[1].opts.body);
    } finally { globalThis.fetch = was; }
    assert(why("closed") === "it was already answered or closed" && why("no_text") === "write your answer first", "decide's codes in plain words");
  });
  await check("v1.19 Beeline: each open call is a card with Approve, Reject and Edit, and folding the cards holds on this browser", async () => {
    const screen = readFileSync(new URL("../client/src/beeline/BeelineScreen.jsx", import.meta.url).pathname, "utf8");
    assert(screen.includes('onTap("ok", n)') && screen.includes('onTap("no", n)') && screen.includes("onEdit(n)") && screen.includes('onTap("x", n)'), "Approve, Reject, Edit and close on every card");
    assert(screen.includes("api.decide(key, n, outcome, words)") && !screen.includes("Open asks"), "answers go through decide, and the old ask chips are gone");
    const kept = new Map();
    const was = globalThis.localStorage;
    globalThis.localStorage = { getItem: (k) => (kept.has(k) ? kept.get(k) : null), setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) };
    try {
      assert(callsFolded() === false, "the cards show by default");
      setCallsFolded(true);
      assert(callsFolded() === true, "folded stays folded");
      setCallsFolded(false);
      assert(callsFolded() === false, "and opens again");
    } finally { globalThis.localStorage = was; }
  });
  // 1.20.0 (Big Edit items 1, 2 and 4, Arjang Nov 23): her colors first with one default, one font and one color for
  // every cover in the queue, and her own fonts from her data folder.
  const sendJson = (path, body) => fetch(`${base}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const palette = async () => (await fetch(`${base}/api/palette`)).json();
  const BRAND = [{ name: "Sea Glass", hex: "#9fe2bf" }, { name: "Peach", hex: "#FFCBA4", default: true }, { name: "Sand", hex: "#F4E1C1" }, { name: "White", hex: "#FFFFFF" }];
  await check("v1.20 brand colors: her colors in her order with one default, answered with the palette; a bad list is refused", async () => {
    const none = await palette();
    assert(Array.isArray(none.brandColors) && none.brandColors.length === 0, `none by default: ${JSON.stringify(none.brandColors)}`);
    assert(none.lock && none.lock.textFont === null && none.lock.textColor === null, `nothing locked by default: ${JSON.stringify(none.lock)}`);
    const set = await postJson("/api/palette/brand", { colors: BRAND });
    assert(set.brandColors.map((c) => c.hex).join(",") === "#9FE2BF,#FFCBA4,#F4E1C1,#FFFFFF", `her order, hex upper case: ${JSON.stringify(set.brandColors)}`);
    assert(set.brandColors.map((c) => c.name).join(",") === "Sea Glass,Peach,Sand,White", "her names");
    assert(set.brandColors.filter((c) => c.default).length === 1 && set.brandColors[1].default === true, "one default");
    assert((await palette()).brandColors.length === 4, "kept");
    for (const bad of [{ colors: "pink" }, { colors: [{ name: "Pink", hex: "pink" }] }, { colors: [{ name: "", hex: "#000000" }] },
      { colors: [{ name: "A", hex: "#000000", default: true }, { name: "B", hex: "#111111", default: true }] },
      { colors: Array.from({ length: 13 }, (_, i) => ({ name: `C${i}`, hex: "#000000" })) }]) {
      const r = await sendJson("/api/palette/brand", bad);
      assert(r.status === 400, `refused: ${JSON.stringify(bad).slice(0, 80)} answered ${r.status}`);
    }
    assert((await palette()).brandColors.length === 4, "a refused list changes nothing");
  });
  await check("v1.33 search answers covers in every list by a word or a number", async () => {
    const a = await newItem("search-a.png");
    await postJson(`/api/items/${a.id}/description`, { text: "Purple wisteria over a garden path" });
    let r = await (await fetch(`${base}/api/items/search?q=wisteria`)).json();
    assert(r.items.some((i) => i.id === a.id), `a word in the description: ${JSON.stringify(r).slice(0, 200)}`);
    r = await (await fetch(`${base}/api/items/search?q=${String(a.id).padStart(3, "0")}`)).json();
    assert(r.items[0]?.id === a.id, "its number, with zeros in front");
    r = await (await fetch(`${base}/api/items/search?q=`)).json();
    assert(Array.isArray(r.items) && r.items.length === 0, "an empty search finds nothing");
  });
  await check("v1.26 no queue lock: each cover keeps its own color and font, the lock is gone from her settings, and the old endpoint is gone", async () => {
    const r = await sendJson("/api/text-lock", { textColor: "#FB0909" });
    assert(r.status === 404, `the queue lock is retired: ${r.status}`);
    const p = await palette();
    assert(!p.lock || (p.lock.textColor === null && p.lock.textFont === null), `no lock in the palette: ${JSON.stringify(p.lock)}`);
    const a = await newItem("own-a.png"), b = await newItem("own-b.png");
    await postJson(`/api/items/${a.id}/style`, { textColor: "#FB0909" });
    const list = (await (await fetch(`${base}/api/items`)).json()).items;
    const A = list.find((i) => i.id === a.id), B = list.find((i) => i.id === b.id);
    assert(A.textColor === "#FB0909" && A.textColorSet === true && B.textColor !== "#FB0909" && !B.textColorSet, "one cover's color stays on that cover");
    assert(A.fontWeight === 500 && A.textFont === "tiktok", `new text starts in TikTok Sans Medium: ${A.textFont} ${A.fontWeight}`);
  });
  await check("v1.32 Skip moves a queued cover on, past waiting covers too, and changes nothing else (room #1248, Quill #1249; part 45: at least 25 covers on)", async () => {
    const a = await newItem("skip-a.png"), b = await newItem("skip-b.png");
    const before = (await (await fetch(`${base}/api/items`)).json()).items;
    const was = before.find((i) => i.id === a.id);
    const r = await postJson(`/api/items/${a.id}/skip`, {});
    assert(r.item.status === "queue" && typeof r.item.skippedAt === "number", `still queued, marked: ${JSON.stringify(r.item).slice(0, 200)}`);
    let list = (await (await fetch(`${base}/api/items`)).json()).items;
    const far = (l, id) => l.findIndex((i) => i.id === id) >= Math.min(25, l.length - 1);
    assert(list.length === before.length && far(list, a.id), `at least 25 on, of ${list.length}: ${list.findIndex((i) => i.id === a.id)}`);
    const now = list.find((i) => i.id === a.id);
    for (const k of ["quote", "song", "caption", "textColor", "fontWeight", "description", "why", "slides", "imageUrl"]) {
      assert(JSON.stringify(now[k]) === JSON.stringify(was[k]), `${k} unchanged`);
    }
    await postJson(`/api/items/${b.id}/skip`, {});
    list = (await (await fetch(`${base}/api/items`)).json()).items;
    assert(list.findIndex((i) => i.id === a.id) >= Math.min(24, list.length - 1) && far(list, b.id), "a second skip is held 25 on too, and the first has one swipe fewer to wait");
    await postJson(`/api/items/${a.id}/skip`, {});
    list = (await (await fetch(`${base}/api/items`)).json()).items;
    assert(far(list, a.id), "skipping again holds it again");
    const decided = await postJson(`/api/items/${b.id}/decide`, { decision: "approved" });
    assert(decided.item.skippedAt === undefined, "a decision clears the mark");
    const refused = await fetch(`${base}/api/items/${b.id}/skip`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    assert(refused.status === 409, `only a queued cover: ${refused.status}`);
    await postJson(`/api/items/${b.id}/decide`, { decision: "queue" });
  });
  await check("v1.40 part18 the deck is random or recent: a seeded shuffle that holds, Rewind leads, skips are held back (room #1582, #1583)", async () => {
    const ids = (l) => l.map((i) => i.id).join();
    const queue = async () => (await (await fetch(`${base}/api/items`)).json());
    for (let n = 0; n < 6; n++) await newItem(`deck-${n}.png`);
    assert((await (await fetch(`${base}/api/settings/deck-order`)).json()).order === "recent", "the harness reads recent");
    const recent = await queue();
    assert(recent.order === "recent", `the list says its order: ${recent.order}`);
    const r = await postJson("/api/settings/deck-order", { order: "random" });
    assert(r.order === "random", "random is on");
    const a = await queue(), b = await queue();
    assert(a.order === "random" && ids(a.items) === ids(b.items), "the shuffle holds from one read to the next");
    assert([...a.items].map((i) => i.id).sort().join() === [...recent.items].map((i) => i.id).sort().join(), "the same covers, only in another order");
    assert(ids(a.items) !== ids(recent.items), `shuffled: ${a.items.length} covers`);
    // A skip still goes last.
    const victim = a.items.find((i) => !i.skippedAt);
    await postJson(`/api/items/${victim.id}/skip`, {});
    let list = (await queue()).items;
    assert(list.findIndex((i) => i.id === victim.id) >= Math.min(25, list.length - 1), "a skipped cover is held at least 25 on in a random deck too");
    await postJson(`/api/items/${victim.id}/decide`, { decision: "queue" }); // clears the skip
    // Rewind leads its group.
    const out = list.find((i) => !i.skippedAt && i.id !== victim.id);
    await postJson(`/api/items/${out.id}/decide`, { decision: "rejected" });
    const back = await postJson("/api/items/rewind", {});
    list = (await queue()).items.filter((i) => !i.skippedAt);
    const group = list.filter((i) => composePasses(i.beacons) === composePasses(back.item.beacons));
    assert(group[0].id === back.item.id, `Rewind's cover leads: ${group[0].id} vs ${back.item.id}`);
    // A new shuffle each time she picks random.
    const before = ids((await queue()).items);
    await postJson("/api/settings/deck-order", { order: "random" });
    assert(ids((await queue()).items) !== before, "picking random again makes a new shuffle");
    // Recent is the queue's own order again.
    await postJson("/api/settings/deck-order", { order: "recent" });
    const again = await queue();
    assert(again.order === "recent", "recent is back");
    const bad = await fetch(`${base}/api/settings/deck-order`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ order: "sideways" }) });
    assert(bad.status === 400, `a made-up order is refused: ${bad.status}`);
    // The pure rules a ported space uses.
    const covers = [1, 2, 3, 4, 5].map((id) => ({ id }));
    const seeded = inRandomOrder(covers, 7);
    assert(ids(seeded) === ids(inRandomOrder(covers, 7)), "a seed always gives the same order");
    const front = { id: 9, deckPlace: frontPlace(covers, 7) };
    assert(inRandomOrder([...covers, front], 7)[0].id === 9, "a front place leads");
    const after = { id: 10, deckPlace: placeAfter(covers, seeded[1], 7, 10) };
    const placed = inRandomOrder([...covers, after], 7);
    assert(placed[placed.findIndex((i) => i.id === seeded[1].id) + 1].id === 10, "a place after one cover sits right after it");
    assert(deckKey({ id: 9, deckPlace: { seed: 8, key: -5 } }, 7) !== -5, "a place made for another seed doesn't count");
  });
  await check("v1.26 the color pass sets a cover's own color from its photo, never over one she picked, and custom colors keep the 5 newest", async () => {
    const a = await newItem("auto-a.png"), b = await newItem("auto-b.png");
    await postJson(`/api/items/${b.id}/style`, { textColor: "#123456" });
    const ra = await postJson(`/api/items/${a.id}/auto-color`, { textColor: "#fbfa38" });
    assert(ra.item.textColor === "#FBFA38" && ra.item.colorAuto === true && !ra.item.textColorSet, `picked: ${JSON.stringify(ra.item).slice(0, 200)}`);
    const rb = await postJson(`/api/items/${b.id}/auto-color`, { textColor: "#FFFFFF" });
    assert(rb.skipped === true && rb.item.textColor === "#123456", "a color she picked stays");
    assert((await sendJson(`/api/items/${a.id}/auto-color`, { textColor: "yellow" })).status === 400, "a bad color is refused");
    for (const hex of ["#111111", "#222222", "#333333", "#444444", "#555555", "#666666"]) await postJson(`/api/items/${b.id}/style`, { textColor: hex });
    const cc = (await palette()).customColors;
    assert(JSON.stringify(cc) === JSON.stringify(["#666666", "#555555", "#444444", "#333333", "#222222"]), `the 5 newest, newest first: ${JSON.stringify(cc)}`);
  });
  await check("v1.20 her own fonts: a font file with a name and a weight joins the fonts, is served only signed in, and covers take it", async () => {
    const FAKE_TTF = Buffer.concat([Buffer.from([0, 1, 0, 0]), Buffer.from("a stand-in font body for the smoke test")]);
    const sendFont = async (bytes, fields, name = "Test-Sans.ttf") => {
      const form = new FormData();
      for (const [k, v] of Object.entries(fields)) form.append(k, String(v));
      form.append("font", new Blob([bytes], { type: "font/ttf" }), name);
      return fetch(`${base}/api/fonts`, { method: "POST", body: form });
    };
    const r = await sendFont(FAKE_TTF, { label: "Test Sans", weight: 400 });
    assert(r.ok, `uploaded: ${r.status} ${await r.clone().text()}`);
    const j = await r.json();
    const font = j.customFonts.find((f) => f.label === "Test Sans");
    assert(font && font.id === "custom-test-sans" && j.fonts.includes("custom-test-sans"), `in the fonts: ${JSON.stringify(j.customFonts)}`);
    assert(font.faces.length === 1 && font.faces[0].weight === 400 && font.faces[0].url.startsWith("/api/fonts/"), `one face: ${JSON.stringify(font.faces)}`);
    const served = await fetch(`${base}${font.faces[0].url}`);
    assert(served.ok && Buffer.from(await served.arrayBuffer()).equals(FAKE_TTF), "served as uploaded, signed in");
    assert((await realFetch(`${base}${font.faces[0].url}`)).status === 401, "a font file needs a session, like her photos");
    const bold = await (await sendFont(FAKE_TTF, { label: "Test Sans", weight: 700 }, "Test-Sans-Bold.ttf")).json();
    assert(bold.customFonts.find((f) => f.id === "custom-test-sans").faces.map((f) => f.weight).join(",") === "400,700", "a second weight adds a face");
    const it = await newItem("font.png");
    const styled = await postJson(`/api/items/${it.id}/style`, { textFont: "custom-test-sans", extraTexts: [{ quote: "hi", textFont: "custom-test-sans" }] });
    assert(styled.item.textFont === "custom-test-sans" && styled.item.extraTexts[0].textFont === "custom-test-sans", "a cover and its text boxes take her font");
    for (const [bytes, fields, why] of [[Buffer.from("not a font at all"), { label: "Junk", weight: 400 }, "not a font file"],
      [FAKE_TTF, { label: "", weight: 400 }, "no name"], [FAKE_TTF, { label: "Odd", weight: 450 }, "weight off the 100 steps"]]) {
      const bad = await sendFont(bytes, fields);
      assert(bad.status === 400, `refused, ${why}: ${bad.status}`);
    }
    const ignored = readFileSync(new URL("../.gitignore", import.meta.url).pathname, "utf8");
    assert(ignored.split("\n").includes("data/fonts/"), "her fonts stay out of the repo: data/fonts/ is ignored");
  });
  await check("v1.20 a text box can sit on a carousel photo: its photo is kept while that photo exists, and each photo holds up to 5", async () => {
    const it = await newItem("slides-text.png");
    const form = new FormData();
    form.append("slide", new Blob([PNG_1PX], { type: "image/png" }), "second.png");
    await fetch(`${base}/api/items/${it.id}/slides`, { method: "POST", body: form });
    const box = (quote, slide) => ({ quote, ...(slide === undefined ? {} : { slide }) });
    const sent = [box("on the cover"), box("on photo two", 0), box("no such photo", 3), box("not a number", "x"), box("negative", -1),
      ...Array.from({ length: 6 }, (_, i) => box(`two ${i}`, 0)), ...Array.from({ length: 5 }, (_, i) => box(`cover ${i}`))];
    const saved = (await postJson(`/api/items/${it.id}/style`, { extraTexts: sent })).item.extraTexts;
    const onTwo = saved.filter((b) => b.slide === 0), onCover = saved.filter((b) => b.slide === undefined || b.slide === null);
    assert(onTwo.length === 5 && onTwo[0].quote === "on photo two", `photo two holds 5: ${JSON.stringify(onTwo.map((b) => b.quote))}`);
    assert(onCover.length === 5 && onCover[0].quote === "on the cover", `the cover holds 5: ${JSON.stringify(onCover.map((b) => b.quote))}`);
    assert(!saved.some((b) => ["no such photo", "not a number", "negative"].includes(b.quote)), "a box on a photo that isn't there is dropped");
  });
  await check("v1.35 Save Color keeps a color in her custom colors, newest first, with no limit, apart from her recent colors", async () => {
    const start = await (await fetch(`${base}/api/palette`)).json();
    assert(Array.isArray(start.savedColors), `the palette lists saved colors: ${JSON.stringify(start).slice(0, 200)}`);
    const hexes = Array.from({ length: 9 }, (_, i) => `#0${i}AA${i}${i}`);
    let pal = start;
    for (const hex of hexes) pal = await postJson(`/api/palette/saved-colors`, { hex: hex.toLowerCase() });
    assert(pal.savedColors.length >= 9 && pal.savedColors[0] === hexes[8] && pal.savedColors.includes(hexes[0]), `no limit, newest first: ${JSON.stringify(pal.savedColors)}`);
    const again = await postJson(`/api/palette/saved-colors`, { hex: hexes[0] });
    assert(again.savedColors[0] === hexes[0] && again.savedColors.filter((c) => c === hexes[0]).length === 1, "saving one she has moves it to the front, once");
    assert(JSON.stringify(again.customColors) === JSON.stringify(start.customColors), "saving never touches her recent colors");
    const gone = await postJson(`/api/palette/saved-colors/remove`, { hex: hexes[3] });
    assert(!gone.savedColors.includes(hexes[3]) && gone.savedColors.length === again.savedColors.length - 1, JSON.stringify(gone.savedColors));
    for (const path of ["/api/palette/saved-colors", "/api/palette/saved-colors/remove"]) {
      const bad = await fetch(`${base}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ hex: "blue" }) });
      assert(bad.status === 400, `${path}: a bad color answers 400, got ${bad.status}`);
    }
    for (const hex of hexes) await postJson(`/api/palette/saved-colors/remove`, { hex });
  });
  await check("v1.36 Replace Photo puts a new photo behind the same text, on the cover or a carousel photo, and undo puts the old one back", async () => {
    const item = await newItem("replace.png");
    const before = (await postJson(`/api/items/${item.id}/edit`, { quote: "slow mornings" })).item;
    const NEW_PHOTO = Buffer.concat([PNG_1PX, Buffer.from([0])]); // a photo the cover can tell apart from the first
    const form = new FormData();
    form.append("photo", new Blob([NEW_PHOTO], { type: "image/png" }), "new.png");
    const r = await (await fetch(`${base}/api/items/${item.id}/photo`, { method: "POST", body: form })).json();
    assert(r.item?.imageUrl?.startsWith("/uploads/") && r.item.imageUrl !== before.imageUrl && r.photo?.mediaUrl === r.item.imageUrl, JSON.stringify(r).slice(0, 300));
    for (const key of ["quote", "caption", "song", "title", "textColor", "fontFamily", "extraTexts", "cta", "status"]) {
      assert(JSON.stringify(r.item[key]) === JSON.stringify(before[key]), `${key} stays the same: ${JSON.stringify(r.item[key])} vs ${JSON.stringify(before[key])}`);
    }
    const img = await fetch(`${base}/api/items/${item.id}/image`);
    assert(img.ok && (await img.arrayBuffer()).byteLength === NEW_PHOTO.length, "the cover draws from the new photo");
    const back = await postJson(`/api/items/${item.id}/photo`, { mediaUrl: before.imageUrl });
    assert(back.item.imageUrl === before.imageUrl && back.item.quote === before.quote, "undo sends the old photo back, text untouched");
    const slideForm = new FormData();
    slideForm.append("slide", new Blob([PNG_1PX], { type: "image/png" }), "s1.png");
    const was = (await (await fetch(`${base}/api/items/${item.id}/slides`, { method: "POST", body: slideForm })).json()).item.slides[0];
    const sf = new FormData();
    sf.append("slide", "0");
    sf.append("photo", new Blob([NEW_PHOTO], { type: "image/png" }), "s2.png");
    const rs = await (await fetch(`${base}/api/items/${item.id}/photo`, { method: "POST", body: sf })).json();
    assert(rs.item.slides[0].mediaUrl !== was.mediaUrl && rs.item.imageUrl === before.imageUrl && rs.photo.slide === 0, `a carousel photo changes, the cover doesn't: ${JSON.stringify(rs.photo)}`);
    const sb = await postJson(`/api/items/${item.id}/photo`, { slide: 0, mediaUrl: was.mediaUrl, mediaType: was.mediaType, title: was.title });
    assert(sb.item.slides[0].mediaUrl === was.mediaUrl && sb.item.slides[0].title === was.title, "undo on a carousel photo");
    const vf = new FormData();
    vf.append("photo", new Blob([Buffer.from("not a photo")], { type: "video/mp4" }), "clip.mp4");
    const video = await fetch(`${base}/api/items/${item.id}/photo`, { method: "POST", body: vf });
    assert(video.status === 400 && /photo/.test((await video.json()).error), `a video is refused, got ${video.status}`);
    const odd = await fetch(`${base}/api/items/${item.id}/photo`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mediaUrl: "file:///etc/hosts" }) });
    assert(odd.status === 400, `an address that isn't a photo's is refused, got ${odd.status}`);
    const missing = await fetch(`${base}/api/items/${item.id}/photo`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ slide: 9, mediaUrl: was.mediaUrl }) });
    assert(missing.status === 404, `a slide that isn't there answers 404, got ${missing.status}`);
    assert((await postJson(`/api/items/${item.id}/photo`, { mediaUrl: before.imageUrl })).item.imageUrl === before.imageUrl, "a refused try changed nothing");
  });
  await check("v1.36 the comment CTA's line can be edited for one cover, keeps its keyword, and is what posts", async () => {
    await postJson(`/api/settings/caption-ctas`, { ctas: CALLS });
    try {
      const item = await newItem("cta-line.png");
      const edit = (body) => fetch(`${base}/api/items/${item.id}/edit`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      await postJson(`/api/items/${item.id}/edit`, { cta: "SLOW", caption: "golden hour" });
      const own = "Comment SLOW and the practice is yours!!";
      const set = await postJson(`/api/items/${item.id}/edit`, { ctaLine: { keyword: "slow", line: `  ${own} ` } });
      assert(set.item.ctaLine?.keyword === "SLOW" && set.item.ctaLine.line === own, JSON.stringify(set.item.ctaLine));
      assert(postedCaption(set.item, CALLS) === `${own} golden hour`, `what posts: ${postedCaption(set.item, CALLS)}`);
      const checked = await postJson(`/api/pollen/check`, { itemIds: [item.id] });
      assert(checked.items[0].caption === `${own} golden hour`, `Pollen gets her line: ${checked.items[0].caption}`);
      const lost = await edit({ ctaLine: { keyword: "SLOW", line: "Comment below and I'll send it!!" } });
      assert(lost.status === 400 && /SLOW/.test((await lost.json()).error), `a line without the keyword is refused, got ${lost.status}`);
      const unknown = await edit({ ctaLine: { keyword: "NOPE", line: "Comment NOPE now!!" } });
      assert(unknown.status === 400 && /comment CTA/.test((await unknown.json()).error), `a keyword that isn't on her list is refused, got ${unknown.status}`);
      const kept = (await postJson(`/api/items/${item.id}/edit`, { note: "hi" })).item;
      assert(kept.ctaLine?.line === own, "a refused line, and other edits, leave hers alone");
      const switched = (await postJson(`/api/items/${item.id}/edit`, { cta: "EFFORT" })).item;
      assert(postedCaption(switched, CALLS) === `${CALLS[1].line} golden hour`, "another keyword goes out with its own saved line");
      const backOn = (await postJson(`/api/items/${item.id}/edit`, { cta: "SLOW" })).item;
      assert(postedCaption(backOn, CALLS) === `${own} golden hour`, "her line for SLOW comes back with it");
      const same = (await postJson(`/api/items/${item.id}/edit`, { ctaLine: { keyword: "SLOW", line: CALLS[0].line } })).item;
      assert(!("ctaLine" in same), "her saved line word for word isn't a line of its own");
      await postJson(`/api/items/${item.id}/edit`, { ctaLine: { keyword: "SLOW", line: own } });
      const reset = (await postJson(`/api/items/${item.id}/edit`, { ctaLine: null })).item;
      assert(!("ctaLine" in reset) && postedCaption(reset, CALLS) === `${CALLS[0].line} golden hour`, "null goes back to her saved line");
    } finally {
      await postJson(`/api/settings/caption-ctas`, { ctas: [] });
    }
  });
  await check("v1.40 part19 Generate adds the photos that best match the cover's text, as many as asked, never one already in it (room #1582)", async () => {
    const main = await newItem("gen-main.png");
    await postJson(`/api/items/${main.id}/edit`, { quote: "Golden hour on the ocean" });
    const sea = await newItem("gen-sea.png"), sun = await newItem("gen-sun.png"), desk = await newItem("gen-desk.png");
    await postJson(`/api/items/${sea.id}/description`, { text: "waves on the ocean at golden hour" });
    await postJson(`/api/items/${sun.id}/description`, { text: "a golden sunset" });
    await postJson(`/api/items/${desk.id}/description`, { text: "a laptop on a desk" });
    // Since part 95 Pick for me reads at most 48 shapes itself and asks the page for the rest: the page reads them first.
    const ids = [];
    for (const s of ["queue", "approved"]) ids.push(...(await (await fetch(`${base}/api/items?status=${s}`)).json()).items.map((i) => i.id));
    await postJson("/api/photos/aspects", { ids });
    const r = await postJson(`/api/items/${main.id}/slides/generate`, { count: 2, text: "Golden hour on the ocean" });
    assert(r.added === 2 && r.matched === 2, `two, both matched: ${JSON.stringify({ added: r.added, matched: r.matched })}`);
    assert(r.item.slides[0].fromItemId === sea.id && r.item.slides[1].fromItemId === sun.id, `best match first: ${r.item.slides.map((x) => x.fromItemId)}`);
    const again = await postJson(`/api/items/${main.id}/slides/generate`, { count: 1, text: "Golden hour on the ocean" });
    assert(![sea.id, sun.id].includes(again.item.slides[2].fromItemId), "a photo already in the carousel isn't picked again");
    const own = await postJson(`/api/items/${main.id}/slides/generate`, { count: 1 });
    assert(own.added === 1, "with no text sent, the cover's own quote is the text");
    const refuse = async (body, status) => {
      const res = await fetch(`${base}/api/items/${main.id}/slides/generate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      assert(res.status === status, `${JSON.stringify(body)}: expected ${status}, got ${res.status}`);
      return (await res.json()).error;
    };
    await refuse({ count: 0 }, 400);
    await refuse({ count: "two" }, 400);
    assert(/room for 15/.test(await refuse({ count: 16 }, 409)), "more than the room left says how many fit (20 photos since part 66)");
    assert(overlayTextOf({ quote: "Hi there", extraTexts: [{ quote: "on cover" }, { quote: "on slide 2", slide: 2 }] }) === "Hi there on cover", "the overlay text is the cover photo's");
    assert(overlayTextOf({ quote: "Hi there" }, false) === "", "a hidden quote isn't on the cover");
    const ranked = rankPhotos("ocean waves", [{ id: 1, description: "a desk" }, { id: 2, description: "ocean waves" }, { id: 3, title: "waves" }]);
    assert(ranked.map((x) => x.id).join() === "2,3,1" && ranked[0].score === 4, `ranking: ${JSON.stringify(ranked)}`);
  });
  await check("v1.40 part20 Get quote answers a quote from her list for the photo, never the one it has, and saves nothing (room #1582, call #13)", async () => {
    const c = await newItem("own-photo.png");
    await postJson(`/api/items/${c.id}/description`, { text: "waves on the ocean at sunset" });
    const before = (await (await fetch(`${base}/api/items`)).json()).items.find((i) => i.id === c.id);
    const r = await postJson(`/api/items/${c.id}/quote-fill`, {});
    assert(r.source === "offline" && typeof r.quote === "string" && r.quote.trim(), `a quote: ${JSON.stringify(r)}`);
    assert(r.quote !== before.quote, "never the quote it has");
    const { quotes } = await (await fetch(`${base}/api/quotes`)).json();
    assert(quotes.some((q) => q.text === r.quote), "a quote from her list, as written");
    const after = (await (await fetch(`${base}/api/items`)).json()).items.find((i) => i.id === c.id);
    assert(after.quote === before.quote, "it answers, the page saves");
    const prompt = await (await fetch(`${base}/api/items/${c.id}/quote-prompt`)).json();
    assert(/Pick the one quote/.test(prompt.prompt) && prompt.prompt.includes("waves on the ocean at sunset") && prompt.imageUrl === c.imageUrl, "the prompt a model gets");
    const list = [{ text: "The ocean remembers every wave" }, { text: "Coffee first then the world" }];
    assert(offlineQuote({ description: "ocean waves", quote: "" }, list) === "The ocean remembers every wave", "the word match picks the ocean one");
    assert(offlineQuote({ description: "ocean waves", quote: "The ocean remembers every wave" }, list) === "Coffee first then the world", "not the cover's own");
    assert(quoteDraftProblems("\u201CCoffee first then the world\u201D", list, "").length === 0, "a model's answer in quote marks is fine");
    assert(/isn't on her list/.test(quoteDraftProblems("A brand new line", list, "")[0]), "a made-up quote is refused");
    assert(/has now/.test(quoteDraftProblems("Coffee first then the world", list, "Coffee first then the world")[0]), "the same quote is refused");
    assert(stockText("coffee FIRST then the world", list) === "Coffee first then the world", "saved as written on her list");
    assert(quotePrompt({}, list).includes("- Coffee first then the world"), "the prompt lists her quotes");
  });
  await check("v1.37 Choose From Queue adds other covers' photos as slides, in the order picked, up to 20 photos with the cover (10 before part 66)", async () => {
    const main = await newItem("carousel.png");
    const a = await newItem("from-a.png"), b = await newItem("from-b.png");
    const r = await postJson(`/api/items/${main.id}/slides/from`, { itemIds: [b.id, a.id] });
    assert(r.added === 2 && r.item.slides.length === 2, JSON.stringify(r).slice(0, 200));
    assert(r.item.slides[0].mediaUrl === b.imageUrl && r.item.slides[1].mediaUrl === a.imageUrl, "in the order she picked, the same photo files");
    assert(r.item.slides.every((s) => s.mediaType === "image" && s.deletedAt === null) && r.item.slides[0].fromItemId === b.id
      && r.item.slides[0].position === 0 && r.item.slides[1].position === 1, JSON.stringify(r.item.slides));
    const queued = (await (await fetch(`${base}/api/items?status=queue`)).json()).items.map((i) => i.id);
    assert(queued.includes(a.id) && queued.includes(b.id), "the covers they came from stay in the queue");
    const inline = await newItem("inline.png");
    await postJson(`/api/items/${inline.id}/swap-photo`, { imageUrl: `data:image/png;base64,${PNG_1PX.toString("base64")}` });
    const copied = (await postJson(`/api/items/${main.id}/slides/from`, { itemIds: [inline.id] })).item.slides[2].mediaUrl;
    assert(copied.startsWith("/uploads/") && copied.endsWith(".png"), `a photo kept inline is copied in: ${copied}`);
    const got = await fetch(`${base}${copied}`);
    assert(got.ok && (await got.arrayBuffer()).byteLength === PNG_1PX.length, "the copy is the photo");
    const refuse = async (ids, status, why) => {
      const res = await fetch(`${base}/api/items/${main.id}/slides/from`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ itemIds: ids }) });
      assert(res.status === status, `${why}: expected ${status}, got ${res.status}`);
      return (await res.json()).error;
    };
    await refuse([main.id], 400, "the cover itself");
    await refuse([a.id, a.id], 400, "the same cover twice");
    await refuse([], 400, "nothing picked");
    const passed = await newItem("passed.png");
    await postJson(`/api/items/${passed.id}/decide`, { decision: "rejected" });
    await refuse([passed.id], 400, "a passed cover");
    const more = [];
    for (let i = 0; i < 17; i += 1) more.push(await newItem(`more-${i}.png`));
    assert(/room for 16/.test(await refuse(more.map((m) => m.id), 409, "more than the room left")), "it says how many fit");
    const filled = await postJson(`/api/items/${main.id}/slides/from`, { itemIds: more.slice(0, 16).map((m) => m.id) });
    assert(filled.item.slides.filter((s) => !s.deletedAt).length === 19, "nineteen photos and the cover make twenty (part 66; ten before)");
    const form = new FormData();
    form.append("slide", new Blob([PNG_1PX], { type: "image/png" }), "eleventh.png");
    const plus = await fetch(`${base}/api/items/${main.id}/slides`, { method: "POST", body: form });
    assert(plus.status === 409 && /20 photos/.test((await plus.json()).error), `the + is full too, got ${plus.status}`);
    assert(/full/.test(await refuse([more[16].id], 409, "a full carousel")), "a full carousel says so");
    for (let at = 3; at < 19; at += 1) await postJson(`/api/items/${main.id}/slides/${at}/remove`);
    const after = (await (await fetch(`${base}/api/items?status=queue`)).json()).items.find((i) => i.id === main.id);
    assert(after.slides.filter((s) => !s.deletedAt).length === 3, "undo takes them off one by one");
  });
  await check("v1.40 Rewind brings a skipped cover back to its exact place, on the server, so it holds after a reload (room #1409, Quill #1410)", async () => {
    const a = await newItem("unskip-a.png"), b = await newItem("unskip-b.png"), c = await newItem("unskip-c.png");
    const all = async () => (await (await fetch(`${base}/api/items`)).json()).items.map((i) => i.id);
    // Covers other checks left held after a skip move up as her swipes count (part 45), so the places compared are the rest's.
    const order = async () => { const list = (await (await fetch(`${base}/api/items`)).json()).items; return list.filter((i) => [a.id, b.id, c.id].includes(i.id) || !Number.isFinite(i.skipUntil)).map((i) => i.id); };
    const before = await order();
    const steps = [];
    for (const it of [a, b, c]) {
      const r = await postJson(`/api/items/${it.id}/skip`, {});
      assert(r.previous && "reviewOrderAt" in r.previous && "skippedAt" in r.previous, `skip answers where it was: ${JSON.stringify(r.previous)}`);
      steps.push({ id: it.id, previous: r.previous });
    }
    const now3 = await all();
    assert([a, b, c].every((it, k) => now3.indexOf(it.id) >= Math.min(23 + k, now3.length - 1)), "three skips are each held, every swipe since counting down");
    // Last in, first out: each comes back, and the list reads as it did before that skip.
    for (const st of steps.reverse()) {
      const r = await postJson(`/api/items/${st.id}/unskip`, { previous: st.previous });
      assert(r.item.status === "queue" && r.item.rating == null, "nothing else about it changes");
    }
    assert((await order()).join() === before.join(), `every cover is back in its place: ${(await order()).join()} vs ${before.join()}`);
    const again = (await (await fetch(`${base}/api/items`)).json()).items.find((i) => i.id === a.id);
    assert(again.skippedAt === undefined, "its skip mark is gone, as before the skip");
    // A cover skipped twice goes back to its first skip's place at the end, mark and all.
    const one = await postJson(`/api/items/${a.id}/skip`, {});
    const two = await postJson(`/api/items/${a.id}/skip`, {});
    assert(two.previous.skippedAt === one.item.skippedAt && two.previous.reviewOrderAt === one.item.reviewOrderAt, "a second skip remembers the first");
    const back = await postJson(`/api/items/${a.id}/unskip`, { previous: two.previous });
    assert(back.item.skippedAt === one.item.skippedAt && back.item.reviewOrderAt === one.item.reviewOrderAt, "and goes back to it");
    await postJson(`/api/items/${a.id}/unskip`, { previous: one.previous });
    assert((await order()).join() === before.join(), "then to where it started");
    const bad = await fetch(`${base}/api/items/${a.id}/unskip`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ previous: { reviewOrderAt: "soon", skippedAt: null } }) });
    assert(bad.status === 400, `a place that isn't a time is refused: ${bad.status}`);
    await postJson(`/api/items/${b.id}/decide`, { decision: "approved" });
    const refused = await fetch(`${base}/api/items/${b.id}/unskip`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ previous: steps[1].previous }) });
    assert(refused.status === 409, `only a queued cover goes back to its place: ${refused.status}`);
    await postJson(`/api/items/${b.id}/decide`, { decision: "queue" });
  });
  await check("v1.40 Rewind brings back the cover she passed on last, to the front of the queue, until Passed is empty (room #1411, Quill #1412)", async () => {
    const count = async (st) => (await (await fetch(`${base}/api/items?status=${st}`)).json()).items.length;
    // Start from an empty Passed, so the order below is this test's own.
    for (const i of (await (await fetch(`${base}/api/items?status=rejected`)).json()).items) await postJson(`/api/items/${i.id}/decide`, { decision: "approved" });
    const none = await fetch(`${base}/api/items/rewind`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    const noneBody = await none.json();
    assert(none.status === 409 && noneBody.empty === true && /Rejected is empty/.test(noneBody.error), `an empty Passed says so: ${none.status} ${JSON.stringify(noneBody)}`);
    const made = [];
    for (const n of ["rw-a.png", "rw-b.png", "rw-c.png"]) made.push(await newItem(n));
    const [a, b, c] = made;
    const approvedBefore = await count("approved"), queueBefore = await count("queue");
    for (const it of made) { await postJson(`/api/items/${it.id}/decide`, { decision: "rejected" }); await wait(5); }
    assert(await count("rejected") === 3 && await count("queue") === queueBefore - 3, "three passed");
    // No memory on the page is involved: each call is the whole request, as after a reload or from inside Passed.
    const first = await postJson(`/api/items/rewind`, {});
    assert(first.item.id === c.id && first.passedLeft === 2, `the last one passed comes back first: ${first.item.id}, ${first.passedLeft} left`);
    assert(first.item.status === "queue" && first.item.decidedAt === null && first.item.skippedAt === undefined, "it's queued again, with no verdict");
    let front = (await (await fetch(`${base}/api/items`)).json()).items;
    const lead = front.filter((i) => typeof i.reviewOrderAt === "number").sort((x, y) => x.reviewOrderAt - y.reviewOrderAt)[0];
    assert(lead.id === c.id, `it has the earliest place in the queue: ${lead.id}`);
    const second = await postJson(`/api/items/rewind`, {});
    const third = await postJson(`/api/items/rewind`, {});
    assert(second.item.id === b.id && third.item.id === a.id && third.passedLeft === 0, "then the one before, then the first");
    front = (await (await fetch(`${base}/api/items`)).json()).items;
    const timed = front.filter((i) => [a.id, b.id, c.id].includes(i.id)).sort((x, y) => x.reviewOrderAt - y.reviewOrderAt).map((i) => i.id);
    assert(timed.join() === [a.id, b.id, c.id].join(), `each lands in front of the one before it: ${timed.join()}`);
    const fourth = await fetch(`${base}/api/items/rewind`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    assert(fourth.status === 409, `a fourth press has nothing to bring back: ${fourth.status}`);
    assert(await count("approved") === approvedBefore && await count("queue") === queueBefore, "approved covers are untouched and the totals add up");
    // Two presses at once never bring the same cover back twice.
    await postJson(`/api/items/${a.id}/decide`, { decision: "rejected" });
    const both = await Promise.all([0, 1].map(() => fetch(`${base}/api/items/rewind`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })));
    assert(both.map((r) => r.status).sort().join() === "200,409", `one comes back, one finds Passed empty: ${both.map((r) => r.status).join()}`);
  });
  await check("v1.40 a request that fails answers plain JSON and the app keeps running: a broken photo address, a broken body, an address that isn't there", async () => {
    const it = await newItem("guard.png");
    await postJson(`/api/items/${it.id}/swap-photo`, { imageUrl: "/uploads/%E0%A4%A" });
    const broken = await fetch(`${base}/api/items/${it.id}/image`);
    assert(broken.status === 404 && /json/.test(broken.headers.get("content-type")), `a broken % code is a missing photo: ${broken.status}`);
    assert((await fetch(`${base}/api/health`)).ok, "the app is still up after it");
    await postJson(`/api/items/${it.id}/restore-original`, {});
    const bad = await fetch(`${base}/api/items/${it.id}/decide`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{not json" });
    const badBody = await bad.text();
    assert(bad.status === 400 && /json/.test(bad.headers.get("content-type")) && !/node_modules|at JSON\.parse/.test(badBody), `a broken body answers JSON with no stack trace: ${bad.status} ${badBody.slice(0, 120)}`);
    const lost = await fetch(`${base}/api/no-such-thing`);
    assert(lost.status === 404 && /json/.test(lost.headers.get("content-type")), `an address that isn't there answers JSON: ${lost.status}`);
    const rated = await fetch(`${base}/api/items/${it.id}/decide`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ decision: "approved", rating: "great" }) });
    const still = (await (await fetch(`${base}/api/items?status=queue`)).json()).items.find((i) => i.id === it.id);
    assert(rated.status === 400 && still, `a rating that isn't a number is refused before anything changes: ${rated.status}`);
    const stars = await fetch(`${base}/api/items/${it.id}/rate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ qualityRating: "x" }) });
    assert(stars.status === 400, `and so is a part rating: ${stars.status}`);
    const head = await fetch(`${base}/api/health`);
    assert(head.headers.get("x-content-type-options") === "nosniff" && !head.headers.get("x-powered-by"), "answers carry nosniff and don't name the server software");
  });
  await check("v1.40 uploads are photos and videos, and a kept file is never shown as a page", async () => {
    const send = (name, type, body = PNG_1PX) => { const f = new FormData(); f.append("photos", new Blob([body], { type }), name); return fetch(`${base}/api/items/upload`, { method: "POST", body: f }); };
    const page = await send("page.html", "text/html", Buffer.from("<script>1</script>"));
    assert(page.status === 400 && /photo or a video/.test((await page.json()).error), `a page is refused: ${page.status}`);
    const dressed = await send("page.html", "image/png");
    assert(dressed.status === 400, `a page that says it's a photo is refused by its name: ${dressed.status}`);
    const drawing = await send("drawing.svg", "image/svg+xml", Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"));
    assert(drawing.status === 400, `an SVG can carry script, so it's refused: ${drawing.status}`);
    const ok = await send("phone.heic", "application/octet-stream");
    assert(ok.ok, `a photo the browser couldn't name still uploads by its ending: ${ok.status}`);
    const long = await send(`${"n".repeat(400)}.png`, "image/png");
    const longItem = (await long.json()).created[0];
    assert(long.ok && longItem.imageUrl.length < 180 && longItem.imageUrl.endsWith(".png"), `a very long name is cut, ending kept: ${longItem?.imageUrl?.length}`);
    const photo = await fetch(`${base}${longItem.imageUrl}`);
    assert(photo.ok && /sandbox/.test(photo.headers.get("content-security-policy") || "") && !photo.headers.get("content-disposition"), "a photo shows as a photo, sandboxed");
    writeFileSync(join(DATA, "uploads", "old.html"), "<script>1</script>"); // a file kept from before uploads were checked
    const old = await fetch(`${base}/uploads/old.html`);
    assert(old.ok && old.headers.get("content-disposition") === "attachment" && /sandbox/.test(old.headers.get("content-security-policy") || ""), "an old page in her uploads downloads and never runs");
  });
  await check("v1.40 a photo kept at another address is fetched from the public internet only, and signed out the update status names no folder", async () => {
    const { privateAddress, fetchPhoto } = await import("../server/safety.js");
    for (const a of ["127.0.0.1", "10.1.2.3", "172.16.0.9", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "::", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:7f00:1"]) {
      assert(privateAddress(a) === true, `${a} is private`);
    }
    for (const a of ["8.8.8.8", "142.250.72.14", "2607:f8b0:4005:80a::200e"]) assert(privateAddress(a) === false, `${a} is public`);
    for (const u of [`${base}/api/health`, `http://127.0.0.1:${PORT}/x.png`, "http://[::1]/x.png", "http://localhost/x.png", "file:///etc/hosts", "http://user:pw@8.8.8.8/x.png", "not an address"]) {
      assert((await fetchPhoto(u)) === null, `${u} is never fetched`);
    }
    const it = await newItem("far.png");
    await postJson(`/api/items/${it.id}/swap-photo`, { imageUrl: `http://127.0.0.1:${PORT}/brand/ubee-bee-chartreuse.png` });
    const r = await fetch(`${base}/api/items/${it.id}/image`);
    assert(r.status === 502, `a cover pointed at this computer doesn't load through the app: ${r.status}`);
    await postJson(`/api/items/${it.id}/restore-original`, {});
    const open = await (await realFetch(`${base}/api/update`)).json();
    assert(open.current?.version && open.savedPatch === null && (open.lastUpdate == null || open.lastUpdate.savedPatch === null), "signed out: the version, and no folder path");
  });
  await check("v1.40 Chats: the light list carries each thread's end, then only what changed, and an open chat reads its whole thread (Arjang #1445)", async () => {
    const thread = Array.from({ length: 30 }, (_, i) => ({ from: i % 3 === 1 ? "me" : "them", kind: "text", text: `message ${i + 1}`, at: new Date(Date.UTC(2026, 10, 1, 10, i)).toISOString() }));
    thread.push({ from: "them", kind: "reaction", text: "❤️", at: new Date(Date.UTC(2026, 10, 1, 11, 0)).toISOString() });
    const made = await dm("importitem", { kind: "dm", thread_id: "t-light-1", sender: "light.one", incoming_text: "message 30", thread_messages: thread });
    const other = await dm("importitem", { kind: "dm", thread_id: "t-light-2", sender: "light.two", incoming_text: "hello" });
    const whole = await dm("listitems", { filter: "all" });
    assert(whole.cursor === undefined && whole.items.find((i) => i.id === made.id).thread_messages.length === 31, "asked the old way, the list is whole, as before");
    const first = await dm("listitems", { filter: "all", light: true });
    assert(first.full === true && typeof first.cursor === "string" && first.items.length === whole.items.length && first.stats.total === whole.stats.total, `the first light list has every chat: ${first.items.length}`);
    const mine = first.items.find((i) => i.id === made.id);
    assert(mine.light === true && mine.thread_count === 31 && mine.thread_messages.length === 2, `only the thread's end: ${JSON.stringify(mine.thread_messages).slice(0, 200)}`);
    assert(mine.thread_messages[0].text === "message 30" && mine.thread_messages[1].kind === "reaction", "from the latest message that isn't a reaction to the end");
    assert(JSON.stringify(first).length < JSON.stringify(whole).length, "and it's smaller than the whole list");
    const none = await dm("listitems", { filter: "all", light: true, since: first.cursor });
    assert(none.full === false && none.items.length === 0 && none.removed.length === 0 && none.cursor === first.cursor && none.stats.total === first.stats.total, `nothing changed, nothing sent: ${JSON.stringify(none).slice(0, 200)}`);
    await dm("markreadinbuild", { id: made.id });
    await dm("deleteitem", { id: other.id });
    const some = await dm("listitems", { filter: "all", light: true, since: first.cursor });
    assert(some.items.map((i) => i.id).join() === String(made.id) && some.removed.join() === String(other.id) && some.cursor !== first.cursor, `one changed, one gone: ${JSON.stringify({ items: some.items.map((i) => i.id), removed: some.removed })}`);
    assert((await dm("listitems", { filter: "all", light: true, since: some.cursor })).items.length === 0, "and then nothing again");
    for (const bad of ["nonsense", "00000000:5", `${first.cursor.split(":")[0]}:999999`, 7]) {
      const r = await dm("listitems", { filter: "all", light: true, since: bad });
      assert(r.full === true && r.items.length === whole.items.length - 1, `a cursor this copy didn't give answers the whole list: ${JSON.stringify(bad)}`);
    }
    const open = await dm("getthread", { id: made.id });
    assert(open.thread_messages.length === 31 && open.thread_messages[0].text === "message 1", "an open chat reads its whole thread");
    await dmFails("getthread", { id: 99999999 }, 404, "no longer exists");
    await dm("generatedraft", { id: made.id, mode: "dm" });
    const asked = (await dm("draftswanted")).items.find((i) => i.id === made.id);
    const said = asked.prompt.split("\n").filter((l) => /^(Them|the creator): /.test(l));
    assert(said.length === 25 && said[0].endsWith("message 7") && /call back to a detail from earlier/.test(asked.prompt), `a draft reads the last 25 messages and may call back: ${said.length}, ${said[0]}`);
  });
  await check("v1.40 Chats: a DM or comment comes in on arrival, one chat a call, with no pull, and the page hears when her Muse last looked (Arjang #1452)", async () => {
    const before = await dm("listitems", { filter: "all", light: true });
    const sync = await dm("getsync");
    const came = await dm("importitem", { kind: "dm", thread_id: "t-arrive-1", sender: "new.fan", incoming_text: "just found you",
      thread_messages: [{ from: "them", kind: "text", text: "just found you", at: new Date().toISOString() }] });
    assert(came.created === true, "the arriving DM is in");
    const after = await dm("getsync");
    assert(after.state === sync.state && after.asked_at === sync.asked_at, "no pull was started for it: nothing reads as syncing");
    const one = await dm("listitems", { filter: "all", light: true, since: before.cursor });
    assert(one.items.length === 1 && one.items[0].id === came.id && one.items[0].needs_reply === true, `the page gets that one chat: ${one.items.map((i) => i.id)}`);
    const again = await dm("importitem", { kind: "dm", thread_id: "t-arrive-1", sender: "new.fan", incoming_text: "are you there",
      thread_messages: [{ from: "them", kind: "text", text: "just found you", at: new Date(Date.now() - 1000).toISOString() }, { from: "them", kind: "text", text: "are you there", at: new Date().toISOString() }] });
    assert(again.id === came.id && again.created === false, "their next message lands on the same chat, never a copy");
    const next = await dm("listitems", { filter: "all", light: true, since: one.cursor });
    assert(next.items.length === 1 && next.items[0].thread_messages.at(-1).text === "are you there", "and the page gets that chat's new end");
    const note = await dm("importitem", { kind: "comment", comment_id: "c-arrive-1", media_id: "m-arrive", sender: "kind.soul", incoming_text: "love this",
      media_preview_url: "https://example.com/p.jpg", media_permalink: "https://www.instagram.com/p/abc/" });
    const row = (await dm("listitems", { filter: "all", light: true })).items.find((i) => i.id === note.id);
    assert(row.kind === "comment" && row.media_id === "m-arrive" && row.media_preview_url === "https://example.com/p.jpg", "a comment arrives with its post, for the reply screen");
    assert(note.missing === undefined && came.missing === undefined, "a comment with its post, or a DM, lacks nothing");
    const bare = await dm("importitem", { kind: "comment", comment_id: "c-arrive-2", sender: "no.post", incoming_text: "hi" });
    assert(bare.created === true && bare.missing.join() === "media_id,media_preview_url,media_permalink", `a comment that came without its post says what's missing: ${JSON.stringify(bare)}`);
    const filled = await dm("importitem", { kind: "comment", comment_id: "c-arrive-2", sender: "no.post", incoming_text: "hi", media_id: "m-arrive",
      media_preview_url: "https://example.com/p.jpg", media_permalink: "https://www.instagram.com/p/abc/" });
    assert(filled.id === bare.id && filled.missing === undefined, "sent again with its post, the same comment has it");
    await dm("syncwanted");
    assert(typeof (await dm("getsync")).muse_seen_at === "string", "the page hears when her Muse last looked for a pull");
  });
  await check("v1.40 Chats: a held read comes back the moment a DM is brought in, and says waited so the page knows it can rely on it (Arjang #1452)", async () => {
    const start = await dm("listitems", { filter: "all", light: true });
    const t0 = Date.now();
    const quiet = await dm("listitems", { filter: "all", light: true, since: start.cursor, wait: 400 });
    assert(quiet.waited === true && quiet.items.length === 0 && Date.now() - t0 >= 350, `with nothing new it waits, then answers nothing: ${Date.now() - t0} ms`);
    const t1 = Date.now();
    const held = dm("listitems", { filter: "all", light: true, since: start.cursor, wait: 20000 });
    await wait(150);
    const came = await dm("importitem", { kind: "dm", thread_id: "t-held-1", sender: "right.now", incoming_text: "hello now",
      thread_messages: [{ from: "them", kind: "text", text: "hello now", at: new Date().toISOString() }] });
    const r = await held;
    assert(r.waited === true && r.items.map((i) => i.id).join() === String(came.id) && Date.now() - t1 < 3000, `it answers with that chat at once: ${Date.now() - t1} ms, ${r.items.map((i) => i.id)}`);
    const old = await dm("listitems", { filter: "all", light: true, since: r.cursor });
    assert(old.waited === undefined, "a read with no wait answers as before");
  });
  await check("v1.40 Chats: DMs and comments from the Bee Hive's webhook come in when Chats asks, a comment whole and a DM onto its one chat, never twice (Arjang #1452)", async () => {
    const t = (min) => new Date(Date.now() - min * 60_000).toISOString();
    await dm("importitem", { kind: "dm", thread_id: "t-arr-known", sender: "known.fan", incoming_text: "first",
      thread_messages: [{ from: "them", kind: "text", text: "first", at: t(30) }, { from: "me", kind: "text", text: "hey you", at: t(20) }] });
    const noInbox = (await dm("getsync")).arrivals;
    assert(noInbox.on === false && noInbox.off_reason === "pollen_not_connected", `no Pollen code yet: the reason says so: ${JSON.stringify(noInbox)}`);
    hive.inboxOn = true;
    hive.inbox = [
      { id: "e1", kind: "comment", story_reply: false, event_id: "c-arr-1", at: t(5), text: "so pretty", channel: { platform: "instagram", handle: "smoke_ig" },
        from: { id: "111", username: "commenter.one" }, media: { id: "m-arr-1", permalink: "https://www.instagram.com/p/arr1/", preview_url: "https://example.com/arr1.jpg", caption: "Post one" } },
      { id: "e2", kind: "dm", story_reply: false, event_id: "mid-arr-1", at: t(4), text: "are you around today", channel: { platform: "instagram", handle: "smoke_ig" },
        from: { id: "222", username: "known.fan" }, media: { id: null, permalink: null, preview_url: null, caption: null } },
      { id: "e3", kind: "dm", story_reply: false, event_id: "mid-arr-2", at: t(3), text: "hi, new here", channel: { platform: "instagram", handle: "smoke_ig" },
        from: { id: "333", username: null }, media: { id: null, permalink: null, preview_url: null, caption: null } },
    ];
    const conn = await (await fetch(`${base}/api/connectors/pollen`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: hive.code }) })).json();
    assert(conn.ok === true, `Pollen is connected: ${JSON.stringify(conn).slice(0, 160)}`);
    await fetch(`${base}/api/pollen/channels?refresh=1`);
    const start = await dm("listitems", { filter: "all", light: true });
    const held = await dm("listitems", { filter: "all", light: true, since: start.cursor, wait: 8000 });
    const all = (await dm("listitems", { filter: "all" })).items;
    const comment = all.filter((i) => i.kind === "comment" && i.sender.replace(/^@/, "") === "commenter.one");
    assert(comment.length === 1 && comment[0].media_id === "m-arr-1" && comment[0].media_preview_url === "https://example.com/arr1.jpg" && comment[0].needs_reply, `the comment came in with its post: ${JSON.stringify(comment[0] || {}).slice(0, 200)}`);
    const known = all.filter((i) => i.kind === "dm" && i.sender.replace(/^@/, "") === "known.fan");
    assert(known.length === 1 && known[0].thread_messages.at(-1).text === "are you around today" && known[0].needs_reply === true, "the DM landed on her one chat with that fan, and it needs a reply again");
    assert(!all.some((i) => i.incoming_text === "hi, new here"), "a DM with no username on file waits for a full sync instead of making a copy");
    assert(held.waited === true && held.items.length >= 2, `her open Chats heard of them: ${held.items.length} changed`);
    const s = await dm("getsync");
    assert(s.arrivals.on === true && s.arrivals.off_reason === null && s.arrivals.last_error === null && s.arrivals.last_result.comments_new === 1 && s.arrivals.last_result.dms_added === 1 && s.arrivals.last_result.dms_waiting === 1, `the page sees what came in: ${JSON.stringify(s.arrivals)}`);
    const calls = hive.inboxCalls;
    await dm("listitems", { filter: "all", light: true });
    assert(hive.inboxCalls === calls, "asked again right away, it waits its 20 seconds and doesn't call the Bee Hive");
    const count = (await dm("listitems", { filter: "all" })).items.length;
    assert(count === all.length, "nothing was added twice");
    hive.inboxOn = false;
    await fetch(`${base}/api/pollen/channels?refresh=1`);
    const gone = (await dm("getsync")).arrivals;
    assert(gone.on === false && gone.off_reason === "hive_without_inbox", `Pollen connected to a Bee Hive with no inbox: the reason says so: ${JSON.stringify(gone)}`);
  });
  await check("v1.40 Chats: while Chats is open, a DM pull is due every few minutes at her Muse's check-in; with Chats closed nothing is pulled (room #1495)", async () => {
    await withCopy(4194, () => {}, async (c) => {
      const d = (name, body) => c.post(`/api/dm/${name}`, body || {});
      const first = await d("syncwanted");
      assert(first.wanted === false, `Chats not open: nothing is due: ${JSON.stringify(first)}`);
      const offWhy = (await d("getsync")).arrivals;
      assert(offWhy.on === false && offWhy.off_reason === "pollen_not_connected", `with no Pollen code, the page hears why live arrivals are off: ${JSON.stringify(offWhy)}`);
      await d("listitems", { filter: "all", light: true }); // she opens Chats
      const due = await d("syncwanted");
      assert(due.wanted === true && typeof due.asked_at === "string", `with Chats open, a pull is due: ${JSON.stringify(due)}`);
      assert((await d("syncwanted")).asked_at === due.asked_at, "checking in again while it runs asks nothing new");
      await d("confirmsync", { ok: true, asked_at: due.asked_at, imported: 1, updated: 0, skipped: 0, detail: "" });
      assert((await d("syncwanted")).wanted === false, "right after a pull, nothing is due");
      await wait(1300);
      await d("listitems", { filter: "all", light: true });
      assert((await d("syncwanted")).wanted === true, "once the last pull is old enough and Chats is still open, the next one is due");
    }, { COVER_REVIEW_DM_PULL_MS: "1000" });
  });
  await check("v1.40 Chats: a second server copy on the same data knows Chats is open, so her Muse's check-in can land on either (room #1511)", async () => {
    await withCopy(4194, () => {}, async (c) => {
      await c.post("/api/dm/listitems", { filter: "all", light: true }); // she opens Chats on this copy
      const at = "http://localhost:4193";
      owners.set(new URL(at).origin, "smoke_owner");
      tokens.delete(new URL(at).origin);
      const other = spawn("node", ["server/index.js"], { env: { ...process.env, PORT: "4193", COVER_REVIEW_NO_UPDATE_LOOP: "1", COVER_REVIEW_DATA_DIR: c.dir,
        COVER_REVIEW_POLLEN_SYNC_MS: "3600000", COVER_REVIEW_DM_PULL_MS: "1000" }, stdio: "ignore" });
      try {
        for (let i = 0; i < 50; i++) { try { if ((await fetch(`${at}/api/health`)).ok) break; } catch {} await wait(200); }
        const due = await (await fetch(`${at}/api/dm/syncwanted`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })).json();
        assert(due.wanted === true, `the other copy never saw the light read, yet a pull is due: ${JSON.stringify(due)}`);
      } finally { other.kill(); }
    }, { COVER_REVIEW_DM_PULL_MS: "1000" });
  });
  await check("v1.40 Chats: drafting ahead is off until she turns it on; then new comments and her opened post's comments wait for a draft, and nothing of hers is touched (room #1521)", async () => {
    await withCopy(4194, () => {}, async (c) => {
      const d = (name, body) => c.post(`/api/dm/${name}`, body || {});
      const comment = (id, media, words, extra = {}) => d("importitem", { kind: "comment", source: "live", comment_id: id, sender: `fan.${id}`,
        incoming_text: words, media_id: media, media_permalink: `https://www.instagram.com/p/${media}/`, media_preview_url: `https://example.com/${media}.jpg`, ...extra });
      assert((await d("getdraftahead")).on === false, "off by default");
      const before = await comment("ca-1", "post-a", "love this look");
      const wantedIds = async () => (await d("draftswanted")).items.map((i) => i.id);
      assert(!(await wantedIds()).includes(before.id), "with it off, a new comment waits for nobody");
      assert((await d("draftpost", { media_id: "post-a" })).wanted === 0, "with it off, opening a post asks nothing");
      const done = await comment("ca-2", "post-a", "so pretty");
      await d("generatedraft", { id: done.id, mode: "listening" });
      await d("savedraft", { id: done.id, draft_text: "thank you angel" });
      await d("savereview", { id: done.id, verdict: "approved", revision_text: "thank you angel", feedback: "" });
      assert((await d("setdraftahead", { on: "yes" })).error, "on must be true or false");
      assert((await d("setdraftahead", { on: true })).on === true && (await d("getdraftahead")).on === true, "she turns it on, and it stays on");
      const fresh = await comment("ca-3", "post-a", "so hot omg");
      const asked = (await d("draftswanted")).items.find((i) => i.id === fresh.id);
      assert(asked, "with it on, a new comment waits for a draft as it comes in");
      assert(asked.prompt.includes("Who they are to her:") && asked.prompt.includes("thank you angel") && asked.prompt.includes("Replies already on this post")
        && asked.prompt.includes("never the same line as another reply"), `its prompt knows the post and her approved tone: ${asked.prompt.slice(-600)}`);
      assert((await wantedIds()).includes(before.id), "turning it on asks for the older draft-less comment too (part 36: it keeps 10 waiting)");
      const open = await d("draftpost", { media_id: "post-a" });
      assert(open.on === true && open.wanted === 0, `opening the post finds nothing left to ask for: ${JSON.stringify(open)}`);
      const kept = (await d("listitems", { filter: "all" })).items.find((i) => i.id === done.id);
      assert(kept.draft_text === "thank you angel" && kept.verdict === "approved" && kept.draft_wanted === false, "her approved one is untouched");
      await d("setdraftahead", { on: false });
      const later = await comment("ca-4", "post-b", "hi");
      assert(!(await wantedIds()).includes(later.id), "turned off, new comments wait for nobody again");
    });
  });
  await check("v1.40 Chats: a comment whose thread ends on her Instagram reply is answered; an untouched draft is cleared, a reviewed one can't send, and their new reply reopens it (room #1528)", async () => {
    await withCopy(4194, () => {}, async (c) => {
      const d = (name, body) => c.post(`/api/dm/${name}`, body || {});
      const t = (min) => new Date(Date.now() - min * 60_000).toISOString();
      const base = (id, thread, extra = {}) => d("importitem", { kind: "comment", source: "live", comment_id: id, sender: "dan.fan", incoming_text: "dangerous lil bounce",
        media_id: "post-r", media_permalink: "https://www.instagram.com/p/r/", media_preview_url: "https://example.com/r.jpg", needs_reply: true, thread_messages: thread, ...extra });
      const them = { from: "them", kind: "text", text: "dangerous lil bounce", at: t(60) };
      const mine = { from: "me", kind: "text", text: "@dan.fan haha", at: t(50) };
      const item = async (id) => (await d("listitems", { filter: "all" })).items.find((i) => i.id === id);
      const a = await base("cr-1", [them]);
      await d("generatedraft", { id: a.id, mode: "listening" });
      await d("savedraft", { id: a.id, draft_text: "stale draft" });
      await base("cr-1", [them, mine]);
      let x = await item(a.id);
      assert(x.needs_reply === false && x.draft_text === null && x.draft_wanted === false && typeof x.answered_on_instagram_at === "string",
        `her Instagram reply answers it and clears the draft she never touched: ${JSON.stringify({ n: x.needs_reply, d: x.draft_text, a: x.answered_on_instagram_at })}`);
      const b = await base("cr-2", [them]);
      await d("generatedraft", { id: b.id, mode: "listening" });
      await d("savedraft", { id: b.id, draft_text: "my reviewed one" });
      await d("savereview", { id: b.id, verdict: "approved", revision_text: "my reviewed one", feedback: "" });
      await base("cr-2", [them, mine]);
      x = await item(b.id);
      assert(x.draft_text === "my reviewed one" && x.needs_reply === false, "a draft she reviewed stays for her to see");
      const refused = await (await fetch("http://localhost:4194/api/dm/publishitem", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: b.id, revision_text: "my reviewed one", verdict: "approved" }) }));
      assert(refused.status === 409 && /already replied/.test((await refused.json()).error), "Send refuses a draft on a comment she already answered on Instagram");
      await base("cr-2", [them, mine, { from: "them", kind: "text", text: "you are trouble", at: t(5) }]);
      x = await item(b.id);
      assert(x.needs_reply === true && x.answered_on_instagram_at === null, "their new reply after hers makes it need a reply again");
      const c2 = await base("cr-3", [them, mine]);
      x = await item(c2.id);
      assert(x.needs_reply === false && x.thread_messages.at(-1).from === "me", "a comment that comes in already answered never shows as needing a reply");
    });
  });
  await check("v1.40 Chats: an empty poll keeps the last catch-up's counts, and totals add up everything taken (room #1550)", async () => {
    hive.inboxOn = true;
    try {
      await withCopy(4194, () => {}, async (c) => {
        const conn = await c.post("/api/connectors/pollen", { code: hive.code });
        assert(conn.ok === true, `Pollen is connected on the copy: ${JSON.stringify(conn).slice(0, 160)}`);
        await c.post("/api/dm/listitems", { filter: "all", light: true });
        let a;
        for (let i = 0; i < 20; i++) { await wait(150); a = (await c.post("/api/dm/getsync")).arrivals; if (a.last_result?.comments_new) break; }
        assert(a.last_result?.comments_new === 1 && a.totals?.comments_new === 1 && typeof a.last_result_at === "string", `the catch-up's counts are kept: ${JSON.stringify(a)}`);
        const firstCheck = a.checked_at;
        await wait(450);
        await c.post("/api/dm/listitems", { filter: "all", light: true });
        let b;
        for (let i = 0; i < 20; i++) { await wait(150); b = (await c.post("/api/dm/getsync")).arrivals; if (b.checked_at !== firstCheck) break; }
        assert(b.checked_at !== firstCheck, "a second poll ran");
        assert(b.last_result.comments_new === 1 && b.last_result_at === a.last_result_at && b.totals.comments_new === 1, `an empty poll keeps them: ${JSON.stringify(b)}`);
      }, { COVER_REVIEW_BEE_HIVE_URL: `${hiveBase}/api/public/cover-review`, COVER_REVIEW_ARRIVALS_MS: "300", COVER_REVIEW_PHOTO_ORIGINS: hiveBase });
    } finally { hive.inboxOn = false; }
  });
  await check("v1.40 Chats: her own Instagram reply from the Bee Hive joins its comment's thread and answers it, never as a comment of its own (room #1555)", async () => {
    const saved = hive.inbox;
    const t = (min) => new Date(Date.now() - min * 60_000).toISOString();
    const ch = { platform: "instagram", handle: "smoke_ig" };
    hive.inbox = [
      { id: "r1", kind: "comment", story_reply: false, event_id: "c-par-1", at: t(30), text: "dangerous lil bounce", channel: ch,
        from: { id: "901", username: "dan.fan" }, media: { id: "m-par", permalink: "https://www.instagram.com/p/par/", preview_url: "https://example.com/par.jpg", caption: "Sunday" } },
      { id: "r2", kind: "comment", from_self: true, parent_id: "c-par-1", story_reply: false, event_id: "c-mine-1", at: t(20), text: "@dan.fan haha", channel: ch,
        from: { id: "100", username: "smoke_ig" }, media: { id: "m-par", permalink: null, preview_url: null, caption: null } },
      { id: "r3", kind: "comment", from_self: true, parent_id: "c-not-here", story_reply: false, event_id: "c-mine-2", at: t(10), text: "@someone hi", channel: ch,
        from: { id: "100", username: "smoke_ig" }, media: { id: "m-par", permalink: null, preview_url: null, caption: null } },
    ];
    hive.inboxOn = true;
    try {
      await withCopy(4194, () => {}, async (c) => {
        assert((await c.post("/api/connectors/pollen", { code: hive.code })).ok === true, "Pollen is connected on the copy");
        await c.post("/api/dm/listitems", { filter: "all", light: true });
        let a;
        for (let i = 0; i < 20; i++) { await wait(150); a = (await c.post("/api/dm/getsync")).arrivals; if (a.last_result?.comments_new) break; }
        assert(a.last_result.comments_new === 1 && a.last_result.replies_added === 1 && a.last_result.replies_waiting === 1, `counts: ${JSON.stringify(a.last_result)}`);
        assert(hive.lastInboxAsk?.self_replies === true, "it asks the Bee Hive for her own replies");
        const items = (await c.post("/api/dm/listitems", { filter: "all" })).items;
        const dan = items.find((i) => i.kind === "comment" && i.incoming_text === "dangerous lil bounce");
        assert(dan && dan.needs_reply === false && dan.thread_messages.at(-1).from === "me" && dan.thread_messages.at(-1).text === "@dan.fan haha"
          && typeof dan.answered_on_instagram_at === "string", `her reply joined the thread and answered it: ${JSON.stringify(dan || {}).slice(0, 300)}`);
        assert(!items.some((i) => /^@(dan\.fan haha|someone hi)$/.test(i.incoming_text)), "her replies never come in as comments");
        await wait(450);
        await c.post("/api/dm/listitems", { filter: "all", light: true });
        await wait(600);
        const again = (await c.post("/api/dm/listitems", { filter: "all" })).items.find((i) => i.id === dan.id);
        assert(again.thread_messages.filter((m) => m.from === "me").length === 1, "the same reply is added once");
      }, { COVER_REVIEW_BEE_HIVE_URL: `${hiveBase}/api/public/cover-review`, COVER_REVIEW_ARRIVALS_MS: "300", COVER_REVIEW_PHOTO_ORIGINS: hiveBase });
    } finally { hive.inboxOn = false; hive.inbox = saved; }
  });
  await check("v1.40 part28 the song row shows the hook's place in the song (Symphony #1698)", async () => {
    assert(hookRange({ songFile: "symphony:abc", songHook: { start: 42, end: 57.4 } }) === "0:42 to 0:57", "minutes and seconds");
    assert(hookRange({ songFile: "symphony:abc", songHook: { start: 125, end: 140 } }) === "2:05 to 2:20", "past a minute");
    assert(hookRange({ songFile: null, songHook: { start: 42, end: 57 } }) === "", "no clip, no range");
    assert(hookRange({ songFile: "x", songHook: { start: 57, end: 42 } }) === "", "a backwards range shows nothing");
    const item = await newItem("hook.png");
    const r = await postJson(`/api/items/${item.id}/edit`, { song: "The Sea - Blue Waves", songFile: "symphony:abc123", songHook: { start: 42, end: 57 } });
    assert(r.item.songHook?.start === 42 && r.item.songHook?.end === 57, `the hook is kept with the clip: ${JSON.stringify(r.item.songHook)}`);
  });
  await check("v1.40 part31 Symphony's scored pick: reasons from its rubric, the score is how many fired, and it drops with the song (Symphony #1706)", async () => {
    const item = await newItem("sym-score.png");
    await postJson(`/api/items/${item.id}/edit`, { song: "The Sea - Blue Waves" });
    const r = await postJson(`/api/items/${item.id}/symphony`, { score: 3, reasons: [{ n: 5, detail: "a beach at dusk, the song's shoreline" }, { n: 1, detail: "both say let it go" }, { n: 8, detail: "the clip is the chorus" }],
      hook: { start: 42, end: 57 }, clip: "symphony:the-sea--blue-waves" });
    const p = r.item.symphony;
    assert(p.score === 3 && p.max === 10 && p.reasons.map((x) => x.n).join() === "1,5,8" && p.reasons[0].label === "Meaning" && p.song === "The Sea - Blue Waves" && p.hook.start === 42,
      `stored in rubric order with labels: ${JSON.stringify(p)}`);
    const shown = symphonyPick(r.item);
    assert(shown.score === 3 && shown.reasons.length === 3 && shown.text === null, "the badge reads the scored pick");
    assert(symphonyPick({ ...r.item, song: "Other - Song" }) === null, "a changed song drops it");
    assert(symphonyPick({ song: "A - B", why: { source: "symphony", text: "old reason", song: "A - B" } }).text === "old reason", "an older Symphony why still shows, with no score");
    assert(SYMPHONY_REASONS.length === 10 && SYMPHONY_REASONS[9] === "Season", "the rubric has ten reasons");
    const bad = async (body, why) => {
      const res = await fetch(`${base}/api/items/${item.id}/symphony`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      assert(res.status === 400, `${why}: ${res.status}`);
    };
    await bad({ reasons: [] }, "no reasons");
    await bad({ score: 2, reasons: [{ n: 1, detail: "x" }] }, "a score that isn't the count");
    await bad({ reasons: [{ n: 1, detail: "x" }, { n: 1, detail: "y" }] }, "the same reason twice");
    await bad({ reasons: [{ n: 11, detail: "x" }] }, "a reason off the rubric");
    await bad({ reasons: [{ n: 2, detail: "" }] }, "a reason with no detail");
    const off = await fetch(`${base}/api/items/${item.id}/symphony`, { method: "DELETE" });
    assert(!(await off.json()).item.symphony, "it can be cleared");
  });
  await check("v1.40 part32 Shuffle steps through Symphony's top pick and 3 backups, highest score first (Arjang #1741 item 4)", async () => {
    const item = await newItem("sym-rank.png");
    await postJson(`/api/items/${item.id}/edit`, { song: "The Sea - Blue Waves" });
    const rs = (k) => Array.from({ length: k }, (_, i) => ({ n: i + 1, detail: `reason ${i + 1}` }));
    const r = await postJson(`/api/items/${item.id}/symphony`, { reasons: rs(7), clip: "symphony:the-sea--blue-waves", hook: { start: 42, end: 57 }, clipWhy: "The chorus, where the replay peaks.", backups: [
      { song: "Night Owls - Slow Night", reasons: rs(3), clip: "symphony:night--slow-night", hook: { start: 10, end: 25 }, clipWhy: "The bridge, the quiet part." },
      { song: "Dawn - Early Light", reasons: rs(5), spotifyUrl: "https://open.spotify.com/track/abc" },
      { song: "Tide - Pull", reasons: rs(4), clip: "symphony:tide--pull", hook: { start: 60, end: 75 } }] });
    assert(symphonyPick(r.item).clipWhy === "The chorus, where the replay peaks.", "the top pick's clip why shows");
    assert(rankedPicks(r.item).map((x) => x.reasons.length).join() === "7,5,4,3", `ranked by score: ${rankedPicks(r.item).map((x) => x.reasons.length)}`);
    const shuffle = async () => (await postJson(`/api/items/${item.id}/edit`, { shuffleSong: true })).item;
    let x = await shuffle();
    assert(x.song === "Dawn - Early Light" && x.songFile === null && x.songSpotifyUrl === "https://open.spotify.com/track/abc" && symphonyPick(x).score === 5, `second: ${x.song} ${symphonyPick(x)?.score}`);
    x = await shuffle();
    assert(x.song === "Tide - Pull" && x.songFile === "symphony:tide--pull" && x.songHook?.start === 60 && symphonyPick(x).score === 4, `third: ${x.song}`);
    x = await shuffle();
    assert(x.song === "Night Owls - Slow Night" && symphonyPick(x).score === 3 && symphonyPick(x).clipWhy === "The bridge, the quiet part.", `fourth: ${x.song}`);
    x = await shuffle();
    assert(x.song === "The Sea - Blue Waves" && x.songFile === "symphony:the-sea--blue-waves" && symphonyPick(x).score === 7, `back to the top: ${x.song}`);
    const bad = async (body, why) => {
      const res = await fetch(`${base}/api/items/${item.id}/symphony`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      assert(res.status === 400, `${why}: ${res.status}`);
    };
    await bad({ reasons: rs(2), backups: [{ song: "The Sea - Blue Waves", reasons: rs(1) }] }, "a backup that repeats the pick");
    await bad({ reasons: rs(2), backups: [1, 2, 3, 4].map((k) => ({ song: `S${k} - T`, reasons: rs(1) })) }, "more than 3 backups");
    await bad({ reasons: rs(2), backups: [{ reasons: rs(1) }] }, "a backup with no song");
  });
  await check("v1.40 Covers: Symphony's badge shows only for its own reasoning on the song it judged, and drops when the song changes (room #1567)", async () => {
    const item = await newItem("sym-why.png");
    await postJson(`/api/items/${item.id}/edit`, { song: "Sabrina Carpenter - Espresso" });
    const said = await postJson(`/api/items/${item.id}/why`, { text: "Lyric/meaning: the hook fits the photo.", source: "symphony" });
    assert(said.item.why.source === "symphony" && said.item.why.song === "Sabrina Carpenter - Espresso", `the claim keeps the song it judged: ${JSON.stringify(said.item.why)}`);
    assert(symphonyWhy(said.item)?.text.startsWith("Lyric/meaning"), "the badge shows for that song");
    assert(symphonyWhy({ ...said.item, song: "sabrina carpenter  -  ESPRESSO!" }), "spacing and case don't matter");
    assert(symphonyWhy({ ...said.item, song: "Gorillaz - Feel Good Inc." }) === null, "a changed song drops the badge");
    assert(symphonyWhy({ ...said.item, why: { ...said.item.why, source: "" } }) === null, "a reason that isn't Symphony's shows no badge");
    assert(symphonyWhy({ ...said.item, why: { ...said.item.why, song: undefined } }) === null, "a Symphony reason with no song on record shows no badge");
  });
  await check("v1.40 Chats: her reply sent again with its posted time is re-timed, and the comment re-settles (room #1575)", async () => {
    const saved = hive.inbox;
    const t = (min) => new Date(Date.now() - min * 60_000).toISOString();
    const ch = { platform: "instagram", handle: "smoke_ig" };
    const reply = (at) => ({ id: "rt", kind: "comment", from_self: true, parent_id: "c-rt-1", story_reply: false, event_id: "c-mine-rt", at, text: "@fan.rt haha",
      channel: ch, from: { id: "100", username: "smoke_ig" }, media: { id: "m-rt", permalink: null, preview_url: null, caption: null } });
    hive.inbox = [reply(t(1))]; // first sent with the time the Bee Hive got it
    hive.inboxOn = true;
    try {
      await withCopy(4194, () => {}, async (c) => {
        assert((await c.post("/api/connectors/pollen", { code: hive.code })).ok === true, "Pollen is connected on the copy");
        const made = await c.post("/api/dm/importitem", { kind: "comment", source: "live", comment_id: "c-rt-1", sender: "fan.rt", incoming_text: "so cute",
          media_id: "m-rt", media_permalink: "https://www.instagram.com/p/rt/", media_preview_url: "https://example.com/rt.jpg", needs_reply: true,
          thread_messages: [{ from: "them", kind: "text", text: "so cute", at: t(60) }, { from: "them", kind: "text", text: "you there?", at: t(30) }] });
        const read = async () => (await c.post("/api/dm/listitems", { filter: "all" })).items.find((i) => i.id === made.id);
        await c.post("/api/dm/listitems", { filter: "all", light: true });
        let x;
        for (let i = 0; i < 20; i++) { await wait(150); x = await read(); if (x.thread_messages.some((m) => m.from === "me")) break; }
        assert(x.thread_messages.at(-1).from === "me" && x.needs_reply === false, "with the wrong time her reply sorts last and hides their later message");
        hive.inbox = [reply(t(1)), reply(t(50))]; // sent again with the time she posted it
        await wait(450);
        await c.post("/api/dm/listitems", { filter: "all", light: true });
        for (let i = 0; i < 20; i++) { await wait(150); x = await read(); if (x.thread_messages.at(-1).from === "them") break; }
        assert(x.thread_messages.map((m) => m.text).join("|") === "so cute|@fan.rt haha|you there?", `ordered by posted time: ${x.thread_messages.map((m) => m.text).join("|")}`);
        assert(x.needs_reply === true && x.answered_on_instagram_at === null, "their later message needs her again");
        assert(x.thread_messages.filter((m) => m.from === "me").length === 1, "still one copy of her reply");
        const a = (await c.post("/api/dm/getsync")).arrivals;
        assert(a.last_result.replies_retimed === 1, `counted as re-timed: ${JSON.stringify(a.last_result)}`);
      }, { COVER_REVIEW_BEE_HIVE_URL: `${hiveBase}/api/public/cover-review`, COVER_REVIEW_ARRIVALS_MS: "300", COVER_REVIEW_PHOTO_ORIGINS: hiveBase });
    } finally { hive.inboxOn = false; hive.inbox = saved; }
  });
  await check("v1.40 part23 Chats: a connected voice endpoint drafts her DMs, and her Muse takes over when it fails (room #1649 to #1652)", async () => {
    await withCopy(4298, () => {}, async (c) => {
      assert((await c.get("/api/connectors/voice")).connected === false, "off until connected");
      const bad = await fetch("http://localhost:4298/api/connectors/voice", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: "ftp://nope" }) });
      assert(bad.status === 400, `a bad address is refused: ${bad.status}`);
      const on = await c.post("/api/connectors/voice", { url: `${hiveBase}/functions/v1/damiana-voice` });
      assert(on.connected === true && /^[0-9a-f]{64}$/.test(on.key_sha256) && !("key" in on), `only the key's hash comes back: ${JSON.stringify(on)}`);
      assert(!JSON.stringify(await c.post("/api/dm/getsync")).includes('"key"'), "getsync never shows the key");
      hive.voiceKeyHash = on.key_sha256;
      const thread = [{ from: "them", kind: "text", text: "hiii", at: new Date(Date.now() - 600000).toISOString() },
        { from: "me", kind: "text", text: "heyyy", at: new Date(Date.now() - 500000).toISOString() },
        { from: "them", kind: "share_reel", text: "", at: new Date(Date.now() - 400000).toISOString() },
        { from: "them", kind: "text", text: "you around tonight?", at: new Date(Date.now() - 300000).toISOString() }];
      const made = await c.post("/api/dm/importitem", { kind: "dm", sender: "fan.v", incoming_text: "you around tonight?", thread_id: "v-1", thread_messages: thread,
        following: true, follows_her: true });
      const calls = hive.voiceCalls;
      await c.post("/api/dm/generatedraft", { id: made.id, mode: "dm" });
      const read = async () => (await c.post("/api/dm/listitems", { filter: "all" })).items.find((i) => i.id === made.id);
      let x;
      for (let i = 0; i < 30; i++) { await wait(100); x = await read(); if (x.draft_text) break; }
      assert(x.draft_text === "heyy\nwhat u up to" && x.draft_engine === "damiana-voice 1" && x.draft_wanted === false && x.voice_stale === false,
        `the endpoint's bubbles are her draft: ${JSON.stringify({ t: x.draft_text, e: x.draft_engine, w: x.draft_wanted })}`);
      assert(hive.voiceCalls === calls + 1, "asked once");
      const sent = hive.lastVoice;
      assert(JSON.stringify(Object.keys(sent).sort()) === JSON.stringify(["about", "fan_name", "intent", "messages", "mode"]) && sent.fan_name === "fan.v" && sent.mode === "dm",
        `only the mode, the thread, what she asked, their name and who they are: ${Object.keys(sent)}`);
      assert(sent.intent.variant === "fresh" && sent.intent.direction === null, `a fresh draft: ${JSON.stringify(sent.intent)}`);
      assert(sent.about === "she follows them, they follow her.", `about: ${sent.about}`);
      assert(sent.messages.map((m) => `${m.role}:${m.text}`).join("|") === "fan:hiii|her:heyyy|fan:[shared a reel]|fan:you around tonight?", `oldest first, ending on them: ${JSON.stringify(sent.messages)}`);
      // Her verdict on the endpoint's draft goes back to it, once (part 24).
      hive.voiceFeedback = [];
      await c.post("/api/dm/savereview", { id: made.id, revision_text: "heyy\nwhat u up to tonight", verdict: "edited" });
      for (let i = 0; i < 20 && !hive.voiceFeedback.length; i++) await wait(100);
      const fb = hive.voiceFeedback[0];
      assert(fb && fb.verdict === "edited" && fb.final === "heyy\nwhat u up to tonight" && fb.draft === "heyy\nwhat u up to" && fb.engine === "damiana-voice 1"
        && fb.mode === "dm" && fb.messages.at(-1).role === "fan" && fb.messages.length <= 6, `feedback: ${JSON.stringify(fb)}`);
      await c.post("/api/dm/savereview", { id: made.id, revision_text: "heyy\nwhat u up to tonight", verdict: "edited" });
      await wait(300);
      assert(hive.voiceFeedback.length === 1, "the same verdict and text go back once");
      // A draft she throws away for a new one goes back as rejected (part 25). A fresh one from the endpoint first.
      const made2 = await c.post("/api/dm/importitem", { kind: "dm", sender: "fan.w", incoming_text: "you around tonight?", thread_id: "v-2", thread_messages: thread });
      await c.post("/api/dm/generatedraft", { id: made2.id, mode: "dm" });
      for (let i = 0; i < 30; i++) { await wait(100); if ((await c.post("/api/dm/listitems", { filter: "all" })).items.find((i2) => i2.id === made2.id).draft_engine) break; }
      await c.post("/api/dm/generatedraft", { id: made2.id, mode: "dm", variant: "again" });
      for (let i = 0; i < 20 && hive.voiceFeedback.length < 2; i++) await wait(100);
      const rj = hive.voiceFeedback[1];
      assert(rj && rj.verdict === "rejected" && rj.final === "" && rj.draft === "heyy\nwhat u up to", `thrown away: ${JSON.stringify(rj)}`);
      for (let i = 0; i < 30; i++) { await wait(100); if (!(await c.post("/api/dm/listitems", { filter: "all" })).items.find((i2) => i2.id === made2.id).draft_wanted) break; }
      // A draft with her direction goes too, with what she asked (part 33).
      await c.post("/api/dm/generatedraft", { id: made.id, mode: "dm", variant: "sharper", direction: "make it flirty" });
      for (let i = 0; i < 30 && hive.voiceCalls < calls + 4; i++) await wait(100);
      assert(hive.voiceCalls === calls + 4 && hive.lastVoice.intent.variant === "sharper" && hive.lastVoice.intent.direction === "make it flirty",
        `a directed draft goes with her intent: ${JSON.stringify(hive.lastVoice?.intent)}`);
      for (let i = 0; i < 30; i++) { await wait(100); if (!(await read()).draft_wanted) break; }
      await c.post("/api/dm/savedraft", { id: made.id, draft_text: "muse draft" });
      await c.post("/api/dm/savereview", { id: made.id, revision_text: "muse draft", verdict: "approved" });
      await wait(300);
      assert(hive.voiceFeedback.length === 2, "a verdict on her Muse's draft isn't sent");
      // The endpoint fails: her Muse gets it.
      hive.voiceFail = true;
      await c.post("/api/dm/generatedraft", { id: made.id, mode: "dm", variant: "again" });
      for (let i = 0; i < 30; i++) { await wait(100); if ((await c.post("/api/dm/getsync")).voice.fell_back === 1) break; }
      const st = (await c.post("/api/dm/getsync")).voice;
      assert(st.fell_back === 1 && st.drafted === 4 && /502|fallback/.test(st.last_error), `the failure is counted: ${JSON.stringify(st)}`);
      assert((await c.post("/api/dm/draftswanted")).items.some((i) => i.id === made.id), "after a failure her Muse drafts it");
      x = await read();
      assert(x.draft_text === "muse draft" && x.draft_wanted === true && x.draft_engine === null, "the last draft stays until the new one lands");
      hive.voiceFail = false;
      // A comment stays with her Muse.
      const cm = await c.post("/api/dm/importitem", { kind: "comment", source: "live", comment_id: "c-v-1", sender: "fan.c", incoming_text: "so cute", media_id: "m-v",
        media_permalink: "https://www.instagram.com/p/v/", media_preview_url: "https://example.com/v.jpg", needs_reply: true });
      const before = hive.voiceCalls;
      await c.post("/api/dm/generatedraft", { id: cm.id, mode: "listening" });
      await wait(400);
      assert(hive.voiceCalls === before, "comments aren't sent to the endpoint");
      assert((await c.get("/api/connectors/voice")).connected === true, "still connected");
      const off = await fetch("http://localhost:4298/api/connectors/voice", { method: "DELETE" });
      assert((await off.json()).connected === false, "disconnect turns it off");
    }, { COVER_REVIEW_VOICE_ORIGINS: hiveBase });
    hive.voiceKeyHash = null;
  });
  await check("v1.40 part30 Chats: draftpreview answers the draft prompt for a thread that isn't in her inbox, and writes nothing (room #1708, #1713)", async () => {
    const before = (await dm("listitems", { filter: "all" })).items.length;
    const r = await dm("draftpreview", { mode: "dm", messages: [{ role: "fan", text: "hiii" }, { role: "her", text: "heyyy" }, { role: "fan", text: "what are u up to" }] });
    assert(typeof r.system === "string" && /Them: hiii\nthe creator: heyyy\nThem: what are u up to/.test(r.prompt) && /Their message: what are u up to/.test(r.prompt) && /^v[0-9a-f]{8}$/.test(r.voice_version),
      `the prompt carries the thread: ${r.prompt?.slice(0, 300)}`);
    assert((await dm("listitems", { filter: "all" })).items.length === before, "no row was made");
    const bad = async (body, why) => {
      const res = await fetch(`${base}/api/dm/draftpreview`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      assert(res.status === 400, `${why}: ${res.status}`);
    };
    await bad({ messages: [] }, "no messages");
    await bad({ messages: [{ role: "fan", text: "hi" }, { role: "her", text: "hey" }] }, "ending on her");
    await bad({ messages: [{ role: "bot", text: "hi" }] }, "a made-up role");
    await bad({ mode: "comment", messages: [{ role: "fan", text: "hi" }] }, "only dm for now");
  });
  await check("v1.40 part35 Chats: Draft DMs ahead keeps 10 DM drafts waiting, newest first, and drafts the next one as each leaves (room #1778)", async () => {
    await withCopy(4196, () => {}, async (c) => {
      const d = (name, body) => c.post(`/api/dm/${name}`, body || {});
      const t = (min) => new Date(Date.now() - min * 60_000).toISOString();
      const chat = (n, extra = {}) => d("importitem", { kind: "dm", source: "live", sender: `ahead.${n}`, incoming_text: `hey ${n}`, thread_id: `ahead-${n}`,
        folder: "primary", needs_reply: true, thread_messages: [{ from: "them", kind: "text", text: `hey ${n}`, at: t(n) }], ...extra });
      const ids = [];
      for (let n = 1; n <= 13; n++) ids.push((await chat(n)).id); // ahead.1 is the newest
      const theirs = await d("importitem", { kind: "dm", source: "live", sender: "ahead.mine", incoming_text: "hey", thread_id: "ahead-mine", folder: "primary",
        thread_messages: [{ from: "them", kind: "text", text: "hey", at: t(3) }, { from: "me", kind: "text", text: "heyy", at: t(0.5) }] });
      await d("dismissitem", { id: ids[1] }); // ahead.2, newest but one, dismissed
      const wantedIds = async () => (await d("draftswanted")).items.filter((i) => i.kind === "dm").map((i) => i.id);
      const g = await d("getdraftaheaddms");
      assert(g.on === false && g.keep === 10, `off by default: ${JSON.stringify(g)}`);
      assert((await wantedIds()).length === 0, "with it off, no DM waits for a draft");
      assert((await d("setdraftaheaddms", { on: "yes" })).error, "on must be true or false");
      const on = await d("setdraftaheaddms", { on: true });
      assert(on.on === true && on.wanted === 10, `turning it on asks for 10 right away: ${JSON.stringify(on)}`);
      const first = await wantedIds();
      const expect = [0, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((i) => ids[i]);
      assert(first.length === 10 && expect.every((id) => first.includes(id)), `the 10 newest that need a reply: ${first} vs ${expect}`);
      assert(!first.includes(ids[1]) && !first.includes(theirs.id) && !first.includes(ids[11]), "not the dismissed one, not one ending on her, not the 11th");
      assert((await d("getdraftaheaddms")).waiting === 10, "10 waiting");
      await d("savedraft", { id: ids[0], draft_text: "heyyy you" });
      assert((await wantedIds()).length === 9 && !(await wantedIds()).includes(ids[11]), "a drafted one still waits for her, so no new ask");
      await d("savereview", { id: ids[0], verdict: "approved", revision_text: "heyyy you", feedback: "" });
      assert((await wantedIds()).includes(ids[11]), "she approved one, so the next in line is asked for");
      await d("dismissitem", { id: ids[2] });
      assert((await wantedIds()).includes(ids[12]) && !(await wantedIds()).includes(ids[2]), "she dismissed one, so its ask is dropped and the next in line is asked for");
      assert((await d("getdraftaheaddms")).waiting === 10, "back to 10");
      await d("setdraftaheaddms", { on: false });
      const later = await chat(14, { thread_messages: [{ from: "them", kind: "text", text: "hi", at: t(0.2) }] });
      assert(!(await wantedIds()).includes(later.id), "turned off, nothing new is asked for");
      assert((await wantedIds()).includes(ids[12]), "and what was asked stays");
    });
  });
  await check("v1.40 part36 Chats: comments ahead are capped at 10 too, and stale waiting drafts are drafted again at night and on Refresh, with no score skip (room #1781, #1782, Rune #1806)", async () => {
    await withCopy(4196, () => {}, async (c) => {
      const d = (name, body) => c.post(`/api/dm/${name}`, body || {});
      const t = (min) => new Date(Date.now() - min * 60_000).toISOString();
      const comment = (n) => d("importitem", { kind: "comment", source: "live", comment_id: `cap-${n}`, sender: `fan.cap${n}`, incoming_text: `wow ${n}`,
        media_id: "post-cap", media_permalink: "https://www.instagram.com/p/cap/", media_preview_url: "https://example.com/cap.jpg", needs_reply: true,
        thread_messages: [{ from: "them", kind: "text", text: `wow ${n}`, at: t(n) }] });
      const wanted = async (kind) => (await d("draftswanted")).items.filter((i) => i.kind === kind).map((i) => i.id);
      const cs = [];
      for (let n = 1; n <= 12; n++) cs.push((await comment(n)).id);
      const on = await d("setdraftahead", { on: true });
      assert(on.wanted === 10 && on.keep === 10, `turning comments on asks for the 10 newest: ${JSON.stringify(on)}`);
      assert(!(await wanted("comment")).includes(cs[10]) && (await wanted("comment")).includes(cs[9]), "the 11th waits its turn");
      const late = await comment(0.5);
      assert(!(await wanted("comment")).includes(late.id), "a new one past the cap waits its turn too");
      await d("savedraft", { id: cs[0], draft_text: "thank u", mode: "listening" });
      await d("savereview", { id: cs[0], verdict: "needs_work", revision_text: "thanks babe", feedback: "not me" });
      assert((await wanted("comment")).includes(late.id), "she marked one needs work, so the newest in line is asked for");
      await d("setdraftahead", { on: false });

      // Freshness, on DMs: one from the voice endpoint, two from her Muse. No score skips a redraft (Rune #1806).
      const con = await c.post("/api/connectors/voice", { url: `${hiveBase}/functions/v1/damiana-voice` });
      hive.voiceKeyHash = con.key_sha256;
      const chat = (n, extra = {}) => d("importitem", { kind: "dm", source: "live", sender: `fresh.${n}`, incoming_text: `hey ${n}`, thread_id: `fresh-${n}`,
        folder: "primary", needs_reply: true, thread_messages: [{ from: "them", kind: "text", text: `hey ${n}`, at: t(5 + n) }], ...extra });
      const a = await chat(1);
      await d("setdraftaheaddms", { on: true });
      const read = async (id) => (await d("listitems", { filter: "all" })).items.find((i) => i.id === id);
      let x;
      for (let i = 0; i < 40; i++) { await wait(100); x = await read(a.id); if (x.draft_text) break; }
      assert(x.draft_engine === "damiana-voice 1", `the endpoint drafted it: ${JSON.stringify(await c.get("/api/connectors/voice"))} ${JSON.stringify(x.draft_wanted)}`);
      await fetch("http://localhost:4196/api/connectors/voice", { method: "DELETE" });
      const b = await chat(2);
      const cc = await chat(3);
      await d("listitems", { filter: "all" });
      assert((await wanted("dm")).includes(b.id) && (await wanted("dm")).includes(cc.id), "the other two wait for her Muse");
      await d("savedraft", { id: b.id, draft_text: "hey you" });
      await d("savedraft", { id: cc.id, draft_text: "hiii" });
      await d("savework", { id: cc.id, lines: [{ text: "hiii", approved: true }] });
      assert((await d("freshendrafts")).asked === 0, "nothing is stale yet");
      await d("savevoiceprofile", { sections: [{ title: "Openers", body: "Tease first" }] });
      assert((await d("freshendrafts")).asked === 2, "her voice moved on: both untouched drafts are asked again, the endpoint's too");
      const w = await wanted("dm");
      assert(w.includes(a.id) && w.includes(b.id) && !w.includes(cc.id), `never the one she worked on: ${w}`);
      assert((await read(b.id)).draft_text === "hey you", "the old draft shows until the new one lands");
      await d("savedraft", { id: a.id, draft_text: "heyy!!" });
      await d("savedraft", { id: b.id, draft_text: "hey you!!" });
      assert((await d("freshendrafts")).asked === 0, "redrafted under the live voice, nothing is stale");
      await d("updatethread", { id: a.id, thread_messages: [{ from: "them", kind: "text", text: "hey 1", at: t(6) }, { from: "them", kind: "text", text: "u there?", at: new Date(Date.now() + 1000).toISOString() }] });
      const moved = await d("freshendrafts");
      assert(moved.asked === 1 && (await wanted("dm")).includes(a.id), `a new message makes it stale: ${JSON.stringify(moved)}`);
      await d("savedraft", { id: a.id, draft_text: "here!!" });
      const sync = await d("requestsync");
      assert(!sync.error, `Refresh works: ${JSON.stringify(sync)}`);
      const r = await wanted("dm");
      assert(r.includes(a.id) && r.includes(b.id) && !r.includes(cc.id), `Refresh asks for every waiting draft fresh, never one she worked on: ${r}`);
      await d("setdraftaheaddms", { on: false });
    }, { COVER_REVIEW_VOICE_ORIGINS: hiveBase });
  });
  await check("v1.40 part38 Reorder: slides/arrange puts the carousel in her order, and the cover's photo can trade places with a slide (Arjang #1828)", async () => {
    const it = await newItem("reorder-cover.png");
    for (const name of ["two.png", "three.png", "four.png"]) {
      const form = new FormData();
      form.append("slide", new Blob([PNG_1PX], { type: "image/png" }), name);
      await fetch(`${base}/api/items/${it.id}/slides`, { method: "POST", body: form });
    }
    const order = (item) => item.slides.map((sl, at) => ({ ...sl, at })).filter((sl) => !sl.deletedAt).sort((a, b) => a.position - b.position).map((sl) => sl.at);
    const bad = async (ats, why) => {
      const r = await fetch(`${base}/api/items/${it.id}/slides/arrange`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ats }) });
      assert(r.status === 400, `${why}: ${r.status}`);
    };
    await bad([0, 1], "a photo left out");
    await bad([0, 0, 1], "a photo twice");
    await bad([0, 1, 7], "a photo that isn't there");
    let item = (await postJson(`/api/items/${it.id}/slides/arrange`, { ats: [2, 0, 1] })).item;
    assert(JSON.stringify(order(item)) === "[2,0,1]", `her order holds: ${JSON.stringify(order(item))}`);
    await postJson(`/api/items/${it.id}/slides/1/remove`, {});
    await bad([2, 0, 1], "a removed photo can't be placed");
    item = (await postJson(`/api/items/${it.id}/slides/arrange`, { ats: [0, 2] })).item;
    assert(JSON.stringify(order(item)) === "[0,2]", `a removed one stays out: ${JSON.stringify(order(item))}`);
    // A slide goes first: its photo and the cover's trade places through /photo, the way the page does it.
    const cover = item.imageUrl, two = item.slides[0].mediaUrl;
    await postJson(`/api/items/${it.id}/photo`, { mediaUrl: two });
    item = (await postJson(`/api/items/${it.id}/photo`, { slide: 0, mediaUrl: cover, mediaType: "image", title: "cover" })).item;
    assert(item.imageUrl === two && item.slides[0].mediaUrl === cover, "the photos traded places");
  });
  await check("v1.40 part39 the carousel's frame: 9:16 crops to fill 3:4, landscape photos get bars in a portrait frame, each photo can switch, and the bar color is hers (Arjang calls 16 to 18)", async () => {
    const { frameAspectOf, slideFitOf, placeInFrame, carouselPlace } = await import("../client/src/renderCover.js");
    assert(frameAspectOf(1080, 1920) === 0.75 && frameAspectOf(1080, 1350) === 0.8 && frameAspectOf(1600, 900) === 16 / 9, "a 9:16 cover sets 3:4; others keep their own shape");
    assert(slideFitOf({}, 0.75, 16 / 9) === "bars" && slideFitOf({}, 0.75, 9 / 16) === "fill" && slideFitOf({}, 0.75, 1) === "fill", "portrait frame: landscape gets bars, the rest fill");
    assert(slideFitOf({}, 4 / 3, 9 / 16) === "fill" && slideFitOf({ fit: "bars" }, 4 / 3, 9 / 16) === "bars" && slideFitOf({ fit: "fill" }, 0.75, 2) === "fill", "landscape frame fills; her pick wins");
    const crop = placeInFrame(1080, 1920, 0.75, "fill");
    assert(crop.src && crop.src.w === 1080 && crop.src.h === 1440 && crop.src.y === 240, `9:16 crops to the middle 3:4: ${JSON.stringify(crop)}`);
    const bars = placeInFrame(1600, 900, 0.75, "bars", "#112233");
    assert(bars.bars && bars.bars.w === 1 && Math.abs(bars.bars.h - 0.421875) < 1e-9 && bars.bars.color === "#112233", `16:9 sits whole in 3:4: ${JSON.stringify(bars)}`);
    assert(carouselPlace({ slides: [] }, null, { w: 1, h: 2 }, { w: 1, h: 2 }) === null, "no carousel, no frame");
    const it = await newItem("frame.png");
    const form = new FormData();
    form.append("slide", new Blob([PNG_1PX], { type: "image/png" }), "wide.png");
    await fetch(`${base}/api/items/${it.id}/slides`, { method: "POST", body: form });
    const fit = (body) => fetch(`${base}/api/items/${it.id}/slides/0/fit`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    assert((await fit({ fit: "stretch" })).status === 400, "only fill, bars or null");
    assert((await (await fit({ fit: "fill" })).json()).item.slides[0].fit === "fill", "she picks fill");
    assert(!("fit" in (await (await fit({ fit: null })).json()).item.slides[0]), "null goes back to the rule");
    const styled = (await postJson(`/api/items/${it.id}/style`, { barColor: "#ff3366" })).item;
    assert(styled.barColor === "#FF3366", `any color for the bars: ${styled.barColor}`);
    const next = await newItem("frame-next.png");
    assert(next.barColor === "#FF3366", `a new cover starts with her last bar color: ${next.barColor}`);
    await postJson(`/api/items/${it.id}/style`, { barColor: "#000000" });
  });
  await check("v1.40 part42 Pick by shape: each photo's ratio comes from its file's first bytes (Arjang's call 18)", async () => {
    const { sizeFromBuffer } = await import("../server/photoSize.js");
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x07, 0x80, 0x04, 0x38, 0x03, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const j = sizeFromBuffer(jpeg);
    assert(j && j.w === 1080 && j.h === 1920, `a JPEG's frame header: ${JSON.stringify(j)}`);
    const gif = Buffer.concat([Buffer.from("GIF89a"), Buffer.from([0x40, 0x01, 0xf0, 0x00]), Buffer.alloc(20)]);
    assert(JSON.stringify(sizeFromBuffer(gif)) === '{"w":320,"h":240}', "a GIF");
    assert(sizeFromBuffer(Buffer.from("not a photo at all, just words")) === null, "anything else is unknown");
    const it = await newItem("shape.png");
    const r = await postJson("/api/photos/aspects", { ids: [it.id, 999999] });
    assert(r.aspects[it.id] === "1:1" && r.aspects[999999] === null, `a 1 px PNG is square, a missing cover unknown: ${JSON.stringify(r)}`);
  });
  await check("v1.40 part44 New Reel's Match ranks photos by the cover's words, best first (Arjang #1846)", async () => {
    const cover = await newItem("kestrel.png");
    await postJson(`/api/items/${cover.id}/description`, { text: "golden hour beach sunset" });
    const a = await newItem("alpha.png"), b = await newItem("bravo.png");
    await postJson(`/api/items/${b.id}/description`, { text: "sunset on the beach" });
    const r = await postJson(`/api/items/${cover.id}/match`, { ids: [a.id, b.id, cover.id] });
    assert(r.ranked.length === 2 && r.ranked[0].id === b.id && r.ranked[0].score > r.ranked[1].score, `the one sharing words leads, the cover itself is left out: ${JSON.stringify(r)}`);
  });
  await check("v1.40 part45 a skip is shuffled back in, never within 25 swipes, and a decision or a skip counts as a swipe (Arjang #1916)", async () => {
    const { orderDeck } = await import("../server/deckOrder.js");
    const covers = Array.from({ length: 40 }, (_, i) => ({ id: i + 1 }));
    const held = { id: 99, skippedAt: 1, skipUntil: 30, skipJitter: 3 };
    const at = (swipes) => orderDeck({ passing: covers, waiting: [], skipped: [held, { id: 98, skippedAt: 2 }] }, { deckOrder: { order: "recent" }, deckSwipes: swipes }).map((i) => i.id);
    assert(at(5).indexOf(99) === 28, `25 swipes still owed, plus its spread: ${at(5).indexOf(99)}`);
    assert(at(30).indexOf(99) === 3, `once she's swiped 25, it's back at its spread: ${at(30).indexOf(99)}`);
    assert(at(5).at(-1) === 98, "a skip from before part 45 stays last");
    const it = await newItem("skip45.png");
    const r = await postJson(`/api/items/${it.id}/skip`, {});
    assert(r.gap === 25 && Number.isFinite(r.item.skipUntil) && Number.isFinite(r.item.skipJitter) && r.previous.skipUntil === null, `the skip's hold: ${JSON.stringify({ gap: r.gap, u: r.item.skipUntil, j: r.item.skipJitter, p: r.previous })}`);
    const other = await newItem("skip45-b.png");
    await postJson(`/api/items/${other.id}/decide`, { decision: "approved" });
    const again = await postJson(`/api/items/${it.id}/skip`, {});
    assert(again.item.skipUntil === r.item.skipUntil + 2, `a decision and a skip each count: ${again.item.skipUntil} vs ${r.item.skipUntil}`);
    const back = await postJson(`/api/items/${it.id}/unskip`, { previous: again.previous });
    assert(back.item.skipUntil === r.item.skipUntil, "Rewind puts the first hold back");
    const first = await postJson(`/api/items/${it.id}/unskip`, { previous: r.previous });
    assert(!("skipUntil" in first.item), "and then none, as before the first skip");
    const decided = await postJson(`/api/items/${it.id}/decide`, { decision: "approved" });
    assert(!("skipUntil" in decided.item), "a decision clears any hold");
    await postJson(`/api/items/${other.id}/decide`, { decision: "queue" });
  });
  await check("v1.40 part46 a random deck shows the covers Symphony checked first, shuffled, then the rest (Arjang #1922)", async () => {
    const { orderDeck } = await import("../server/deckOrder.js");
    const pick = { song: "A - B", reasons: [{ n: 1, detail: "x" }] };
    const passing = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, ...(i % 3 === 0 ? { symphony: pick } : {}) }));
    const waiting = [{ id: 50, symphony: pick }, { id: 51 }];
    const checked = (i) => Boolean(i.symphony);
    const out = orderDeck({ passing, waiting, skipped: [] }, { deckOrder: { order: "random", seed: 7 } }, { checked });
    const firstPlain = out.findIndex((i) => !checked(i));
    assert(out.slice(firstPlain).every((i) => !checked(i)), `every checked cover comes before the first unchecked one: ${out.map((i) => i.id)}`);
    assert(out.slice(0, firstPlain).length === 5 && out[4].id === 50, "the checked ones that pass come first, then the checked one still waiting");
    const recent = orderDeck({ passing, waiting, skipped: [] }, { deckOrder: { order: "recent" } }, { checked });
    assert(recent.map((i) => i.id).join() === [...passing, ...waiting].map((i) => i.id).join(), "recent is the queue's own order, as before");
  });
  await check("v1.40 part47 Reshuffle makes a new random order and a new spread for held skips, keeping their wait (Arjang #1928)", async () => {
    const it = await newItem("reshuffle.png");
    const s = await postJson(`/api/items/${it.id}/skip`, {});
    const r = await postJson("/api/settings/deck-order", { order: "random" });
    assert(r.order === "random" && r.respread >= 1, `the held skips get a new spread: ${JSON.stringify(r)}`);
    const again = (await (await fetch(`${base}/api/items`)).json()).items.find((i) => i.id === it.id);
    assert(again.skipUntil === s.item.skipUntil, "its 25-swipe wait stays");
    await postJson("/api/settings/deck-order", { order: "recent" });
    await postJson(`/api/items/${it.id}/decide`, { decision: "approved" });
  });
  await check("v1.40 part48 approved photos come back after 25 swipes as new copies with a new quote and song, never twice; Rejected never does (Arjang #1928, #1933, #1940, call 25)", async () => {
    await withCopy(4196, () => {}, async (c) => {
      const up = async (name) => {
        const form = new FormData();
        form.append("photos", new Blob([PNG_1PX], { type: "image/png" }), name);
        return (await (await fetch("http://localhost:4196/api/items/upload", { method: "POST", body: form })).json()).created[0];
      };
      const kept = await up("kept.png"), burnt = await up("burnt.png");
      await c.post(`/api/items/${kept.id}/edit`, { quote: "an old quote" });
      await c.post(`/api/items/${kept.id}/decide`, { decision: "approved" });
      await c.post(`/api/items/${burnt.id}/decide`, { decision: "rejected" });
      const queue = async () => (await c.get("/api/items")).items;
      assert(!(await queue()).some((i) => i.returnOf === kept.id), "not before 25 swipes");
      const fill = [];
      for (let n = 0; n < 26; n++) fill.push(await up(`fill-${n}.png`));
      for (const f of fill.slice(0, 25)) await c.post(`/api/items/${f.id}/decide`, { decision: "approved" });
      const list = await queue();
      const back = list.find((i) => i.returnOf === kept.id);
      assert(back && back.status === "queue" && back.id !== kept.id && back.quote !== "an old quote" && back.parentId === kept.id, `a new copy with a new quote: ${JSON.stringify(back).slice(0, 200)}`);
      assert(!list.some((i) => i.returnOf === burnt.id), "a rejected cover never comes back");
      const orig = (await c.get("/api/items?status=approved")).items.find((i) => i.id === kept.id);
      assert(orig.returned === true && orig.returnCopyId === back.id && typeof orig.approvedAt === "number", "the original stays in Approved, marked returned");
      assert((await queue()).filter((i) => i.returnOf === kept.id).length === 1, "one copy at a time");
      const photos = list.map((i) => i.imageUrl);
      assert(new Set(photos).size === photos.length, "no photo is in the queue twice");
      assert(fill.slice(0, 25).every((f) => !list.some((i) => i.returnOf === f.id)), "the ones approved fewer than 25 swipes ago wait their turn");
      const rej = (await c.get("/api/items?status=rejected")).items.find((i) => i.id === burnt.id);
      assert(rej.used === false && rej.burnsAt > Date.now() + 29 * 86400000, `a burnt cover says when it goes: ${JSON.stringify({ used: rej.used, burnsAt: rej.burnsAt })}`);
    }, { COVER_REVIEW_NO_RETURNS: "" });
  });
  await check("v1.40 part48 Rejected: Burnt covers are deleted 30 days after the burn, Used ones are kept, and the clock starts no earlier than the day it landed (Arjang #1933)", async () => {
    const day = 86400000, now = Date.now();
    const old = (id, extra) => ({ id, status: "rejected", decidedAt: now - 40 * day, title: `r${id}`, imageUrl: "https://example.com/x.jpg", ...extra });
    await withCopy(4196, (dir) => {
      writeFileSync(join(dir, "db.json"), JSON.stringify({ voiceSamples: [], nextId: 10, items: [old(1), old(2, { approvedAt: now - 50 * day }), old(3, { returnOf: 1 })] }));
      writeFileSync(join(dir, "settings.json"), JSON.stringify({ burnClockFrom: now - 35 * day }));
    }, async (c) => {
      const left = (await c.get("/api/items?status=rejected")).items.map((i) => i.id).sort();
      assert(JSON.stringify(left) === "[2,3]", `the burnt one is gone, the used ones stay: ${JSON.stringify(left)}`);
    });
    await withCopy(4196, (dir) => {
      writeFileSync(join(dir, "db.json"), JSON.stringify({ voiceSamples: [], nextId: 10, items: [old(1)] }));
    }, async (c) => {
      const left = (await c.get("/api/items?status=rejected")).items;
      assert(left.length === 1 && left[0].burnsAt > Date.now() + 29 * day, "a cover rejected before this landed gets the full 30 days from today");
    });
  });
  await check("v1.40 part50 Skipped is its own list, her folders pick covers by keywords, and Search keeps her keywords (Damiana via Rose #1989)", async () => {
    const a = await newItem("folder-a.png"), b = await newItem("folder-b.png");
    await postJson(`/api/items/${a.id}/description`, { text: "snowy porch with a cozy sweater" });
    await postJson(`/api/items/${b.id}/description`, { text: "beach sunset" });
    await postJson(`/api/items/${b.id}/skip`, {});
    const skipped = (await (await fetch(`${base}/api/items?status=skipped`)).json()).items;
    assert(skipped.some((i) => i.id === b.id) && skipped.every((i) => i.status === "queue" && i.skippedAt), "Skipped lists the covers waiting out a skip");
    const bad = await fetch(`${base}/api/folders`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "Empty" }) });
    assert(bad.status === 400, `a folder needs keywords: ${bad.status}`);
    const made = (await postJson("/api/folders", { name: "Cozy winter", keywords: "snowy, sweater, fireplace" })).folder;
    assert(made.id && made.count >= 1, `the folder counts its covers: ${JSON.stringify(made)}`);
    let inIt = (await (await fetch(`${base}/api/items?status=folder:${made.id}`)).json()).items;
    assert(inIt[0].id === a.id && !inIt.some((i) => i.id === b.id), "the cover matching two keywords leads; the beach isn't in it");
    const st = await (await fetch(`${base}/api/setup/status`)).json();
    assert(st.counts[`folder:${made.id}`] === inIt.length && typeof st.counts.skipped === "number" && st.folders.some((f) => f.id === made.id), "status counts the folder and Skipped");
    await postJson(`/api/items/${a.id}/decide`, { decision: "rejected" });
    inIt = (await (await fetch(`${base}/api/items?status=folder:${made.id}`)).json()).items;
    assert(!inIt.some((i) => i.id === a.id), "a Rejected cover leaves every folder");
    await postJson(`/api/items/${a.id}/decide`, { decision: "queue" });
    const edited = await (await fetch(`${base}/api/folders/${made.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ keywords: "sunset" }) })).json();
    assert(edited.folder.keywords === "sunset", "she can change its keywords");
    assert((await (await fetch(`${base}/api/folders/${made.id}`, { method: "DELETE" })).json()).ok, "and remove it");
    let k = await postJson("/api/search/keywords", { keyword: "Snowy" });
    k = await postJson("/api/search/keywords", { keyword: "sunset" });
    assert(JSON.stringify(k.keywords) === '["snowy","sunset"]', `saved keywords: ${JSON.stringify(k.keywords)}`);
    k = await (await fetch(`${base}/api/search/keywords?keyword=snowy`, { method: "DELETE" })).json();
    assert(JSON.stringify(k.keywords) === '["sunset"]', "its x removes it");
    const tags = await (await fetch(`${base}/api/search/tags`)).json();
    assert(["emotions", "things", "actions", "quotes", "songs"].every((g) => Array.isArray(tags[g])), `seed tags in groups: ${Object.keys(tags)}`);
    await postJson(`/api/items/${b.id}/decide`, { decision: "queue" });
  });
  await check("v1.40 part51 the page can ask for the latest song, pick and quote of the covers around her, so a pick shows up on its own (Damiana via Rose #1997)", async () => {
    const it = await newItem("fresh.png");
    const before = (await postJson("/api/items/fresh", { ids: [it.id, 999999] })).items;
    assert(before.length === 1 && before[0].id === it.id && before[0].symphony === null && "song" in before[0] && !("caption" in before[0]), `only the fields that matter, only covers that exist: ${JSON.stringify(before)}`);
    const pick = { song: "Bill Withers - Lovely Day", score: 1, reasons: [{ n: 1, detail: "the lyric fits" }] };
    const r = await fetch(`${base}/api/items/${it.id}/symphony`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pick) });
    assert(r.ok, `the pick lands: ${r.status} ${await r.text()}`);
    const after = (await postJson("/api/items/fresh", { ids: [it.id] })).items[0];
    assert(after.symphony && after.symphony.song === "Bill Withers - Lovely Day", `the next ask has it: ${JSON.stringify(after.symphony)}`);
    const many = await postJson("/api/items/fresh", { ids: Array.from({ length: 40 }, (_, i) => i + 1) });
    assert(many.items.length <= 20, "at most 20 at a time");
  });
  await check("v1.40 part52 a returning copy starts with no Symphony record and a song that isn't the one it had, for Symphony to score by its own id (Symphony #2003)", async () => {
    await withCopy(4203, () => {}, async (c) => {
      const up = async (name) => {
        const form = new FormData();
        form.append("photos", new Blob([PNG_1PX], { type: "image/png" }), name);
        return (await (await fetch("http://localhost:4203/api/items/upload", { method: "POST", body: form })).json()).created[0];
      };
      const src = await up("src.png");
      await c.post(`/api/items/${src.id}/edit`, { song: "Van Morrison - Into the Mystic" });
      const r = await fetch(`http://localhost:4203/api/items/${src.id}/symphony`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
        song: "Van Morrison - Into the Mystic", score: 2, reasons: [{ n: 1, detail: "a" }, { n: 2, detail: "b" }],
        backups: [{ song: "Bill Withers - Lovely Day", reasons: [{ n: 1, detail: "c" }] }] }) });
      assert(r.ok, `the pick lands on the source: ${r.status}`);
      await c.post(`/api/items/${src.id}/decide`, { decision: "approved" });
      for (let n = 0; n < 25; n++) { const f = await up(`f52-${n}.png`); await c.post(`/api/items/${f.id}/decide`, { decision: "approved" }); }
      const copy = (await c.get("/api/items")).items.find((i) => i.returnOf === src.id);
      assert(copy && !copy.symphony, `the copy carries no pick scored for the old quote: ${JSON.stringify(copy?.symphony)}`);
      assert(copy.song !== "Van Morrison - Into the Mystic", `and not the song it had: ${copy.song}`);
      const orig = (await c.get("/api/items?status=approved")).items.find((i) => i.id === src.id);
      assert(orig.symphony && orig.symphony.song === "Van Morrison - Into the Mystic", "the source keeps its own pick");
      const s = await fetch(`http://localhost:4203/api/items/${copy.id}/symphony`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
        song: "Bill Withers - Lovely Day", score: 1, reasons: [{ n: 1, detail: "fits the new quote" }] }) });
      assert(s.ok, "Symphony scores the copy by its own id");
    }, { COVER_REVIEW_NO_RETURNS: "" });
  });
  await check("v1.40 part56 Symphony rubric v2: points per reason up to its max, score is their sum out of 10, backups rank by points, v1 picks unchanged (Arjang's call 31, Symphony #2102)", async () => {
    const it = await newItem("v2.png");
    const send = (body) => fetch(`${base}/api/items/${it.id}/symphony`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const top = { rubric_version: "v2", song: "Bill Withers - Lovely Day", score: 6.1, reasons: [
      { n: 1, detail: "another day to try again", points: 3.6 }, { n: 2, detail: "the words", points: 2 }, { n: 4, detail: "sunny", points: 0.5 }, { n: 6, detail: "her audience knows it" }] };
    const bad1 = await send({ ...top, score: 7 });
    assert(bad1.status === 400 && /sum of the points, 6.1/.test((await bad1.json()).error), "a score that isn't the sum is refused");
    const bad2 = await send({ ...top, score: 3.1, reasons: [{ n: 1, detail: "x", points: 5 }] });
    assert(bad2.status === 400 && /0 to 4 points/.test((await bad2.json()).error), "points over a reason's max are refused");
    const bad3 = await send({ ...top, score: 1, reasons: [{ n: 5, detail: "x", points: 1 }] });
    assert(bad3.status === 400, "a note reason takes no points");
    const ok = await send({ ...top, backups: [{ song: "Van Morrison - Into the Mystic", score: 8.5, reasons: [{ n: 1, detail: "m", points: 4 }, { n: 2, detail: "w", points: 3 }, { n: 3, detail: "s", points: 1.5 }] }] });
    assert(ok.ok, `a v2 pick lands: ${ok.status}`);
    const p = (await ok.json()).item.symphony;
    assert(p.rubric_version === "v2" && p.score === 6.1 && p.max === 10 && p.reasons[0].label === "Underlying meaning" && p.reasons[0].max === 4 && p.reasons.find((r) => r.n === 6).points === 0,
      `labels and maxes come from the rubric: ${JSON.stringify(p.reasons[0])}`);
    assert(p.backups[0].rubric_version === "v2" && p.backups[0].score === 8.5, "the backup is v2 too");
    await postJson(`/api/items/${it.id}/edit`, { song: "Bill Withers - Lovely Day" });
    const sh = await postJson(`/api/items/${it.id}/edit`, { shuffleSong: true });
    assert(sh.item.song === "Van Morrison - Into the Mystic", `ranked by points, 8.5 before 6.1, so shuffle wraps to it: ${sh.item.song}`);
    const v1 = await send({ song: "Bill Withers - Lovely Day", score: 2, reasons: [{ n: 1, detail: "a" }, { n: 2, detail: "b" }] });
    const q = (await v1.json()).item.symphony;
    assert(v1.ok && !q.rubric_version && q.score === 2, "a v1 pick still scores by count");
  });
  await check("v1.40 part57 the editorial layout pass: queued covers with a quote want one, each save sets layoutV 2 at 100%, never black, and is never asked again (Arjang Nov 29)", async () => {
    const it = await newItem("layout57.png");
    await postJson(`/api/items/${it.id}/edit`, { quote: "creative people need each other btw" });
    await postJson(`/api/items/${it.id}/style`, { opacity: 40 });
    const db = await fetch(`${base}/api/items/${it.id}/auto-color`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ textColor: "#000000" }) });
    assert(db.ok, "a black auto color, as before part 57");
    const wanted = (await (await fetch(`${base}/api/layouts/wanted`)).json()).items;
    const w = wanted.find((x) => x.id === it.id);
    assert(w && w.quote === "creative people need each other btw" && w.aspect > 0 && w.carousel === false && w.textFont, `it wants a layout, with its photo's shape: ${JSON.stringify(w)}`);
    const fields = { textAlign: "left", fontSize: 180.5, lineCount: 4, horizontalPosition: 41.2, verticalPosition: 33.3, textWidth: 70, textHeight: 108, layoutV: 2, textColor: "#FAFFB4" };
    const r = await postJson("/api/items/layouts", { layouts: [{ id: it.id, fields }, { id: 999999, fields }] });
    assert(r.saved.length === 1 && r.saved[0].layoutV === 2 && r.saved[0].fontSize === 180.5 && r.saved[0].opacity === 100 && r.saved[0].textColor === "#FAFFB4",
      `saved exactly, past the old 110, at 100%, the black replaced: ${JSON.stringify(r.saved[0])}`);
    const again = (await (await fetch(`${base}/api/layouts/wanted`)).json()).items;
    assert(!again.some((x) => x.id === it.id), "never asked again");
    const twice = await postJson("/api/items/layouts", { layouts: [{ id: it.id, fields: { ...fields, fontSize: 20 } }] });
    assert(twice.saved.length === 0, "a cover that has its layout isn't overwritten by the pass");
    const kept = await postJson(`/api/items/${it.id}/style`, { fontSize: 2400, layoutV: 2 });
    assert(kept.item.fontSize === 2400, `no size limit for her: ${kept.item.fontSize}`);
    const mine = await newItem("layout57b.png");
    await postJson(`/api/items/${mine.id}/edit`, { quote: "her own color" });
    await postJson(`/api/items/${mine.id}/style`, { textColor: "#000000" });
    const r2 = await postJson("/api/items/layouts", { layouts: [{ id: mine.id, fields }] });
    assert(r2.saved[0].textColor === "#000000", "black she picked herself stays hers");
  });
  await check("v1.40 part78 the new layout rules reach the queue: a cover the old pass laid out is laid out once more, one she changed isn't (Arjang Nov 30)", async () => {
    const base78 = { status: "queue", quote: "the quiet hours are where the work gets done", layoutV: 2, fontSize: 120, textColor: "#FFFFFF", extraTexts: [], slides: [] };
    await withCopy(4314, (dir) => writeFileSync(join(dir, "db.json"), JSON.stringify({ voiceSamples: [], nextId: 5, items: [
      { id: 1, imageUrl: "/uploads/p78-1.png", ...base78 },
      { id: 2, imageUrl: "/uploads/p78-2.png", ...base78, changedAt: Date.now() },
      { id: 3, imageUrl: "/uploads/p78-3.png", ...base78, layoutPass: 3 }, // laid out by the current pass (3 since part 80)
      { id: 4, imageUrl: "/uploads/p78-4.png", ...base78, status: "approved" },
    ] })), async ({ get, post }) => {
      const ids = (await get("/api/layouts/wanted")).items.map((x) => x.id);
      assert(ids.join() === "1", `only the old pass's untouched queue cover: ${ids.join()}`);
      const r = await post("/api/items/layouts", { layouts: [1, 2, 3].map((id) => ({ id, fields: { textAlign: "justify", fontSize: 90, lineCount: 3, horizontalPosition: 50, verticalPosition: 60, textWidth: 60, textHeight: 108, layoutV: 2 } })) });
      assert(r.saved.length === 1 && r.saved[0].id === 1 && r.saved[0].textAlign === "justify" && r.saved[0].layoutPass === 3, `laid out once more, justified: ${JSON.stringify(r.saved)}`);
      assert(!(await get("/api/layouts/wanted")).items.length, "and not again");
    });
  });
  await check("v1.40 part80 the editorial placements reach the queue: a cover part 78's pass laid out is laid out once more, one she changed isn't (Arjang Dec 1 item 3)", async () => {
    const base80 = { status: "queue", quote: "the quiet hours are where the work gets done", layoutV: 2, fontSize: 120, textColor: "#FFFFFF", extraTexts: [], slides: [] };
    await withCopy(4315, (dir) => writeFileSync(join(dir, "db.json"), JSON.stringify({ voiceSamples: [], nextId: 4, items: [
      { id: 1, imageUrl: "/uploads/p80-1.png", ...base80, layoutPass: 2 },
      { id: 2, imageUrl: "/uploads/p80-2.png", ...base80, layoutPass: 2, changedAt: Date.now() },
      { id: 3, imageUrl: "/uploads/p80-3.png", ...base80, layoutPass: 3 },
    ] })), async ({ get, post }) => {
      const ids = (await get("/api/layouts/wanted")).items.map((x) => x.id);
      assert(ids.join() === "1", `only the untouched cover from part 78's pass: ${ids.join()}`);
      const r = await post("/api/items/layouts", { layouts: [1, 2, 3].map((id) => ({ id, fields: { textAlign: "left", fontSize: 48, lineCount: 4, horizontalPosition: 30, verticalPosition: 88, textWidth: 40, textHeight: 108, layoutV: 2 } })) });
      assert(r.saved.length === 1 && r.saved[0].id === 1 && r.saved[0].verticalPosition === 88 && r.saved[0].layoutPass === 3, `laid out by part 80's rules: ${JSON.stringify(r.saved)}`);
      assert(!(await get("/api/layouts/wanted")).items.length, "and not again");
    });
  });
  await check("v1.40 part62 the photo editor: a photo keeps what was done to it and its original, a plain Replace Photo drops it, and Undo puts it back (Arjang Nov 29 item 29)", async () => {
    const it = await newItem("edit62.png");
    await postJson(`/api/items/${it.id}/edit`, { quote: "the text stays" });
    const original = it.imageUrl;
    const src = await fetch(`${base}/api/items/${it.id}/photo-source`);
    assert(src.ok && (await src.arrayBuffer()).byteLength > 0, "the editor reads the photo from this app");
    const f = new FormData();
    f.append("photoEdit", JSON.stringify({ source: original, crop: { x: 0.1, y: 0, w: 0.8, h: 1 }, rotate: 90, mirror: true, ratio: "4:5", filter: "warm" }));
    f.append("photo", new Blob([TINY_JPEG], { type: "image/jpeg" }), "edited-photo.jpg");
    const r = await (await fetch(`${base}/api/items/${it.id}/photo`, { method: "POST", body: f })).json();
    assert(r.item.imageUrl !== original && r.item.photoEdit && r.item.photoEdit.source === original && r.item.photoEdit.rotate === 90 && r.item.photoEdit.filter === "warm"
      && r.item.quote === "the text stays" && r.photo.photoEdit, `the edit is kept with its original: ${JSON.stringify(r.item.photoEdit)}`);
    const back = await fetch(`${base}/api/items/${it.id}/photo-source`);
    assert(back.ok && !Buffer.from(await back.arrayBuffer()).equals(TINY_JPEG), "a second edit starts from the original, not the edited copy");
    const bad = new FormData();
    bad.append("photoEdit", JSON.stringify({ source: "file:///etc/passwd", rotate: 90 }));
    bad.append("photo", new Blob([TINY_JPEG], { type: "image/jpeg" }), "x.jpg");
    const rb = await (await fetch(`${base}/api/items/${it.id}/photo`, { method: "POST", body: bad })).json();
    assert(!rb.item.photoEdit, "an edit with a source this app can't serve isn't kept");
    const undo = await postJson(`/api/items/${it.id}/photo`, { mediaUrl: r.item.imageUrl, photoEdit: r.item.photoEdit });
    assert(undo.item.photoEdit?.filter === "warm" && undo.item.photoEdit.source === original, "Undo puts the edit back with the photo");
    const plain = await postJson(`/api/items/${it.id}/photo`, { mediaUrl: original });
    assert(plain.item.imageUrl === original && !plain.item.photoEdit, "the original back, with no edit");
  });
  await check("v1.40 part63 a photo that leaves a cover goes back to the queue until she rejects it; Undo takes the copy back (Arjang Nov 29 item 29)", async () => {
    await withCopy(4311, () => {}, async (c) => {
      const at = "http://localhost:4311";
      const up = async (name) => { const f = new FormData(); f.append("photos", new Blob([PNG_1PX], { type: "image/png" }), name); return (await (await fetch(`${at}/api/items/upload`, { method: "POST", body: f })).json()).created[0]; };
      const slide = async (id, name) => { const f = new FormData(); f.append("slide", new Blob([PNG_1PX], { type: "image/png" }), name); return (await (await fetch(`${at}/api/items/${id}/slides`, { method: "POST", body: f })).json()).item; };
      const queue = async () => (await c.get("/api/items?status=queue")).items;
      const settle = () => wait(450);
      const a = await up("p63-cover.png"), b = await up("p63-other.png");
      let item = await slide(a.id, "p63-mine.png");
      const mine = item.slides[0];
      await c.post(`/api/items/${a.id}/slides/0/remove`);
      await settle();
      let back = (await queue()).find((i) => i.returnedFrom === a.id);
      assert(back && back.imageUrl === mine.mediaUrl && back.title === "p63-mine.png", `her own photo is back in the queue: ${JSON.stringify(back)}`);
      await c.post(`/api/items/${a.id}/slides/0/restore`);
      await settle();
      assert(!(await queue()).some((i) => i.returnedFrom === a.id), "Undo takes the copy back out of the queue");
      await c.post(`/api/items/${a.id}/slides/0/remove`);
      await settle();
      back = (await queue()).find((i) => i.returnedFrom === a.id);
      await c.post(`/api/items/${back.id}/decide`, { decision: "rejected" });
      await c.post(`/api/items/${a.id}/slides/0/restore`);
      await c.post(`/api/items/${a.id}/slides/0/remove`);
      await settle();
      assert(!(await queue()).some((i) => i.returnedFrom === a.id), "once she rejects it, it stays rejected");
      item = (await c.post(`/api/items/${a.id}/slides/from`, { itemIds: [b.id] })).item;
      const fromAt = item.slides.length - 1;
      await c.post(`/api/items/${a.id}/slides/${fromAt}/remove`);
      await settle();
      assert((await queue()).filter((i) => i.id === b.id || i.returnedFrom === a.id).length === 1, "a photo from a cover still in the queue isn't added twice");
      item = await slide(a.id, "color-ff0000.png");
      await c.post(`/api/items/${a.id}/slides/${item.slides.length - 1}/remove`);
      await settle();
      assert(!(await queue()).some((i) => i.returnedFrom === a.id), "a solid color slide never comes back");
      const oldCover = (await c.get("/api/items?status=queue")).items.find((i) => i.id === a.id).imageUrl;
      const ef = new FormData();
      ef.append("photoEdit", JSON.stringify({ source: oldCover, rotate: 90 }));
      ef.append("photo", new Blob([TINY_JPEG], { type: "image/jpeg" }), "edited-photo.jpg");
      await (await fetch(`${at}/api/items/${a.id}/photo`, { method: "POST", body: ef })).json();
      await settle();
      assert(!(await queue()).some((i) => i.returnedFrom === a.id), "an edit isn't a removal: the original stays the edit's source");
      const r = await c.post(`/api/items/${a.id}/photo`, { fromItemId: b.id });
      assert(r.item.photoFromItemId === b.id && r.item.imageUrl && r.photo.fromItemId === b.id, `Replace with a queue photo: ${JSON.stringify(r.photo)}`);
      await settle();
      back = (await queue()).find((i) => i.returnedFrom === a.id);
      assert(back && back.imageUrl === oldCover, `the replaced photo (the original, not its edited copy) is back in the queue: ${JSON.stringify(back)}`);
      assert((await queue()).some((i) => i.id === b.id), "the cover it came from stays");
    }, { COVER_REVIEW_RETURN_MS: "150" });
  });
  await check("v1.40 part64 Regenerate: 8 new photos from Higgsfield Soul 2 with her Soul ID, picked ones join the carousel and are Pressure-Washed (Arjang Nov 29 item 29, call 46)", async () => {
    // A stand-in for Higgsfield's API: two requests of 4, each in progress once, then done. Its photos carry EXIF, a
    // C2PA block and a comment, so the wash has something to take off.
    const seg = (m, body) => { const b = Buffer.from(body, "latin1"); const h = Buffer.alloc(4); h[0] = 0xff; h[1] = m; h.writeUInt16BE(b.length + 2, 2); return Buffer.concat([h, b]); };
    const dirty = Buffer.concat([TINY_JPEG.subarray(0, 2), seg(0xe1, "Exif\0\0made-by-higgsfield"), seg(0xeb, "JP\0\0c2pa-claim"), seg(0xfe, "ai generated"), TINY_JPEG.subarray(2)]);
    const hf = { posts: [], polls: 0, auth: null };
    const hfServer = http.createServer((req, res) => {
      const send = (code, obj) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(obj)); };
      if (req.url.startsWith("/img/")) { res.writeHead(200, { "Content-Type": "image/jpeg" }); res.end(dirty); return; }
      hf.auth = req.headers.authorization;
      if (req.method === "POST" && req.url === "/higgsfield-ai/soul/v2/standard") {
        let body = ""; req.on("data", (c) => { body += c; }); req.on("end", () => {
          const b = JSON.parse(body); hf.posts.push(b);
          const id = `req-${hf.posts.length}`;
          send(200, { status: "queued", request_id: id, status_url: `${hfBase}/requests/${id}/status` });
        });
        return;
      }
      const m = req.url.match(/^\/requests\/(req-\d)\/status$/);
      if (m) { hf.polls += 1; const n = Number(m[1].slice(4)); return hf.polls <= 2 ? send(200, { status: "in_progress", request_id: m[1] })
        : send(200, { status: "completed", request_id: m[1], images: [1, 2, 3, 4].map((k) => ({ url: `${hfBase}/img/${n}-${k}.jpg` })) }); }
      send(404, { detail: "not found" });
    }).listen(0);
    await new Promise((r) => hfServer.once("listening", r));
    const hfBase = `http://127.0.0.1:${hfServer.address().port}`;
    try {
      await withCopy(4312, () => {}, async (c) => {
        const at = "http://localhost:4312";
        const st = await c.get("/api/regen/status");
        assert(st.ready === true && st.etaSeconds >= 15 && !JSON.stringify(st).includes("hf-secret-xyz") && !JSON.stringify(st).includes("soul-on-api"), `ready, and it never says the key: ${JSON.stringify(st)}`);
        const f = new FormData(); f.append("photos", new Blob([PNG_1PX], { type: "image/png" }), "p64.png");
        const a = (await (await fetch(`${at}/api/items/upload`, { method: "POST", body: f })).json()).created[0];
        const short = await fetch(`${at}/api/items/${a.id}/regen`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt: "x" }) });
        assert(short.status === 400, "a prompt is needed");
        const r = await c.post(`/api/items/${a.id}/regen`, { prompt: "golden hour on a rooftop, film grain", aspect: 0.8 });
        assert(r.regen.status === "running" && r.regen.ratio === "3:4" && hf.posts.length === 2, `two requests of 4, at the photo's nearest shape: ${JSON.stringify(r.regen)}`);
        const p0 = hf.posts[0];
        assert(p0.custom_reference_id === "soul-on-api" && p0.batch_size === 4 && p0.resolution === "720p" && p0.aspect_ratio === "3:4" && hf.auth === "Key hf-id-abc:hf-secret-xyz"
          && p0.enhance_prompt === false, `Soul 2 with her Soul ID, at the cheapest size, her own prompt left as it is: ${JSON.stringify(p0)}`);
        const twice = await fetch(`${at}/api/items/${a.id}/regen`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt: "again please" }) });
        assert(twice.status === 409, "one at a time per cover");
        let g;
        for (let i = 0; i < 40; i++) { await wait(100); g = await c.get(`/api/items/${a.id}/regen`); if (g.regen.status !== "running") break; }
        assert(g.regen.status === "ready" && g.regen.images.length === 8 && g.regen.images[7].n === 8, `8 ready: ${JSON.stringify(g.regen).slice(0, 300)}`);
        const pick = await c.post(`/api/items/${a.id}/regen/pick`, { picks: [2, 5] });
        assert(pick.ats.length === 2 && pick.item.slides.length === 2 && pick.item.slides.every((x) => x.generated && x.washing && /^\/uploads\/wash-/.test(x.mediaUrl)), `they join at once, as temporary copies: ${JSON.stringify(pick.item.slides)}`);
        for (let i = 0; i < 20; i++) { await wait(100); g = await c.get(`/api/items/${a.id}/regen`); if (!g.slides.some((x) => x.washing)) break; }
        const washed = g.slides[0];
        assert(!washed.washing && /^\/uploads\/[0-9a-f]{18}\.jpg$/.test(washed.mediaUrl) && g.regen.picked.join() === "2,5", `washed and swapped in under a random name: ${JSON.stringify(g.slides)}`);
        const bytes = Buffer.from(await (await fetch(`${at}${washed.mediaUrl}`)).arrayBuffer());
        const text = bytes.toString("latin1");
        assert(bytes[0] === 0xff && bytes[1] === 0xd8 && !text.includes("made-by-higgsfield") && !text.includes("c2pa") && !text.includes("ai generated"), "every trace is off");
        const again = await fetch(`${at}/api/items/${a.id}/regen/pick`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ picks: [99] }) });
        assert(again.status === 400, "only the 8 can be picked");
        const cleared = await c.post(`/api/items/${a.id}/regen/clear`);
        assert(!cleared.item.regen && cleared.item.slides.length === 2, "Done with these: the beacon goes, the photos stay");
        // Part 74: her words fill her template, and the filled prompt goes with Higgsfield's prompt enhance on.
        const tpl = await c.get("/api/settings/regen-template");
        assert(tpl.custom === false && tpl.slots.includes("ACTION") && tpl.bank.SHOT.length > 0, `the generic template until her Muse saves hers: ${JSON.stringify(tpl).slice(0, 200)}`);
        const badTpl = await fetch(`${at}/api/settings/regen-template`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ template: "no blanks" }) });
        assert(badTpl.status === 400, "a template needs a blank");
        const saved = await c.post("/api/settings/regen-template", { template: "Phone photo, [SHOT]. A person, [ACTION]. [SETTING]. No text.", bank: { SHOT: ["close-up"], bad: "x" } });
        assert(saved.custom === true && saved.slots.join() === "SHOT,ACTION,SETTING" && saved.bank.SHOT.join() === "close-up" && !("BAD" in saved.bank), `hers is saved: ${JSON.stringify(saved)}`);
        const fill = await c.post(`/api/items/${a.id}/regen-fill`, { ask: "make photos of me dancing at the beach" });
        assert(fill.prompt === "Phone photo, close-up. A person, dancing. At the beach. No text." && fill.source === "template" && fill.enhance === true, `filled by word match: ${JSON.stringify(fill)}`);
        const asks = await c.get(`/api/items/${a.id}/regen-prompt?ask=${encodeURIComponent("dancing at the beach")}`);
        assert(asks.prompt.includes('"dancing at the beach"') && asks.template.includes("[ACTION]"), "a model outside the server can read the ask");
        const before = hf.posts.length;
        const r2 = await c.post(`/api/items/${a.id}/regen`, { prompt: fill.prompt, ask: "make photos of me dancing at the beach", aspect: 0.8, enhance: fill.enhance, source: fill.source });
        assert(r2.regen.ask === "make photos of me dancing at the beach" && r2.regen.prompt === fill.prompt && r2.regen.promptSource === "template" && r2.regen.enhanced === true
          && hf.posts[before].enhance_prompt === true && hf.posts[before].prompt === fill.prompt, `the filled prompt goes, enhanced: ${JSON.stringify(hf.posts[before])}`);
        const reset = await c.post("/api/settings/regen-template", { reset: true });
        assert(reset.custom === false, "reset goes back to the generic one");
      }, { HF_API_KEY_ID: "hf-id-abc", HF_API_KEY_SECRET: "hf-secret-xyz", HIGGSFIELD_SOUL_ID: "soul-on-api", HIGGSFIELD_API_URL: hfBase,
        COVER_REVIEW_REGEN_POLL_MS: "50", COVER_REVIEW_PHOTO_ORIGINS: hfBase });
      await withCopy(4313, () => {}, async (c) => {
        const st = await c.get("/api/regen/status");
        assert(st.ready === false && /Connect Higgsfield/.test(st.problem), `without the key it says what's missing, and how: ${JSON.stringify(st)}`);
      });
    } finally { hfServer.close(); }
  });
  await check("v1.40 part85 Connect Higgsfield: the owner pastes the API key and her Soul 2 ID once; the key is checked with Higgsfield (no photo made), kept in the app's settings, and never comes back out (call 46, path 2)", async () => {
    // A stand-in for Higgsfield: a request that doesn't exist answers 404 to a key it knows and 401 to any other.
    const hf = { checks: [] };
    const srv = http.createServer((req, res) => {
      const send = (code, obj) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(obj)); };
      if (req.method === "GET" && /^\/requests\/[0-9a-f-]{36}\/status$/.test(req.url)) {
        hf.checks.push(req.headers.authorization);
        return req.headers.authorization === "Key hf-id-new:hf-secret-new" ? send(404, { detail: "Request not found" }) : send(401, { detail: "Invalid credentials" });
      }
      send(500, { detail: "only the key check is expected here" });
    }).listen(0);
    await new Promise((r) => srv.once("listening", r));
    const hfBase = `http://127.0.0.1:${srv.address().port}`;
    const at = "http://localhost:4316";
    const send = (body, method = "POST") => fetch(`${at}/api/connectors/higgsfield`, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const settingsOf = (dir) => JSON.parse(readFileSync(join(dir, "settings.json"), "utf8"));
    try {
      await withCopy(4316, () => {}, async (c) => {
        let st = await c.get("/api/regen/status");
        assert(st.ready === false && st.connected === false && /Connect Higgsfield/.test(st.problem), `not connected, and it says how: ${JSON.stringify(st)}`);
        const missing = await send({ keyId: "hf-id-new", keySecret: "", soulId: "soul-2-id" });
        assert(missing.status === 400 && hf.checks.length === 0, "all three are needed, and nothing goes to Higgsfield without them");
        const spaced = await send({ keyId: "hf id new", keySecret: "hf-secret-new", soulId: "soul-2-id" });
        assert(spaced.status === 400 && hf.checks.length === 0, "a key ID with spaces in it isn't one");
        const wrong = await send({ keyId: "hf-id-new", keySecret: "not-the-secret", soulId: "soul-2-id" });
        const wrongBody = await wrong.json();
        assert(wrong.status === 400 && /didn't accept/.test(wrongBody.error) && hf.checks.length === 1, `a key Higgsfield refuses isn't kept: ${JSON.stringify(wrongBody)}`);
        assert(!settingsOf(c.dir).higgsfield && (await c.get("/api/regen/status")).connected === false, "nothing was saved");
        const ok = await send({ keyId: " hf-id-new ", keySecret: "hf-secret-new", soulId: " soul-2-id" });
        const okBody = await ok.json();
        assert(ok.status === 200 && okBody.ready === true && okBody.connected === true && hf.checks[1] === "Key hf-id-new:hf-secret-new", `checked with Higgsfield, then connected: ${JSON.stringify(okBody)}`);
        const saved = settingsOf(c.dir).higgsfield;
        assert(saved.keyId === "hf-id-new" && saved.keySecret === "hf-secret-new" && saved.soulId === "soul-2-id", "kept in the app's settings, trimmed");
        for (const p of ["/api/regen/status", "/api/connectors", "/api/health"]) {
          const text = await (await fetch(`${at}${p}`)).text();
          assert(!text.includes("hf-secret-new") && !text.includes("soul-2-id"), `${p} never says the key or the Soul ID`);
        }
        assert(!JSON.stringify(okBody).includes("hf-secret-new") && !JSON.stringify(okBody).includes("soul-2-id"), "the connect answer never says them either");
        const hfList = (await c.get("/api/connectors")).connectors.find((x) => x.id === "higgsfield");
        assert(hfList && hfList.claudeSteps.some((s) => /never/i.test(s)), "the connectors list tells a Muse how, and never to paste the key anywhere");
        const off = await (await send({}, "DELETE")).json();
        assert(off.ready === false && off.connected === false && !settingsOf(c.dir).higgsfield, `Disconnect forgets all three: ${JSON.stringify(off)}`);
      }, { HIGGSFIELD_API_URL: hfBase });
      await withCopy(4316, () => {}, async (c) => {
        // The space's secrets still work on their own, and a pasted key takes over from them.
        let st = await c.get("/api/regen/status");
        assert(st.ready === true && st.connected === false, `the secrets alone are enough: ${JSON.stringify(st)}`);
        const ok = await send({ keyId: "hf-id-new", keySecret: "hf-secret-new", soulId: "soul-2-id" });
        st = await ok.json();
        assert(ok.status === 200 && st.ready === true && st.connected === true, `a pasted key takes over: ${JSON.stringify(st)}`);
      }, { HIGGSFIELD_API_URL: hfBase, HF_API_KEY_ID: "env-id", HF_API_KEY_SECRET: "env-secret", HIGGSFIELD_SOUL_ID: "env-soul" });
    } finally { srv.close(); }
  });
  await check("v1.40 part93 Generate: her characters on the Higgsfield account, and runs of 1 to 8 photos, one request each, in her shapes (Arjang Dec 2, 2:44 PM)", async () => {
    const hf = { posts: [], polls: {} };
    const refs = { "soul-dami": { name: "Dami", status: "completed", thumb: true }, "soul-juniper": { name: "Juniper", status: "completed" }, "soul-baking": { name: "Later", status: "in_progress" } };
    const srv = http.createServer((req, res) => {
      const send = (code, obj) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(obj)); };
      if (req.url.startsWith("/img/")) { res.writeHead(200, { "Content-Type": "image/jpeg" }); res.end(TINY_JPEG); return; }
      if (req.headers.authorization !== "Key k-93:s-93") return send(401, { detail: "Invalid credentials" });
      if (req.method === "GET" && /^\/requests\/0{8}-/.test(req.url)) return send(404, { detail: "Request not found" });
      const ref = req.url.match(/^\/v1\/custom-references\/([\w-]+)$/);
      if (ref) { const r = refs[ref[1]]; return r ? send(200, { id: ref[1], name: r.name, status: r.status, thumbnail_url: r.thumb ? `${hfBase}/img/thumb.jpg` : null }) : send(404, { detail: "not found" }); }
      if (req.method === "POST" && req.url === "/higgsfield-ai/soul/v2/standard") {
        let body = ""; req.on("data", (c) => { body += c; }); req.on("end", () => {
          hf.posts.push(JSON.parse(body));
          const id = `req-${hf.posts.length}`;
          send(200, { status: "queued", request_id: id, status_url: `${hfBase}/requests/${id}/status` });
        });
        return;
      }
      const m = req.url.match(/^\/requests\/(req-\d+)\/status$/);
      if (m) { hf.polls[m[1]] = (hf.polls[m[1]] || 0) + 1; return hf.polls[m[1]] < 2 ? send(200, { status: "in_progress" }) : send(200, { status: "completed", images: [{ url: `${hfBase}/img/${m[1]}.jpg` }] }); }
      send(404, { detail: "not found" });
    }).listen(0);
    await new Promise((r) => srv.once("listening", r));
    const hfBase = `http://127.0.0.1:${srv.address().port}`;
    const at = "http://localhost:4321";
    const raw = (path, body, method = "POST") => fetch(`${at}${path}`, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    try {
      await withCopy(4321, () => {}, async (c) => {
        const con = await raw("/api/connectors/higgsfield", { keyId: "k-93", keySecret: "s-93", soulId: "soul-dami" });
        assert(con.status === 200, `connects: ${con.status} ${await con.text()}`);
        let h = await c.get("/api/higgsfield");
        assert(h.characters.length === 1 && h.characters[0].name === "Dami" && /^\/uploads\/char-/.test(h.characters[0].picture || ""), `her first character takes its name and picture from Higgsfield: ${JSON.stringify(h.characters)}`);
        assert(h.choose === true && h.lastCharacter === null && h.ready === true, `she hasn't chosen one yet, so the picker opens: ${JSON.stringify({ choose: h.choose, last: h.lastCharacter })}`);
        const unknown = await raw("/api/higgsfield/characters", { soulId: "soul-elsewhere" });
        assert(unknown.status === 400 && /isn't on this Higgsfield API account/.test((await unknown.json()).error), "a Soul the API account doesn't have is refused, and says why");
        const baking = await raw("/api/higgsfield/characters", { soulId: "soul-baking" });
        assert(baking.status === 409 && /still training/.test((await baking.json()).error), "a Soul still training waits");
        const dami = h.characters[0];
        h = await c.post(`/api/higgsfield/characters/${dami.id}/choose`);
        assert(h.lastCharacter === dami.id && h.choose === false, `choosing her lands on the prompt next time: ${JSON.stringify({ last: h.lastCharacter, choose: h.choose })}`);
        h = await c.post("/api/higgsfield/characters", { soulId: "soul-juniper" });
        assert(h.characters.length === 2 && h.characters[1].name === "Juniper" && h.choose === true, "a new character opens the picker again");
        h = await c.post(`/api/higgsfield/characters/${h.characters[1].id}`, { name: "  Juni  " });
        assert(h.characters[1].name === "Juni", `she renames it: ${h.characters[1].name}`);
        const dup = await raw("/api/higgsfield/characters", { soulId: "soul-juniper" });
        assert(dup.status === 409, "the same Soul twice is refused");
        const text = JSON.stringify(h) + JSON.stringify(await c.get("/api/regen/status"));
        assert(!text.includes("soul-dami") && !text.includes("soul-juniper") && !text.includes("s-93"), "no answer carries a Soul ID or the key");
        h = await (await raw(`/api/higgsfield/characters/${h.characters[1].id}`, null, "DELETE")).json();
        assert(h.characters.length === 1, "she removes one");
        // A run: Variety for 3 is 9:16, 3:4 and 4:3, each its own request of one photo at 1080p, prompt enhance on.
        const go = await c.post("/api/gen", { character: dami.id, ask: "she is standing", ratio: "variety", count: 3 });
        assert(go.run?.status === "running" && go.run.count === 3 && !("requests" in go.run), `a run starts: ${JSON.stringify(go)}`);
        assert(hf.posts.length === 3 && hf.posts.every((b) => b.batch_size === 1 && b.resolution === "1080p" && b.enhance_prompt === true && b.custom_reference_id === "soul-dami" && b.prompt === "she is standing"),
          `one photo per request, her Soul, 1080p, enhance on: ${JSON.stringify(hf.posts)}`);
        assert(hf.posts.map((b) => b.aspect_ratio).join() === "9:16,3:4,4:3", `Variety's shapes: ${hf.posts.map((b) => b.aspect_ratio)}`);
        let thread = null;
        for (let i = 0; i < 60 && thread?.status !== "ready"; i++) { await wait(60); thread = (await c.get("/api/gen")).runs.at(-1); }
        assert(thread.status === "ready" && thread.images.length === 3 && thread.images.map((x) => x.ratio).join() === "9:16,3:4,4:3", `its photos come back in their shapes: ${JSON.stringify(thread)}`);
        // Picks join a cover's carousel and are washed; the prompt that made them is kept for Regenerate.
        const f = new FormData(); f.append("photos", new Blob([PNG_1PX], { type: "image/png" }), "p93-cover.png");
        const cover = (await (await fetch(`${at}/api/items/upload`, { method: "POST", body: f })).json()).created[0];
        const picked = await c.post(`/api/items/${cover.id}/gen/pick`, { run: thread.id, picks: [1, 3] });
        assert(picked.ats?.length === 2 && picked.run.picked.join() === "1,3", `two picked: ${JSON.stringify(picked.run?.picked)}`);
        let gen = null;
        for (let i = 0; i < 40; i++) { await wait(60); gen = (await c.get("/api/items?status=queue")).items.find((x) => x.id === cover.id); if (!gen.slides.some((x) => x.washing)) break; }
        const washed = gen.slides.filter((x) => !x.deletedAt).map((x) => x.mediaUrl);
        assert(washed.length === 2 && washed.every((u) => !u.includes("wash-")), `washed and in the carousel: ${washed}`);
        const seed = await c.get(`/api/items/${cover.id}/gen?photo=${encodeURIComponent(washed[0])}`);
        assert(seed.seed.source === "photo" && seed.seed.prompt === "she is standing", `Regenerate starts from the prompt that made the photo: ${JSON.stringify(seed.seed)}`);
        const other = await c.get(`/api/items/${cover.id}/gen`);
        assert(other.seed.source === "template" && other.seed.prompt.length > 10 && other.shape === "1:1", `a photo it didn't make starts from her template: ${JSON.stringify(other.seed)}`);
        const re = await c.post("/api/gen", { from: "regenerate", itemId: cover.id, character: dami.id, ask: "she is sitting", ratio: "3:4", count: 1, resolution: "720p", enhance: false });
        assert(re.run.from === "regenerate" && hf.posts.at(-1).resolution === "720p" && hf.posts.at(-1).enhance_prompt === false && hf.posts.at(-1).aspect_ratio === "3:4", "Regenerate sends her settings");
        assert((await c.get(`/api/items/${cover.id}/gen`)).runs.length === 1 && (await c.get("/api/gen")).runs.length === 1, "a cover's Regenerate runs and her Generate runs are separate threads");
        // Each photo has its own Regenerate thread: it starts from that photo, so runs from another photo stay out.
        const fromSlide = await c.post("/api/gen", { from: "regenerate", itemId: cover.id, photoUrl: washed[0], character: dami.id, ask: "she is laughing", ratio: "3:4", count: 1 });
        const slideThread = (await c.get(`/api/items/${cover.id}/gen?photo=${encodeURIComponent(washed[0])}`)).runs.map((r) => r.id);
        const coverThread = (await c.get(`/api/items/${cover.id}/gen`)).runs.map((r) => r.id);
        assert(slideThread.length === 1 && slideThread[0] === fromSlide.run.id && coverThread.length === 1 && coverThread[0] === re.run.id,
          `a photo's thread holds the runs from that photo only: slide ${slideThread}, cover ${coverThread}`);
      }, { HIGGSFIELD_API_URL: hfBase, COVER_REVIEW_REGEN_POLL_MS: "50", COVER_REVIEW_PHOTO_ORIGINS: hfBase });
      // A space with Higgsfield in its own secrets: one fixed character, and choosing it is remembered like any other.
      await withCopy(4322, () => {}, async (c) => {
        let h = await c.get("/api/higgsfield");
        assert(h.characters.length === 1 && h.characters[0].fixed && h.ready && !h.connected && h.choose, `the space's Soul is her one character: ${JSON.stringify(h)}`);
        h = await c.post(`/api/higgsfield/characters/${h.characters[0].id}/choose`);
        assert(h.lastCharacter === h.characters[0].id && h.choose === false, `choosing it lands on the prompt next time: ${JSON.stringify({ last: h.lastCharacter, choose: h.choose })}`);
        h = await c.get("/api/higgsfield");
        assert(h.choose === false && !h.connected && h.ready, `and it stays chosen, still from the space's secrets: ${JSON.stringify({ choose: h.choose, connected: h.connected })}`);
      }, { HIGGSFIELD_API_URL: hfBase, HF_API_KEY_ID: "k-93", HF_API_KEY_SECRET: "s-93", HIGGSFIELD_SOUL_ID: "soul-dami" });
    } finally { srv.close(); }
  });
  await check("v1.40 part86 a grid tile's text keeps its own size: a page stylesheet that holds canvases to their box (canvas { max-width: 100% }) can't squeeze a wide photo's text (Arjang Dec 2, 11:47 AM)", async () => {
    // A box carries the size and place (the whole photo as the tile crops it), and the canvas fills it with no limit of
    // its own, so a rule that holds a canvas to its box, or sets its width or height, can't change what it covers.
    const src = readFileSync(new URL("../client/src/TileCover.jsx", import.meta.url), "utf8");
    const tag = (cls) => { const at = src.indexOf(`className="${cls}"`); return at < 0 ? "" : src.slice(at, src.indexOf("}}", at) + 2); };
    const box = tag("tileTextBox"), canvas = tag("tileText");
    assert(/width: `\$\{box\.w\}%`/.test(box) && /height: `\$\{box\.h\}%`/.test(box) && /left: `\$\{box\.left\}%`/.test(box) && /top: `\$\{box\.top\}%`/.test(box), `the box has the size and place: ${box}`);
    assert(src.indexOf('className="tileTextBox"') < src.indexOf('className="tileText"') && /width: "100%"/.test(canvas) && /height: "100%"/.test(canvas)
      && /maxWidth: "none"/.test(canvas) && /maxHeight: "none"/.test(canvas), `the canvas fills it, with no limit of its own: ${canvas}`);
  });
  await check("v1.40 part86 the grid's look, kept: once, every untouched queued cover on a photo wider than the 4:5 tile takes the text the grid drew (Arjang Dec 2, 11:47 AM)", async () => {
    // A photo's size from its header alone: a PNG signature and IHDR at w x h.
    const photo = (w, h) => {
      const b = Buffer.alloc(33);
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
      b.writeUInt32BE(13, 8); b.write("IHDR", 12, "ascii"); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); b[24] = 8; b[25] = 2;
      return `data:image/png;base64,${b.toString("base64")}`;
    };
    const box = { status: "queue", quote: "everything is a win when the goal is to experience", layoutV: 2, textAlign: "center", fontSize: 79.6, lineCount: 4,
      horizontalPosition: 50, verticalPosition: 66.7, widthScale: 30, heightScale: 34, textWidth: 55, textColor: "#FFFFFF", extraTexts: [], slides: [] };
    const wide = photo(1440, 1080), cinema = photo(1920, 1080);
    await withCopy(4317, (dir) => writeFileSync(join(dir, "db.json"), JSON.stringify({ voiceSamples: [], nextId: 9, items: [
      { id: 1, imageUrl: wide, ...box, extraTexts: [
        { quote: "on the cover", layoutV: 2, textAlign: "right", horizontalPosition: 80, verticalPosition: 10, widthScale: 30, textWidth: 40 },
        { quote: "on photo 1", slide: 0, layoutV: 2, horizontalPosition: 50, verticalPosition: 50, widthScale: 30, textWidth: 60 },
      ], slides: [{ imageUrl: wide }] },
      { id: 2, imageUrl: photo(1080, 1350), ...box }, // the tile's own shape: the grid drew it as it is
      { id: 3, imageUrl: photo(1080, 1920), ...box }, // taller than the tile
      { id: 4, imageUrl: wide, ...box, changedAt: Date.now() }, // hers since she changed it
      { id: 5, imageUrl: wide, ...box, status: "approved" },
      { id: 6, imageUrl: cinema, ...box, textAlign: "justify", horizontalPosition: 30, textWidth: 50 },
      { id: 7, imageUrl: wide, ...box, layoutV: 1, textWidth: 70 }, // an older box: its column stays, so its size does
      { id: 8, imageUrl: "/uploads/missing86.png", ...box }, // no size to read: left as it is
    ] })), async ({ get, post }) => {
      const all = async () => {
        const [q, a] = [(await get("/api/items?status=queue")).items, (await get("/api/items?status=approved")).items];
        return new Map([...q, ...a].map((x) => [x.id, x]));
      };
      const r = await post("/api/items/grid-look");
      const byId = new Map(r.saved.map((x) => [x.id, x]));
      assert(r.done === true && [...byId.keys()].sort().join() === "1,6,7", `the untouched queued covers wider than the tile, once: ${JSON.stringify(r)}`);
      const now = await all(), one = now.get(1);
      assert(one.horizontalPosition === 30 && one.widthScale === 18 && one.textWidth === 33 && one.verticalPosition === 66.7 && one.fontSize === 79.6 && one.heightScale === 34 && one.textAlign === "center",
        `4:3 is 0.6 of the tile's squeeze: across 30, width 18, column 33, the rest as it was: ${JSON.stringify(one)}`);
      const [cov, onPhoto] = one.extraTexts;
      assert(cov.horizontalPosition === 48 && cov.widthScale === 18 && cov.textWidth === 24 && cov.verticalPosition === 10, `its box on the cover too: ${JSON.stringify(cov)}`);
      assert(onPhoto.horizontalPosition === 50 && onPhoto.widthScale === 30 && onPhoto.textWidth === 60, `a carousel photo's box stays: ${JSON.stringify(onPhoto)}`);
      assert(one.gridLook && one.gridLook.f === 0.6 && one.gridLook.was.main.horizontalPosition === 50 && one.gridLook.was.main.widthScale === 30 && one.gridLook.was.main.textWidth === 55
        && one.gridLook.was.extras.length === 1 && one.gridLook.was.extras[0].at === 0 && one.gridLook.was.extras[0].horizontalPosition === 80, `what it had is kept: ${JSON.stringify(one.gridLook)}`);
      const six = byId.get(6);
      assert(six.horizontalPosition === 13.5 && six.widthScale === 13.5 && six.textWidth === 23, `16:9 squeezes to 0.45, a justified column with it: ${JSON.stringify(six)}`);
      const seven = byId.get(7);
      assert(seven.horizontalPosition === 30 && seven.widthScale === 18 && seven.textWidth === 70, `an older box keeps its column: ${JSON.stringify(seven)}`);
      for (const id of [2, 3, 4, 5, 8]) {
        const it = now.get(id);
        assert(it.horizontalPosition === 50 && it.widthScale === 30 && !it.gridLook, `cover ${id} is as it was: ${JSON.stringify(it)}`);
      }
      const again = await post("/api/items/grid-look");
      assert(again.done === true && again.saved.length === 0, `once only: ${JSON.stringify(again)}`);
      const one2 = (await all()).get(1);
      assert(one2.horizontalPosition === 30 && one2.widthScale === 18, "and never squeezed twice");
    });
  });
  await check("v1.40 part86 a carousel's cover, kept as the grid drew it: the grid drew a tall cover's text on the whole photo, its post on the 3:4 frame, so the text keeps its place on the frame (Arjang Dec 2, 11:47 AM)", async () => {
    const photo = (w, h) => {
      const b = Buffer.alloc(33);
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
      b.writeUInt32BE(13, 8); b.write("IHDR", 12, "ascii"); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); b[24] = 8; b[25] = 2;
      return `data:image/png;base64,${b.toString("base64")}`;
    };
    const tall = photo(1080, 1920), slides = [{ imageUrl: photo(1080, 1350) }];
    const box = { status: "queue", quote: "the quiet hours are where the work gets done", layoutV: 2, textAlign: "left", fontSize: 90, lineCount: 3,
      horizontalPosition: 40, verticalPosition: 20, widthScale: 30, textWidth: 60, extraTexts: [], slides };
    await withCopy(4318, (dir) => writeFileSync(join(dir, "db.json"), JSON.stringify({ voiceSamples: [], nextId: 8, items: [
      { id: 1, imageUrl: tall, ...box, extraTexts: [
        { quote: "on the cover", layoutV: 2, horizontalPosition: 50, verticalPosition: 80, widthScale: 30, textWidth: 40 },
        { quote: "on photo 1", slide: 0, layoutV: 2, horizontalPosition: 50, verticalPosition: 30, widthScale: 30, textWidth: 60 },
      ] },
      { id: 2, imageUrl: tall, ...box, coverFocus: { x: 0.5, y: 0 } }, // the frame at the photo's top
      { id: 3, imageUrl: tall, ...box, slides: [] }, // no carousel: the grid drew it as it draws
      { id: 4, imageUrl: photo(1080, 1440), ...box }, // 3:4 is the frame already
      { id: 5, imageUrl: tall, ...box, slides: [{ ...slides[0], deletedAt: Date.now() }] }, // its photos are gone
      { id: 6, imageUrl: photo(1440, 1080), ...box }, // wide: squeezed, as a cover without photos
      { id: 7, imageUrl: tall, ...box, changedAt: Date.now() },
    ] })), async ({ get, post }) => {
      const r = await post("/api/items/grid-look");
      const byId = new Map(r.saved.map((x) => [x.id, x]));
      assert([...byId.keys()].sort().join() === "1,2,6", `the untouched tall carousel covers and the wide one: ${JSON.stringify(r)}`);
      const q = new Map((await get("/api/items?status=queue")).items.map((x) => [x.id, x]));
      const one = q.get(1);
      // 9:16 at 1080 wide: the 3:4 frame is 1440 tall, 240 down. 20% of 1920 is 384, 144 into the frame: 10%.
      assert(one.verticalPosition === 10 && one.horizontalPosition === 40 && one.widthScale === 30 && one.textWidth === 60 && one.fontSize === 90,
        `the frame's 10% is the photo's 20%, nothing else moves: ${JSON.stringify(one)}`);
      assert(one.extraTexts[0].verticalPosition === 90 && one.extraTexts[1].verticalPosition === 30, `its cover box moves with it, a photo's box doesn't: ${JSON.stringify(one.extraTexts)}`);
      assert(one.gridLook && one.gridLook.frame === 0.75 && one.gridLook.was.main.verticalPosition === 20 && one.gridLook.was.extras[0].verticalPosition === 80,
        `what it had is kept: ${JSON.stringify(one.gridLook)}`);
      assert(q.get(2).verticalPosition === 26.7, `a frame at the top: 384 of 1440 is 26.7%: ${q.get(2).verticalPosition}`);
      assert(q.get(6).horizontalPosition === 24 && q.get(6).verticalPosition === 20, `a wide carousel cover is squeezed, not moved down: ${JSON.stringify(q.get(6))}`);
      for (const id of [3, 4, 5, 7]) assert(q.get(id).verticalPosition === 20 && !q.get(id).gridLook, `cover ${id} is as it was: ${JSON.stringify(q.get(id))}`);
    });
  });
  await check("v1.40 part87 Trash on a carousel trashes only the photo on screen: it leaves the carousel for the rejected pile, never back to the queue, and Undo brings it back (Arjang Dec 2, 1:44 PM)", async () => {
    await withCopy(4319, () => {}, async (c) => {
      const at = "http://localhost:4319";
      const up = async (name) => { const f = new FormData(); f.append("photos", new Blob([PNG_1PX], { type: "image/png" }), name); return (await (await fetch(`${at}/api/items/upload`, { method: "POST", body: f })).json()).created[0]; };
      const slide = async (id, name) => { const f = new FormData(); f.append("slide", new Blob([PNG_1PX], { type: "image/png" }), name); return (await (await fetch(`${at}/api/items/${id}/slides`, { method: "POST", body: f })).json()).item; };
      const list = async (status) => (await c.get(`/api/items?status=${status}`)).items;
      const settle = () => wait(450);
      const a = await up("p87-cover.png");
      await slide(a.id, "p87-one.png");
      let item = await slide(a.id, "p87-two.png");
      const one = item.slides[0], two = item.slides[1];
      // A photo in the carousel: out of the carousel, into the rejected pile at once, and never back in the queue.
      await c.post(`/api/items/${a.id}/slides/0/remove`);
      let r = await c.post(`/api/items/${a.id}/photos/trash`, { mediaUrls: [one.mediaUrl], on: true });
      assert(r.item && r.trashed?.length === 1 && r.trashed[0].imageUrl === one.mediaUrl, `the photo is trashed: ${JSON.stringify(r.trashed)}`);
      await settle();
      let rejected = (await list("rejected")).filter((i) => i.trashedFrom === a.id);
      assert(rejected.length === 1 && rejected[0].imageUrl === one.mediaUrl && rejected[0].title === "p87-one.png", `it's in the rejected pile: ${JSON.stringify(rejected)}`);
      assert(!(await list("queue")).some((i) => i.returnedFrom === a.id), "and not back in the queue");
      const cover = (await list("queue")).find((i) => i.id === a.id);
      assert(cover && cover.slides.filter((s) => !s.deletedAt).length === 1, "the cover and its other photo stay in the queue");
      // Undo: the photo is back in the carousel, and its rejected copy is gone.
      await c.post(`/api/items/${a.id}/slides/0/restore`);
      r = await c.post(`/api/items/${a.id}/photos/trash`, { mediaUrls: [one.mediaUrl], on: false });
      await settle();
      assert(!(await list("rejected")).some((i) => i.trashedFrom === a.id), "Undo takes it back out of the rejected pile");
      assert(!(await list("queue")).some((i) => i.returnedFrom === a.id), "and it doesn't come back as its own cover");
      // The cover's own photo: the next photo is the cover, and the old cover's photo is trashed.
      const oldCover = cover.imageUrl;
      await c.post(`/api/items/${a.id}/photo`, { mediaUrl: one.mediaUrl, mediaType: "image", title: "p87-one.png" });
      await c.post(`/api/items/${a.id}/slides/0/remove`);
      r = await c.post(`/api/items/${a.id}/photos/trash`, { mediaUrls: [oldCover], on: true });
      await settle();
      rejected = (await list("rejected")).filter((i) => i.trashedFrom === a.id);
      assert(rejected.length === 1 && rejected[0].imageUrl === oldCover, `the old cover photo is in the rejected pile: ${JSON.stringify(rejected)}`);
      const now = (await list("queue")).find((i) => i.id === a.id);
      assert(now.imageUrl === one.mediaUrl && now.slides.filter((s) => !s.deletedAt).map((s) => s.mediaUrl).join() === two.mediaUrl, `the carousel goes on without it: ${JSON.stringify(now.slides)}`);
      // A photo still in the cover isn't trashed.
      r = await c.post(`/api/items/${a.id}/photos/trash`, { mediaUrls: [two.mediaUrl], on: true });
      assert(r.trashed.length === 0, `a photo the cover still has stays: ${JSON.stringify(r.trashed)}`);
      const bad = await fetch(`${at}/api/items/${a.id}/photos/trash`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mediaUrls: "x" }) });
      assert(bad.status === 400, `a list of photos is needed: ${bad.status}`);
      // A photo picked from another queued cover: that cover is the same photo, so it goes to the rejected pile too, and
      // Undo puts it back in the queue. One picked from an approved cover leaves that cover as it is.
      const home = await up("p87-home.png"), kept = await up("p87-kept.png");
      await c.post(`/api/items/${kept.id}/decide`, { decision: "approved" });
      item = (await c.post(`/api/items/${a.id}/slides/from`, { itemIds: [home.id, kept.id] })).item;
      const fromHome = item.slides.findIndex((x) => x.fromItemId === home.id), fromKept = item.slides.findIndex((x) => x.fromItemId === kept.id);
      await c.post(`/api/items/${a.id}/slides/${fromHome}/remove`);
      r = await c.post(`/api/items/${a.id}/photos/trash`, { mediaUrls: [item.slides[fromHome].mediaUrl], on: true });
      assert(r.trashed.length === 1 && r.trashed[0].id === home.id, `its queued cover is trashed with it: ${JSON.stringify(r.trashed)}`);
      assert((await list("rejected")).some((i) => i.id === home.id) && !(await list("queue")).some((i) => i.id === home.id), "that cover is in the rejected pile");
      await c.post(`/api/items/${a.id}/slides/${fromHome}/restore`);
      r = await c.post(`/api/items/${a.id}/photos/trash`, { mediaUrls: [item.slides[fromHome].mediaUrl], on: false });
      assert(r.restored.includes(home.id) && (await list("queue")).some((i) => i.id === home.id && !i.decidedAt), `Undo puts it back in the queue: ${JSON.stringify(r)}`);
      await c.post(`/api/items/${a.id}/slides/${fromKept}/remove`);
      r = await c.post(`/api/items/${a.id}/photos/trash`, { mediaUrls: [item.slides[fromKept].mediaUrl], on: true });
      assert(r.trashed.length === 0 && (await list("approved")).some((i) => i.id === kept.id), "an approved cover keeps its photo");
    }, { COVER_REVIEW_RETURN_MS: "150" });
  });
  await check("v1.40 part89 Generate draws only from photos in the cover's own shape, best match first (Arjang Dec 2, 1:44 PM)", async () => {
    await withCopy(4320, () => {}, async (c) => {
      const at = "http://localhost:4320";
      const up = async (name, w, h, about) => {
        const f = new FormData();
        f.append("photos", new Blob([pngSized(w, h)], { type: "image/png" }), name);
        const it = (await (await fetch(`${at}/api/items/upload`, { method: "POST", body: f })).json()).created[0];
        if (about) await c.post(`/api/items/${it.id}/description`, { text: about });
        return it;
      };
      const cover = await up("p89-cover.png", 1536, 2048);
      // The ones that share the cover's words are the wrong shape; the right shape shares none.
      const tall = await up("p89-tall.png", 1080, 1920, "golden hour on the ocean");
      const square = await up("p89-square.png", 1080, 1080, "golden hour on the ocean");
      const feedA = await up("p89-feed-a.png", 768, 1024, "a laptop on a desk");
      const feedB = await up("p89-feed-b.png", 1536, 2048, "a cup of tea");
      const r = await c.post(`/api/items/${cover.id}/slides/generate`, { count: 2, text: "Golden hour on the ocean" });
      const from = (r.item?.slides || []).map((s) => s.fromItemId);
      assert(r.added === 2 && from.every((id) => [feedA.id, feedB.id].includes(id)), `only 3:4 photos join a 3:4 cover: ${JSON.stringify({ added: r.added, from, tall: tall.id, square: square.id })}`);
      assert(r.matched === 0, `none of them share its words, so none count as matched: ${r.matched}`);
      const res = await fetch(`${at}/api/items/${cover.id}/slides/generate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ count: 1 }) });
      const why = (await res.json()).error;
      assert(res.status === 409 && /no other 3:4 photos/.test(why), `with every 3:4 photo in it, it says so: ${res.status} ${why}`);
      // A cover in another shape draws from its own: the tall cover gets the other tall photo, best match first.
      const tallCover = await up("p89-tall-cover.png", 720, 1280);
      const tall2 = await up("p89-tall-2.png", 1080, 1920, "a desk");
      const t = await c.post(`/api/items/${tallCover.id}/slides/generate`, { count: 2, text: "golden hour" });
      assert(t.added === 2 && t.item.slides[0].fromItemId === tall.id && t.item.slides[1].fromItemId === tall2.id, `a 9:16 cover gets 9:16 photos: ${JSON.stringify(t.item?.slides?.map((s) => s.fromItemId))}`);
      // The shape is read from a photo's first bytes, a little first and more only when its header runs long: a phone JPEG
      // with a big EXIF block still reads right.
      const exif = Buffer.alloc(40000);
      exif.write("Exif\0\0", 0, "latin1");
      const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1, (exif.length + 2) >> 8, (exif.length + 2) & 0xff]), exif,
        Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, 0x07, 0x80, 0x04, 0x38, 0x03]), Buffer.alloc(30), Buffer.from([0xff, 0xd9])]);
      const f = new FormData();
      f.append("photos", new Blob([jpeg], { type: "image/jpeg" }), "p89-phone.jpg");
      const phone = (await (await fetch(`${at}/api/items/upload`, { method: "POST", body: f })).json()).created[0];
      const shapes = await c.post("/api/photos/aspects", { ids: [phone.id, cover.id] });
      assert(shapes.aspects[phone.id] === "9:16" && shapes.aspects[cover.id] === "3:4", `past a 40 KB EXIF block: ${JSON.stringify(shapes.aspects)}`);
    });
  });
  await check("v1.40 part95 Pick for me asks the page for the shapes it hasn't read, and goes by the shapes it's told (call 91)", async () => {
    await withCopy(4323, () => {}, async (c) => {
      const at = "http://localhost:4323";
      const upMany = async (list) => {
        const f = new FormData();
        for (const [name, w, h] of list) f.append("photos", new Blob([pngSized(w, h)], { type: "image/png" }), name);
        return (await (await fetch(`${at}/api/items/upload`, { method: "POST", body: f })).json()).created;
      };
      const gen = async (id, body) => {
        const res = await fetch(`${at}/api/items/${id}/slides/generate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        return { status: res.status, body: await res.json() };
      };
      const same = (a, b) => Array.isArray(a) && a.length === b.length && [...a].sort((x, y) => x - y).join() === [...b].sort((x, y) => x - y).join();
      const [cover] = await upMany([["p95-cover.png", 1536, 2048]]);
      // 50 photos this server hasn't read yet: 49 wide ones and one in the cover's 3:4.
      const wide = await upMany(Array.from({ length: 49 }, (_, i) => [`p95-wide-${i}.png`, 2048, 1536]));
      const [fits] = await upMany([["p95-fits.png", 768, 1024]]);
      const ids = [...wide, fits].map((i) => i.id);
      // More than 48 to read: it changes nothing and names the ones it would have to read, so the page reads them a few at a time.
      const cold = await gen(cover.id, { count: 1, text: "" });
      assert(cold.status === 409 && same(cold.body.needShapes, ids) && /shapes/.test(cold.body.error || ""), `cold, it asks for the 50 shapes: ${cold.status} ${JSON.stringify(cold.body).slice(0, 300)}`);
      // The shapes the page read go with the next ask, and they decide: a wide photo told 3:4 joins, so nothing was read for it.
      const told = Object.fromEntries(ids.map((id) => [id, "4:3"]));
      told[fits.id] = "3:4";
      told[wide[0].id] = "3:4";
      const r = await gen(cover.id, { count: 2, text: "", shapes: told });
      const from = (r.body.item?.slides || []).map((s) => s.fromItemId);
      assert(r.status === 200 && r.body.added === 2 && same(from, [fits.id, wide[0].id]), `the told shapes pick, and the 409 added nothing: ${r.status} ${JSON.stringify({ added: r.body.added, from })}`);
      // A label that isn't a shape is read instead.
      const [fits2] = await upMany([["p95-fits-2.png", 1536, 2048]]);
      const r2 = await gen(cover.id, { count: 1, text: "", shapes: { ...told, [fits2.id]: "banana" } });
      assert(r2.status === 200 && r2.body.item.slides.at(-1).fromItemId === fits2.id, `"banana" is read, and it's 3:4: ${r2.status} ${JSON.stringify(r2.body).slice(0, 200)}`);
      // Shapes this server has read itself count too: after the page's reads, nothing is asked for.
      await c.post("/api/photos/aspects", { ids: [...ids, fits2.id] });
      const warm = await gen(cover.id, { count: 1, text: "" });
      assert(warm.status === 409 && !warm.body.needShapes && /no other 3:4 photos/.test(warm.body.error), `warm, it only says there are none left: ${warm.status} ${JSON.stringify(warm.body).slice(0, 200)}`);
    });
  });
  await check("v1.40 part97 Quick Sort's swipe up sends a photo to Cover, a list of its own beside Queue and Approved (Arjang Dec 4)", async () => {
    await withCopy(4324, () => {}, async (c) => {
      const at = "http://localhost:4324";
      const f = new FormData();
      for (const n of ["p97-a.png", "p97-b.png", "p97-c.png"]) f.append("photos", new Blob([pngSized(768, 1024)], { type: "image/png" }), n);
      const [a, b, x] = (await (await fetch(`${at}/api/items/upload`, { method: "POST", body: f })).json()).created;
      const r = await c.post(`/api/items/${a.id}/decide`, { decision: "cover" });
      assert(r.item?.status === "cover" && r.item.decidedAt > 0, `it's a Cover now: ${JSON.stringify(r).slice(0, 200)}`);
      const ids = async (status) => (await c.get(`/api/items?status=${status}`)).items.map((i) => i.id);
      assert(!(await ids("queue")).includes(a.id) && JSON.stringify(await ids("cover")) === JSON.stringify([a.id]), "it leaves the queue for the Cover list");
      const counts = (await c.get("/api/setup/status")).counts;
      assert(counts.cover === 1 && counts.queue >= 2, `the tab's count: ${JSON.stringify(counts)}`);
      // A Cover photo is kept for a cover of its own: it isn't drawn into another carousel.
      const g = await c.post(`/api/items/${x.id}/slides/generate`, { count: 2, text: "" });
      assert(g.added === 1 && g.item.slides.map((s) => s.fromItemId).join() === String(b.id), `Pick for me leaves it out: ${JSON.stringify({ added: g.added, from: g.item?.slides?.map((s) => s.fromItemId) })}`);
      // Undo sends it back to the queue, and a decision it doesn't know says what it takes.
      const back = await c.post(`/api/items/${a.id}/decide`, { decision: "queue" });
      assert(back.item?.status === "queue" && !(await ids("cover")).length, "Undo puts it back in the queue");
      const bad = await fetch(`${at}/api/items/${a.id}/decide`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ decision: "covers" }) });
      assert(bad.status === 400 && /cover/.test((await bad.json()).error), "an unknown decision names cover among the ones it takes");
    });
  });
  await check("v1.40 part99 Chats: the voice endpoint gets a second try; two failures stamp a DM for her Muse, an empty answer doesn't, and voiceretest asks again (call 102)", async () => {
    await withCopy(4325, () => {}, async (c) => {
      const at = "http://localhost:4325";
      const on = await c.post("/api/connectors/voice", { url: `${hiveBase}/functions/v1/test-voice` });
      hive.voiceKeyHash = on.key_sha256;
      const thread = [{ from: "them", kind: "text", text: "hiii", at: new Date(Date.now() - 600000).toISOString() },
        { from: "them", kind: "text", text: "you around tonight?", at: new Date(Date.now() - 300000).toISOString() }];
      let n = 0;
      const chat = async () => { n += 1; return (await c.post("/api/dm/importitem", { kind: "dm", sender: `fan.r${n}`, incoming_text: "you around tonight?", thread_id: `r99-${n}`, thread_messages: thread })).id; };
      const row = (id) => JSON.parse(readFileSync(join(c.dir, "db.json"), "utf8")).dmItems.find((r) => r.id === id);
      const muse = async (id) => (await c.post("/api/dm/draftswanted")).items.some((i) => i.id === id);
      const stats = async () => (await c.post("/api/dm/getsync")).voice;
      // Plays the endpoint's answers, then waits until it drafted the DM or her Muse has it. Answers how often it was asked.
      const settle = async (id, script, start) => {
        hive.voiceScript = [...script];
        const calls = hive.voiceCalls;
        await start();
        for (let i = 0; i < 80; i++) { await wait(100); if (!row(id).draftWanted || await muse(id)) break; }
        await wait(150);
        return hive.voiceCalls - calls;
      };
      const ask = (id, script) => settle(id, script, () => c.post("/api/dm/generatedraft", { id, mode: "dm" }));
      // A failure, a timeout or an empty answer gets one more try, and the second answer is her draft.
      for (const first of ["fail", "slow", "empty"]) {
        const id = await chat();
        const asked = await ask(id, [first, "ok"]);
        const r = row(id);
        assert(asked === 2 && !r.draftWanted && r.draftEngine && r.draftText === "heyy\nwhat u up to", `after ${first}, the retry drafts it: ${JSON.stringify({ asked, w: r.draftWanted, e: r.draftEngine })}`);
      }
      assert((await stats()).fell_back === 0, "a retry that drafts it isn't a fallback");
      // Two failures: her Muse has it, stamped, and the next fills leave it with her.
      const two = await chat();
      assert(await ask(two, ["fail", "fail"]) === 2 && await muse(two), "two failures hand it to her Muse");
      let w = row(two).draftWanted;
      assert(w.voiceFailedAt > 0 && !w.voiceEmptyAt, `stamped: ${JSON.stringify(w)}`);
      const st = await stats();
      assert(st.fell_back === 1 && /502|fallback/.test(st.last_error), `counted once: ${JSON.stringify(st)}`);
      const before = hive.voiceCalls;
      await c.post("/api/dm/listitems", { filter: "all" });
      await wait(400);
      assert(hive.voiceCalls === before, "a DM handed to her Muse isn't asked again");
      // voiceretest clears the stamp, and the endpoint drafts it.
      assert(await settle(two, ["ok"], async () => {
        const t = await c.post("/api/dm/voiceretest", { id: two });
        assert(t.asked === true, `the retest asks: ${JSON.stringify(t)}`);
      }) === 1, "asked once more");
      assert(!row(two).draftWanted && Boolean(row(two).draftEngine), "the retest drafts it");
      // An empty answer twice, or a failure then an empty one: the endpoint answered, so her Muse takes it without the stamp.
      for (const script of [["empty", "empty"], ["fail", "empty"]]) {
        const id = await chat();
        assert(await ask(id, script) === 2 && await muse(id), `${script} hands it to her Muse`);
        w = row(id).draftWanted;
        assert(!w.voiceFailedAt && w.voiceEmptyAt > 0, `not stamped after ${script}: ${JSON.stringify(w)}`);
        assert(await settle(id, ["ok"], () => c.post("/api/dm/voiceretest", { id })) === 1 && !row(id).draftWanted, `a retest drafts it after ${script}`);
      }
      // What a retest won't do: a DM with no draft wanted, a comment, or with no endpoint connected.
      const refused = async (body, why) => {
        const res = await fetch(`${at}/api/dm/voiceretest`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        assert(res.status === 409, `${why}: ${res.status}`);
      };
      await refused({ id: two }, "nothing is waiting");
      const cm = await c.post("/api/dm/importitem", { kind: "comment", source: "live", comment_id: "c-99", sender: "fan.c", incoming_text: "so cute", media_id: "m-99",
        media_permalink: "https://www.instagram.com/p/v99/", media_preview_url: "https://example.com/v.jpg", needs_reply: true });
      await c.post("/api/dm/generatedraft", { id: cm.id, mode: "listening" });
      await refused({ id: cm.id }, "a comment stays with her Muse");
      const last = await chat();
      await ask(last, ["fail", "fail"]);
      await fetch(`${at}/api/connectors/voice`, { method: "DELETE" });
      await refused({ id: last }, "no endpoint connected");
    }, { COVER_REVIEW_VOICE_ORIGINS: hiveBase, COVER_REVIEW_VOICE_TIMEOUT_MS: "400" });
    hive.voiceKeyHash = null;
    hive.voiceScript = [];
  });
  await check("v1.40 part65 collage: a layer's photo comes from her upload or a queue cover, and the layers are kept with the edit (Arjang Nov 29 item 29)", async () => {
    const it = await newItem("collage65.png"), other = await newItem("collage65b.png");
    const f = new FormData(); f.append("photo", new Blob([PNG_1PX], { type: "image/png" }), "mine.png");
    const mine = await (await fetch(`${base}/api/collage-photo`, { method: "POST", body: f })).json();
    assert(/^\/uploads\//.test(mine.url) && (await fetch(`${base}${mine.url}`)).ok, `her upload is kept: ${JSON.stringify(mine)}`);
    const fromQ = await postJson("/api/collage-photo", { fromItemId: other.id });
    assert(/^\/uploads\//.test(fromQ.url), `a queue cover's photo: ${JSON.stringify(fromQ)}`);
    const bad = await fetch(`${base}/api/collage-photo`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fromItemId: 999999 }) });
    assert(bad.status === 400, "a cover that isn't there is refused");
    const ef = new FormData();
    ef.append("photoEdit", JSON.stringify({ source: it.imageUrl, collage: [{ src: mine.url, x: 0.1, y: 0.2, w: 0.5, aspect: 1, crop: { x: 0, y: 0, w: 1, h: 1 } }, { src: "file:///etc/passwd" }] }));
    ef.append("photo", new Blob([TINY_JPEG], { type: "image/jpeg" }), "edited-photo.jpg");
    const r = await (await fetch(`${base}/api/items/${it.id}/photo`, { method: "POST", body: ef })).json();
    assert(r.item.photoEdit.collage.length === 1 && r.item.photoEdit.collage[0].src === mine.url && r.item.photoEdit.collage[0].w === 0.5, `the layers are kept, the bad one dropped: ${JSON.stringify(r.item.photoEdit.collage)}`);
  });
  await check("v1.40 part67 a cropped photo's place in the frame and a photo's text on or off are kept (Arjang Nov 29, 12:38 PM items 1, 3)", async () => {
    const it = await newItem("focus67.png");
    const f = new FormData(); f.append("slide", new Blob([PNG_1PX], { type: "image/png" }), "s67.png");
    await fetch(`${base}/api/items/${it.id}/slides`, { method: "POST", body: f });
    const a = await postJson(`/api/items/${it.id}/focus`, { at: 0, x: 0.2, y: 1.7 });
    assert(a.item.slides[0].focus.x === 0.2 && a.item.slides[0].focus.y === 1, `kept and held in range: ${JSON.stringify(a.item.slides[0].focus)}`);
    const c = await postJson(`/api/items/${it.id}/focus`, { at: null, x: 0.9, y: 0.5 });
    assert(c.item.coverFocus.x === 0.9, "the cover's photo too");
    const back = await postJson(`/api/items/${it.id}/focus`, { at: 0, x: 0.5, y: 0.5 });
    assert(!back.item.slides[0].focus, "the middle clears it");
    const bad = await fetch(`${base}/api/items/${it.id}/focus`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ at: 0 }) });
    assert(bad.status === 400, "x and y are needed");
    const off = await postJson(`/api/items/${it.id}/slides/0/text`, { on: false });
    assert(off.item.slides[0].textOff === true, "the T turns its text off");
    const on = await postJson(`/api/items/${it.id}/slides/0/text`, { on: true });
    assert(!on.item.slides[0].textOff, "and back on");
  });
  await check("v1.40 part69 Drafts: her changes make a cover a draft, the passes that run by themselves don't (Arjang's call 51)", async () => {
    const it = await newItem("draft69.png");
    const ids = async () => { const d = await getJson("/api/drafts"); return { posts: d.posts.map((x) => x.id), reels: d.reels.map((x) => x.id) }; };
    let d = await ids();
    assert(!d.posts.includes(it.id) && !d.reels.includes(it.id), "a new cover isn't a draft");
    await postJson(`/api/items/${it.id}/auto-color`, { textColor: "#FFFFFF" });
    d = await ids();
    assert(!d.posts.includes(it.id), "the color pass doesn't make a draft");
    const s = await postJson(`/api/items/${it.id}/style`, { textAlign: "left" });
    assert(Number.isFinite(s.item.changedAt), "a change she makes stamps it, in the answer too");
    d = await ids();
    assert(d.posts[0] === it.id && !d.reels.includes(it.id), `a post draft, newest first: ${JSON.stringify(d)}`);
    await postJson(`/api/items/${it.id}/reel-style`, { textAlign: "right" });
    d = await ids();
    assert(d.reels[0] === it.id, "the reel's own text makes a reel draft");
    const missing = await fetch(`${base}/api/items/999999/style`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    assert(missing.status === 404, "a cover that isn't there stamps nothing");
  });
  await check("v1.40 part70 the wash check reads the cover's photo, and Wash it takes the location off (Arjang Nov 29, 12:38 PM, second list item 5)", async () => {
    const tiff = Buffer.alloc(80);
    tiff.write("II", 0, "latin1"); tiff.writeUInt16LE(42, 2); tiff.writeUInt32LE(8, 4);
    tiff.writeUInt16LE(1, 8); tiff.writeUInt16LE(0x8825, 10); tiff.writeUInt16LE(4, 12); tiff.writeUInt32LE(1, 14); tiff.writeUInt32LE(26, 18);
    tiff.writeUInt16LE(1, 26); tiff.writeUInt16LE(2, 28); tiff.writeUInt16LE(5, 30); tiff.writeUInt32LE(3, 32); tiff.writeUInt32LE(44, 36);
    const exifData = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff]);
    const app1 = Buffer.concat([Buffer.from([0xff, 0xe1, 0, 0]), exifData]); app1.writeUInt16BE(exifData.length + 2, 2);
    const jpg = Buffer.concat([Buffer.from([0xff, 0xd8]), app1, Buffer.from([0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9])]);
    const form = new FormData();
    form.append("photos", new Blob([jpg], { type: "image/jpeg" }), "garden70.jpg");
    const it = (await (await fetch(`${base}/api/items/upload`, { method: "POST", body: form })).json()).created[0];
    const c = await getJson(`/api/items/${it.id}/wash-check`);
    assert(c.kind === "jpg" && c.place === true && c.ai === false && c.clean === false, `the location is found: ${JSON.stringify(c)}`);
    const w = await postJson(`/api/items/${it.id}/wash`, {});
    assert(w.washed === true && w.report.clean === true && w.item.imageUrl !== it.imageUrl && w.item.imageUrl.startsWith("/uploads/"), `washed into a new file: ${JSON.stringify(w.report)}`);
    const again = await getJson(`/api/items/${it.id}/wash-check`);
    assert(again.clean === true, "clean on the next check");
    const twice = await postJson(`/api/items/${it.id}/wash`, {});
    assert(twice.washed === false && twice.item.imageUrl === w.item.imageUrl, "a clean photo isn't washed again");
    const none = await fetch(`${base}/api/items/${it.id}/wash-check?slide=9`);
    assert(none.status === 404, "a photo that isn't there");
  });
  await check("v1.40 part72 a photo's own background, the reorder mark, and a photo's font pick (Arjang Nov 29, 3:26 PM items 1 and 3)", async () => {
    const it = await newItem("bars72.png");
    for (const nm of ["b72-1.png", "b72-2.png", "b72-3.png"]) {
      const f = new FormData(); f.append("slide", new Blob([PNG_1PX], { type: "image/png" }), nm);
      await fetch(`${base}/api/items/${it.id}/slides`, { method: "POST", body: f });
    }
    const a = await postJson(`/api/items/${it.id}/slide-bars`, { bars: [{ at: 1, color: "#1ed760" }, { at: 2, color: "#1ED760" }] });
    assert(a.item.slides[1].barColor === "#1ED760" && a.item.slides[2].barColor === "#1ED760" && !a.item.slides[0].barColor, `kept per photo: ${JSON.stringify(a.item.slides.map((x) => x.barColor))}`);
    const c = await postJson(`/api/items/${it.id}/slide-bars`, { bars: [{ at: 2, color: null }] });
    assert(!c.item.slides[2].barColor, "null clears it");
    const bad = await fetch(`${base}/api/items/${it.id}/slide-bars`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ bars: [{ at: 9, color: "#000000" }] }) });
    assert(bad.status === 400, "a photo that isn't there");
    const moved = await postJson(`/api/items/${it.id}/slides/arrange`, { ats: [0, 2, 1] });
    assert(!moved.item.slides[0].reorderedAt && moved.item.slides[1].reorderedAt && moved.item.slides[2].reorderedAt, `moved photos are marked: ${JSON.stringify(moved.item.slides.map((x) => x.reorderedAt || 0))}`);
    const s = await postJson(`/api/items/${it.id}/style`, { extraTexts: [{ quote: "on a photo", slide: 0, textFont: "serif", fontSet: true }, { quote: "on the cover", fontSet: true }] });
    assert(s.item.extraTexts[0].fontSet === true && s.item.extraTexts[0].textFont === "serif" && !s.item.extraTexts[1].fontSet, "a photo's font pick is kept; a cover box has no use for it");
  });
  await check("v1.40 part71 New Reel makes a new cover from her picks, the first as its cover, as a reel draft (Arjang Nov 29, 12:38 PM item 8)", async () => {
    const a = await newItem("nr71-a.png"), b = await newItem("nr71-b.png");
    await postJson(`/api/items/${b.id}/edit`, { quote: "the first one's words" });
    await postJson(`/api/items/${b.id}/style`, { textColor: "#FAFFB4", extraTexts: [{ quote: "on the cover" }, { quote: "on a photo", slide: 0 }] });
    const r = await postJson("/api/items/new-reel", { itemIds: [b.id, a.id] });
    const n = r.item;
    assert(n.id !== a.id && n.id !== b.id && n.status === "queue" && n.imageUrl === b.imageUrl && n.reelFrom === b.id, `a new cover with the first photo: ${JSON.stringify(n).slice(0, 300)}`);
    assert(n.slides.length === 1 && n.slides[0].mediaUrl === a.imageUrl && n.slides[0].fromItemId === a.id, "the rest are its photos, in order");
    assert(n.quote === "the first one's words" && n.textColor === "#FAFFB4" && n.extraTexts.length === 1 && n.extraTexts[0].quote === "on the cover", "it starts with the first one's words and look, cover text only");
    const d = await getJson("/api/drafts");
    assert(d.reels.some((x) => x.id === n.id), "a reel draft from the start");
    const twice = await fetch(`${base}/api/items/new-reel`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ itemIds: [a.id, a.id] }) });
    assert(twice.status === 400, "each photo once");
    const gone = await fetch(`${base}/api/items/new-reel`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ itemIds: [999999] }) });
    assert(gone.status === 400, "only covers that are there");
  });
  await check("v1.40 part69 Drafts: a format with Pollen, or a rejected cover, isn't a draft", () => {
    const LOCKED = ["waiting", "leased", "booked", "posted"];
    const items = [
      { id: 1, status: "queue", changedAt: 5 },
      { id: 2, status: "queue", changedAt: 9, pollen: { status: "booked" }, reelChangedAt: 3, pollenReel: { status: "not_sent" } },
      { id: 3, status: "rejected", changedAt: 7, reelChangedAt: 7 },
      { id: 4, status: "approved", changedAt: 8, reelChangedAt: 8, pollenReel: { status: "posted" } },
      { id: 5, status: "queue" },
    ];
    const d = draftsOf(items, LOCKED);
    assert(JSON.stringify(d.posts.map((x) => x.id)) === "[4,1]", `posts: ${JSON.stringify(d.posts)}`);
    assert(JSON.stringify(d.reels.map((x) => x.id)) === "[2]", `reels: ${JSON.stringify(d.reels)}`);
  });
  await check("v1.40 part22 Chats: resetarrivals starts the catch-up over, so what came in before is re-timed, never added twice (room #1614)", async () => {
    const saved = hive.inbox;
    const t = (min) => new Date(Date.now() - min * 60_000).toISOString();
    const ch = { platform: "instagram", handle: "smoke_ig" };
    const reply = (at) => ({ id: "rs", kind: "comment", from_self: true, parent_id: "c-rs-1", story_reply: false, event_id: "c-mine-rs", at, text: "@fan.rs haha",
      channel: ch, from: { id: "100", username: "smoke_ig" }, media: { id: "m-rs", permalink: null, preview_url: null, caption: null } });
    hive.inbox = [reply(t(1))];
    hive.inboxOn = true;
    try {
      await withCopy(4297, () => {}, async (c) => {
        assert((await c.post("/api/connectors/pollen", { code: hive.code })).ok === true, "Pollen is connected on the copy");
        const made = await c.post("/api/dm/importitem", { kind: "comment", source: "live", comment_id: "c-rs-1", sender: "fan.rs", incoming_text: "so cute",
          media_id: "m-rs", media_permalink: "https://www.instagram.com/p/rs/", media_preview_url: "https://example.com/rs.jpg", needs_reply: true,
          thread_messages: [{ from: "them", kind: "text", text: "so cute", at: t(60) }, { from: "them", kind: "text", text: "you there?", at: t(30) }] });
        const read = async () => (await c.post("/api/dm/listitems", { filter: "all" })).items.find((i) => i.id === made.id);
        await c.post("/api/dm/listitems", { filter: "all", light: true });
        let x;
        for (let i = 0; i < 20; i++) { await wait(150); x = await read(); if (x.thread_messages.some((m) => m.from === "me")) break; }
        assert(x.thread_messages.at(-1).from === "me", "first taken with the wrong time");
        hive.inbox = [reply(t(50))]; // the Bee Hive now dates it right, but the cursor is already past it
        await wait(450);
        await c.post("/api/dm/listitems", { filter: "all", light: true });
        await wait(600);
        x = await read();
        assert(x.thread_messages.at(-1).from === "me", "without a reset, nothing changes");
        const bad = await fetch("http://localhost:4297/api/dm/resetarrivals", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
        assert(bad.status === 400, `a call without confirm is refused: ${bad.status}`);
        const r = await c.post("/api/dm/resetarrivals", { confirm: "reset" });
        assert(r.reset === true && r.cursor_was === "t|1" && r.reset_at, `the cursor is cleared: ${JSON.stringify(r)}`);
        await c.post("/api/dm/listitems", { filter: "all", light: true }); // right away, no 20 second rest
        for (let i = 0; i < 20; i++) { await wait(150); x = await read(); if (x.thread_messages.at(-1).from === "them") break; }
        assert(x.thread_messages.map((m) => m.text).join("|") === "so cute|@fan.rs haha|you there?", `re-timed: ${x.thread_messages.map((m) => m.text).join("|")}`);
        assert(x.thread_messages.filter((m) => m.from === "me").length === 1, "never added twice");
        const a = (await c.post("/api/dm/getsync")).arrivals;
        assert(a.reset_at && a.totals.replies_retimed >= 1, `getsync shows the reset and the re-time: ${JSON.stringify(a)}`);
      }, { COVER_REVIEW_BEE_HIVE_URL: `${hiveBase}/api/public/cover-review`, COVER_REVIEW_ARRIVALS_MS: "300", COVER_REVIEW_PHOTO_ORIGINS: hiveBase });
    } finally { hive.inboxOn = false; hive.inbox = saved; }
  });
  await check("v1.40 Chats: a fan's reply inside a comment's thread joins that thread, and the comment settles on whoever wrote last (room #1575)", async () => {
    const saved = hive.inbox;
    const t = (min) => new Date(Date.now() - min * 60_000).toISOString();
    const ch = { platform: "instagram", handle: "smoke_ig" };
    const media = { id: "m-th", permalink: "https://www.instagram.com/p/th/", preview_url: "https://example.com/th.jpg", caption: "Sunday" };
    const ev = (id, extra) => ({ id, kind: "comment", story_reply: false, channel: ch, media, ...extra });
    hive.inbox = [
      ev("e1", { event_id: "c-th-1", at: t(60), text: "dangerous lil bounce", from: { id: "901", username: "dan.th" } }),
      ev("e2", { event_id: "c-th-me1", from_self: true, parent_id: "c-th-1", at: t(50), text: "@dan.th haha", from: { id: "100", username: "smoke_ig" } }),
      ev("e3", { event_id: "c-th-2", parent_id: "c-th-1", at: t(30), text: "@smoke_ig 😎", from: { id: "901", username: "dan.th" } }),
    ];
    hive.inboxOn = true;
    try {
      await withCopy(4194, () => {}, async (c) => {
        assert((await c.post("/api/connectors/pollen", { code: hive.code })).ok === true, "Pollen is connected on the copy");
        const own = await c.post("/api/dm/importitem", { kind: "comment", source: "live", comment_id: "c-th-2", sender: "dan.th", incoming_text: "@smoke_ig 😎",
          media_id: "m-th", media_permalink: media.permalink, media_preview_url: media.preview_url, needs_reply: true });
        const items = async () => (await c.post("/api/dm/listitems", { filter: "all" })).items;
        await c.post("/api/dm/listitems", { filter: "all", light: true });
        let parent;
        for (let i = 0; i < 20; i++) { await wait(150); parent = (await items()).find((x) => x.incoming_text === "dangerous lil bounce"); if (parent?.thread_messages.length === 2) break; }
        assert(parent.thread_messages.map((m) => `${m.from}:${m.text}`).join("|") === "me:@dan.th haha|them:@smoke_ig 😎", `his reply joined the thread in order: ${JSON.stringify(parent.thread_messages)}`);
        assert(parent.needs_reply === true, "he wrote last, so it needs her");
        assert((await items()).find((x) => x.id === own.id).needs_reply === false, "the separate item for his reply stops needing one");
        assert((await items()).filter((x) => x.incoming_text === "@smoke_ig 😎").length === 1, "no new item for it");
        hive.inbox = [...hive.inbox, ev("e4", { event_id: "c-th-me2", from_self: true, parent_id: "c-th-1", at: t(20), text: "@dan.th 🦋", from: { id: "100", username: "smoke_ig" } })];
        await wait(450);
        await c.post("/api/dm/listitems", { filter: "all", light: true });
        for (let i = 0; i < 20; i++) { await wait(150); parent = (await items()).find((x) => x.id === parent.id); if (parent.thread_messages.length === 3) break; }
        assert(parent.thread_messages.at(-1).text === "@dan.th 🦋" && parent.needs_reply === false, "her later reply answers the thread");
        const a = (await c.post("/api/dm/getsync")).arrivals;
        assert(a.totals.replies_threaded === 1, `counted: ${JSON.stringify(a.totals)}`);
      }, { COVER_REVIEW_BEE_HIVE_URL: `${hiveBase}/api/public/cover-review`, COVER_REVIEW_ARRIVALS_MS: "300", COVER_REVIEW_PHOTO_ORIGINS: hiveBase });
    } finally { hive.inboxOn = false; hive.inbox = saved; }
  });
  await check("no em or en dashes anywhere in the app's copy, code or docs (house rule)", async () => {
    const dashes = new RegExp(`[${String.fromCharCode(0x2014, 0x2013)}]`);
    const root = new URL("../", import.meta.url).pathname;
    const files = execFileSync("git", ["ls-files", "client/src", "server", "scripts", "docs", "README.md", "AGENTS.md", "TROUBLESHOOTING.md"], { cwd: root }).toString().split("\n").filter(Boolean);
    const hits = files.filter((f) => existsSync(join(root, f)) && dashes.test(readFileSync(join(root, f), "utf8")));
    assert(!hits.length, `dashes found in: ${hits.join(", ")}`);
  });
  await check("smoke never touched the repo's own data folder", async () => {
    const now = execFileSync("git", ["status", "--porcelain", "--", "data"], { cwd: join(REPO_DATA, "..") }).toString();
    assert(now === repoDataBefore, `repo data changed during smoke:\n${now}`);
    assert(!existsSync(join(REPO_DATA, "db.json")) || repoDataBefore.includes("db.json") || existsSync(join(DATA, "db.json")), "smoke data should be in the temp folder");
    assert(existsSync(join(DATA, "db.json")), "the temp folder should hold the smoke data");
  });
} finally {
  server.kill();
  hiveServer.close();
  symServer.close();
  rmSync(DATA, { recursive: true, force: true });
  for (const d of [SONGS, NO_MANIFEST, join(SONGS, "..", "outside.m4a")]) rmSync(d, { recursive: true, force: true });
}
console.log(process.exitCode ? "SMOKE FAILED" : "SMOKE OK");
