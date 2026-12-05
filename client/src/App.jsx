import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { api, post, upload } from "./api.js";
import { ActionRow, BrandFoot, CaptionRow, ComposeCheck, NoteComposer, RateQuality, StoryControls, SwipeRow } from "./CoverDetails.jsx";
import CoverEditor from "./CoverEditor.jsx";
import EditorSheet from "./EditorSheet.jsx";
import ZoomView from "./ZoomView.jsx";
import PhotoEditor from "./PhotoEditor.jsx";
import { RegenBeacon, RegenPicker, WashAsk } from "./RegenParts.jsx";
import { imageUrlFor, loadImage } from "./CoverCanvas.jsx";
import { NEVER_START, photoTone, pickHouseColor, randomBarColor, randomTextColor, seeded } from "./houseColor.js";
import { coverFrameAspect, editorialLayout, seededRand } from "./editorialLayout.js";
import CoverStage from "./CoverStage.jsx";
import { CoverHeader, ModeSwitch, SongRow } from "./CoverTop.jsx";
import Icon from "./icons.jsx";
import InfoSheet from "./InfoSheet.jsx";
import SearchSheet from "./SearchSheet.jsx";
import DraftsSheet from "./DraftsSheet.jsx";
import { COMPOSE_HOLD_LOCKS, ComposeBar, TMenu } from "./Composer.jsx";
import LibraryView from "./LibraryView.jsx";
import QuickSort from "./QuickSort.jsx";
import DrawView from "./DrawView.jsx";
import GenerateView from "./GenerateView.jsx";
import RemixSheet from "./RemixSheet.jsx";
import QueuePicker, { AddSlideMenu, CAROUSEL_MAX, CoverMinusMenu, DownloadMenu, readShapes } from "./QueuePicker.jsx";
import ReorderTheater from "./ReorderTheater.jsx";
import FolderSheet from "./FolderSheet.jsx";
import ShuffleTheater from "./ShuffleTheater.jsx";
import { STYLE_DEFAULTS, canvasMeasureAt, carouselPlace, colorPatch, ensureFonts, hasCarousel, lookOf, lookPatch, reelView, registerFonts, renderCover, slideFont, textBoxes, withDefaults, withLook } from "./renderCover.js";
import { changedFields, displayTitle, valueForStars } from "./reviewMath.js";
import ScheduleSheet from "./ScheduleSheet.jsx";
import SchedulePostSheet, { SchedulePostButton } from "./SchedulePostSheet.jsx";
import { coverSongEdit } from "./songs/songsData.js";
import SongsView from "./songs/SongsView.jsx";
import { createHistory } from "./undo.js";
import { globalHide, ownQuote, quoteShown } from "./quoteOverlay.js";
import { setBusy as setScreenBusy } from "./busy.js";

const STYLE_KEYS = Object.keys(STYLE_DEFAULTS);
const MAX_BOXES = 5;
const FIT_SLIVER = 10; // px left under the icon row on a phone (part 68)
// A cover's starting color when black was its color and not her pick (1.40.0 part 57, item 4): white, cream, pink, ice.
// Part 78: the layout pass starts a black cover in a reference color (white most often), never yellow.
const START_COLORS = ["#FFFFFF", "#FFFFFF", "#FFFFFF", "#FFB8CF", "#FAFFB4"];
const LOOK_KEYS = ["textFont", "textColor"]; // the queue's look (1.20.0, Big Edit item 1): one font and one color for every queued cover
const STICKY_KEY = "cr-sticky-look"; // her Font lock and Weight lock, on this device (part 82)
const NO_PALETTE = { palette: [], fonts: [], customColors: [], savedColors: [], brandColors: [], lock: { textFont: null, textColor: null }, customFonts: [] };

/** A cover's style with every default filled in, so an edit compares what she actually sees. */
function effectiveStyle(item) {
  const s = withDefaults(item);
  const out = {};
  for (const k of STYLE_KEYS) out[k] = s[k];
  out.extraTexts = Array.isArray(item.extraTexts) ? item.extraTexts : [];
  return out;
}
const pickStyle = (item, keys) => Object.fromEntries(keys.map((k) => [k, effectiveStyle(item)[k]]));
/** A cover with one text box at a new spot: index -1 is the quote, 0 and up her own boxes. */
// m.w is the narrower width a landscape drag re-wrapped the box to (1.27.0, Quill #1145), or null when it kept its width.
// m.s is the size a two-finger pinch gave it (1.35.0), or null when the pinch never happened.
const placed = (m) => ({ horizontalPosition: m.h, verticalPosition: m.v, ...(m.w != null ? { textWidth: m.w } : {}), ...(m.s != null ? { fontSize: m.s } : {}) });
const placeBox = (item, m) => (m.index === -1 ? { ...item, ...placed(m) }
  : { ...item, extraTexts: (item.extraTexts || []).map((b, i) => (i === m.index ? { ...b, ...placed(m) } : b)) });
// Resolves when the browser has a free moment (or after a short wait where it can't say), so a pass in the background
// never competes with her taps.
const whenIdle = () => new Promise((done) => (typeof window !== "undefined" && window.requestIdleCallback
  ? window.requestIdleCallback(() => done(), { timeout: 1000 }) : setTimeout(done, 50)));

// What hides part of the cover photo: mosaic and blur boxes, and the strokes she paints (part 92). They sit on the photo's
// spots, so they come off when the photo changes, and Undo puts them back.
const NO_MARKS = { mosaics: [], strokes: [] };
const marksOn = (it) => {
  const was = { mosaics: it?.imageEdit?.mosaics || [], strokes: it?.imageEdit?.strokes || [] };
  return { was, any: was.mosaics.length > 0 || was.strokes.length > 0 };
};

export default function App({ onScreen, onView } = {}) {
  const [status, setStatus] = useState(null);
  const [list, setList] = useState("queue");
  const [items, setItems] = useState([]);
  const [index, setIndex] = useState(0);
  const [view, setView] = useState("cover");
  const [story, setStory] = useState(false);
  // What the editor saves to (1.40.0 part 60): the post, or the reel's own text once the reel is unlinked.
  const draftTarget = useRef("post");
  const [slide, setSlide] = useState(0);
  const [draft, setDraft] = useState(null);
  const [zoom, setZoom] = useState(null); // the magnifier (1.7): { source, slideUrl } while the photo is flown up
  const [photoEditor, setPhotoEditor] = useState(null); // the photo editor (1.40.0 part 62): the photo it's on, while open
  const [replacePick, setReplacePick] = useState(null); // Replace from the queue (part 63): the photo it replaces
  const [regenInfo, setRegenInfo] = useState(null); // Regenerate (part 64): whether it can run here, and about how long it takes
  const [regenPick, setRegenPick] = useState(false); // the 8 new photos' picker
  const [washAsk, setWashAsk] = useState(null); // a download while a new photo is still being washed: { list, fn, waiting }
  const [collagePick, setCollagePick] = useState(null); // Collage from the queue (part 65): { resolve } while the picker is open
  const [activeBox, setActiveBox] = useState(-1);
  const [editSlide, setEditSlide] = useState(null); // the photo the editor is on: null is the cover, a number a carousel photo (1.20.0)
  const [pickMode, setPickMode] = useState(false);
  const [saveState, setSaveState] = useState("idle"); // the editor saves as she goes (1.8): idle | saving | saved | error
  const [busy, setBusy] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [sheet, setSheet] = useState(null); // { items, stop } while the Schedule sheet is open
  const [palette, setPalette] = useState(NO_PALETTE);
  // The editor reads the palette while it works, so it never reads one from before the last change (1.20.0).
  const paletteNow = useRef(NO_PALETTE);
  const applyPalette = useCallback((p) => {
    if (!p) return;
    registerFonts(p.customFonts); // her own fonts, from her data folder (1.20.0, Big Edit item 4)
    const next = { palette: p.palette || [], fonts: p.fonts || [], customColors: p.customColors || [], savedColors: p.savedColors || [], brandColors: p.brandColors || [],
      lock: p.lock || NO_PALETTE.lock, customFonts: p.customFonts || [] };
    paletteNow.current = next;
    setPalette(next);
  }, []);
  const [quotesStatus, setQuotesStatus] = useState(null);
  const [quizQuotes, setQuizQuotes] = useState([]);
  const [pollen, setPollen] = useState(null);
  const [ctas, setCtas] = useState([]); // the space's comment CTAs (1.10); none means no switch under the caption
  const [symphony, setSymphony] = useState(null); // Symphony online (1.12): connected means the Songs screen is there
  const [songsFrom, setSongsFrom] = useState("cover"); // where the Songs screen goes back to: a cover, or all covers
  const [toast, setToast] = useState(null);
  const [remixOpen, setRemixOpen] = useState(false); // the remix menu (1.17.0)
  const [addMenu, setAddMenu] = useState(false); // the carousel's + (1.37.0)
  const [queuePick, setQueuePick] = useState(false); // Choose From Queue (1.37.0)
  const [theater, setTheater] = useState(false); // Pick from shuffle (1.40.0 part 19): theater mode, quote off while open
  const [findingQuote, setFindingQuote] = useState(false);
  const [dlMenu, setDlMenu] = useState(false); // the carousel's Download menu (1.40.0 part 27)
  const [coverMinus, setCoverMinus] = useState(false); // the minus on the cover asks: remove or reorder (1.40.0 part 38)
  const [reorder, setReorder] = useState(false); // the hold-and-drag reorder (1.40.0 part 38)
  const [reelPick, setReelPick] = useState(false); // New Reel's picker (1.40.0 part 44)
  const [folderEdit, setFolderEdit] = useState(null); // a folder sheet: { folder } to edit, { folder: null } for a new one (part 50)
  // The reel's safe zone in Story view (1.40.0 part 43): on or off, and how strong, kept on this device.
  const [reelSafe, setReelSafeNow] = useState(() => {
    try { const v = JSON.parse(localStorage.getItem("cr-reel-safe") || "null"); if (v && typeof v === "object") return { on: Boolean(v.on), opacity: Number(v.opacity) || 0.6 }; } catch { /* fine */ }
    return { on: false, opacity: 0.6 };
  });
  const setReelSafe = (v) => { setReelSafeNow(v); try { localStorage.setItem("cr-reel-safe", JSON.stringify(v)); } catch { /* fine */ } };
  // Pick by shape (1.40.0 part 42): since part 89, Pick and Swipe to pick each start at the cover's own shape every time
  // they open (Arjang Dec 2, 1:44 PM), so nothing is kept here.
  const [allReady, setAllReady] = useState(false); // Get quote at work (1.40.0 part 20): a note stays up until it's done
  const [deckOrder, setDeckOrder] = useState("random"); // the deck's order (1.40.0 part 18): random or recent, as the server says
  const [postSheet, setPostSheet] = useState(null); // Schedule Post (1.38.0): the cover as she saw it when she opened it
  const [remixing, setRemixing] = useState([]); // remixes still being made: each comes next once it's done
  // The swipe (1.34.0, Arjang Nov 26: like Tinder). intent is where the card on the stage is headed, for the swipe row's
  // buttons: { dir, solid, phase }. enterFrom is a cover Rewind brings back, flying in from the side it left by.
  const [intent, setIntent] = useState(null);
  const [enterFrom, setEnterFrom] = useState(null);
  const stageApi = useRef(null); // the stage's fly(dir) and busy(), for the X and heart buttons
  const swipes = useRef([]); // her swipes in this list, newest last, for Rewind
  const leaving = useRef(new Set()); // covers swiped away whose decision hasn't reached the server yet
  const inFlight = useRef(0); // swipe and rewind calls still on their way
  const [drawnId, setDrawnId] = useState(null); // the cover whose photo is on screen: only that one can be decided
  const [loads, setLoads] = useState(0); // counts finished loads; each one starts the caption fill loop (1.9)
  const [checksReady, setChecksReady] = useState(false); // the 1.13.9 recheck has had its turn: checks can start (1.21.0)
  const [checkTick, setCheckTick] = useState(0);
  const draftSaved = useRef(null); // the open draft as it stands on the server; each autosave sends only what changed
  const draftNow = useRef(null);
  const saveChain = useRef(Promise.resolve(true));
  const sheetDismiss = useRef(null); // closes the editor sheet with its slide, from a tap off the photo
  const pending = useRef({}); // typed but not yet saved: { [itemId]: { note, caption, song } }
  const stepping = useRef(false);
  const [, setHistoryTick] = useState(0);
  const history = useRef(createHistory(50));
  const pendingId = useRef(null);
  const noteRef = useRef(null);

  const say = useCallback((text) => setToast({ text, at: Date.now() }), []);
  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(null), 2800);
    return () => clearTimeout(t);
  }, [toast]);

  // 1.27.1 (room #1193, #1207, Quill #1208): one call that fails never blanks Covers. Before, the four calls shared one
  // Promise.all with no catch, so any one failing threw before the list was set and the screen read "Your queue is clear."
  // Now each call settles on its own, the covers list is tried up to 3 times, and a failure stays on screen (loadError)
  // naming the call, with Try again, until a load works. A failed list keeps the covers she had and never reads as empty.
  const [loadError, setLoadError] = useState(null); // { calls: [names], items: true when the covers list failed, why }
  // keep (1.34.0): the cover on screen stays on screen, wherever the fresh list puts it.
  const load = useCallback(async ({ keep = false } = {}) => {
    const failed = [];
    let why = "";
    const soft = (path, name) => api(path).catch((e) => {
      console.error(`Cover Review: ${path} didn't load: ${e.message}`);
      if (name) { failed.push(name); why ||= e.message; }
      return null;
    });
    const listOf = async () => {
      for (let tries = 1; tries <= 3; tries++) {
        try { return await api(`/api/items?status=${list}`); } catch (e) {
          console.error(`Cover Review: /api/items?status=${list} didn't load (try ${tries}): ${e.message}`);
          if (tries === 3) { failed.unshift("the covers list"); why = e.message; return null; }
          await new Promise((r) => setTimeout(r, 600 * tries));
        }
      }
      return null;
    };
    const [s, q, qs, quiz, pc, pal, calls, sym] = await Promise.all([
      soft("/api/setup/status", "setup status"), listOf(), soft("/api/quotes/status", "quotes status"), soft("/api/quiz/quotes", "quiz quotes"),
      soft("/api/pollen/channels"), soft("/api/palette"), soft("/api/settings/caption-ctas"), soft("/api/connectors/symphony"),
    ]);
    setSymphony(sym);
    if (s) setStatus(s);
    if (qs) setQuotesStatus(qs);
    if (quiz) setQuizQuotes(quiz.quotes);
    setPollen(pc);
    applyPalette(pal);
    setCtas(calls?.ctas || []);
    if (q) {
      if (keep === true && pendingId.current == null && currentIdNow.current != null) pendingId.current = currentIdNow.current;
      // A cover she just swiped away stays away while its decision is still on its way (1.34.0).
      setItems((Array.isArray(q.items) ? q.items : []).filter((i) => !leaving.current.has(i.id))); // a failed list keeps the covers she had
      if (q.order === "random" || q.order === "recent") setDeckOrder(q.order);
    }
    setLoadError(failed.length ? { calls: failed, items: !q, why } : null);
    if (q) setLoads((n) => n + 1);
  }, [list, applyPalette]);
  // Fresh songs and picks (1.40.0 part 51, Damiana via Rose #1997): while the deck is open and she isn't editing, every
  // 20 seconds and whenever the app comes back to the front, the cover she's on and the next five are asked for again, and
  // a new song, Symphony pick or quote is swapped in where it sits. Her place never moves, and a cover with a change of
  // hers still on its way is left alone. When Symphony's pick lands on the cover she's looking at, she's told.
  const freshAsk = useRef(false);
  const refreshNear = useCallback(async () => {
    if (freshAsk.current || document.hidden) return;
    const near = itemsNow.current.slice(indexNow.current, indexNow.current + 6).filter((i) => !pending.current[i.id] && !leaving.current.has(i.id));
    if (!near.length) return;
    freshAsk.current = true;
    try {
      const r = await post("/api/items/fresh", { ids: near.map((i) => i.id) });
      const got = new Map((r?.items || []).map((i) => [i.id, i]));
      const onId = itemsNow.current[indexNow.current]?.id;
      let landed = false;
      setItems((prev) => prev.map((it) => {
        const f = got.get(it.id);
        if (!f || pending.current[it.id] || f.status !== it.status) return it;
        const changed = Object.keys(f).some((k) => k !== "id" && JSON.stringify(f[k] ?? null) !== JSON.stringify(it[k] ?? null));
        if (!changed) return it;
        if (it.id === onId && f.symphony && !it.symphony) landed = true;
        return { ...it, ...f };
      }));
      if (landed) say("Symphony's pick is in.");
    } catch { /* the next ask tries again */ } finally { freshAsk.current = false; }
  }, [say]);
  useEffect(() => {
    if (view !== "cover" || draft) return undefined;
    const t = setInterval(refreshNear, 20000);
    const back = () => { if (!document.hidden) refreshNear(); };
    document.addEventListener("visibilitychange", back);
    window.addEventListener("focus", back);
    refreshNear();
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", back); window.removeEventListener("focus", back); };
  }, [view, draft, list, index, refreshNear]);
  const retryLoad = () => { load().catch((e) => say(e.message)); };
  const loadErrorBar = loadError && (
    <div className="loadError" role="alert">
      <p>{loadError.calls.join(", ").replace(/^./, (c) => c.toUpperCase())} didn't load{loadError.why ? `: ${loadError.why}` : ""}.</p>
      <button type="button" className="linkBtn" onClick={retryLoad}>Try again</button>
    </div>
  );
  useEffect(() => { load().catch((e) => say(e.message)); }, [load, say]);

  // Captions (1.9), the original's fill loop: every caption a model may draft (blank, or the offline placeholder)
  // gets a draft before she reaches it, off-screen covers first. The server keeps a typed caption: a draft lands only
  // while the caption is unchanged. A copy with no model answers no-model once, and the loop rests for the session.
  const filling = useRef(false);
  const noModel = useRef(false);
  async function fillCaptions(onScreenId) {
    if (filling.current || noModel.current) return;
    filling.current = true;
    try {
      const { ids } = await api("/api/captions/wanted");
      for (const id of [...ids.filter((i) => i !== onScreenId), ...ids.filter((i) => i === onScreenId)]) {
        const r = await post(`/api/items/${id}/caption-fill`, {});
        if (r.reason === "no-model") { noModel.current = true; break; }
        if (r.drafted && r.item) setItems((prev) => prev.map((i) => (i.id === r.item.id ? { ...i, caption: r.item.caption, captionSource: r.item.captionSource } : i)));
      }
    } catch { /* a draft is a nicety: the caption she has stays */ }
    filling.current = false;
  }

  // The editorial layout pass (1.40.0 part 57, Arjang Nov 29 items 3 and 14). It replaces the model placement pass
  // (1.13.8): every queued cover whose quote hasn't been laid out by the editorial rules gets its own layout, all at
  // once, so the whole queue shows it. Each cover's layout is seeded by its id, so it's steady on every device. The
  // server saves it with layoutV 2, opacity 100, and a starting color that isn't black when black was its color and not
  // her pick. A draft she has open keeps its own fields until she leaves it.
  const placing = useRef(false);
  async function fillPlacements() {
    if (placing.current) return;
    placing.current = true;
    try {
      const { items: wanted = [] } = await api("/api/layouts/wanted");
      const fonts = new Set();
      const layouts = [];
      for (const w of wanted) {
        if (!w.aspect) continue;
        const box = { ...withDefaults(w), quote: w.quote };
        if (!fonts.has(`${w.textFont}:${w.fontWeight}`)) { fonts.add(`${w.textFont}:${w.fontWeight}`); await ensureFonts({ ...box, showQuote: true }).catch(() => {}); }
        const measure = canvasMeasureAt(box) || ((px) => (t) => t.length * px * 0.5);
        const rand = seededRand(w.id);
        const fields = editorialLayout(w.quote, coverFrameAspect(w.aspect, w.carousel), measure, rand, { tile: true }); // part 98: inside the grid's tile
        if (!fields) continue;
        if (!w.textColorSet && String(w.textColor).toUpperCase() === "#000000") fields.textColor = START_COLORS[Math.floor(rand() * START_COLORS.length)];
        layouts.push({ id: w.id, fields });
      }
      for (let i = 0; i < layouts.length; i += 200) {
        const { saved = [] } = await post("/api/items/layouts", { layouts: layouts.slice(i, i + 200) });
        const byId = new Map(saved.map((x) => [x.id, x]));
        if (byId.size) setItems((prev) => prev.map((it) => (byId.has(it.id) ? { ...it, ...byId.get(it.id) } : it)));
      }
    } catch { /* laying out is a nicety: the text she has stays, and it's tried again on the next load */ }
    placing.current = false;
  }

  // The grid's look, kept (1.40.0 part 86, Arjang Dec 2, 11:47 AM): the server writes the text the grid drew into each
  // wide queued cover once (server/gridLook.js), so the cover and its post draw what the grid showed. Asked once a
  // visit, first thing; after the first time the server answers that it's done.
  const gridLookAsked = useRef(false);
  async function keepGridLook() {
    if (gridLookAsked.current) return;
    gridLookAsked.current = true;
    try {
      const { saved = [] } = await post("/api/items/grid-look", {});
      const byId = new Map(saved.map((x) => [x.id, x]));
      if (byId.size) setItems((prev) => prev.map((it) => (byId.has(it.id) ? { ...it, ...byId.get(it.id) } : it)));
    } catch { gridLookAsked.current = false; /* asked again on the next load */ }
  }

  // 1.13.9's one-time recheck (Quill #706, #707 and #719). A compose check saved before 1.13.9 was made when every post
  // started with its quote off, so it can say NOT NEEDED for a quote that shows now. Each one is checked once more:
  // idle, one cover at a time, the one on screen last, beacons only. Only a cover whose check changed is patched, and
  // only its check, so nothing else on the screen moves. A cover that fails keeps its saved check until the next load.
  const rechecking = useRef(false);
  async function recheckSavedChecks(onScreenId) {
    if (rechecking.current) return;
    rechecking.current = true;
    try {
      const { ids } = await api("/api/beacons/wanted");
      for (const id of [...ids.filter((i) => i !== onScreenId), ...ids.filter((i) => i === onScreenId)]) {
        await whenIdle();
        try {
          const r = await post(`/api/items/${id}/recheck`, {});
          if (!r.rechecked || !r.item) continue;
          // The check's caveman lines (1.21.0) come with every recheck, so the card has them without a second check.
          setItems((prev) => prev.map((i) => (i.id === r.item.id && r.item.rationale ? { ...i, rationale: r.item.rationale } : i)));
          if (!r.changed?.length) continue;
          const fresh = { beacons: r.item.beacons, composeAttestedAt: r.item.composeAttestedAt, beaconsVersion: r.item.beaconsVersion };
          // A check that came back from something else in the meantime is as new as this one: it stays.
          setItems((prev) => prev.map((i) => (i.id === r.item.id && !(Number(i.beaconsVersion || 0) >= fresh.beaconsVersion) ? { ...i, ...fresh } : i)));
        } catch { /* this cover keeps its saved check until the next load */ }
      }
    } catch { /* the recheck only refreshes saved checks: every cover stays as it is */ }
    rechecking.current = false;
  }

  // Keep her place: a cover opened from the grid, or the same spot after a cover leaves the list.
  useEffect(() => {
    if (pendingId.current != null) {
      const at = items.findIndex((i) => i.id === pendingId.current);
      pendingId.current = null;
      if (at >= 0) { setIndex(at); return; }
    }
    setIndex((i) => Math.min(i, Math.max(0, items.length - 1)));
  }, [items]);

  // While a cover waits for Pollen, keep the Approved grid's badges fresh.
  const pollenPending = list === "approved" && items.some((i) => [i.pollen, i.pollenReel, i.pollenStory].some((r) => ["waiting", "leased"].includes(r?.status)));
  useEffect(() => {
    if (!pollenPending || sheet || postSheet) return undefined;
    const t = setInterval(() => load().catch(() => {}), 15000);
    return () => clearInterval(t);
  }, [pollenPending, sheet, postSheet, load]);

  const current = items[index] || null;
  const currentIdNow = useRef(null);
  currentIdNow.current = current?.id ?? null;
  const itemsNow = useRef(items);
  itemsNow.current = items;
  const indexNow = useRef(index);
  indexNow.current = index;
  // An editor or a sheet open means she's busy: the update notes above both screens wait for a quiet minute (1.13.10, 1.14).
  const inUse = Boolean(draft) || infoOpen || Boolean(sheet) || remixOpen || addMenu || queuePick || theater || Boolean(postSheet);
  useEffect(() => { setScreenBusy("covers", inUse); }, [inUse]);
  useEffect(() => () => setScreenBusy("covers", false), []);
  // A queued cover draws with the queue's look (1.20.0, Big Edit items 1 and 2): her last font and color, or her default color.
  // Part 82 (Arjang Dec 2): her Font lock and Weight lock are this device's look. Locked, a font or weight shows on every
  // queued cover and every photo's text until she unlocks it, with nothing rewritten (a cover takes it when it's decided).
  const [sticky, setStickyState] = useState(() => { try { return JSON.parse(localStorage.getItem(STICKY_KEY) || "{}") || {}; } catch { return {}; } });
  const setSticky = (patch) => setStickyState((was) => {
    const next = { ...was, ...patch };
    for (const k of Object.keys(next)) if (next[k] == null) delete next[k];
    try { localStorage.setItem(STICKY_KEY, JSON.stringify(next)); } catch { /* private mode: it lasts this visit */ }
    return next;
  });
  const look = useMemo(() => ({ ...lookOf(palette), ...sticky }), [palette, sticky]);
  const lookNow = useRef(look);
  lookNow.current = look;
  // A text box she's placing by hold and drag (1.20.0, Big Edit item 9) shows where her thumb has it until it's saved.
  const [moving, setMoving] = useState(null);
  const movingNow = useRef(null);
  const drawnNow = withLook(current, look);
  // The Reel tab draws the reel's own text once it's unlinked (1.40.0 part 60, Arjang Nov 29 item 27).
  const reelOwn = Boolean(story && current?.reel?.unlinked);
  // In the Reel the text stays on every photo, in the same spot (part 71, Arjang Nov 29, 12:38 PM item 7).
  const viewNow = story && drawnNow ? { ...(reelOwn ? reelView(drawnNow) : drawnNow), reelText: true } : drawnNow;
  const shown = draft && current && draft.id === current.id ? draft
    : moving && current && moving.id === current.id ? placeBox(viewNow, moving) : viewNow;
  const quoteOn = Boolean(quoteShown(shown, quotesStatus?.quoteOverlay) && quotesStatus?.unlocked) && !theater; // 1.13.9: global hide, else the post's own (on by default); off in theater mode (1.40.0 part 19)
  const activeSlides = useMemo(() => (shown?.slides || []).map((s, at) => ({ ...s, at }))
    .filter((s) => !s.deletedAt).sort((a, b) => (a.position ?? 0) - (b.position ?? 0)), [shown]);
  // The magnifier works on the cover or a photo slide, never in Story view or on a video (1.7).
  const zoomable = !story && !(slide > 0 && activeSlides[slide - 1]?.mediaType === "video");
  useEffect(() => { setSlide(0); setPickMode(false); }, [current?.id]);
  // One screen on a phone (part 68, Arjang Nov 29, 12:38 PM, second list item 7): the top bar, the title and song, the
  // photo bars, the photo, the swipe row and the icon row fit above the Muse tab bar with a sliver to spare. The stage
  // gives up height when the screen is short. Measured once per screen width (the toolbars sliding away and a keyboard
  // opening never resize it), and again when the rows above or below the photo change.
  const [fitH, setFitH] = useState(null);
  const fitWidth = useRef(0);
  const hasCover = Boolean(current);
  useLayoutEffect(() => {
    if (!hasCover || view !== "cover") return undefined;
    const measure = () => {
      const stage = document.querySelector("main .stage"), row = document.querySelector("main .actionRow");
      if (!stage || !row) return;
      fitWidth.current = window.innerWidth;
      const hostBar = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--host-bar")) || 0;
      const sr = stage.getBoundingClientRect();
      const top = sr.top + window.scrollY, below = row.getBoundingClientRect().bottom - sr.bottom;
      const next = Math.floor(window.innerHeight - hostBar - top - below - FIT_SLIVER);
      setFitH(next > 200 ? next : null);
    };
    measure();
    const onResize = () => { if (window.innerWidth !== fitWidth.current) measure(); };
    window.addEventListener("resize", onResize);
    // A notice above the photo, or a row under it that grows, moves the rows: fit again. The stage's own height never
    // changes what it measures, so this settles at once.
    const root = document.getElementById("root") || document.body; // the screen switch above the app counts too (part 69)
    const ro = typeof ResizeObserver === "undefined" || !root ? null : new ResizeObserver(() => measure());
    ro?.observe(root);
    return () => { window.removeEventListener("resize", onResize); ro?.disconnect(); };
  }, [hasCover, view, story, activeSlides.length > 0]); // eslint-disable-line react-hooks/exhaustive-deps
  // The editor belongs to one cover: if that cover leaves the screen, the editor closes with it.
  useEffect(() => { if (draft && current?.id !== draft.id) finishEdit(); }, [current?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setZoom(null); }, [current?.id, view]); // another cover starts unzoomed, like the original
  // The next cover's photo starts loading now, so moving on is instant.
  useEffect(() => { const next = items[index + 1]; if (next) loadImage(imageUrlFor(next)).catch(() => {}); }, [items, index]);
  const coverReady = Boolean(current) && drawnId === current.id;
  useEffect(() => { if (loads) fillCaptions(current?.id ?? null); }, [loads]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (loads) keepGridLook(); }, [loads]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!loads) return undefined;
    const run = async () => { await recheckSavedChecks(current?.id ?? null); setChecksReady(true); await fillPlacements(); };
    const idle = typeof window !== "undefined" && window.requestIdleCallback;
    const handle = idle ? window.requestIdleCallback(run, { timeout: 3000 }) : setTimeout(run, 800);
    return () => (idle ? window.cancelIdleCallback(handle) : clearTimeout(handle));
  }, [loads]); // eslint-disable-line react-hooks/exhaustive-deps
  // The compose check comes checked (1.21.0, Big Edit item 12): the moment a cover is second in the queue, the one after
  // the cover on screen, it's checked, and so is the cover on screen when it isn't yet, or when what it shows changed
  // since its check (the quote, the song, or whether the quote shows). A check saved before 1.13.9 is left to that pass,
  // which runs first. One check at a time, when the browser is free; one that fails waits for the next load. Only the
  // check is patched in, so nothing else moves. A copy with a model writes its own lines after each check
  // (rationale-fill); one without answers no-model once, and that rests for the session.
  const checking = useRef(false);
  const checkFailed = useRef(new Set());
  const checkedAs = useRef(new Map()); // id -> what the cover showed when this page checked it: never the same check twice
  const linesModel = useRef(true);
  const quoteOnFor = (item) => Boolean(quoteShown(item, quotesStatus?.quoteOverlay) && quotesStatus?.unlocked);
  // The cover a swipe uncovers (1.34.0): the next one, or the one before when she's on the last.
  const under = useMemo(() => { const n = items[index + 1] ?? items[index - 1]; return n ? withLook(n, look) : null; }, [items, index, look]);
  const underQuoteOn = under ? quoteOnFor(under) : false;
  const shownAs = (item) => JSON.stringify([String(item.quote ?? ""), String(item.song ?? ""), quoteOnFor(item)]);
  const linesFor = (item) => {
    const b = item?.rationale?.basedOn;
    return b && b.quote === String(item.quote ?? "") && b.song === String(item.song ?? "") && Boolean(b.quoteOn) === quoteOnFor(item) ? item.rationale : null;
  };
  const wantsCheck = (item) => Boolean(item?.imageUrl) && !checkFailed.current.has(item.id) && checkedAs.current.get(item.id) !== shownAs(item)
    && (!item.beacons || !linesFor(item));
  const toCheck = checksReady && quotesStatus && view === "cover" ? [items[index], items[index + 1]].filter(wantsCheck) : [];
  const toCheckKey = toCheck.map((i) => i.id).join();
  useEffect(() => {
    if (!toCheckKey || checking.current) return;
    checking.current = true;
    (async () => {
      for (const it of toCheck) {
        await whenIdle();
        try {
          checkedAs.current.set(it.id, shownAs(it));
          let { item } = await post(`/api/items/${it.id}/verify`);
          if (linesModel.current && item.rationale?.source !== "model") {
            const r = await post(`/api/items/${it.id}/rationale-fill`, {}).catch(() => null);
            if (r?.reason === "no-model") linesModel.current = false;
            else if (r?.drafted && r.item) item = r.item;
          }
          const check = { beacons: item.beacons, composeAttestedAt: item.composeAttestedAt, beaconsVersion: item.beaconsVersion, rationale: item.rationale ?? null };
          setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, ...check } : i)));
        } catch { checkFailed.current.add(it.id); }
      }
      checking.current = false;
      setCheckTick((t) => t + 1); // look again: she may have moved on meanwhile
    })();
  }, [toCheckKey, checkTick]); // eslint-disable-line react-hooks/exhaustive-deps

  // The boxes she has dragged on this cover this session leave the deck's safe hold, like the original's
  // positionedTextIds (1.13.8): never saved, and cleared when the cover changes.
  const [free, setFree] = useState(() => new Set());
  useEffect(() => { setFree(new Set()); }, [current?.id]);
  const freeBox = useCallback((i) => setFree((f) => (f.has(i) ? f : new Set([...f, i]))), []);
  useEffect(() => { if (slide > activeSlides.length) setSlide(activeSlides.length); }, [activeSlides.length, slide]);

  // 1.14.1 (Arjang #790): the cover fills the column edge to edge (1.13.4's phone fit is gone). The magnifier's button
  // sits in the action row and opens the zoom through zoomRef. While the Spotify card is open, the header and the view
  // switch move up out of its way, so the cover never moves. Color lock rides on Randomize layout, on by default.
  const zoomRef = useRef(null);
  const [playerUp, setPlayerUp] = useState(false);
  // What Randomize keeps as it is (1.40.0 part 68, Arjang Nov 29, 12:38 PM item 13), from the hold menu on its button. Kept on
  // this device. Color starts locked, as Color lock did; font and weight start locked, since Randomize never changed them.
  // Part 77 (Arjang Nov 30): what she set herself is kept apart from the defaults. Blur and glass start locked too, since
  // Randomize never changed them. A lock she sets from the composer (a value set in Height, Weight or Glass, a hold on Color,
  // a hold on its Randomize) lands here too, so it holds on every slide and cover until she unlocks it in the menu.
  const LOCK_KEY = "cr-randomize-locks";
  // Background color (part 87) starts locked too: Randomize never changed a photo's bars before.
  const LOCK_DEFAULTS = { color: true, font: true, weight: true, glass: true, background: true };
  const [lockSaved, setLockSaved] = useState(() => {
    try { const v = JSON.parse(localStorage.getItem(LOCK_KEY) || "{}"); return v && typeof v === "object" ? v : {}; } catch { return {}; }
  });
  const locks = { ...LOCK_DEFAULTS, ...lockSaved };
  const setLock = (key, on) => setLockSaved((l) => {
    if (l[key] === on) return l;
    const next = { ...l, [key]: on };
    try { localStorage.setItem(LOCK_KEY, JSON.stringify(next)); } catch { /* private mode keeps it for now */ }
    return next;
  });
  const lockSavedRef = useRef(lockSaved);
  lockSavedRef.current = lockSaved;
  const colorLock = Boolean(locks.color);
  // A new layout with her locks: what's locked keeps her value; an unlocked font or weight is drawn at random too.
  // Part 77: Placement keeps where the text sits and how wide it runs; Blur and glass, when unlocked, draws a blur of 0 to 3
  // px at full opacity.
  // chosen: the font and weight drawLook picked before the layout (part 87), so the text was measured in them.
  const withLocks = (patch, was, lk = locks, chosen = null) => {
    const p = { ...patch };
    if (lk.placement) for (const k of ["horizontalPosition", "verticalPosition", "textWidth", "widthScale"]) p[k] = was[k];
    if (lk.size) { p.fontSize = was.fontSize; p.lineCount = was.lineCount; }
    if (lk.align) p.textAlign = was.textAlign;
    if (lk.height) { p.heightScale = was.heightScale; p.textHeight = was.textHeight; }
    if (lk.stroke) p.textStroke = was.textStroke; // the Stroke slider's lock (part 82)
    const drawn = chosen || drawLook(was, lk);
    if (!lk.font && drawn.textFont) p.textFont = drawn.textFont;
    if (!lk.weight && drawn.fontWeight) p.fontWeight = drawn.fontWeight;
    if (!lk.glass) { p.textBlur = Math.floor(Math.random() * 4); p.opacity = 100; }
    return p;
  };
  // The font and weight a Randomize draws (part 87, Arjang Dec 2, 1:44 PM: justify didn't hold up after Randomize). They
  // were drawn after the layout, which was measured in the old font, so a new font drew wider or narrower than its
  // layout, and a justified block spread to a width meant for another font. Now they're drawn first and laid out in.
  const drawLook = (was, lk = locks) => ({
    textFont: !lk.font && (palette.fonts || []).length ? palette.fonts[Math.floor(Math.random() * palette.fonts.length)] : was.textFont,
    fontWeight: !lk.weight ? [400, 500, 700][Math.floor(Math.random() * 3)] : was.fontWeight,
  });
  // A measure in the font and weight a box draws in, once they're loaded (part 87).
  const measureIn = async (box) => {
    await ensureFonts({ ...box, quote: box.quote || "Aa", showQuote: true }).catch(() => {});
    return canvasMeasureAt(box) || ((px) => (t) => t.length * px * 0.5);
  };
  // The height a locked Height keeps, so the layout is drawn for it (part 75's rule, for every Randomize since part 77).
  const keptHeight = (box, lk = locks) => (lk.height ? Number(box.heightScale) || null : null);

  const patchItem = (item) => setItems((prev) => prev.map((i) => (i.id === item.id ? item : i)));

  // Each queued cover's own color (1.26.0, Arjang #1092, Quill #1140): picked once from its photo by the house palette,
  // one cover at a time while she's idle, and never over a color she picked herself (the server keeps hers). The cover
  // open in the editor waits for the next run.
  const editingId = useRef(null);
  editingId.current = draft?.id ?? null;
  const coloring = useRef(false);
  const colorTried = useRef(new Set());
  useEffect(() => {
    if (coloring.current) return;
    // Part 78: a cover the pass colored yellow, that she hasn't changed since, gets a new starting color (never yellow).
    const yellowStart = (i) => i.colorAuto && !i.changedAt && NEVER_START.includes(String(i.textColor || "").toUpperCase());
    const todo = items.filter((i) => i.status === "queue" && i.imageUrl && !i.textColorSet && (!i.colorAuto || yellowStart(i)) && !colorTried.current.has(i.id));
    if (!todo.length) return;
    coloring.current = true;
    (async () => {
      for (const it of todo) {
        await whenIdle();
        if (editingId.current === it.id) continue;
        colorTried.current.add(it.id);
        const tone = await photoTone(imageUrlFor(it), it);
        if (!tone) continue;
        try {
          const r = await post(`/api/items/${it.id}/auto-color`, { textColor: pickHouseColor(tone, seeded(it.id)) });
          const c = r?.item;
          if (c) setItems((prev) => prev.map((i) => (i.id === c.id ? { ...i, textColor: c.textColor, extraTexts: c.extraTexts, colorAuto: c.colorAuto, textColorSet: c.textColorSet } : i)));
        } catch { /* it's tried again next time the app opens */ }
      }
      coloring.current = false;
    })();
  }, [items]); // eslint-disable-line react-hooks/exhaustive-deps
  const bumpHistory = () => setHistoryTick((t) => t + 1);

  // Every change goes through here, so undo and redo can play it back the same way.
  async function applyChange(itemId, ch) {
    let item = null;
    if (ch.lock) applyPalette(await post("/api/text-lock", ch.lock)); // the queue's font and color (1.20.0)
    if (ch.style) item = (await post(`/api/items/${itemId}/style`, ch.style)).item;
    if (ch.reelStyle) item = (await post(`/api/items/${itemId}/reel-style`, ch.reelStyle)).item; // the reel's own text (part 60)
    if (ch.style?.textColor) applyPalette(await api("/api/palette")); // a new color shows in her recent colors (1.26.0)
    if (ch.edit) item = (await post(`/api/items/${itemId}/edit`, ch.edit)).item;
    if (ch.photo) item = (await post(`/api/items/${itemId}/photo`, ch.photo)).item; // Replace Photo, undo and redo (1.36.0)
    for (const ph of ch.photos || []) item = (await post(`/api/items/${itemId}/photo`, ph)).item; // the cover's photo moved (1.40.0 part 38)
    if (ch.imageEdit) item = (await post(`/api/items/${itemId}/image-edit`, ch.imageEdit)).item;
    if (ch.focus) item = (await post(`/api/items/${itemId}/focus`, ch.focus)).item; // a cropped photo moved in its frame (part 67)
    if (ch.slideText) item = (await post(`/api/items/${itemId}/slides/${ch.slideText.at}/text`, { on: ch.slideText.on })).item; // the T on a photo (part 67)
    if (ch.rate) item = (await post(`/api/items/${itemId}/rate`, ch.rate)).item;
    // The T icon's tap, undo and redo (1.13.9): this post's own quote, with its mark; set false takes the mark back off.
    if (ch.showQuote != null) item = (await post(`/api/items/${itemId}/quote-toggle`, { showQuote: ch.showQuote, set: ch.set !== false })).item;
    if (ch.remix) item = (await post(`/api/items/${itemId}/remix-fields`, { fields: ch.remix })).item; // a remix on the spot (1.21.0)
    if (ch.slide) item = (await post(`/api/items/${itemId}/slides/${ch.slide.at}/${ch.slide.state === "removed" ? "remove" : "restore"}`)).item;
    for (const sl of ch.slides || []) item = (await post(`/api/items/${itemId}/slides/${sl.at}/${sl.state === "removed" ? "remove" : "restore"}`)).item; // 1.37.0
    if (ch.trash) { // a trashed photo (part 87), after it left the cover: another queued cover of that photo leaves the list too
      const r = await post(`/api/items/${itemId}/photos/trash`, ch.trash);
      item = r.item;
      const gone = new Set((r.trashed || []).map((t) => t.id).filter((id) => id !== itemId));
      if (gone.size) { // the cover on screen keeps its place
        const next = itemsNow.current.filter((i) => !gone.has(i.id));
        setItems(next);
        const at = next.findIndex((i) => i.id === itemId);
        if (at >= 0) setIndex(at);
      }
      if ((r.restored || []).length) await load({ keep: true });
    }
    if (ch.arrange) item = (await post(`/api/items/${itemId}/slides/arrange`, { ats: ch.arrange })).item; // Reorder (1.40.0 part 38)
    if (ch.slideFit) item = (await post(`/api/items/${itemId}/slides/${ch.slideFit.at}/fit`, { fit: ch.slideFit.fit })).item; // 1.40.0 part 39
    if (ch.slideBars) item = (await post(`/api/items/${itemId}/slide-bars`, { bars: ch.slideBars })).item; // a photo's own background (part 72)
    // A skip, taken back or made again (1.40.0, Quill #1410): the server moves the cover, so its place holds after a reload.
    if (ch.unskip || ch.skip) {
      if (ch.unskip) await post(`/api/items/${itemId}/unskip`, { previous: ch.unskip });
      else await post(`/api/items/${itemId}/skip`, {});
      if (ch.unskip && list === "queue") pendingId.current = itemId; // it's back in its place: go to it
      await load({ keep: Boolean(ch.skip) });
      return null;
    }
    if (ch.status) {
      await post(`/api/items/${itemId}/decide`, { decision: ch.status });
      if (ch.status === list) pendingId.current = itemId; // it's back in this list: go to it
      await load();
      return null;
    }
    if (item) patchItem(item);
    return item;
  }
  async function record(label, itemId, before, after) {
    await applyChange(itemId, after);
    history.current.push({ label, itemId, before, after });
    bumpHistory();
  }
  async function step(direction) {
    if (stepping.current) return;
    stepping.current = true;
    try {
      // With the editor open (1.13.5, #559 item 3), her waiting change is saved first, so it's the step that comes
      // off. A step for this cover stays in the editor and shows there. A step for another cover, or a decision,
      // closes the editor first and runs the way it always did.
      const editing = draftNow.current;
      if (editing) {
        if (!(await persistDraft())) return;
        const next = history.current.peek(direction);
        if (!next) return;
        const here = next.itemId === editing.id && !next.before?.status && !next.after?.status;
        if (!here && !(await finishEdit())) return;
      }
      const entry = direction === "undo" ? history.current.undo() : history.current.redo();
      bumpHistory();
      if (!entry) return;
      if (entry.done) await entry.done.catch(() => {}); // a swipe's own calls land first, so this step comes after them
      try {
        const item = await applyChange(entry.itemId, direction === "undo" ? entry.before : entry.after);
        if (item && draftNow.current?.id === item.id) refreshDraft(item);
        say(`${direction === "undo" ? "Undid" : "Redid"} ${entry.label.toLowerCase()}.`);
      } catch (e) {
        // It didn't happen, so it stays where it was in the history.
        if (direction === "undo") history.current.redo(); else history.current.undo();
        bumpHistory();
        say(`Couldn't ${direction} that: ${e.message}`);
      }
    } finally { stepping.current = false; }
  }

  // ---------- Typed but not saved: kept per cover, saved before she moves on or decides ----------
  function setPending(itemId, key, value) {
    const p = { ...(pending.current[itemId] || {}) };
    if (value == null) delete p[key]; else p[key] = value;
    pending.current[itemId] = p;
  }
  function pendingEditFor(item) {
    const p = item && pending.current[item.id];
    if (!p || !Object.keys(p).length) return null;
    const saved = { note: item.note || "", caption: item.caption || "", song: item.song || "" };
    const typed = { note: (p.note ?? saved.note).trim(), caption: p.caption ?? saved.caption, song: (p.song ?? saved.song).trim() };
    const ch = changedFields(saved, typed, ["note", "caption", "song"]);
    if (ch && "caption" in ch.before) ch.before.captionSource = item.captionSource ?? null; // undo restores the source too (1.9)
    if (ch && "song" in ch.before) Object.assign(ch.before, songOf(item)); // and a song steps back whole, clip and all (1.11)
    return ch;
  }
  async function flushPending(item = current) {
    const pe = pendingEditFor(item);
    if (item) delete pending.current[item.id];
    if (pe) await record("Edit", item.id, { edit: pe.before }, { edit: pe.after });
  }
  async function goTo(next) {
    if (next < 0 || next >= items.length || next === index) return;
    await attempt(() => flushPending());
    setIndex(next);
  }
  async function attempt(fn) {
    try { await fn(); } catch (e) { say(e.message); }
  }

  // ---------- Cover actions ----------
  // The swipe (1.34.0, Arjang Nov 26: "exactly like Tinder"). Right approves, left passes, by a drag on the cover or the
  // heart and X buttons, which send the card off the same way. The card leaves the list the moment it flies, and its
  // decision goes to the server behind it, with a note she typed but didn't post, as one step for Undo up top. One that
  // fails comes back with a toast. Rewind takes back her last swipe in this list and flies the card back in.
  // 1.40.0 part 45 (Arjang #1915): in the queue a left swipe (and the X) skips, and Burn (Trash since part 87) sends a
  // cover to the rejected pile. A right swipe asked Single, Carousel or Reel first until part 87 (Arjang Dec 2, 1:44 PM):
  // now it approves at once, like the heart.
  const burnAt = useRef(0); // when Burn was tapped: the left flight that follows rejects instead of skipping
  const canSwipe = (dir) => {
    if (!current || busy || draft || enterFrom) return false;
    const burning = dir < 0 && Date.now() - burnAt.current < 2500;
    if (list === "queue" && dir < 0 && !burning) return true; // a skip
    if (current.status === (dir > 0 ? "approved" : "rejected")) { say(dir > 0 ? "Already approved." : "Already passed."); return false; }
    return true;
  };
  function settle() {
    inFlight.current -= 1;
    if (!inFlight.current) load({ keep: true }).catch(() => {}); // once all are in, the list matches the server again
  }
  function commitSwipe(dir, id) {
    const burning = dir < 0 && Date.now() - burnAt.current < 2500;
    burnAt.current = 0;
    if (dir < 0 && !burning && list === "queue") return skipCover(id);
    const item = itemsNow.current.find((i) => i.id === id);
    const decision = dir > 0 ? "approved" : "rejected";
    if (!item || item.status === decision) return false;
    const pe = pendingEditFor(item); // a note she typed but didn't post goes with the decision
    delete pending.current[item.id];
    const entry = { label: dir > 0 ? "Like" : "Pass", itemId: id, swipe: dir, item,
      before: { status: item.status, ...(pe ? { edit: pe.before } : {}) }, after: { status: decision, ...(pe ? { edit: pe.after } : {}) } };
    leaving.current.add(id);
    const left = itemsNow.current.filter((i) => i.id !== id).length;
    setItems((prev) => prev.filter((i) => i.id !== id));
    setIndex((i) => Math.max(0, Math.min(i, left - 1))); // the next cover takes its spot, or the one before at the end
    history.current.push(entry);
    swipes.current.push(entry);
    bumpHistory();
    inFlight.current += 1;
    const baked = dir > 0 ? lookPatch(item, lookNow.current) : null; // her Font and Weight locks, kept for good (part 82)
    entry.done = (async () => {
      if (pe) await post(`/api/items/${id}/edit`, pe.after);
      if (baked) await post(`/api/items/${id}/style`, baked);
      await post(`/api/items/${id}/decide`, { decision });
    })();
    entry.done.catch((e) => {
      history.current.remove(entry);
      swipes.current = swipes.current.filter((x) => x !== entry);
      bumpHistory();
      leaving.current.delete(id);
      // It didn't happen, so the card comes back on top, from the side it left by.
      if (!itemsNow.current.some((i) => i.id === id)) bringBack(item, dir);
      say(`Couldn't ${dir > 0 ? "approve" : "pass"} that cover: ${e.message}`);
    }).finally(() => { leaving.current.delete(id); settle(); });
    return true;
  }
  // Puts a cover back on top, right where she is, flying in from one side: the cover she was on goes back underneath.
  function bringBack(item, dir) {
    const spot = Math.min(indexNow.current, itemsNow.current.filter((i) => i.id !== item.id).length);
    setItems((prev) => { const rest = prev.filter((i) => i.id !== item.id); const at = Math.min(spot, rest.length); return [...rest.slice(0, at), item, ...rest.slice(at)]; });
    setIndex(spot);
    setEnterFrom({ id: item.id, dir });
  }
  // Rewind (1.34.0, Tinder's yellow arrow): her last swipe in this list that Undo up top hasn't taken back already.
  // 1.40.0 (room #1409 and #1411, Quill #1410, #1412 and #1415): the latest thing she did comes back first. A skip goes
  // back to the place it had. With no swipe or skip left from this visit (after a reload, after a list switch, inside
  // Passed), the server brings back the cover she passed on last, to the front of the queue, again and again until
  // Passed is empty. So the button works whenever Passed has a cover, and says so when it has none.
  const rewindable = () => [...swipes.current].reverse().find((e) => history.current.includes(e)) || null;
  const passedCount = status?.counts?.rejected ?? 0;
  const rewinding = useRef(false);
  async function rewindSkip(entry) {
    rewinding.current = true;
    const at = history.current.remove(entry);
    swipes.current = swipes.current.filter((x) => x !== entry);
    bumpHistory();
    try {
      await applyChange(entry.itemId, entry.before);
      say("Back in its place.");
    } catch (e) {
      history.current.insert(entry, at);
      swipes.current.push(entry);
      bumpHistory();
      say(`Couldn't rewind that: ${e.message}`);
    } finally { rewinding.current = false; }
  }
  async function rewindPassed() {
    rewinding.current = true;
    inFlight.current += 1;
    try {
      const { item, passedLeft } = await post("/api/items/rewind", {});
      setStatus((s) => (s?.counts ? { ...s, counts: { ...s.counts, rejected: passedLeft, queue: (s.counts.queue || 0) + 1 } } : s));
      if (list === "queue") bringBack(item, -1); // it flies back in from the left, the side a pass leaves by
      else {
        // In Passed, it leaves the list she's looking at, and the next cover takes its spot.
        const left = itemsNow.current.filter((i) => i.id !== item.id).length;
        setItems((prev) => prev.filter((i) => i.id !== item.id));
        setIndex((i) => Math.max(0, Math.min(i, left - 1)));
      }
      say(`${displayTitle(item.title) || "The cover"} is back, at the front of the queue.`);
    } catch (e) {
      say(/Rejected is empty/.test(e.message) ? e.message : `Couldn't rewind: ${e.message}`);
    } finally {
      rewinding.current = false;
      settle();
    }
  }
  const rewindEmpty = () => say("Nothing to bring back. Rejected is empty.");
  async function rewind() {
    if (rewinding.current || draft || enterFrom || stageApi.current?.busy?.()) return;
    const entry = rewindable();
    if (entry?.skip) { await rewindSkip(entry); return; }
    if (!entry) { if (passedCount > 0) await rewindPassed(); else rewindEmpty(); return; }
    rewinding.current = true;
    const at = history.current.remove(entry);
    swipes.current = swipes.current.filter((x) => x !== entry);
    bumpHistory();
    const back = { ...entry.item, status: entry.before.status };
    bringBack(back, entry.swipe);
    inFlight.current += 1;
    try {
      await entry.done?.catch(() => {}); // its own calls land first
      if (entry.before.edit) await post(`/api/items/${entry.itemId}/edit`, entry.before.edit);
      await post(`/api/items/${entry.itemId}/decide`, { decision: entry.before.status });
    } catch (e) {
      history.current.insert(entry, at);
      swipes.current.push(entry);
      bumpHistory();
      setItems((prev) => prev.filter((i) => i.id !== back.id));
      setEnterFrom(null);
      say(`Couldn't rewind that: ${e.message}`);
    } finally {
      rewinding.current = false;
      settle();
    }
  }
  // A rewound cover that never lands on the card (the list moved under it) doesn't hold the deck up.
  useEffect(() => {
    if (!enterFrom) return undefined;
    const t = setTimeout(() => setEnterFrom(null), 4000);
    return () => clearTimeout(t);
  }, [enterFrom]);
  const flyCard = (dir) => { stageApi.current?.fly(dir); };
  // Something open over the cover: the arrow keys and a trackpad's swipe (1.39.0) leave the deck alone.
  const overlayOpen = Boolean(draft || zoom || infoOpen || sheet || remixOpen || addMenu || queuePick || theater || dlMenu || postSheet || reelPick || reorder || coverMinus || photoEditor || replacePick || regenPick || washAsk);
  const swipe = view === "cover" && current ? {
    onSwipe: commitSwipe, canSend: canSwipe, onIntent: setIntent, enterFrom, onEntered: () => setEnterFrom(null), wheelOff: overlayOpen,
  } : null;
  // Skip (1.32.0, room #1248, Quill #1249, the original's skipCover; part 45, Arjang #1916): the whole cover, every photo
  // with it, is shuffled back into the queue, and nothing else about it changes. It can't come back until she has swiped
  // at least 25 more covers, unless Rewind brings it back. A left swipe and the X skip; so does the old Skip key.
  // Answers true: the card leaves at once, and the server's answer follows it.
  function skipCover(id) {
    const was = itemsNow.current.find((i) => i.id === id);
    if (!was || was.status !== "queue") return false;
    const from = itemsNow.current.findIndex((i) => i.id === id);
    setItems((prev) => prev.filter((i) => i.id !== id));
    setIndex((i) => Math.max(0, Math.min(i, itemsNow.current.length - 2)));
    inFlight.current += 1;
    post(`/api/items/${id}/skip`, {}).then(({ item, previous, gap }) => {
      // Back in, at least 25 covers on from where it was, at its own random spread.
      setItems((prev) => {
        const rest = prev.filter((i) => i.id !== id);
        const at = Math.min(rest.length, Math.max(0, from) + (gap ?? 25) + (Number(item.skipJitter) || 0));
        return [...rest.slice(0, at), { ...was, ...item }, ...rest.slice(at)];
      });
      if (previous) {
        const entry = { label: "Skip", itemId: id, skip: true, swipe: -1, item: was, before: { unskip: previous }, after: { skip: true } };
        history.current.push(entry);
        swipes.current.push(entry);
        bumpHistory();
      }
      say("Skipped. It comes back after at least 25 more covers.");
    }).catch((e) => {
      if (!itemsNow.current.some((i) => i.id === id)) bringBack(was, -1);
      say(`Couldn't skip that cover: ${e.message}`);
    }).finally(() => settle());
    return true;
  }
  const skip = () => { if (current && !busy && current.status === "queue") flyCard(-1); };
  const burn = () => { if (!current || busy) return; burnAt.current = Date.now(); flyCard(-1); };
  // Trash in the swipe row (part 87, Arjang Dec 2, 1:44 PM): on a carousel, only the photo on screen goes to the rejected
  // pile, the cover's own photo included (the next photo becomes the cover, and the text stays). The photo never comes
  // back to the queue. Without carousel photos it's the whole cover, as before. Each is one step for Undo.
  const trashHere = () => {
    if (!current || busy) return;
    if (story || !activeSlides.length) { burn(); return; }
    if (slide > 0) trashSlide(activeSlides[slide - 1]); else trashCoverPhoto();
  };
  const photoUrls = (p) => [p.mediaUrl || p.imageUrl, p.photoEdit?.source].filter(Boolean); // an edited photo's original goes too
  const trashSlide = (s) => attempt(async () => {
    if (!s) return;
    const trash = { mediaUrls: photoUrls(s) };
    await record("Trash photo", current.id, { slide: { at: s.at, state: "active" }, trash: { ...trash, on: false } },
      { slide: { at: s.at, state: "removed" }, trash: { ...trash, on: true } });
    setSlide((n) => Math.max(0, n - 1));
    say("Photo trashed. The rest of the carousel stays.");
  });
  const trashCoverPhoto = () => attempt(async () => {
    const next = activeSlides[0];
    if (!next) return;
    if (next.mediaType === "video") { say("The next one is a video, and a video can't be the cover. Move a photo up with Reorder first."); return; }
    const trash = { mediaUrls: photoUrls(current) };
    const marks = marksOn(current);
    const before = { photos: [{ mediaUrl: current.imageUrl }], slide: { at: next.at, state: "active" }, trash: { ...trash, on: false }, ...(marks.any ? { imageEdit: marks.was } : {}) };
    const after = { photos: [{ mediaUrl: next.mediaUrl }], slide: { at: next.at, state: "removed" }, trash: { ...trash, on: true }, ...(marks.any ? { imageEdit: NO_MARKS } : {}) };
    await record("Trash cover photo", current.id, before, after);
    setSlide(0);
    say("The cover photo is trashed. The next photo is the cover now, and the text stayed.");
  });
  // The remix menu (1.17.0; Rose #796 and #797, Quill #798). Since 1.21.0 (Big Edit item 16) Submit remixes the cover she's
  // on, right away, as one step for Undo. One that can't pick changes nothing, and the sheet stays open to say why.
  // A remix a page from before 1.21.0 started is still made in the background: once it's done, the page puts it right
  // after the cover she's on, so it comes next wherever she got to, and she stays where she is.
  const where = useRef({ list, id: null });
  where.current = { list, id: current?.id ?? null };
  useEffect(() => { if (remixOpen && (!current || view !== "cover")) setRemixOpen(false); }, [remixOpen, current, view]);
  const closeRemix = useCallback(() => {
    setRemixOpen(false);
    requestAnimationFrame(() => document.querySelector(".remixBtn")?.focus({ preventScroll: true }));
  }, []);
  // Answers true once the cover has changed, or the reason it didn't, for the sheet to show.
  async function submitRemix(parts) {
    const src = current;
    if (!src) return "This cover isn't here anymore.";
    try {
      const { item, before, after } = await post(`/api/items/${src.id}/remix-now`, parts);
      patchItem(item);
      history.current.push({ label: "Remix", itemId: item.id, before: { remix: before }, after: { remix: after } });
      bumpHistory();
      closeRemix();
      say("Remixed. Undo is up top.");
      return true;
    } catch (e) { return e.message || "That remix didn't work. Try again."; }
  }
  const settling = useRef(false);
  const waitingFor = useRef(new Set()); // the remixes this page is waiting for
  const settleRemixes = useCallback(async () => {
    if (settling.current) return;
    settling.current = true;
    try {
      const { remixes } = await api("/api/remixes");
      let landed = 0, failed = null, elsewhere = 0;
      // One that left the list was placed or shown by another page of hers (her phone and her computer): reload for it too.
      for (const id of [...waitingFor.current]) if (!remixes.some((r) => r.id === id)) { waitingFor.current.delete(id); elsewhere += 1; }
      for (const r of remixes) {
        if (r.status === "pending") { waitingFor.current.add(r.id); continue; }
        waitingFor.current.delete(r.id);
        const here = where.current; // off the queue, it goes to the front of the queue
        // The other page may have placed it a moment before this one asks: it's in the queue either way.
        await post(`/api/remixes/${r.id}/ack`, r.status === "done" ? { after: here.list === "queue" ? here.id : null } : {}).catch(() => {});
        if (r.status === "done") landed += 1; else failed = r.error;
      }
      setRemixing(remixes.filter((r) => r.status === "pending"));
      if (landed || failed || elsewhere) {
        if (where.current.id != null) pendingId.current = where.current.id;
        await load();
        if (landed || failed) say(failed ? `A remix didn't land. ${failed}` : landed === 1 ? "Your remix is next." : `Your ${landed} remixes are next.`);
      }
    } catch { /* the next look tries again */ }
    settling.current = false;
  }, [load, say]);
  useEffect(() => {
    if (!remixing.length) return undefined;
    const t = setInterval(settleRemixes, 1200);
    return () => clearInterval(t);
  }, [remixing.length, settleRemixes]);
  // A remix from before this page opened: one that's done goes next, one still being made is waited for.
  useEffect(() => { if (loads === 1) settleRemixes(); }, [loads]); // eslint-disable-line react-hooks/exhaustive-deps
  // Download (1.21.0, Big Edit items 10 and 18; one tap again in 1.36.0, Arjang Nov 26: "automatically download to device
  // in one tap with no option to send to anyone"). A tap saves what's on screen, the cover or the carousel photo she's on,
  // straight to the device: no share sheet, no question. Holding it on a carousel saves every file of the post. What's
  // on screen is drawn ahead while she looks at it (as the deck shows it, held boxes and all, with the queue's look), so
  // the save starts inside her tap: Safari, and a page shown inside another app, let only a tap save a file. On an
  // iPhone the file goes to Files, in Downloads: no web page can put it in Photos without the share sheet.
  const ahead = useRef({ key: null, blob: null });
  const drawnKey = current ? JSON.stringify([withLook(current, look), quoteOn, [...free]]) : null;
  useEffect(() => {
    if (!current || !coverReady || draft || ahead.current.key === drawnKey) return undefined;
    let alive = true;
    const cover = withLook(current, look), on = quoteOn, held = free;
    const t = setTimeout(() => {
      renderCover(cover, { quoteOn: on, free: held }).then((blob) => { if (alive) ahead.current = { key: drawnKey, blob }; }).catch(() => {});
    }, 400);
    return () => { alive = false; clearTimeout(t); };
  }, [drawnKey, coverReady, draft]); // eslint-disable-line react-hooks/exhaustive-deps
  const anchorSave = (blob, name) => {
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement("a"), { href: url, download: name });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };
  // One file, or a carousel's files one after another, so the browser keeps every one. The first starts inside the tap.
  // On a phone (1.40.0 part 27, room #1686 item 5) the files go to the share sheet instead, in order, where Save Image
  // puts them in her camera roll: a page inside an app can't download a file on its own, which is why a tap said
  // "Downloading" and nothing came. Answers "shared" when the sheet took them.
  const touch = typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;
  const saveFiles = async (files) => {
    if (touch && navigator.canShare) {
      const list = files.map((f) => new File([f.blob], f.name, { type: f.blob.type || "image/jpeg" }));
      if (navigator.canShare({ files: list })) {
        try { await navigator.share({ files: list }); return "shared"; } catch (e) { if (e?.name === "AbortError") return "cancelled"; }
      }
    }
    for (let i = 0; i < files.length; i += 1) {
      if (i) await new Promise((r) => setTimeout(r, 350));
      anchorSave(files[i].blob, files[i].name);
    }
    return "downloaded";
  };
  // After the share sheet saved them, one tap opens Photos on an iPhone or iPad (Apple's own link). A page can't open
  // it by itself, so it's a button that stays a few seconds.
  const ios = typeof navigator !== "undefined" && /iPhone|iPad|iPod/.test(navigator.userAgent || "");
  const [savedNote, setSavedNote] = useState(null);
  useEffect(() => { if (!savedNote) return undefined; const t = setTimeout(() => setSavedNote(null), 7000); return () => clearTimeout(t); }, [savedNote]);
  const saved = (how, what) => {
    if (how === "cancelled") return;
    if (how === "shared") { if (ios) setSavedNote({ text: `${what}: done.` }); return; }
    say(`Downloading ${what.toLowerCase()}.`);
  };
  // The scope is the original's downloadCover (1.31.1, Quill #1279; 1.32.1, Quill #1290): the cover is drawn, and a
  // slide is its own file as stored, fetched raw like the original (a video is its mp4), with one fork difference: a
  // carousel photo can carry text of its own here (1.20.0, Big Edit item 3), and that photo is drawn with its text, the
  // way it posts. Every file means all of them, videos too. A slide that can't be fetched stops it and says which.
  const slidesAhead = useRef({ key: "", files: null });
  const slideAhead = useRef({ key: null, file: null });
  const downloadCover = () => {
    const name = `${displayTitle(current.title)}-cover.jpg`;
    if (ahead.current.key === drawnKey && ahead.current.blob) { saveFiles([{ blob: ahead.current.blob, name }]).then((h) => saved(h, "The cover")); return; }
    attempt(async () => { // not drawn yet: draw it now, and keep it for a second tap
      const blob = await renderCover(withLook(current, look), { quoteOn, free });
      ahead.current = { key: drawnKey, blob };
      saved(await saveFiles([{ blob, name }]), "The cover");
    });
  };
  const slideHasText = (s) => (current.extraTexts || []).some((b) => b.slide === s.at && String(b.quote ?? "").trim());
  const EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "image/gif": "gif", "video/mp4": "mp4", "video/quicktime": "mov" };
  const slideFile = async (s) => {
    const n = activeSlides.indexOf(s) + 2, base = `${displayTitle(current.title)}-slide-${n}`;
    if (s.mediaType !== "video" && slideHasText(s)) {
      try { return { blob: await renderCover(withLook(current, look), { quoteOn, free, slideAt: s.at }), name: `${base}.jpg` }; }
      catch { throw new Error(`Slide ${n} couldn't be drawn with its text.`); }
    }
    let res;
    try { res = await fetch(s.mediaUrl); } catch { res = null; }
    if (!res?.ok) throw new Error(`Slide ${n} didn't download. Try again.`);
    const blob = await res.blob();
    return { blob, name: `${base}.${EXT[blob.type] || (s.mediaType === "video" ? "mp4" : "jpg")}` };
  };
  // The carousel photo she's on is fetched (or drawn) ahead too, like the cover. A video waits for the tap.
  const onSlide = slide > 0 ? activeSlides[slide - 1] || null : null;
  const slideKey = onSlide ? `${drawnKey}|${onSlide.at}|${onSlide.mediaUrl}` : null;
  useEffect(() => {
    const s = onSlide;
    if (!s || s.mediaType === "video" || draft || slideAhead.current.key === slideKey) return undefined;
    let alive = true;
    const key = slideKey;
    const t = setTimeout(() => { slideFile(s).then((file) => { if (alive) slideAhead.current = { key, file }; }).catch(() => {}); }, 400);
    return () => { alive = false; clearTimeout(t); };
  }, [slideKey, draft]); // eslint-disable-line react-hooks/exhaustive-deps
  const download = () => guardWash(onSlide ? [onSlide] : [], downloadNow);
  const downloadNow = () => {
    if (!onSlide) { downloadCover(); return; }
    const n = activeSlides.indexOf(onSlide) + 2, key = slideKey;
    if (slideAhead.current.key === key && slideAhead.current.file) { saveFiles([slideAhead.current.file]).then((h) => saved(h, `Slide ${n}`)); return; }
    const s = onSlide;
    attempt(async () => {
      const file = await slideFile(s);
      slideAhead.current = { key, file };
      saved(await saveFiles([file]), `Slide ${n}`);
    });
  };
  // Download photo in the magnifier (part 29, room #1686 item 6): the photo alone, without its text, as stored, for
  // Apple's clean-up tool. The magnifier stays open and zoomed.
  const downloadPhoto = (z) => guardWash(z?.slideAt != null ? [(current.slides || [])[z.slideAt]] : [], () => downloadPhotoNow(z));
  const downloadPhotoNow = (z) => attempt(async () => {
    const s = z?.slideAt != null ? (current.slides || [])[z.slideAt] : null;
    const url = s ? s.mediaUrl : z?.slideUrl || `/api/items/${current.id}/image?v=${encodeURIComponent(String(current.imageUrl || "").slice(-80))}`;
    let res;
    try { res = await fetch(url); } catch { res = null; }
    if (!res?.ok) throw new Error("The photo didn't download. Try again.");
    const blob = await res.blob();
    saved(await saveFiles([{ blob, name: `${displayTitle(current.title)}-photo.${EXT[blob.type] || "jpg"}` }]), "The photo");
  });
  const allKey = () => `${drawnKey}|${activeSlides.map((s) => s.mediaUrl).join(",")}`;
  const allFiles = async () => {
    const files = [{ blob: await renderCover(withLook(current, look), { quoteOn, free }), name: `${displayTitle(current.title)}-cover.jpg` }];
    for (const s of activeSlides) files.push(await slideFile(s)); // in order; one that fails stops it and says which
    return files;
  };
  const downloadAll = () => guardWash(activeSlides, downloadAllNow);
  const downloadAllNow = () => {
    const key = allKey();
    const count = activeSlides.length + 1;
    if (slidesAhead.current.key === key && slidesAhead.current.files) { saveFiles(slidesAhead.current.files).then((h) => saved(h, `All ${count} photos`)); return; }
    attempt(async () => {
      const files = await allFiles();
      slidesAhead.current = { key, files }; // kept, so a second hold saves at once
      saved(await saveFiles(files), `All ${count} photos`);
    });
  };
  // The carousel's Download (part 27, room #1686 item 5): a small menu, this photo or the whole carousel in order. The
  // whole set is drawn the moment it opens, so the share sheet opens inside her tap.
  const openDlMenu = () => guardWash(activeSlides, openDlMenuNow);
  const openDlMenuNow = () => {
    setDlMenu(true);
    const key = allKey();
    if (slidesAhead.current.key === key && slidesAhead.current.files) { setAllReady(true); return; }
    setAllReady(false);
    allFiles().then((files) => { slidesAhead.current = { key, files }; setAllReady(true); }).catch((e) => { setDlMenu(false); say(e.message); });
  };
  // Schedule Post (1.38.0). The sheet keeps the cover as she saw it when she tapped, and draws it the way Download does:
  // the cover as it shows, each carousel photo with its own text. Each drawing is kept on her computer for Pollen.
  const openPostSheet = () => {
    if (!current) return;
    const id = current.id, cover = withLook(current, look), on = quoteOn, held = free, key = drawnKey;
    const keep = async (path, blob) => {
      const form = new FormData();
      form.append("image", blob, "image.jpg");
      await api(path, { method: "POST", body: form });
    };
    // A reel with its own text (1.40.0 part 60) is drawn a second time with that text, for the reel's own request. A
    // reel of more than one photo is too (part 71, item 7): its text is the cover's, on every photo in the same spot.
    // Since part 83 (Arjang Dec 2) every reel is drawn in the Reel's 9:16 frame, the way Reel view shows it: a portrait
    // photo fills it, a square or landscape one keeps black bars. A story is the cover drawn the same way.
    const own = Boolean(current.reel?.unlinked);
    const reel = { ...(own ? reelView(cover) : cover), reelText: true };
    const reelOn = own ? quoteOnFor(reel) : on;
    setPostSheet({
      item: current, slides: activeSlides, mode: story ? "reel" : "post",
      drawCover: async ({ reel: wantReel = true } = {}) => {
        const baked = lookPatch(current, look); // the post goes out with her locked font and weight, and the cover keeps them
        if (baked) patchItem((await post(`/api/items/${id}/style`, baked)).item);
        await keep(`/api/items/${id}/render`, ahead.current.key === key && ahead.current.blob ? ahead.current.blob : await renderCover(cover, { quoteOn: on, free: held }));
        if (wantReel) await keep(`/api/items/${id}/render?kind=reel`, await renderCover(reel, { quoteOn: reelOn, free: held, reel: true }));
      },
      drawSlide: async (s, { reel: wantReel = true } = {}) => {
        await keep(`/api/items/${id}/render-slide/${s.at}`, await renderCover(cover, { quoteOn: on, free: held, slideAt: s.at }));
        if (wantReel) await keep(`/api/items/${id}/render-slide/${s.at}?kind=reel`, await renderCover(reel, { quoteOn: reelOn, free: held, slideAt: s.at, reel: true }));
      },
      drawStory: async () => { await keep(`/api/items/${id}/render?kind=story`, await renderCover(reel, { quoteOn: reelOn, free: held, reel: true })); },
    });
  };
  const closePostSheet = () => {
    setPostSheet(null);
    load().catch(() => {}); // a cover from the queue is approved once it's scheduled
    requestAnimationFrame(() => document.querySelector(".schedulePostRow .scheduleBig")?.focus({ preventScroll: true }));
  };
  // The T icon (1.13.9, Arjang via Rose #693 and #694, Quill #695 and #696). A tap turns this post's quote off, or back on,
  // for this post only: a cover edit like any other, so undo puts back exactly what it was, mark and all. A hold is
  // global hide, the 1.13.3 setting: it hides every quote or brings them back, and it isn't a step for undo.
  const hidden = globalHide(quotesStatus?.quoteOverlay);
  const statusNow = useRef(quotesStatus);
  statusNow.current = quotesStatus;
  const holding = useRef(false);
  // The T shows the text of the photo she's on: on a carousel photo, its own text on and there (part 67).
  const tPhoto = current && !story && slide > 0 ? activeSlides[slide - 1] : null;
  const tOn = tPhoto ? Boolean(!tPhoto.textOff && (current.extraTexts || []).some((b) => b.slide === tPhoto.at && String(b.quote || "").trim())) : quoteOn;
  // The T opens its menu (1.40.0 part 73, Arjang Nov 29, 3:26 PM item 2): New Text Box and Quote. The old tap (the quote
  // off or on, or a carousel photo's own text) lives on in the menu.
  const [tMenu, setTMenu] = useState(null); // the T button's box on screen while its menu is open
  // A second tap on the T closes its menu (part 82, Arjang Dec 2).
  const openTMenu = () => {
    const el = document.querySelector(".actionRow .quoteBtn");
    setTMenu((open) => (open || !el ? null : el.getBoundingClientRect()));
  };
  const tapQuote = () => attempt(async () => {
    const c = current;
    // On a carousel photo the T is that photo's text (1.40.0 part 67, Arjang Nov 29, 12:38 PM item 3): the crossed T means
    // its text is off, and a tap brings it back.
    const onPhoto = !story && slide > 0 ? activeSlides[slide - 1] : null;
    if (onPhoto) {
      const has = (c.extraTexts || []).some((b) => b.slide === onPhoto.at && String(b.quote || "").trim());
      if (!has) { say("This photo has no text yet. Add some with the pencil."); return; }
      const was = !onPhoto.textOff;
      await record(was ? "Text off" : "Text on", c.id, { slideText: { at: onPhoto.at, on: was } }, { slideText: { at: onPhoto.at, on: !was } });
      return;
    }
    if (story && c.reel?.unlinked) { // a reel with its own text turns its own quote off or on (part 60)
      const was = ownQuote(reelView(c));
      await record(was ? "Quote off" : "Quote on", c.id, { reelStyle: { showQuote: was } }, { reelStyle: { showQuote: !was } });
      if (hidden) say(`This reel's quote is ${was ? "off" : "on"}. Quotes stay hidden on every cover until you hold the T again.`);
      return;
    }
    const own = ownQuote(c);
    await record(own ? "Quote off" : "Quote on", c.id, { showQuote: Boolean(c.showQuote), set: Boolean(c.showQuoteSet) }, { showQuote: !own, set: true });
    if (hidden) say(`This cover's quote is ${own ? "off" : "on"}. Quotes stay hidden on every cover until you hold the T again.`);
  });
  const holdQuotes = () => {
    if (holding.current) return; // one hold at a time: the next reads what the last one set
    holding.current = true;
    const was = globalHide(statusNow.current?.quoteOverlay);
    attempt(async () => {
      const r = await post("/api/settings/quote-overlay", { on: was ? null : false });
      const { items: rechecked = [], ...qs } = r;
      statusNow.current = qs;
      setQuotesStatus(qs);
      for (const i of rechecked) patchItem(i);
      say(was ? "Quotes are back. Each cover shows its own." : "Quotes hidden on every cover. Hold the T again to bring them back.");
    }).finally(() => { holding.current = false; });
  };
  // After a randomize the button has focus again (1.29.0, Quill #1216), so Enter or Space runs it once more on a computer.
  // Never pulled out of a field she moved into while it ran.
  const randomizeBtn = useRef(null);
  const refocusRandomize = () => requestAnimationFrame(() => {
    const el = document.activeElement;
    const typing = el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
    if (!typing && randomizeBtn.current && el !== randomizeBtn.current) randomizeBtn.current.focus({ preventScroll: true });
  });
  // Swipe down on the cover (part 76, Arjang #2267; a swipe up in part 68): a new layout. Since part 80 it works from the
  // top of the page only, where a drag down has nothing to scroll, so it never takes a scroll from her.
  const swipeDownRandomize = () => randomize();
  // What her locks keep, for the layout to be drawn around instead of pasted over afterwards (part 80, Arjang Dec 1 item
  // 7): a kept size is placed where it fits, a kept place gets a size that fits around it, a kept alignment sets the side
  // it reads from, and a kept height is laid out with (part 75). withLocks still pins the kept values after.
  const keepsFor = (box, lk = locks) => ({
    heightScale: keptHeight(box, lk),
    size: lk.size ? { fontSize: Number(box.fontSize), lineCount: Number(box.lineCount) } : null,
    at: lk.placement ? { h: Number(box.horizontalPosition), v: Number(box.verticalPosition) } : null,
    width: lk.placement ? Number(box.textWidth) || null : null, // part 87: Placement keeps how wide it is too
    align: lk.align ? box.textAlign || null : null,
  });
  const randomize = () => attempt(async () => {
    // The editorial rules (1.40.0 part 57, Arjang Nov 29 items 3, 6, 8, 9 and 12): a new draw of archetype, column,
    // Lines (any count the words allow), size and place, inside the margins, on the frame the cover shows in (a
    // carousel's frame when it has one, so the text never lands on a carousel's bars). With Color lock off it also
    // draws a genuinely random color, pastel or saturated, rarely darker (item 13).
    // In the Reel with its own text (part 60), the reel's text is the one that moves.
    // Part 80 (Arjang Dec 1 item 8): only the photo she's on. On a carousel photo that's its own text boxes.
    const c = current;
    if (!c) return;
    const onPhoto = !story && slide > 0 ? activeSlides[slide - 1] : null;
    if (onPhoto) { await randomizePhoto(c, onPhoto); return; }
    const own = Boolean(story && c.reel?.unlinked), src = own ? reelView(c) : c;
    const img = await loadImage(imageUrlFor(c));
    const drawn = withLook(src, look);
    const box = effectiveStyle(drawn);
    const chosen = drawLook(box); // part 87: the new font and weight first, so the layout is measured in them
    const measure = await measureIn(effectiveStyle(withLook({ ...src, ...chosen }, look)));
    const aspect = coverFrameAspect(img.naturalWidth / img.naturalHeight, hasCarousel(c));
    // Part 98 (call 101): the cover's text keeps inside the grid's 4:5 tile. A Reel's own text isn't in the grid.
    const laid = editorialLayout(src.quote || "", aspect, measure, Math.random, { ...keepsFor(box), tile: !own });
    if (!laid) { say("This cover has no quote to randomize."); return; }
    const patch = withLocks(laid, box, locks, chosen); // part 68: her locks
    if (!colorLock) patch.textColor = randomTextColor(Math.random, await photoTone(imageUrlFor(c), box).catch(() => null));
    const before = { style: pickStyle(drawn, Object.keys(patch)) }, after = { style: patch };
    await record("Randomize", c.id, own ? toReelSide(before) : before, own ? toReelSide(after) : after);
  }).finally(refocusRandomize);
  // A carousel photo's own text boxes, each laid out anew on that photo (inside its bars when it has them) with her
  // locks; the cover and the other photos stay as they are. One step for Undo.
  // Part 87 (Arjang Dec 2, 1:44 PM): a photo with bars gets a new background color too, unless Background color is locked.
  async function randomizePhoto(c, onPhoto) {
    if (onPhoto.mediaType === "video") { say("Text goes on photos. This one is a video."); return; }
    const was = c.extraTexts || [];
    const here = onPhoto.textOff ? [] : was.map((b, i) => [b, i]).filter(([b]) => b.slide === onPhoto.at && String(b.quote || "").trim());
    const bars = !locks.background && (await barsOn(c, onPhoto.at).catch(() => false));
    if (!here.length && !bars) {
      say(onPhoto.textOff ? "This photo's text is hidden. Show it from the T menu first." : "This photo has no text to randomize. Add some from the T menu.");
      return;
    }
    const before = {}, after = {};
    if (bars) {
      const hex = randomBarColor(Math.random, await photoTone(onPhoto.mediaUrl, { verticalPosition: 50 }).catch(() => null));
      before.slideBars = [{ at: onPhoto.at, color: (c.slides || [])[onPhoto.at]?.barColor || null }];
      after.slideBars = [{ at: onPhoto.at, color: hex }];
    }
    if (!here.length) { await record("Randomize this photo", c.id, before, after); return; }
    const next = [...was];
    for (const [b, i] of here) {
      const font = slideFont(c, b);
      const box = withDefaults(font ? { ...b, textFont: font } : b); // as it draws: a box that follows the cover's font (part 72)
      const chosen = drawLook(box); // part 87: measured in the font and weight it will draw in
      const { laid, toneUrl } = await layoutFor(c, onPhoto.at, b.quote, { ...box, ...chosen }, keepsFor(box));
      if (!laid) continue;
      const patch = withLocks(laid, box, locks, chosen);
      if (!colorLock) patch.textColor = randomTextColor(Math.random, await photoTone(toneUrl, box).catch(() => null));
      if (patch.textFont && patch.textFont !== box.textFont) patch.fontSet = true; // a drawn font is this box's own
      next[i] = { ...b, ...patch };
    }
    await record("Randomize this photo", c.id, { ...before, style: { extraTexts: was } }, { ...after, style: { extraTexts: next } });
  }
  // Whether a carousel photo shows bars (part 87): its frame and fit, as the editor and the post draw it.
  async function barsOn(d, at) {
    const sl = (d.slides || [])[at];
    if (!sl || sl.mediaType === "video") return false;
    const [coverImg, img] = await Promise.all([loadImage(imageUrlFor(d)), loadImage(sl.mediaUrl)]);
    return Boolean(carouselPlace(d, sl, { w: coverImg.naturalWidth, h: coverImg.naturalHeight }, { w: img.naturalWidth, h: img.naturalHeight })?.bars);
  }
  // Save Color (1.35.0): the wheel's color joins her Custom colors. Remove takes one off; covers that use it keep it.
  const saveColor = (hex) => attempt(async () => {
    applyPalette(await post("/api/palette/saved-colors", { hex }));
    say(`Saved ${hex} to your custom colors.`);
  });
  const removeSavedColor = (hex) => attempt(async () => {
    applyPalette(await post("/api/palette/saved-colors/remove", { hex }));
    say(`Removed ${hex} from your custom colors.`);
  });
  const postNote = (note) => attempt(async () => {
    setPending(current.id, "note", null);
    await record("Note", current.id, { edit: { note: current.note || "" } }, { edit: { note } });
    say("Note saved for the next revision.");
  });
  // Undo puts a caption's source back with its words (1.9), so a placeholder she typed over is a placeholder again.
  const captionOf = (item) => ({ caption: item.caption || "", captionSource: item.captionSource ?? null });
  const saveCaption = (caption) => attempt(() => { setPending(current.id, "caption", null); return record("Caption", current.id, { edit: captionOf(current) }, { edit: { caption } }); });
  // The Comment CTA switch (1.10, renamed in 1.10.1): a keyword turns it on, null turns it off; undo steps back like any edit.
  const setCta = (keyword) => attempt(() => record("Comment CTA", current.id, { edit: { cta: current.cta ?? null } }, { edit: { cta: keyword } }));
  // Its line for this cover alone (1.36.0, Arjang Nov 26), or null for her saved line; undo steps back like any edit.
  // Answers why it didn't save, for the line's editor to show.
  const setCtaLine = async (line) => {
    try { await record("Comment CTA line", current.id, { edit: { ctaLine: current.ctaLine ?? null } }, { edit: { ctaLine: line } }); return null; }
    catch (e) { return e.message; }
  };
  // A song steps back whole: its name, preview, Spotify link, and the downloaded hook clip with its source (1.11).
  const songOf = (item) => ({ song: item.song || "", songPreviewUrl: item.songPreviewUrl || "", songSpotifyUrl: item.songSpotifyUrl || "",
    songFile: item.songFile ?? null, songHook: item.songHook ?? null, songSource: item.songSource ?? "" });
  async function regenerate(kind) {
    const before = kind === "caption" ? captionOf(current) : songOf(current);
    await attempt(async () => {
      const { item } = await post(`/api/items/${current.id}/edit`, kind === "caption" ? { regenerateCaption: true } : { shuffleSong: true });
      patchItem(item);
      const after = kind === "caption" ? captionOf(item) : songOf(item);
      history.current.push({ label: kind === "caption" ? "Caption" : "Song", itemId: item.id, before: { edit: before }, after: { edit: after } });
      bumpHistory();
    });
  }
  const setSong = (song) => attempt(() => { setPending(current.id, "song", null); return record("Song", current.id, { edit: songOf(current) }, { edit: { song } }); });
  const rate = (key, stars) => attempt(() => record("Rating", current.id, { rate: { [key]: current[key] ?? null } }, { rate: { [key]: valueForStars(stars) } }));
  const recheck = () => attempt(async () => {
    const { item } = await post(`/api/items/${current.id}/verify`);
    patchItem(item);
  });
  // After photos join a carousel or a reel (part 80, Arjang Dec 1 item 6), the page scrolls so the photo sits in the middle
  // of what she can see, above the Muse tab bar, once the sheet that added them has closed. A photo taller than that space
  // shows from its top edge.
  const centerStage = (ms = 120) => setTimeout(() => requestAnimationFrame(() => {
    const st = document.querySelector("main .stage");
    if (!st) return;
    const hostBar = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--host-bar")) || 0;
    const r = st.getBoundingClientRect(), room = window.innerHeight - hostBar;
    const top = r.height >= room ? window.scrollY + r.top : window.scrollY + r.top + r.height / 2 - room / 2;
    const still = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: Math.max(0, Math.round(top)), behavior: still ? "auto" : "smooth" });
  }), ms);
  const addSlide = (file) => attempt(async () => {
    const { item } = await upload(`/api/items/${current.id}/slides`, "slide", file);
    patchItem(item);
    if (story) unlinkReel(item.id); // a photo added in the Reel tab makes the reel its own (part 60)
    const at = item.slides.length - 1;
    history.current.push({ label: "Add slide", itemId: item.id, before: { slide: { at, state: "removed" } }, after: { slide: { at, state: "active" } } });
    bumpHistory();
    setSlide(item.slides.filter((s) => !s.deletedAt).length);
    centerStage();
  });
  // The carousel's + (1.37.0, Arjang Nov 26) opens a small menu: Choose From Queue, or the phone's own picker. Closing
  // either one puts the focus back on the +.
  const backToPlus = () => requestAnimationFrame(() => document.querySelector('button[aria-label="Add a slide"]')?.focus({ preventScroll: true }));
  const closeAddMenu = () => { setAddMenu(false); backToPlus(); };
  const closeQueuePick = () => { setQueuePick(false); backToPlus(); };
  // New Reel (1.40.0 part 44, Arjang #1846): the photos she picks join the cover's carousel, which is what the reel is
  // made of, and Story view opens as the reel editor, where every photo fills 9:16 with no bars.
  const toReel = () => { setReelPick(false); setSlide(0); setStory(true); if (current) unlinkReel(current.id); centerStage(); };
  const addReelPhotos = async (ids) => { const why = await addFromQueue(ids); if (!why) toReel(); return why; };
  const addReelFile = async (file) => { setReelPick(false); await addSlide(file); toReel(); };
  // New Reel in the Reel (1.40.0 part 71, Arjang Nov 29, 12:38 PM item 8): a new cover, the first photo she picks as its
  // cover and the rest as its photos, opened in the Reel. Answers why it wasn't made, for the picker.
  const openNewReel = async (item) => {
    setReelPick(false);
    setStory(true);
    pendingOpen.current = item.id;
    if (list !== "queue") switchList("queue"); else await load();
    setView("cover");
    centerStage(450); // once the new cover has drawn
    say("Your new reel is ready. Its first photo is the cover.");
  };
  const makeNewReel = async (ids) => {
    try { const { item } = await post("/api/items/new-reel", { itemIds: ids }); await openNewReel(item); return null; } catch (e) { return e.message; }
  };
  const makeNewReelFile = async (file) => {
    setReelPick(false);
    await attempt(async () => {
      const made = (await upload("/api/items/upload", "photos", file)).created?.[0];
      if (!made) throw new Error("That photo didn't upload. Try again.");
      const { item } = await post(`/api/items/${made.id}/reel-unlink`, {}); // a reel draft from the start (part 69)
      await openNewReel(item || made);
    });
  };
  const matchFor = async (ids) => (await post(`/api/items/${current.id}/match`, { ids })).ranked || [];
  const closeTheater = () => { setTheater(false); backToPlus(); };
  // Choose From Queue: the photos she picked join this carousel, in the order she tapped them, as one step for Undo. They
  // land after its last photo, and the screen goes to the first of them. Answers why they didn't join, for the picker.
  // The photos that just joined, as one step for Undo, and the screen on the first of them (Pick, Generate, Pick from shuffle).
  const joinedCarousel = (item, n) => {
    patchItem(item);
    if (story) unlinkReel(item.id); // photos added in the Reel tab make the reel its own (part 60)
    const first = item.slides.length - n;
    const ats = Array.from({ length: n }, (_, i) => first + i);
    history.current.push({ label: n === 1 ? "Add slide" : `Add ${n} slides`, itemId: item.id,
      before: { slides: ats.map((at) => ({ at, state: "removed" })) }, after: { slides: ats.map((at) => ({ at, state: "active" })) } });
    bumpHistory();
    setSlide(item.slides.filter((s) => !s.deletedAt).length - n + 1);
    centerStage();
  };
  const addFromQueue = async (ids) => {
    const src = current;
    try {
      const { item } = await post(`/api/items/${src.id}/slides/from`, { itemIds: ids });
      joinedCarousel(item, ids.length);
      setQueuePick(false);
      setTheater(false);
      say(ids.length === 1 ? "Added 1 photo to the carousel." : `Added ${ids.length} photos to the carousel.`);
      return null;
    } catch (e) { return e.message; }
  };
  // Generate (1.40.0 part 19, room #1582): the photos that best match the text on the cover, as many as she set. The
  // server matches the words; the page sends the text as it shows it, quote included only while it's on.
  // Part 95 (call 91): a server that hasn't read enough of the photos' shapes names them (needShapes). The page reads them
  // a few at a time, says how far it is (onReading), and asks again with them, up to 3 times.
  const generateSlides = async (count, onReading = () => {}) => {
    const src = current;
    try {
      const text = textBoxes(withLook(src, look), quoteOn).map((b) => b.quote).join(" ");
      const shapes = {};
      let r = null;
      for (let round = 0; !r; round++) {
        try { r = await post(`/api/items/${src.id}/slides/generate`, { count, text, shapes }); } catch (e) {
          const need = e.body?.needShapes;
          if (!Array.isArray(need) || !need.length || round >= 3) throw e;
          onReading({ done: 0, total: need.length });
          Object.assign(shapes, await readShapes(need, (done) => onReading({ done, total: need.length })));
        }
      }
      joinedCarousel(r.item, r.added);
      setAddMenu(false);
      backToPlus();
      const what = r.added === 1 ? "1 photo" : `${r.added} photos`;
      say(!text.trim() ? `Added ${what}. There's no text on the cover to match, so they're from your queue.`
        : r.matched === r.added ? `Added ${what} that match your text.`
        : r.matched ? `Added ${what}. ${r.matched} match your text.` : `Added ${what} from your queue.`);
      return null;
    } catch (e) { return e.message; }
  };
  // A solid color slide (1.40.0 part 59, Arjang Nov 29 item 33): a PNG in that color at the carousel's frame, 1080 across,
  // added like a photo she picked.
  const addSolidSlide = (hex) => attempt(async () => {
    const img = await loadImage(imageUrlFor(current));
    const a = coverFrameAspect(img.naturalWidth / img.naturalHeight, true);
    const c = document.createElement("canvas");
    c.width = 1080; c.height = Math.round(1080 / a);
    const g = c.getContext("2d"); g.fillStyle = hex; g.fillRect(0, 0, c.width, c.height);
    const blob = await new Promise((done) => c.toBlob(done, "image/png"));
    if (!blob) throw new Error("The color slide couldn't be made.");
    await addSlide(new File([blob], `color-${hex.slice(1).toLowerCase()}.png`, { type: "image/png" }));
  });
  const removeSlide = () => attempt(async () => {
    const s = activeSlides[slide - 1];
    if (!s) return;
    await record("Remove slide", current.id, { slide: { at: s.at, state: "active" } }, { slide: { at: s.at, state: "removed" } });
    setSlide((n) => Math.max(0, n - 1));
    // Part 63: a photo with no other home goes back to the queue, until she rejects it.
    if (s.mediaType !== "video" && s.fromItemId == null && !/^color-[0-9a-f]{6}\.png$/i.test(s.title || "")) say("Photo removed. It's back in your queue until you reject it.");
  });
  // The carousel's frame (1.40.0 part 39): her bar color for the whole carousel, and one photo's fit. Each is its own step
  // for Undo, and shows in the editor right away.
  // every: the swap on the bars (part 67) is for every photo, so the photos' own colors (part 72) come off with it.
  const pickBarColor = (hex, every = false) => attempt(async () => {
    const src = draftNow.current || current;
    const was = src.barColor || "#000000";
    const own = every ? (src.slides || []).map((s, at) => (s.barColor ? { at, color: s.barColor } : null)).filter(Boolean) : [];
    if (was === hex && !own.length) return;
    setDraft((d) => (d && d.id === src.id ? { ...d, barColor: hex, slides: every ? (d.slides || []).map(({ barColor, ...s }) => s) : d.slides } : d));
    const before = { style: { barColor: was } }, after = { style: { barColor: hex } };
    if (own.length) { before.slideBars = own; after.slideBars = own.map(({ at }) => ({ at, color: null })); }
    await record("Bar color", src.id, before, after);
  });
  // A photo's background color (1.40.0 part 72, Arjang Nov 29, 3:26 PM item 3): picked on a carousel photo, it colors
  // that photo's bars and becomes the default for every photo after it, except a photo she moved with Reorder.
  const pickSlideBar = (at, hex) => attempt(async () => {
    const src = draftNow.current || current;
    const slides = src.slides || [];
    const order = slides.map((s, i) => ({ s, i })).filter(({ s }) => !s.deletedAt).sort((a, b) => (a.s.position ?? 0) - (b.s.position ?? 0) || a.i - b.i);
    const k = order.findIndex(({ i }) => i === at);
    if (k < 0) return;
    const reach = order.slice(k).filter(({ s }, n) => n === 0 || !s.reorderedAt).map(({ i }) => i);
    const before = reach.map((i) => ({ at: i, color: slides[i].barColor || null }));
    if (before.every((b) => b.color === hex)) return;
    setDraft((d) => (d && d.id === src.id ? { ...d, slides: (d.slides || []).map((s, i) => (reach.includes(i) ? { ...s, barColor: hex } : s)) } : d));
    await record("Background color", src.id, { slideBars: before }, { slideBars: reach.map((i) => ({ at: i, color: hex })) });
  });
  // Hold and drag a cropped photo (1.40.0 part 67, Arjang Nov 29, 12:38 PM item 1): it moves inside the carousel's frame as
  // her finger moves, and letting go saves where it sits, as one step for Undo.
  const recropMove = (at, f) => setItems((prev) => prev.map((i) => (i.id !== current?.id ? i
    : at === null ? { ...i, coverFocus: f } : { ...i, slides: (i.slides || []).map((s, j) => (j === at ? { ...s, focus: f } : s)) })));
  const recropDone = (at, before, after) => attempt(async () => {
    if (!current) return;
    await record("Move photo in frame", current.id, { focus: { at, ...before } }, { focus: { at, ...after } });
  });
  // Hold the bars (part 67, item 2): black ones turn white, any other color turns black, for every photo in the carousel.
  const swapBars = () => {
    const was = String(current?.barColor || "#000000").toUpperCase();
    const next = was === "#000000" ? "#FFFFFF" : "#000000";
    pickBarColor(next, true);
    say(next === "#FFFFFF" ? "The bars are white now, on every photo." : "The bars are black now, on every photo.");
  };
  const pickSlideFit = (at, fit) => attempt(async () => {
    const src = draftNow.current || current;
    const was = (src.slides || [])[at]?.fit ?? null;
    if (was === fit) return;
    const set = (d) => (d && d.id === src.id ? { ...d, slides: (d.slides || []).map((sl, i) => (i === at ? { ...sl, fit } : sl)) } : d);
    setDraft(set);
    await record("Photo fit", src.id, { slideFit: { at, fit: was } }, { slideFit: { at, fit } });
  });
  // The minus on the cover (1.40.0 part 38, Arjang #1828). Remove: the next photo becomes the cover's photo and leaves the
  // slides; the text stays. Face mosaics were placed on the old photo, so they go with it. Undo brings it all back.
  const removeCover = () => attempt(async () => {
    const next = activeSlides[0];
    setCoverMinus(false);
    if (!next || next.mediaType === "video") return;
    const marks = marksOn(current);
    const before = { photos: [{ mediaUrl: current.imageUrl }], slide: { at: next.at, state: "active" }, ...(marks.any ? { imageEdit: marks.was } : {}) };
    const after = { photos: [{ mediaUrl: next.mediaUrl }], slide: { at: next.at, state: "removed" }, ...(marks.any ? { imageEdit: NO_MARKS } : {}) };
    await record("Remove cover photo", current.id, before, after);
    setSlide(0);
    say("The next photo is the cover now. The text stayed.");
  });
  // Reorder's Done: the photos in her order, as one step for Undo. If another photo went first, it and the cover's photo
  // trade places (the text stays on the cover), then the slides take their new places.
  const reorderEntries = () => [{ key: "cover", src: imageUrlFor(current), video: false },
    ...activeSlides.map((s) => ({ key: s.at, src: s.mediaUrl, video: s.mediaType === "video" }))];
  const saveOrder = async (list, done = null) => {
    try {
      const first = list[0];
      const ats = list.slice(1).map((e) => (e.key === "cover" ? first.key : e.key));
      const before = { arrange: activeSlides.map((s) => s.at) };
      const after = { arrange: ats };
      if (first.key !== "cover") {
        const sl = (current.slides || [])[first.key];
        if (!sl || sl.mediaType === "video") return "A video can't be the cover. Put a photo first.";
        before.photos = [{ mediaUrl: current.imageUrl }, { slide: first.key, mediaUrl: sl.mediaUrl, mediaType: sl.mediaType || "image", title: sl.title ?? "" }];
        after.photos = [{ mediaUrl: sl.mediaUrl }, { slide: first.key, mediaUrl: current.imageUrl, mediaType: "image", title: current.title ?? "" }];
        const marks = marksOn(current);
        if (marks.any) { before.imageEdit = marks.was; after.imageEdit = NO_MARKS; }
      }
      await record("Reorder carousel", current.id, before, after);
      setReorder(false);
      setSlide(0);
      say(done || (first.key !== "cover" ? "Order saved. A new photo is the cover, and the text stayed." : "Order saved."));
      return null;
    } catch (e) { return e.message; }
  };
  const swapPhoto = (r) => attempt(async () => {
    const { item } = await post(`/api/items/${current.id}/swap-photo`, { imageUrl: r.imageUrl, title: r.title });
    patchItem(item);
    say("Photo swapped. Quote, song and style stayed.");
  });
  const restorePhoto = () => attempt(async () => { patchItem((await post(`/api/items/${current.id}/restore-original`)).item); });
  // Replace Photo (1.36.0, Arjang Nov 26), in the remix menu: the photo she picks goes behind the same text. On the cover
  // it's the cover photo; on a carousel photo it's that photo. Quote, font, color, places, song and caption stay exactly
  // as they are. Face mosaics were placed on the old photo, so they go with it. Undo brings both back, as one step.
  const replacePhoto = (file) => attempt(() => replacePhotoNow(file, slide > 0 ? activeSlides[slide - 1] || null : null));
  // What a photo is now, for Undo: its address, and what the photo editor did to it (part 62), so Undo puts that back too.
  const photoNow = (src, s) => {
    const pe = s ? s.photoEdit : src.photoEdit;
    const from = s ? s.fromItemId : src.photoFromItemId;
    return { ...(s ? { slide: s.at, mediaUrl: s.mediaUrl, mediaType: s.mediaType, title: s.title ?? "" } : { mediaUrl: src.imageUrl }), ...(pe ? { photoEdit: pe } : {}),
      ...(from != null ? { fromItemId: from } : {}) };
  };
  // s is the carousel photo to replace, or null for the cover photo. Answers the cover as it is after.
  const replacePhotoNow = async (file, s) => {
    const src = current;
    const before = { photo: photoNow(src, s) };
    say("Replacing the photo.");
    const r = await upload(`/api/items/${src.id}/photo`, "photo", file, s ? { slide: s.at } : {});
    let item = r.item;
    const after = { photo: r.photo };
    const marks = marksOn(s ? null : src);
    if (marks.any) {
      item = (await post(`/api/items/${src.id}/image-edit`, NO_MARKS)).item;
      before.imageEdit = marks.was;
      after.imageEdit = NO_MARKS;
    }
    patchItem(item);
    history.current.push({ label: "Replace photo", itemId: src.id, before, after });
    bumpHistory();
    say(marks.any ? "Photo replaced. The text stayed, and the mosaics and blurs came off with the old photo." : "Photo replaced. The text stayed the same.");
    return item;
  };
  // The photo editor (1.40.0 part 62, Arjang Nov 29 item 29): it opens on the photo she's on, from that photo's original,
  // and Done puts the edited photo in its place behind the same text, as one step for Undo.
  const openPhotoEditor = () => {
    if (!current) return;
    const s = slide > 0 ? activeSlides[slide - 1] || null : null;
    if (s?.mediaType === "video") { say("The photo editor works on photos. This one is a video."); return; }
    const pe = s ? s.photoEdit : current.photoEdit;
    const v = encodeURIComponent(String(pe?.source || (s ? s.mediaUrl : current.imageUrl) || "").slice(-80));
    api("/api/regen/status").then(setRegenInfo).catch(() => setRegenInfo({ ready: false, problem: "Regenerate isn't answering. Try again." }));
    setPhotoEditor({ itemId: current.id, at: s ? s.at : null, initial: pe || null,
      sourceUrl: `/api/items/${current.id}/photo-source?${s ? `slide=${s.at}&` : ""}v=${v}`,
      label: s ? `photo ${slide + 1}` : activeSlides.length ? "the cover photo" : "the photo" });
  };
  const closePhotoEditor = () => { setPhotoEditor(null); requestAnimationFrame(() => document.querySelector(".photoEditBtn")?.focus({ preventScroll: true })); };
  // Connect Higgsfield (1.40.0 part 85, call 46 path 2): the key and her Soul 2 ID go to the app once, from the Regenerate
  // tool or the info sheet. The answer is Regenerate's status, never the key.
  const connectHiggsfield = async (body) => {
    const st = await post("/api/connectors/higgsfield", body);
    setRegenInfo(st);
    say(st.ready ? "Higgsfield is connected. Regenerate is ready." : st.problem || "Higgsfield is connected.");
  };
  const disconnectHiggsfield = async () => {
    const st = await api("/api/connectors/higgsfield", { method: "DELETE" });
    setRegenInfo(st);
    say("Higgsfield is disconnected. Regenerate needs a key again.");
  };
  const openInfo = () => {
    setInfoOpen(true);
    api("/api/regen/status").then(setRegenInfo).catch(() => {});
  };
  // The Photos tool and Reorder (1.40.0 part 63, Arjang Nov 29 item 29): Add opens the carousel's + menu, Remove takes the
  // photo out (a photo with no other home goes back to the queue until she rejects it), Replace puts a queue photo or
  // her own file in its place, and Reorder opens the hold-and-drag reorder. Each closes the editor first.
  const photoMedia = (kind, file) => {
    const pe = photoEditor;
    if (!pe || !current || pe.itemId !== current.id) return;
    const s = pe.at === null ? null : activeSlides.find((x) => x.at === pe.at) || null;
    setPhotoEditor(null);
    if (kind === "add") { setAddMenu(true); return; }
    if (kind === "reorder") { setReorder(true); return; }
    // Cover (part 84, Arjang Dec 2): the photo she's editing becomes the cover, the way Reorder does it with that photo
    // first. The old cover's photo takes its place, and the text stays on the cover.
    if (kind === "cover") {
      if (!s) { say("This photo is the cover already."); return; }
      const list = reorderEntries();
      const at = list.findIndex((e) => e.key === s.at);
      if (at <= 0) return;
      attempt(async () => {
        const why = await saveOrder([list[at], ...list.filter((_, i) => i !== at)], "This photo is the cover now. The text stayed on the cover.");
        if (why) say(why);
      });
      return;
    }
    if (kind === "replace-file") { attempt(() => replacePhotoNow(file, s)); return; }
    if (kind === "replace-queue") { setReplacePick({ at: s ? s.at : null }); return; }
    if (kind === "remove") {
      if (s) attempt(async () => {
        await record("Remove slide", current.id, { slide: { at: s.at, state: "active" } }, { slide: { at: s.at, state: "removed" } });
        setSlide((n) => Math.max(0, n - 1));
        say(s.fromItemId == null && !/^color-[0-9a-f]{6}\.png$/i.test(s.title || "") ? "Photo removed. It's back in your queue until you reject it." : "Photo removed.");
      });
      else removeCover();
    }
  };
  const replaceFromQueue = async (ids) => {
    const pick = replacePick, id = ids[0];
    const src = current;
    if (!pick || !src || id == null) return "Pick one photo.";
    const s = pick.at === null ? null : (src.slides || [])[pick.at] || null;
    try {
      const before = { photo: photoNow(src, s) };
      const r = await post(`/api/items/${src.id}/photo`, { fromItemId: id, ...(s ? { slide: s.at } : {}) });
      let item = r.item;
      const after = { photo: r.photo };
      const marks = marksOn(s ? null : src);
      if (marks.any) {
        item = (await post(`/api/items/${src.id}/image-edit`, NO_MARKS)).item;
        before.imageEdit = marks.was;
        after.imageEdit = NO_MARKS;
      }
      patchItem(item);
      history.current.push({ label: "Replace photo", itemId: src.id, before, after });
      bumpHistory();
      setReplacePick(null);
      say("Photo replaced. The text stayed, and the old photo is back in your queue until you reject it.");
      return null;
    } catch (e) { return e.message; }
  };
  const savePhotoEdit = async ({ blob, plain, edit }) => {
    const pe = photoEditor;
    const src = items.find((i) => i.id === pe?.itemId);
    if (!pe || !src) return;
    const s = pe.at === null ? null : (src.slides || [])[pe.at] || null;
    const was = s ? s.photoEdit : src.photoEdit;
    if (plain && !was) { closePhotoEditor(); return; } // nothing changed
    await attempt(async () => {
      const before = { photo: photoNow(src, s) };
      let r;
      if (plain) { // Reset, then Done: the original comes back as it was
        r = await post(`/api/items/${src.id}/photo`, s ? { slide: s.at, mediaUrl: was.source, mediaType: "image", title: s.title ?? "" } : { mediaUrl: was.source });
      } else {
        const source = was?.source || (s ? s.mediaUrl : src.imageUrl);
        r = await upload(`/api/items/${src.id}/photo`, "photo", new File([blob], "edited-photo.jpg", { type: "image/jpeg" }),
          { ...(s ? { slide: s.at } : {}), photoEdit: JSON.stringify({ ...edit, source }) });
      }
      let item = r.item;
      const after = { photo: r.photo };
      // Face mosaics sit on the cover photo's old spots, so they come off with it, as with Replace Photo.
      const marks = marksOn(s ? null : src);
      if (marks.any) {
        item = (await post(`/api/items/${src.id}/image-edit`, NO_MARKS)).item;
        before.imageEdit = marks.was;
        after.imageEdit = NO_MARKS;
      }
      patchItem(item);
      history.current.push({ label: "Edit photo", itemId: src.id, before, after });
      bumpHistory();
      closePhotoEditor();
      say(marks.any ? "Photo saved. The text stayed, and the mosaics and blurs came off with the old framing." : plain ? "The original photo is back." : "Photo saved. The text stayed the same.");
    });
  };
  // Collage (1.40.0 part 65, Arjang Nov 29 item 29): a photo to lay over hers, from her queue or her own upload. It's kept
  // in this app's uploads, so the editor can draw it and a later edit still has it.
  const collagePhoto = (kind, file) => new Promise((resolve, reject) => {
    if (kind === "file") { upload("/api/collage-photo", "photo", file).then((r) => resolve(r.url), reject); return; }
    setCollagePick({ resolve });
  });
  const pickCollage = async (ids) => {
    const p = collagePick;
    try { const r = await post("/api/collage-photo", { fromItemId: ids[0] }); setCollagePick(null); p?.resolve(r.url); return null; }
    catch (e) { return e.message; }
  };
  const closeCollagePick = () => { const p = collagePick; setCollagePick(null); p?.resolve(null); };
  // Regenerate (1.40.0 part 64, Arjang Nov 29 item 29): 8 new photos of her from her prompt, made while she keeps working.
  // The slide stepper glows until they're ready; she picks any, and each joins the carousel, Pressure-Washed a moment later.
  // Part 74: her words go to regen-fill first, which fills her prompt template (her Muse's model, or the template by word
  // match with Higgsfield's prompt enhance on), and the filled prompt is what's sent.
  const startRegen = async (ask, aspect, onStage) => {
    const pe = photoEditor;
    if (!pe) return null;
    try {
      onStage?.("Filling in");
      const fill = await post(`/api/items/${pe.itemId}/regen-fill`, { ask });
      onStage?.("Sending");
      const r = await post(`/api/items/${pe.itemId}/regen`, { prompt: fill.prompt, ask, aspect, enhance: fill.enhance === true, source: fill.source });
      patchItem(r.item);
      closePhotoEditor();
      say(`Your images will be ready in about ${r.regen.eta} seconds.`);
      return null;
    } catch (e) { return e.message; }
  };
  const regenRunning = current?.regen?.status === "running";
  useEffect(() => {
    if (!regenRunning) return undefined;
    const id = current.id;
    const t = setInterval(() => {
      api(`/api/items/${id}/regen`).then((r) => {
        if (r.regen?.status === "running") return;
        setItems((prev) => prev.map((i) => (i.id === id ? { ...i, regen: r.regen } : i)));
        if (r.regen?.status === "ready") say(`${r.regen.images.length} new photos are ready. Tap the glowing note to pick.`);
      }).catch(() => {});
    }, 3000);
    return () => clearInterval(t);
  }, [regenRunning, current?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // After a pick, the washed copies take the temporary ones' place without a step for Undo.
  const followWash = (id) => {
    let n = 0;
    const tick = () => api(`/api/items/${id}/regen`).then((r) => {
      setItems((prev) => prev.map((i) => (i.id === id ? { ...i, slides: r.slides, regen: r.regen } : i)));
      if (r.slides.some((x) => x.washing) && n++ < 40) setTimeout(tick, 400);
    }).catch(() => {});
    setTimeout(tick, 300);
  };
  const pickRegen = async (ns) => {
    const src = current;
    if (!src) return "The cover moved on.";
    try {
      const r = await post(`/api/items/${src.id}/regen/pick`, { picks: ns });
      patchItem(r.item);
      history.current.push({ label: ns.length === 1 ? "Add a new photo" : `Add ${ns.length} new photos`, itemId: src.id,
        before: { slides: r.ats.map((at) => ({ at, state: "removed" })) }, after: { slides: r.ats.map((at) => ({ at, state: "active" })) } });
      bumpHistory();
      setRegenPick(false);
      setSlide(r.item.slides.filter((x) => !x.deletedAt).length - r.ats.length + 1);
      centerStage();
      followWash(src.id);
      say(ns.length === 1 ? "The new photo joined the carousel." : `${ns.length} new photos joined the carousel.`);
      return null;
    } catch (e) { return e.message; }
  };
  const clearRegen = () => attempt(async () => { patchItem((await post(`/api/items/${current.id}/regen/clear`, {})).item); setRegenPick(false); });
  // A download while a new photo is being washed asks first: wait for the clean copy, or take it as it is (part 64).
  const guardWash = (list, fn) => { if ((list || []).some((x) => x?.washing)) setWashAsk({ list: list.map((x) => x.at), fn, waiting: "ask" }); else fn(); };
  const waitWash = () => {
    const w = washAsk;
    if (!w || !current) return;
    if (w.waiting === "clean") { setWashAsk(null); w.fn(); return; } // her tap, so the share sheet can open
    setWashAsk({ ...w, waiting: "waiting" });
    const id = current.id;
    let n = 0;
    const tick = () => api(`/api/items/${id}/regen`).then((r) => {
      setItems((prev) => prev.map((i) => (i.id === id ? { ...i, slides: r.slides } : i)));
      if (r.slides.some((x) => x.washing) && n++ < 40) { setTimeout(tick, 400); return; }
      setWashAsk((x) => (x ? { ...x, waiting: "clean" } : x));
    }).catch(() => setWashAsk((x) => (x ? { ...x, waiting: "clean" } : x)));
    tick();
  };
  // Upload your own (1.40.0 part 20, room #1582, Arjang #1596): her photo goes in as this cover's photo, and with Get quote
  // on, a quote from her list for it follows, each its own step for Undo. A short note stays up while the quote is found.
  const uploadOwn = (file, wantQuote) => attempt(async () => {
    setAddMenu(false);
    backToPlus();
    const item = await replacePhotoNow(file, null);
    if (wantQuote && item) await getQuote(item);
  });
  // Get quote (part 20, call #13): the server answers a quote from her list (a space with a model may have it look at
  // the photo), and it goes on the cover as one step, turned on for this cover if she had it off.
  async function getQuote(c) {
    setFindingQuote(true);
    try {
      const r = await post(`/api/items/${c.id}/quote-fill`, {});
      const on = ownQuote(c);
      await record("Get quote", c.id,
        { edit: { quote: String(c.quote ?? "") }, ...(on ? {} : { showQuote: Boolean(c.showQuote), set: Boolean(c.showQuoteSet) }) },
        { edit: { quote: r.quote }, ...(on ? {} : { showQuote: true, set: true }) });
      say(!quotesStatus?.unlocked ? "Quote set. Quotes show once your quotes are unlocked."
        : globalHide(quotesStatus?.quoteOverlay) ? "Quote set. Quotes are hidden on every cover until you hold the T again." : "Here's a quote for your photo.");
    } finally { setFindingQuote(false); }
  }
  const searchPhotos = async (q) => (await api(`/api/photos/search?q=${encodeURIComponent(q)}`)).results;
  // Hold and drag (1.20.0, Big Edit item 9): the lifted box follows her thumb, and letting go saves the spot as one step.
  // A change to the reel's own text (1.40.0 part 60): the style, the quote and the quote's on and off go to the reel; a note
  // and the photo's own edits stay the post's.
  const toReelSide = (side) => {
    if (!side) return side;
    const { style, edit, showQuote, lock, ...rest } = side;
    const reelStyle = { ...(style || {}), ...(edit && edit.quote !== undefined ? { quote: edit.quote } : {}), ...(showQuote != null ? { showQuote } : {}) };
    const note = edit && edit.note !== undefined ? { edit: { note: edit.note } } : {};
    return { ...rest, ...note, ...(Object.keys(reelStyle).length ? { reelStyle } : {}) };
  };
  // A reel of more than one photo gets its own text (Arjang Nov 29 item 27): the post's text is copied once, and from then
  // on the two never change each other.
  const unlinkReel = async (itemId) => {
    try { const r = await post(`/api/items/${itemId}/reel-unlink`, {}); if (r?.item) patchItem(r.item); } catch { /* the reel shows the post's text until it can */ }
  };
  // A cover with a carousel shown in the Reel is a reel of more than one photo, so it gets its own text there too.
  const reelMany = Boolean(story && current && !current.reel?.unlinked && activeSlides.length > 0);
  useEffect(() => { if (reelMany) unlinkReel(current.id); }, [reelMany, current?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const moveText = (index, h, v, _at, w = null, s = null) => { if (!current) return; movingNow.current = { id: current.id, index, h, v, w, s }; setMoving(movingNow.current); };
  const dropText = () => {
    const m = movingNow.current;
    movingNow.current = null;
    const item = current;
    if (!m || !item || m.id !== item.id) { setMoving(null); return; }
    const own = Boolean(story && item.reel?.unlinked), view = own ? reelView(item) : item; // the reel's own text (part 60)
    const was = effectiveStyle(view);
    let change = m.index === -1
      ? [{ style: { horizontalPosition: was.horizontalPosition, verticalPosition: was.verticalPosition, ...(m.w != null ? { textWidth: was.textWidth } : {}),
        ...(m.s != null ? { fontSize: was.fontSize } : {}) } }, { style: placed(m) }]
      : [{ style: { extraTexts: view.extraTexts || [] } }, { style: { extraTexts: placeBox(view, m).extraTexts } }];
    if (own) change = change.map(toReelSide);
    attempt(() => record(m.s != null ? "Resize text" : "Move text", item.id, ...change)).finally(() => setMoving(null));
  };
  const pan = (key, value) => patchItem({ ...current, [key]: value });
  const panDone = () => attempt(async () => {
    patchItem((await post(`/api/items/${current.id}/story-framing`, { storyPanX: current.storyPanX, storyPanY: current.storyPanY })).item);
  });

  // ---------- The editor: every change saves as she goes (1.8), each save one undo step ----------
  // What the editor works on: the cover with its full style and its photo edits filled in.
  // A queued cover opens with the queue's look on it (1.20.0), and the lock as she set it, so a change knows what it changes.
  const editorCopy = (raw) => {
    const item = withLook(raw, lookNow.current);
    return JSON.parse(JSON.stringify({ ...item, ...effectiveStyle(item), imageEdit: { contrast: "normal", mosaics: [], strokes: [], ...(item.imageEdit || {}) },
      lockRaw: { ...paletteNow.current.lock } }));
  };
  // An undo or redo inside the editor (1.13.5): the editor shows the cover as it now is, with nothing waiting to save.
  function refreshDraft(item) {
    const fresh = editorCopy(draftTarget.current === "reel" ? reelView(item) : item);
    draftSaved.current = JSON.parse(JSON.stringify(fresh));
    draftNow.current = fresh;
    setDraft(fresh);
    setActiveBox((b) => (b >= (fresh.extraTexts || []).length ? -1 : b));
  }
  // The editor opens on the photo she's looking at (1.20.0, Big Edit item 3): the cover, or the carousel photo she swiped
  // to, with that photo's own text. A tap on a carousel photo's text names the photo (at); the pencil uses the one on screen.
  function startEdit(box = -1, at) {
    if (!current) return;
    let photo = null;
    if (story) at = null; // the Reel's text is the cover's, on every photo (part 71): it's edited on the cover's photo
    if (at !== undefined && at !== null) photo = at;
    else if (at === undefined && !story && slide > 0) {
      const s = activeSlides[slide - 1];
      if (s?.mediaType === "video") { say("Text goes on photos. This one is a video."); return; }
      photo = s ? s.at : null;
    }
    // In the Reel tab, once the reel has its own text, the editor opens on it and stays in the Reel (part 60). A reel of
    // more than one photo that's still linked gets its own text first (Arjang Nov 29 item 27).
    if (story && !current.reel?.unlinked && activeSlides.length > 0) {
      const id = current.id;
      attempt(async () => {
        const r = await post(`/api/items/${id}/reel-unlink`, {});
        if (r?.item) { patchItem(r.item); openEditor(r.item, box, photo, true); }
      });
      return;
    }
    openEditor(current, box, photo, Boolean(story && current.reel?.unlinked));
  }
  function openEditor(item, box, photo, reelEdit, compose = false) {
    draftTarget.current = reelEdit ? "reel" : "post";
    if (!reelEdit) setStory(false);
    let opened = editorCopy(reelEdit ? reelView(item) : item);
    draftSaved.current = JSON.parse(JSON.stringify(opened));
    // The composer (part 73) opens on a new, empty text box on the photo she's on.
    if (compose) { opened = { ...opened, extraTexts: [...(opened.extraTexts || []), makeBox(opened, photo, "")] }; box = opened.extraTexts.length - 1; }
    draftNow.current = opened;
    setSaveState("idle");
    setDraft(opened);
    setEditSlide(photo);
    setActiveBox(compose ? box : photo === null ? box : box >= 0 ? box : (opened.extraTexts || []).findIndex((b) => b.slide === photo));
    if (compose) return;
    // The sheet covers the lower part of the screen, like the original. If the cover's top is hidden under
    // the header, bring it down into view; otherwise the page stays where she left it.
    requestAnimationFrame(() => {
      const stage = document.querySelector(".stage")?.getBoundingClientRect();
      const bar = document.querySelector(".topbar")?.getBoundingClientRect();
      if (stage && bar && stage.top < bar.bottom - 1) {
        const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        window.scrollBy({ top: stage.top - bar.bottom, behavior: reduce ? "auto" : "smooth" });
      }
    });
  }
  function closeEditor() {
    draftTarget.current = "post";
    draftSaved.current = null;
    draftNow.current = null;
    setDraft(null);
    setActiveBox(-1);
    setEditSlide(null);
    setPickMode(false);
    // Back to the cover she just changed, wherever the editor left the page.
    requestAnimationFrame(() => document.querySelector(".stage")?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  }
  const setDraftItem = (patch) => setDraft((d) => ({ ...d, ...patch }));
  const setBox = (patch) => setDraft((d) => {
    // 1.26.0 (Arjang #1092): a font or color changes this text on this cover only. There's no queue lock any more.
    return activeBox === -1 ? { ...d, ...patch } : { ...d, extraTexts: d.extraTexts.map((b, i) => (i === activeBox ? { ...b, ...patch } : b)) };
  });
  // Randomize in the editor's Lines row (1.40.0 part 59, Arjang Nov 29 item 23): the same editorial draw as the Randomize
  // layout button, on the box she's on, into the draft. On a carousel photo with bars it lays out on the photo inside them
  // (item 12), so the text never lands on the bars. Color lock works the same way.
  // An editorial draw for some text on the cover's photo or a carousel photo (slideAt), inside a photo's bars when it has
  // them, and the photo to read the color from. Null laid when there are no words.
  async function layoutFor(d, slideAt, text, box, keeps = {}) {
    const coverImg = await loadImage(imageUrlFor(d));
    const aspect = coverFrameAspect(coverImg.naturalWidth / coverImg.naturalHeight, hasCarousel(d));
    const sl = slideAt !== null && slideAt !== undefined ? (d.slides || [])[slideAt] : null;
    let photo = null, toneUrl = imageUrlFor(d);
    if (sl && sl.mediaType !== "video") {
      const img = await loadImage(sl.mediaUrl);
      const place = carouselPlace(d, sl, { w: coverImg.naturalWidth, h: coverImg.naturalHeight }, { w: img.naturalWidth, h: img.naturalHeight });
      if (place?.bars) photo = { x: place.bars.x, y: place.bars.y, w: place.bars.w, h: place.bars.h };
      toneUrl = sl.mediaUrl;
    }
    const measure = await measureIn({ ...box, quote: String(text || "") }); // part 87: in the font it draws in, once loaded
    // Part 98: text on the cover itself keeps inside the grid's tile; a carousel photo's or a Reel's own text isn't in the grid.
    const tile = (slideAt === null || slideAt === undefined) && draftTarget.current !== "reel";
    return { laid: editorialLayout(String(text || ""), aspect, measure, Math.random, { ...keeps, photo, tile }), toneUrl }; // keeps: keepsFor (part 80)
  }
  const randomizeDraft = () => attempt(async () => {
    if (!draft) return;
    const isMain = activeBox === -1;
    const box = withDefaults(isMain ? draft : draft.extraTexts[activeBox] || {});
    const text = isMain ? String(draft.quote || "") : String(box.quote || "");
    const chosen = drawLook(box); // part 87: measured in the font and weight it will draw in
    const { laid, toneUrl } = await layoutFor(draft, editSlide, text, { ...box, ...chosen }, keepsFor(box));
    if (!laid) return;
    const patch = withLocks(laid, box, locks, chosen); // part 68: her locks
    if (!colorLock) patch.textColor = randomTextColor(Math.random, await photoTone(toneUrl, box).catch(() => null));
    setBox(patch);
  });
  // ---------- The composer (1.40.0 part 73, Arjang Nov 29, 3:26 PM item 2) ----------
  // New Text Box from the T menu: an empty box on the photo she's on, the keyboard up, the photo at the top of the screen,
  // the top bar away, and the five-button bar just above the keyboard. Her text shows on the photo as she types. The
  // return key, or the keyboard going away, closes it and keeps what she typed; an empty box goes away.
  const [composing, setComposing] = useState(null); // { pressed }: pressed is true once a bar button other than Randomize was used
  const composingRef = useRef(null);
  composingRef.current = composing;
  const [composeModes, setComposeModes] = useState({ size: "size", font: "font", glass: "blur" });
  const composeInput = useRef(null);
  const [kbLift, setKbLift] = useState(0);
  useEffect(() => {
    if (!composing) return undefined;
    const vv = window.visualViewport;
    if (!vv) return undefined;
    const fit = () => setKbLift(Math.max(0, Math.round(window.innerHeight - (vv.height + vv.offsetTop))));
    fit();
    vv.addEventListener("resize", fit);
    vv.addEventListener("scroll", fit);
    return () => { vv.removeEventListener("resize", fit); vv.removeEventListener("scroll", fit); };
  }, [Boolean(composing)]); // eslint-disable-line react-hooks/exhaustive-deps
  function openComposer() {
    if (!current) return;
    const s = !story && slide > 0 ? activeSlides[slide - 1] : null;
    if (s?.mediaType === "video") { say("Text goes on photos. This one is a video."); return; }
    composeInput.current?.focus({ preventScroll: true }); // in her tap, so the phone's keyboard opens
    setTMenu(null);
    const photo = s ? s.at : null;
    const go = (item, reelEdit) => {
      openEditor(item, -1, photo, reelEdit, true);
      setComposing({ pressed: false });
      // The photo's top edge to the top of the screen; the top bar slides away.
      requestAnimationFrame(() => requestAnimationFrame(() => {
        const st = document.querySelector("main .stage");
        if (!st) return;
        const still = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
        window.scrollTo({ top: Math.max(0, Math.round(window.scrollY + st.getBoundingClientRect().top)), behavior: still ? "auto" : "smooth" });
      }));
    };
    if (story && !current.reel?.unlinked && activeSlides.length > 0) { // a reel with photos gets its own text first (part 60)
      const id = current.id;
      attempt(async () => { const r = await post(`/api/items/${id}/reel-unlink`, {}); if (r?.item) { patchItem(r.item); go(r.item, true); } });
      return;
    }
    if (s?.textOff) { // a photo with its text off shows it again, so what she types shows
      const id = current.id;
      attempt(async () => { const it = await applyChange(id, { slideText: { at: s.at, on: true } }); go(it || current, false); });
      return;
    }
    go(current, Boolean(story && current.reel?.unlinked));
  }
  function finishComposer() {
    if (!composingRef.current) return;
    composingRef.current = null;
    setComposing(null);
    composeInput.current?.blur();
    const d = draftNow.current;
    if (d && (d.extraTexts || []).some((b) => !String(b.quote || "").trim())) { // an empty box goes away
      const next = { ...d, extraTexts: d.extraTexts.filter((b) => String(b.quote || "").trim()) };
      draftNow.current = next;
      setDraft(next);
      setActiveBox(-1);
    }
    finishEdit();
  }
  const composeText = !composing || !draft ? "" : activeBox === -1 ? String(draft.quote || "") : String(draft.extraTexts?.[activeBox]?.quote || "");
  const composeType = (v) => { if (!composingRef.current) return; if (activeBox === -1) setDraftItem({ quote: v }); else setBox({ quote: v }); };
  const composeChange = (patch, kind) => {
    const raw = activeBox === -1 ? draftNow.current : draftNow.current?.extraTexts?.[activeBox];
    const photoBox = raw && Number.isInteger(raw.slide);
    saveNow.current = true; // each tap saves (item 2: every change saves as she goes)
    setBox(kind === "font" && photoBox ? { ...patch, fontSet: true } : patch);
    if (patch.textFont && lookNow.current.textFont) setSticky({ textFont: patch.textFont }); // a locked font follows her pick (part 82)
    if (patch.fontWeight && lookNow.current.fontWeight) setSticky({ fontWeight: patch.fontWeight });
    setComposing((c) => (c && !c.pressed ? { ...c, pressed: true } : c));
    // Part 77 (Arjang Nov 30): a value set through a hold (Height, Weight, Glass) locks that setting for every Randomize,
    // button, swipe or this bar's, on every slide, until she unlocks it in the Randomize menu.
    if (COMPOSE_HOLD_LOCKS[kind]) setLock(COMPOSE_HOLD_LOCKS[kind], true);
  };
  // A hold on Color, or on the bar's Randomize, locks the color, or the placement (part 77).
  const composeLock = (key) => {
    setLock(key, true);
    say(key === "color" ? "Text color locked. Randomize keeps it." : key === "placement" ? "Placement locked. Randomize keeps it." : "Locked. Randomize keeps it.");
  };
  const composeMode = (key, mode) => { setComposeModes((m) => ({ ...m, [key]: mode })); persistDraft(); };
  // Randomize in the bar: with nothing else pressed since the composer opened, a whole new look (placement, lines, size,
  // alignment, text height 30 to 40, font, weight, color and blur). After another button, only the placement (editorial),
  // lines, alignment and text height 30 to 40, keeping what she picked. Since part 77 it keeps what she locked herself (from
  // the Randomize menu or a hold here); the menu's starting locks don't stop this bar's first full shuffle.
  const composeRandomize = () => attempt(async () => {
    const d = draftNow.current;
    if (!d) return;
    const isMain = activeBox === -1;
    const raw = isMain ? d : (d.extraTexts || [])[activeBox];
    if (!raw) return;
    const box = withDefaults(raw);
    const text = isMain ? d.quote : raw.quote;
    if (!String(text || "").trim()) { say("Type a few words first."); return; }
    const held = Object.fromEntries(Object.entries(lockSavedRef.current).filter(([, on]) => on === true));
    const pressed = Boolean(composingRef.current?.pressed);
    const lk = pressed ? { ...held, font: true, weight: true, glass: true } : held; // after a button, the look stays: only the layout moves
    const chosen = drawLook(box, lk); // part 87: measured in the font and weight it will draw in
    const { laid, toneUrl } = await layoutFor(d, editSlide, text, { ...box, ...chosen }, keepsFor(box, held)); // laid out around what she locked
    if (!laid) return;
    let patch;
    if (pressed) {
      const { horizontalPosition, verticalPosition, textWidth, widthScale, layoutV, lineCount, textAlign, heightScale } = laid;
      patch = withLocks({ horizontalPosition, verticalPosition, textWidth, widthScale, layoutV, lineCount, textAlign, heightScale }, box, lk, chosen);
    } else {
      patch = withLocks({ ...laid }, box, held, chosen); // an unlocked font, weight, and blur and glass are drawn here too
      if (!held.color) patch.textColor = randomTextColor(Math.random, await photoTone(toneUrl, box).catch(() => null));
      if (patch.textFont && patch.textFont !== box.textFont && Number.isInteger(raw.slide)) patch.fontSet = true;
    }
    saveNow.current = true;
    setBox(patch);
  });
  // Quote from the T menu (part 73). On the cover: off, it comes back laid out editorially, keeping the cover's font,
  // color, weight and the rest of its look; on, it hides. On a carousel photo: the quote joins that photo as a text box in
  // the cover's look, laid out editorially (a second tap takes it back off).
  const quoteFromMenu = () => attempt(async () => {
    setTMenu(null);
    const c = current;
    if (!c) return;
    const onPhoto = !story && slide > 0 ? activeSlides[slide - 1] : null;
    if (onPhoto) {
      if (onPhoto.mediaType === "video") { say("Text goes on photos. This one is a video."); return; }
      const quote = String(c.quote || "").trim();
      if (!quote) { say("This cover has no quote yet."); return; }
      const was = c.extraTexts || [];
      const mine = was.findIndex((b) => b.slide === onPhoto.at && String(b.quote || "").trim() === quote);
      if (mine >= 0) { await record("Quote off this photo", c.id, { style: { extraTexts: was } }, { style: { extraTexts: was.filter((_, i) => i !== mine) } }); return; }
      if (was.filter((b) => b.slide === onPhoto.at).length >= MAX_BOXES) { say(`A photo holds ${MAX_BOXES} text boxes.`); return; }
      if (onPhoto.textOff) await applyChange(c.id, { slideText: { at: onPhoto.at, on: true } }); // so the quote shows
      const look = withDefaults(effectiveStyle(c));
      const { laid } = await layoutFor(c, onPhoto.at, quote, look);
      const box = { ...pickStyle(c, STYLE_KEYS), quote, slide: onPhoto.at, ...(laid || {}) };
      await record("Quote on this photo", c.id, { style: { extraTexts: was } }, { style: { extraTexts: [...was, box] } });
      say("The quote is on this photo, in the cover's look.");
      return;
    }
    if (story && c.reel?.unlinked) { tapQuote(); return; } // a reel with its own text: its own quote off or on (part 60)
    if (ownQuote(c)) { tapQuote(); return; }
    const look = withDefaults(effectiveStyle(c));
    const { laid } = await layoutFor(c, null, c.quote, look);
    const keys = laid ? Object.keys(laid) : [];
    const before = { showQuote: Boolean(c.showQuote), set: Boolean(c.showQuoteSet) }, after = { showQuote: true, set: true };
    if (laid) { before.style = Object.fromEntries(keys.map((k) => [k, effectiveStyle(c)[k]])); after.style = laid; }
    await record("Quote on", c.id, before, after);
    if (hidden) say("This cover's quote is on. Quotes stay hidden on every cover until you hold the T again.");
  });
  const photoTextFromMenu = () => { setTMenu(null); tapQuote(); };
  const setImageEdit = (patch) => setDraft((d) => ({ ...d, imageEdit: { ...(d.imageEdit || {}), ...patch } }));
  const moveBox = (box, h, v, w = null, s = null) => setDraft((d) => (box === -1 ? { ...d, ...placed({ h, v, w, s }) }
    : { ...d, extraTexts: d.extraTexts.map((b, i) => (i === box ? { ...b, ...placed({ h, v, w, s }) } : b)) }));
  // The text boxes on the photo the editor is on: up to 5 on each photo (1.20.0).
  const boxesHere = (d) => (d?.extraTexts || []).filter((b) => (editSlide === null ? b.slide == null : b.slide === editSlide)).length;
  // A new text box starts in Medium (1.28.0, room #1194 and #1199: Medium 500, the original's default), with the rest of
  // the cover's look. Since part 57 a new box is at its exact size (layoutV 2), at the old default size, with no size limit
  // and 100%. Its font is the photo's (part 82, Arjang Dec 2): on the cover, the cover's; on a carousel photo, the font of
  // that photo's own text when it has one, else the cover's, which it follows (part 72). Her Font lock wins over both.
  // A new box takes the font of the photo she's on (part 82, Arjang Dec 2): the box she's on (on the cover, the quote
  // unless she's on one of its boxes), else the last box on this carousel photo, else the cover's own font. A carousel
  // photo's box draws in the cover's font until she picks one for it. A locked font (the Font lock) wins.
  function makeBox(d, photo, quote = "Your text", from = -1) {
    const main = effectiveStyle(d);
    const boxes = d.extraTexts || [];
    const here = (b) => Boolean(b) && (photo === null ? b.slide == null : b.slide === photo);
    const pick = (from >= 0 && here(boxes[from]) ? boxes[from] : null) || (photo === null ? null : [...boxes].reverse().find(here));
    const own = pick && (photo === null || pick.fontSet) && pick.textFont ? pick : null;
    const font = lookNow.current.textFont || (own ? own.textFont : d.textFont) || "tiktok";
    return { ...pickStyle(d, STYLE_KEYS), textFont: font, ...(own && photo !== null ? { fontSet: true } : {}), fontWeight: lookNow.current.fontWeight || 500, quote,
      verticalPosition: main.verticalPosition > 55 ? 22 : 78, lineCount: 0,
      layoutV: 2, fontSize: STYLE_DEFAULTS.fontSize, opacity: 100, textAlign: "center", horizontalPosition: 50,
      ...(photo === null ? {} : { slide: photo, verticalPosition: 50, horizontalPosition: 50 }) }; // on a carousel photo, its middle
  }
  function newBox() {
    if (!draft || boxesHere(draft) >= MAX_BOXES) return;
    const at = draft.extraTexts.length;
    const box = makeBox(draft, editSlide, "Your text", activeBox);
    setDraft((d) => ({ ...d, extraTexts: [...d.extraTexts, box] }));
    setActiveBox(at);
  }
  function removeBox() {
    const left = draft.extraTexts.filter((_, i) => i !== activeBox);
    setDraft((d) => ({ ...d, extraTexts: d.extraTexts.filter((_, i) => i !== activeBox) }));
    // On a carousel photo the next box there is picked, or none; on the cover, the quote.
    setActiveBox(editSlide === null ? -1 : left.findIndex((b) => b.slide === editSlide));
  }
  const [drawing, setDrawing] = useState(false); // Draw (part 92)
  // Generate and Regenerate (part 93): Higgsfield Soul 2 with her characters, in a thread. { mode, photo } while open.
  const [genView, setGenView] = useState(null);
  const openRegenerate = () => {
    const pe = photoEditor;
    if (!pe || !current) return;
    const url = pe.at === null ? current.imageUrl : (current.slides || [])[pe.at]?.mediaUrl || current.imageUrl;
    setGenView({ mode: "regenerate", photo: { url, display: pe.sourceUrl } });
  };
  const addGenerated = async (runId, picks) => {
    const src = current;
    if (!src) return "The cover moved on.";
    try {
      const r = await post(`/api/items/${src.id}/gen/pick`, { run: runId, picks });
      patchItem(r.item);
      history.current.push({ label: picks.length === 1 ? "Add a new photo" : `Add ${picks.length} new photos`, itemId: src.id,
        before: { slides: r.ats.map((at) => ({ at, state: "removed" })) }, after: { slides: r.ats.map((at) => ({ at, state: "active" })) } });
      bumpHistory();
      followWash(src.id);
      return null;
    } catch (e) { return e.message; }
  };
  // A box to hide part of the cover photo: a mosaic, or a blur (part 91).
  function addMosaic(kind = "mosaic") {
    setImageEdit({ mosaics: [...(draft.imageEdit?.mosaics || []), { x: 35, y: 25, w: 30, h: 30, ...(kind === "blur" ? { kind } : {}) }] });
    say(kind === "blur" ? "Drag the blur over what to hide. Drag its corner to resize it." : "Drag the box over a face. Drag its corner to resize it.");
  }
  // What changed between two states of the draft, as one undoable change: { before, after }, or null.
  function draftChange(base, now) {
    const style = changedFields(effectiveStyle(base), effectiveStyle(now), [...STYLE_KEYS, "extraTexts"]);
    const edit = changedFields({ quote: base.quote || "", note: base.note || "" }, { quote: now.quote || "", note: now.note || "" }, ["quote", "note"]);
    const imageEdit = changedFields({ contrast: base.imageEdit?.contrast || "normal", mosaics: base.imageEdit?.mosaics || [], strokes: base.imageEdit?.strokes || [] },
      { contrast: now.imageEdit?.contrast || "normal", mosaics: now.imageEdit?.mosaics || [], strokes: now.imageEdit?.strokes || [] }, ["contrast", "mosaics", "strokes"]);
    const flip = Boolean(base.showQuote) !== Boolean(now.showQuote);
    const lock = now.status === "queue" ? changedFields(base.lockRaw || {}, now.lockRaw || {}, LOOK_KEYS) : null; // 1.20.0
    if (!style && !edit && !imageEdit && !flip && !lock) return null;
    const before = {}, after = {};
    if (style) { before.style = style.before; after.style = style.after; }
    if (edit) { before.edit = edit.before; after.edit = edit.after; }
    if (imageEdit) { before.imageEdit = imageEdit.before; after.imageEdit = imageEdit.after; }
    if (flip) { before.showQuote = Boolean(base.showQuote); after.showQuote = Boolean(now.showQuote); }
    if (lock) { before.lock = lock.before; after.lock = lock.after; }
    return { before, after, style };
  }
  // Sends what changed since the last save, one save at a time. Each save is one step for Undo, like the original's
  // one command per change. Resolves false if it couldn't save.
  function persistDraft() {
    saveChain.current = saveChain.current.then(async () => {
      const base = draftSaved.current, now = draftNow.current;
      if (!base || !now || base.id !== now.id) return true;
      let ch = draftChange(base, now);
      if (!ch) return true;
      if (draftTarget.current === "reel") ch = { ...ch, before: toReelSide(ch.before), after: toReelSide(ch.after) }; // part 60
      setSaveState("saving");
      try {
        await applyChange(now.id, ch.after);
        history.current.push({ label: "Edit", itemId: now.id, before: ch.before, after: ch.after });
        bumpHistory();
        if (draftSaved.current?.id === now.id) draftSaved.current = JSON.parse(JSON.stringify(now));
        setSaveState("saved");
        if (ch.style?.after.textColor || ch.style?.after.extraTexts) api("/api/palette").then(applyPalette).catch(() => {});
        return true;
      } catch (e) {
        setSaveState("error");
        say(`Couldn't save: ${e.message}`);
        return false;
      }
    });
    return saveChain.current;
  }
  // A font picked in the editor saves at once (1.40.0 part 72, Arjang Nov 29, 3:26 PM item 1); the rest after a pause.
  const saveNow = useRef(false);
  useEffect(() => {
    draftNow.current = draft;
    if (!draft) return undefined;
    const t = setTimeout(persistDraft, saveNow.current ? 0 : 600);
    saveNow.current = false;
    return () => clearTimeout(t);
  }, [draft]); // eslint-disable-line react-hooks/exhaustive-deps
  // Every way out of the editor just closes it: what she changed is saved first. False keeps it open.
  async function finishEdit() {
    if (!(await persistDraft())) return false;
    closeEditor();
    return true;
  }
  // The editor's color page takes a color picked off the photo (part 82): Text, Custom or Background, whichever is shown.
  const editorPick = useRef(null);
  function onPick(hex) {
    setPickMode(false);
    if (!hex) { say("Couldn't read that color. Try another spot."); return; }
    if (editorPick.current) { editorPick.current(hex); return; }
    // A color from the photo is a color like any other: after a 50% preset the text is 100% again (1.20.0).
    setBox(colorPatch(withDefaults(activeBox === -1 ? draft : draft?.extraTexts?.[activeBox] || {}), hex));
  }

  // ---------- Library, info and setup ----------
  async function uploadPhotos(files) {
    const form = new FormData();
    files.forEach((f) => form.append("photos", f));
    await attempt(async () => {
      const r = await api("/api/items/upload", { method: "POST", body: form });
      say(`${r.created.length} photo${r.created.length === 1 ? "" : "s"} added to your queue.`);
      if (list !== "queue") { closeEditor(); setList("queue"); } else await load();
    });
  }
  function openFromLibrary(item) {
    const at = items.findIndex((i) => i.id === item.id);
    if (at >= 0) setIndex(at);
    setView("cover");
  }
  // A cover found by search (1.33.0) opens in its own list: the deck switches lists when it has to, then lands on it.
  const [searchOpen, setSearchOpen] = useState(false);
  const pendingOpen = useRef(null);
  useEffect(() => {
    if (pendingOpen.current == null) return;
    const at = items.findIndex((i) => i.id === pendingOpen.current);
    if (at >= 0) { setIndex(at); pendingOpen.current = null; }
  }, [items]);
  // Drafts (1.40.0 part 69, call 51): a draft opens in its own list, in Post or Reel by its folder.
  const [draftsOpen, setDraftsOpen] = useState(false);
  // Quick Sort (part 79): the fast sorter over the queue's photos. Closing it reloads the list when it decided any.
  const [quickSort, setQuickSort] = useState(false);
  // Quick Sort goes back at once; the queue reloads once its last decisions have landed (part 88), so a photo she trashed
  // or approved on the way out isn't still in the list.
  const closeQuickSort = (changed, settled) => {
    setQuickSort(false);
    if (changed) Promise.resolve(settled).then(() => load({ keep: true })).catch(() => {});
  };
  function openDraft(item, kind) {
    setDraftsOpen(false);
    setStory(kind === "reel");
    openFound(item);
  }
  // The bee's places (part 69, item 15). Chats and Beeline are the other screens; Queue is this one, on the queue.
  function goPlace(id) {
    if (id === "drafts") { setDraftsOpen(true); return; }
    if (id === "chats" || id === "beeline") { onScreen?.(id); return; }
    if (id === "queue") { onScreen?.("covers"); switchList("queue"); setView("cover"); }
  }
  useEffect(() => { onView?.(view); }, [view]); // eslint-disable-line react-hooks/exhaustive-deps
  function openFound(item) {
    setSearchOpen(false);
    if (item.status === list) { openFromLibrary(item); return; }
    pendingOpen.current = item.id;
    switchList(item.status);
    setView("cover");
  }
  function switchList(next) {
    if (next === list) return;
    swipes.current = []; // Rewind brings back swipes from the list she's in; Undo up top still has them
    setEnterFrom(null);
    closeEditor();
    setIndex(0);
    setList(next);
  }
  // Random or recent (1.40.0 part 18, room #1582 and #1583), from the Queue tab. Random makes a new shuffle each time
  // she picks it. The deck starts again from its first cover.
  // Reshuffle (1.40.0 part 47, Arjang #1928): a new random order for the whole deck, from Random or Recent alike.
  const reshuffle = () => changeDeckOrder("random", true);
  async function changeDeckOrder(order, again = false) {
    if (order === deckOrder && !again) return;
    await attempt(async () => {
      await post("/api/settings/deck-order", { order });
      setDeckOrder(order);
      swipes.current = [];
      setIndex(0);
      await load();
      say(order === "random" ? "Shuffled. Your queue is in a new random order." : "Your queue is back in its usual order.");
    });
  }
  async function showLibrary() {
    await attempt(() => flushPending());
    setView("library");
  }
  // ---------- Songs: Symphony's screens (1.12), from a cover's song row or from all covers ----------
  async function showSongs(from) {
    await attempt(() => flushPending());
    setSongsFrom(from);
    setView("songs");
  }
  function closeSongs() {
    setView(songsFrom);
    if (songsFrom === "cover") requestAnimationFrame(() => document.querySelector(".songRow")?.scrollIntoView({ block: "center" }));
  }
  // Use on this cover: the song whole, with its hook clip and hook, as one undoable step like any song change.
  const putSongOnCover = (s) => attempt(async () => {
    if (!current) return;
    setPending(current.id, "song", null);
    await record("Song", current.id, { edit: songOf(current) }, { edit: coverSongEdit(s) });
    closeSongs();
    say(`${s.title} is on this cover. Undo is up top.`);
  });

  useEffect(() => {
    function onKey(e) {
      if (overlayOpen || view !== "cover") return;
      if (e.target.closest?.("input, textarea, select, [contenteditable]")) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") { e.preventDefault(); step(e.shiftKey ? "redo" : "undo"); return; }
      if (e.key === "ArrowRight") { e.preventDefault(); if (e.shiftKey) setSlide((s) => Math.min(activeSlides.length, s + 1)); else goTo(index + 1); }
      if (e.key === "ArrowLeft") { e.preventDefault(); if (e.shiftKey) setSlide((s) => Math.max(0, s - 1)); else goTo(index - 1); }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const counts = status?.counts;
  return (
    <div className={draft ? (composing ? "app editing composing" : "app editing") : "app"}>
      {view === "songs" ? (
        <SongsView forCover={songsFrom === "cover" ? current : null} closeLabel={songsFrom === "cover" ? "Back to the cover" : "Back to all covers"}
          onClose={closeSongs} onUse={putSongOnCover} />
      ) : view === "library" ? (
        <LibraryView list={list} setList={switchList} items={items} counts={counts} pollenOn={Boolean(pollen?.connected)} canClose
          look={look} quoteOverlay={quotesStatus?.quoteOverlay ?? null} quotesUnlocked={Boolean(quotesStatus?.unlocked)}
          onOpen={openFromLibrary} onUpload={uploadPhotos} onClose={() => setView("cover")} onSongs={symphony?.connected ? () => showSongs("library") : null}
          onQuickSort={() => setQuickSort(true)}
          deckOrder={deckOrder} onDeckOrder={changeDeckOrder} onReshuffle={reshuffle}
          folders={status?.folders || []} onNewFolder={() => setFolderEdit({ folder: null })} onEditFolder={(f) => setFolderEdit({ folder: f })}
          onSchedule={(ids, stop) => setSheet({ items: items.filter((i) => ids.includes(i.id)), stop })} loadError={loadErrorBar} listFailed={Boolean(loadError?.items)} />
      ) : (
        <>
        <main className="review" inert={zoom || remixOpen || addMenu || queuePick || theater || postSheet || reelPick || reorder || photoEditor || replacePick || regenPick || washAsk ? true : undefined}>
          <CoverHeader list={list} count={counts?.[list] ?? items.length} position={index + 1} total={items.length}
            canUndo={history.current.canUndo()} canRedo={history.current.canRedo()} locked={Boolean(draft)} away={playerUp || Boolean(composing)}
            onBack={showLibrary} onInfo={openInfo} onSearch={() => setSearchOpen(true)} onUndo={() => step("undo")} onRedo={() => step("redo")} onNav={goPlace} />
          {!current ? (
            loadError?.items ? (
            <div className="emptyCover">{loadErrorBar}</div>
            ) : (
            <div className="emptyCover">
              <p className="emptyTitle">{list === "queue" ? "Your queue is clear." : list === "approved" ? "No approved covers yet." : list === "cover" ? "Nothing in Cover yet." : "Nothing passed yet."}</p>
              <p className="hint">Add photos, or ask your Muse to bring in your Drive photos. No connectors needed.</p>
              {list === "queue" && passedCount > 0 && ( /* 1.40.0: with the queue clear, Rewind is still one tap away */
                <button type="button" className="secondaryBtn" onClick={rewind}><Icon name="undo" size={20} /> Bring back the last cover you rejected</button>
              )}
              <label className="primaryBtn asLabel">
                <Icon name="photoAdd" size={20} /> Add photos
                <input type="file" accept="image/*" multiple hidden onChange={(e) => { const files = [...e.target.files]; e.target.value = ""; if (files.length) uploadPhotos(files); }} />
              </label>
              <button type="button" className="secondaryBtn" onClick={() => setView("library")}>See all covers</button>
            </div>
            )
          ) : (
            <>
              {loadErrorBar}
              {/* While the editor sheet is open, the review screen stays behind it, seen but not reachable. */}
              <div className="behind" inert={draft ? true : undefined}>
                <SongRow item={current} onShuffle={() => regenerate("song")} onSetSong={setSong} onDraft={(v) => setPending(current.id, "song", v)}
                  onSongs={symphony?.connected ? () => showSongs("cover") : null} onPlayer={setPlayerUp} onWashed={patchItem} />
              </div>
              <CoverStage item={shown} quoteOn={quoteOn} slides={activeSlides} slide={slide} setSlide={setSlide} story={story && (!draft || draftTarget.current === "reel")}
                reelSafe={story && reelSafe.on ? reelSafe.opacity : null}
                editing={Boolean(draft)} editSlide={editSlide} activeBox={activeBox} onStartEdit={(box, at) => startEdit(box, at)} onSelectBox={setActiveBox} onMoveBox={moveBox}
                pickMode={pickMode} onPick={onPick} onMosaicsChange={(mosaics) => setImageEdit({ mosaics })} onDrawn={setDrawnId}
                onZoom={setZoom} zoomRef={zoomRef} onTapOff={() => sheetDismiss.current?.()} free={free} onFree={freeBox} onMoveText={moveText} onDropText={dropText}
                under={under} underQuoteOn={underQuoteOn} swipe={swipe} swipeRef={stageApi}
                onRecropMove={recropMove} onRecrop={recropDone} onBarSwap={swapBars} onSwipeDown={swipeDownRandomize} maxH={composing ? null : fitH}
                keepFocus={Boolean(composing)} />
              <div className="behind" inert={draft ? true : undefined}>
                <SwipeRow item={current} intent={intent} busy={busy || !coverReady}
                  onNope={() => flyCard(-1)} onLike={() => flyCard(1)} onSkip={null} onTrash={list === "queue" ? trashHere : null} nopeSkips={list === "queue"}
                  trashLabel={!story && activeSlides.length ? (slide > 0 ? "Trash this photo" : "Trash the cover photo: the next photo becomes the cover")
                    : "Trash: send this cover to the rejected pile"}
                  slide={slide} total={activeSlides.length + 1} onAddSlide={() => setAddMenu(true)}
                  canPrevPost={index > 0} canNextPost={index < items.length - 1} onPrevPost={() => goTo(index - 1)} onNextPost={() => goTo(index + 1)}
                  onRemoveSlide={() => (slide > 0 ? removeSlide() : setCoverMinus(true))} removeLabel={slide > 0 ? "Remove this photo" : "Remove or reorder the cover"}
                  onRandomize={randomize} randomizeRef={randomizeBtn} locks={locks} onLock={setLock} glowing={Boolean(current.regen && current.regen.status !== "failed")} />
                <ActionRow item={current} busy={busy || !coverReady} onRemix={() => setRemixOpen(true)} onDownload={activeSlides.length ? openDlMenu : download}
                  onDownloadAll={activeSlides.length ? downloadAll : null}
                  quote={{ on: tOn, locked: !quotesStatus?.unlocked, onTap: openTMenu, onHold: holdQuotes, menuOpen: Boolean(tMenu) }}
                  onComment={() => { noteRef.current?.focus(); noteRef.current?.scrollIntoView({ block: "center", behavior: "smooth" }); }} onEdit={() => startEdit(-1)}
                  onZoom={zoomable ? () => zoomRef.current?.() : null} onPhotoEdit={openPhotoEditor} />
                {remixing.length > 0 && (
                  <p className="remixMarker" role="status"><span className="loadingDot" aria-hidden="true" />
                    {remixing.length === 1 ? "Your remix is on its way. It comes next." : `${remixing.length} remixes are on their way. They come next.`}</p>
                )}
                {current.lastRemix?.status === "failed" && <p className="problem remixNote">This cover's last remix didn't land. {current.lastRemix.error}</p>}
                {story && <StoryControls item={current} onPan={pan} onPanDone={panDone} safe={reelSafe} onSafe={setReelSafe} />}
                <RegenBeacon regen={current.regen} onOpen={() => setRegenPick(true)} onClear={clearRegen} />
                {/* Below the fold (part 68, Arjang Nov 29, 12:38 PM second list items 1, 2): Schedule Post or Schedule Reel, the
                    Post | Reel switch under it, then the caption on one line. */}
                <SchedulePostButton item={current} onOpen={openPostSheet} reel={story} />
                <ModeSwitch story={story} setStory={setStory} onDrafts={() => setDraftsOpen(true)} />
                <CaptionRow item={current} ctas={ctas} onCta={setCta} onCtaLine={setCtaLine} onSave={saveCaption} onRedo={() => regenerate("caption")} onDraft={(v) => setPending(current.id, "caption", v)} />
                <NoteComposer item={current} onPost={postNote} onDraft={(v) => setPending(current.id, "note", v)} inputRef={noteRef} />
                {/* Rate Quality first, then the Compose check, folded (1.40.0 part 59, Arjang Nov 29 item 24). */}
                <RateQuality item={current} onRate={rate} onSwap={swapPhoto} onRestore={restorePhoto} searchPhotos={searchPhotos} />
                <ComposeCheck item={current} lines={linesFor(current)} onRecheck={recheck} busy={busy} />
              </div>
              {draft && !composing && (
                <EditorSheet onDismiss={finishEdit} status={saveState} dismissRef={sheetDismiss}
                  history={{ canUndo: history.current.canUndo(), canRedo: history.current.canRedo(), onUndo: () => step("undo"), onRedo: () => step("redo") }}>
                  <CoverEditor draft={draft} activeBox={activeBox} setActiveBox={setActiveBox} setBox={setBox} setItem={setDraftItem} setImageEdit={setImageEdit}
                    palette={palette.palette} brandColors={palette.brandColors} locked={draft.status === "queue"} fonts={palette.fonts} customColors={palette.customColors} quotesUnlocked={Boolean(quotesStatus?.unlocked)}
                    pickMode={pickMode} setPickMode={setPickMode} onRemoveBox={removeBox} photo={editSlide}
                    onNewBox={newBox} onAddMosaic={addMosaic} onDraw={() => setDrawing(true)} canAddBox={boxesHere(draft) < MAX_BOXES}
                    savedColors={palette.savedColors} onSaveColor={saveColor} onRemoveSavedColor={removeSavedColor}
                    onBarColor={pickBarColor} onSlideBar={pickSlideBar} onSlideFit={pickSlideFit} onRandomize={randomizeDraft}
                    onSaveNow={() => { saveNow.current = true; }} randomLocks={locks} onLock={setLock}
                    sticky={sticky} onSticky={setSticky} pickRef={editorPick} />
                </EditorSheet>
              )}
            </>
          )}
          <BrandFoot />
        </main>
        {photoEditor && (
          <PhotoEditor key={`${photoEditor.itemId}-${photoEditor.at}`} sourceUrl={photoEditor.sourceUrl} initial={photoEditor.initial} label={photoEditor.label}
            onCancel={closePhotoEditor} onSave={savePhotoEdit} onMedia={photoMedia} onRegen={startRegen} onRegenOpen={openRegenerate} onCollage={collagePhoto} onConnectHiggsfield={connectHiggsfield}
            regen={regenInfo && { ...regenInfo, running: current?.regen?.status === "running", prompt: current?.regen?.ask || current?.description || "" }}
            carousel={{ count: activeSlides.length, isCover: photoEditor.at === null,
              canRemove: photoEditor.at !== null || (activeSlides.length > 0 && activeSlides[0].mediaType !== "video"),
              removeNote: activeSlides.length ? "The next photo is a video, and a video can't be the cover. Reorder first." : "A cover needs its photo. Use Replace instead." }} />
        )}
        {genView && current && (
          <GenerateView key={genView.mode} mode={genView.mode} cover={current} photo={genView.photo || null} room={CAROUSEL_MAX - 1 - activeSlides.length}
            onAdd={addGenerated} onClose={() => setGenView(null)} say={say} />
        )}
        {collagePick && current && (
          <QueuePicker currentId={current.id} room={1} collage onAdd={pickCollage} onClose={closeCollagePick} />
        )}
        {regenPick && current?.regen?.status === "ready" && (
          <RegenPicker regen={current.regen} room={CAROUSEL_MAX - 1 - activeSlides.length} onAdd={pickRegen} onClose={() => setRegenPick(false)} />
        )}
        {washAsk && (
          <WashAsk waiting={washAsk.waiting} onWait={waitWash} onAnyway={() => { const f = washAsk.fn; setWashAsk(null); f(); }} onClose={() => setWashAsk(null)} />
        )}
        {replacePick && current && (
          <QueuePicker currentId={current.id} room={1} replace onAdd={replaceFromQueue} onClose={() => setReplacePick(null)} />
        )}
        {zoom && current && (
          <ZoomView item={shown} quoteOn={quoteOn} slideUrl={zoom.slideUrl} slideAt={zoom.slideAt ?? null} source={zoom.source} free={free}
            onDownloadPhoto={() => downloadPhoto(zoom)}
            onClose={() => { setZoom(null); requestAnimationFrame(() => document.querySelector(".zoomBtn")?.focus({ preventScroll: true })); }} />
        )}
        </>
      )}

      {searchOpen && <SearchSheet onPick={openFound} onClose={() => setSearchOpen(false)} />}
      {/* The T menu and the composer (part 73). The text field is always here, out of sight, so a tap on New Text Box can
          bring the keyboard up in the same tap; while she composes, what she types shows on the photo. */}
      {tMenu && current && (
        <TMenu anchor={tMenu} onPhoto={!story && slide > 0} quoteOn={quoteOn}
          photoQuote={!story && slide > 0 && Boolean(String(current.quote || "").trim()) && (current.extraTexts || []).some((b) => b.slide === activeSlides[slide - 1]?.at && String(b.quote || "").trim() === String(current.quote || "").trim())}
          photoText={!story && slide > 0 && (current.extraTexts || []).some((b) => b.slide === activeSlides[slide - 1]?.at && String(b.quote || "").trim())
            ? !activeSlides[slide - 1]?.textOff : null}
          onNewBox={openComposer} onQuote={quoteFromMenu} onPhotoText={photoTextFromMenu} onClose={() => setTMenu(null)} />
      )}
      <textarea ref={composeInput} className="composeInput" value={composeText} rows={1} enterKeyHint="done" autoComplete="off" autoCorrect="on"
        aria-label="Text on the photo" aria-hidden={composing ? undefined : "true"} tabIndex={composing ? 0 : -1}
        onChange={(e) => composeType(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); finishComposer(); } else if (e.key === "Escape") finishComposer(); }}
        onBlur={() => setTimeout(() => { if (composingRef.current && document.activeElement !== composeInput.current) finishComposer(); }, 180)} />
      {composing && draft && (() => {
        const raw = activeBox === -1 ? draft : (draft.extraTexts || [])[activeBox] || {};
        const font = slideFont(draft, raw);
        const box = { ...withDefaults(raw), ...(font ? { textFont: font } : {}) };
        const own = new Set((palette.brandColors || []).map((c) => c.hex.toUpperCase()));
        const colors = [...(palette.brandColors || []), ...(palette.palette || []).filter((c) => !own.has(c.hex.toUpperCase()))];
        return <ComposeBar box={box} fonts={palette.fonts || []} colors={colors} lift={kbLift} modes={composeModes}
          onMode={composeMode} onChange={composeChange} onRandomize={composeRandomize} held={lockSaved} onLock={composeLock}
          onKeep={() => { if (document.activeElement !== composeInput.current) composeInput.current?.focus({ preventScroll: true }); }} />;
      })()}
      {draftsOpen && <DraftsSheet onOpen={openDraft} onClose={() => setDraftsOpen(false)} />}
      {quickSort && <QuickSort onClose={closeQuickSort} />}
      {infoOpen && (
        <InfoSheet status={status} pollen={pollen} quotesStatus={quotesStatus} quizQuotes={quizQuotes} list={list} currentId={current?.id}
          onClose={() => setInfoOpen(false)} onUpload={uploadPhotos}
          onSortDump={() => attempt(async () => { const r = await post("/api/dump/sort"); say(r.message); await load(); })}
          onConsent={() => attempt(async () => {
            const handle = window.prompt("Your Instagram handle, with the @");
            if (!handle) return;
            await post("/api/connectors/instagram/consent", { captionConsent: true, handle });
            await load();
          })}
          onConnectPollen={async (code) => { await post("/api/connectors/pollen", { code }); await load(); }}
          regen={regenInfo} onConnectHiggsfield={connectHiggsfield} onDisconnectHiggsfield={disconnectHiggsfield}
          onHiggsfield={() => api("/api/regen/status").then(setRegenInfo).catch(() => {})}
          onQuizDecide={(text, keep) => attempt(async () => { await post("/api/quiz/decide", { text, keep }); await load(); })}
          onConnectQuotes={(raw) => attempt(async () => {
            const quotes = raw.split("\n").map((s) => s.trim()).filter(Boolean);
            if (quotes.length) { await post("/api/quotes/connect", { quotes }); await load(); say("Your quotes are connected."); }
          })}
          onGrievance={(text, context) => post("/api/grievances", { text, context })} />
      )}

      {sheet && (
        <ScheduleSheet items={sheet.items} ctas={ctas} quotesUnlocked={Boolean(quotesStatus?.unlocked)} quoteOverlay={quotesStatus?.quoteOverlay ?? null} api={api} post={post}
          onClose={() => { setSheet(null); load().catch(() => {}); }}
          onDone={() => { sheet.stop(); setSheet(null); load().catch(() => {}); }} />
      )}

      {postSheet && view === "cover" && (
        <SchedulePostSheet cover={postSheet} api={api} post={post}
          onConnect={async (code) => { await post("/api/connectors/pollen", { code }); await load(); }}
          onClose={closePostSheet} onDone={closePostSheet} />
      )}

      {addMenu && current && view === "cover" && (
        <AddSlideMenu room={CAROUSEL_MAX - 1 - activeSlides.length} onFile={addSlide} onClose={closeAddMenu} onGenerate={generateSlides}
          onMake={() => { setAddMenu(false); setGenView({ mode: "generate" }); }}
          onQueue={() => { setAddMenu(false); setQueuePick(true); }} onShuffle={() => { setAddMenu(false); setTheater(true); }} onUploadOwn={uploadOwn}
          onNewReel={() => { setAddMenu(false); setReelPick(story ? "new" : true); }} newReelHere={story} onSolid={addSolidSlide}
          colors={[...palette.brandColors, ...palette.palette.filter((c) => !palette.brandColors.some((b) => b.hex.toUpperCase() === c.hex.toUpperCase()))]} />
      )}
      {queuePick && current && view === "cover" && (
        <QueuePicker currentId={current.id} room={CAROUSEL_MAX - 1 - activeSlides.length} onAdd={addFromQueue} onClose={closeQueuePick}
          queueNow={list === "queue" ? items : null} />
      )}
      {folderEdit && (
        <FolderSheet folder={folderEdit.folder} onClose={() => setFolderEdit(null)}
          onSaved={async (f) => { setFolderEdit(null); if (list !== `folder:${f.id}`) switchList(`folder:${f.id}`); else await load(); say(`${f.name} holds ${f.count} ${f.count === 1 ? "cover" : "covers"}.`); }}
          onRemoved={async (f) => { setFolderEdit(null); if (list === `folder:${f.id}`) switchList("queue"); else await load(); say(`${f.name} is removed. Its covers stay where they were.`); }} />
      )}
      {reelPick && current && view === "cover" && (
        reelPick === "new" ? (
          <QueuePicker currentId={null} room={CAROUSEL_MAX} onAdd={makeNewReel} onClose={() => { setReelPick(false); backToPlus(); }}
            queueNow={list === "queue" ? items : null} reel={{ cover: current, onMatch: matchFor, onFile: makeNewReelFile, fresh: true }} />
        ) : (
          <QueuePicker currentId={current.id} room={CAROUSEL_MAX - 1 - activeSlides.length} onAdd={addReelPhotos} onClose={() => { setReelPick(false); backToPlus(); }}
            queueNow={list === "queue" ? items : null} reel={{ cover: current, onMatch: matchFor, onFile: addReelFile }} />
        )
      )}
      {theater && current && view === "cover" && (
        <ShuffleTheater cover={current} room={CAROUSEL_MAX - 1 - activeSlides.length} onAdd={addFromQueue} onClose={closeTheater}
          queueNow={list === "queue" ? items : null}
          skipIds={activeSlides.map((s) => s.fromItemId).filter((v) => v != null)} />
      )}

      {coverMinus && current && view === "cover" && activeSlides.length > 0 && (
        <CoverMinusMenu nextIsVideo={activeSlides[0]?.mediaType === "video"} onRemove={removeCover}
          onReorder={() => { setCoverMinus(false); setReorder(true); }} onClose={() => setCoverMinus(false)} />
      )}
      {reorder && current && view === "cover" && activeSlides.length > 0 && (
        <ReorderTheater entries={reorderEntries()} startAt={slide} onDone={saveOrder} onClose={() => setReorder(false)} />
      )}

      {/* Draw (part 92): she paints a mosaic or a blur onto the cover photo. Done keeps the strokes as one step for Undo. */}
      {drawing && draft && view === "cover" && (
        <DrawView item={draft} onClose={() => setDrawing(false)}
          onDone={(strokes) => { setImageEdit({ strokes }); setDrawing(false); say(strokes.length ? "Painted. Undo takes it back." : "No strokes on this photo now."); }} />
      )}
      {remixOpen && current && view === "cover" && (
        <RemixSheet quotesLocked={!quotesStatus?.unlocked} onSubmit={submitRemix} onClose={closeRemix}
          onReplacePhoto={replacePhoto} slideNumber={slide > 0 && activeSlides[slide - 1] ? slide + 1 : null} />
      )}

      {findingQuote && <div className="workingNote" role="status" aria-live="polite"><span className="spinDot" aria-hidden="true" />Finding a quote for your photo. This can take a moment.</div>}
      {dlMenu && current && view === "cover" && (
        <DownloadMenu slideLabel={slide > 0 ? `Slide ${slide + 1}` : "The cover"} count={activeSlides.length + 1} allReady={allReady}
          onThis={() => { setDlMenu(false); download(); }} onAll={() => { setDlMenu(false); downloadAll(); }} onClose={() => setDlMenu(false)} />
      )}
      {savedNote && (
        <div className="savedNote" role="status">
          <span>{savedNote.text}</span>
          <a className="savedOpen" href="photos-redirect://" onClick={() => setSavedNote(null)}>Open Photos</a>
        </div>
      )}
      {toast && <div className="toast" role="status" aria-live="polite">{toast.text}</div>}
    </div>
  );
}
