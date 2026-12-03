import { useEffect, useRef, useState } from "react";
import { api, post } from "./api.js";
import Icon from "./icons.jsx";
import { displayTitle } from "./reviewMath.js";

// A carousel holds this many photos, its cover included (1.37.0, Arjang Nov 26). The server holds the same line.
export const CAROUSEL_MAX = 20; // 1.40.0 part 66 (Arjang Nov 29, 12:38 PM item 12): was 10
const PEEK_MS = 350; // a press this long shows the photo whole; a shorter one is a tap

// The carousel's + (1.37.0, Arjang Nov 26; its Carousel options since 1.40.0 part 19, room #1582): Generate, Pick, Add and
// Pick from shuffle. Generate takes as many photos as she sets, the ones that best match the text on the cover. Pick is
// Choose From Queue. Add is her phone's own picker (Photo Library, Take Photo or Video, Choose File, and Google Drive under
// Browse when its app is on the phone). Pick from shuffle swipes through the queue one photo at a time.
// Part 93 (Arjang Dec 2, 2:44 PM): Generate, on top, makes new photos of her with Higgsfield (onMake); the old Generate,
// which picks from her own photos by the cover's words, is Pick for me.
export function AddSlideMenu({ room, onGenerate, onMake = null, onQueue, onFile, onShuffle, onUploadOwn, onNewReel, newReelHere = false, onSolid = null, colors = [], onClose }) {
  const fileRef = useRef(null);
  const ownRef = useRef(null);
  const [wantQuote, setWantQuote] = useState(true);
  const first = useRef(null);
  const full = room <= 0;
  const [count, setCount] = useState(Math.max(1, Math.min(3, room)));
  const [generating, setGenerating] = useState(false);
  const [note, setNote] = useState("");
  const [reading, setReading] = useState(null); // { done, total } while Pick for me reads the photos' shapes (part 95)
  const [solidOpen, setSolidOpen] = useState(false);
  useEffect(() => { first.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape" && !generating) { e.preventDefault(); onClose(); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, generating]);
  const generate = async () => {
    if (full || generating) return;
    setGenerating(true);
    setNote("");
    const why = await onGenerate(count, setReading);
    if (why) { setReading(null); setNote(why); setGenerating(false); }
  };
  return (
    <div className="sheetBackdrop" onClick={(e) => { if (e.target === e.currentTarget && !generating) onClose(); }}>
      <div className="sheet addSlideSheet" role="dialog" aria-modal="true" aria-labelledby="addSlideTitle" aria-describedby="addSlideHint">
        <div className="sheetHead">
          <h2 id="addSlideTitle">Carousel</h2>
          <button type="button" className="iconBtn" onClick={onClose} disabled={generating} aria-label="Close"><Icon name="close" /></button>
        </div>
        <p className="hint" id="addSlideHint">
          {full ? `It has ${CAROUSEL_MAX} photos, the most a carousel holds. Remove one to add another.`
            : `${CAROUSEL_MAX - room} of ${CAROUSEL_MAX} photos. Room for ${room} more.`}
        </p>
        {onMake && (
          <button ref={first} type="button" className="addSlideOption makeNew" disabled={full || generating} onClick={onMake}>
            <Icon name="sparkle" size={22} /> Generate
            <span className="optionHint">New photos of her with Higgsfield</span>
          </button>
        )}
        <div className="addSlideOption generateRow">
          <button ref={onMake ? null : first} type="button" className="generateGo" disabled={full || generating} onClick={generate}>
            <Icon name="dice" size={22} /> {generating ? "Picking" : "Pick for me"}
          </button>
          <div className="countStep" role="group" aria-label="How many photos">
            <button type="button" className="countBtn" aria-label="One fewer" disabled={full || generating || count <= 1} onClick={() => setCount((n) => n - 1)}><Icon name="minus" size={18} /></button>
            <span aria-live="polite">{full ? 0 : count}</span>
            <button type="button" className="countBtn" aria-label="One more" disabled={full || generating || count >= room} onClick={() => setCount((n) => n + 1)}><Icon name="plus" size={18} /></button>
          </div>
        </div>
        {reading && <p className="hint addSlideNote" role="status">Reading your photos' shapes, {reading.done} of {reading.total}.</p>}
        {note && <p className="problem addSlideNote" role="alert">{note}</p>}
        <button type="button" className="addSlideOption" disabled={full || generating} onClick={onQueue}>
          <Icon name="grid" size={22} /> Pick
        </button>
        <button type="button" className="addSlideOption" disabled={full || generating} onClick={() => fileRef.current?.click()}>
          <Icon name="photoAdd" size={22} /> Add
          <span className="optionHint">Photos, camera, files or Drive</span>
        </button>
        <button type="button" className="addSlideOption" disabled={full || generating} onClick={onShuffle}>
          <Icon name="swipe" size={22} /> Swipe to pick
        </button>
        {/* A solid color slide (1.40.0 part 59, Arjang Nov 29 item 33): her palette, one tap adds a slide in that color, at the
            carousel's frame. */}
        {onSolid && (
          <>
            <button type="button" className="addSlideOption" disabled={full || generating} aria-expanded={solidOpen} onClick={() => setSolidOpen((v) => !v)}>
              <span className="solidDot" aria-hidden="true" /> Solid color
              <span className="optionHint">A slide in one color</span>
            </button>
            {solidOpen && !full && (
              <div className="swatches solidPick" role="group" aria-label="Solid color slide">
                {colors.map((c) => (
                  <button type="button" key={c.hex} className="swatch" style={{ background: c.hex }} aria-label={`${c.name} slide`}
                    onClick={() => { onClose(); onSolid(c.hex); }} />
                ))}
              </div>
            )}
          </>
        )}
        {onNewReel && (
          <button type="button" className="addSlideOption" disabled={(full && !newReelHere) || generating} onClick={onNewReel}>
            <Icon name="play" size={22} /> New Reel
            <span className="optionHint">{newReelHere ? "A new reel. The first photo you pick is its cover" : "Photos for the reel, no bars"}</span>
          </button>
        )}
        <input ref={fileRef} type="file" accept="image/*,video/*" hidden
          onChange={(e) => { const f = e.target.files[0]; e.target.value = ""; if (f) { onClose(); onFile(f); } }} />
        {/* Upload your own (1.40.0 part 20, Arjang #1596): her photo becomes this cover's photo, with Get quote on by default. */}
        {onUploadOwn && (
          <>
            <hr className="addSlideRule" />
            <div className="addSlideOption ownRow">
              {/* Part 66 (Arjang Nov 29, 12:38 PM item 11): a real button, filled, with Get quote kept where it was. */}
              <button type="button" className="ownGo" disabled={generating} onClick={() => ownRef.current?.click()}>
                <Icon name="photo" size={22} /> Upload your own
              </button>
              <button type="button" role="switch" aria-checked={wantQuote} className="callSwitch quoteSwitch" disabled={generating}
                onClick={() => setWantQuote((v) => !v)}>
                <span className="track" aria-hidden="true"><span className="knob" /></span>
                <span className="callLabel">Get quote</span>
              </button>
            </div>
            <p className="hint addSlideFoot">Your photo replaces this cover's photo. With Get quote on, a quote from your list goes on it.</p>
            <input ref={ownRef} type="file" accept="image/*" hidden
              onChange={(e) => { const f = e.target.files[0]; e.target.value = ""; if (f) onUploadOwn(f, wantQuote); }} />
          </>
        )}
      </div>
    </div>
  );
}

// Choose From Queue (1.37.0, Arjang Nov 26). The queue's grid, the queue and approved, every photo, scrolling. It works
// differently from the queue: a tap picks a photo, with a thin white border, and a second tap lets it go. Holding a
// photo shows it whole until she lets go, and never picks it. She can pick as many as the carousel has room for, and
// they join in the order she tapped them. onAdd answers why they didn't join, or nothing once they did.
// New Reel (1.40.0 part 44, Arjang #1846 and #1860) is this picker in reel mode (reel = { cover, onMatch, onFile }): one
// Library list, its shapes set to the cover's own at first, with Search (words in a photo's title, description and quote),
// Shuffle (a truly random order, again on every tap) and Match (best fit to the cover's text first). Camera roll adds from
// the phone; uBee videos waits for the Drive folders. What she adds opens in Story view, the reel editor, with no bars.
// replace (1.40.0 part 62's Photos tool, part 63): one photo, to go in place of the photo she's on.
// collage (part 65): one photo to lay over hers in the photo editor, shown above the editor.
// Part 89 (Arjang Dec 2, 1:44 PM): Pick and New Reel start with only the cover's shape picked, every time they open, and
// she can add others. queueNow is the queue the app already has, so the sheet opens on it at once.
export default function QueuePicker({ currentId, room, onAdd, onClose, queueNow = null, reel = null, replace = false, collage = false }) {
  const single = replace || collage;
  const [lists, setLists] = useState(null);
  const [failed, setFailed] = useState(null);
  const [picked, setPicked] = useState([]);
  const [peek, setPeek] = useState(null);
  const [note, setNote] = useState("");
  const [adding, setAdding] = useState(false);
  const press = useRef(null);
  const timer = useRef(null);
  const closeRef = useRef(null);
  const busy = useRef(false);
  busy.current = adding;

  useEffect(() => {
    let alive = true;
    const keep = (list) => (list || []).filter((it) => it.id !== currentId && it.imageUrl);
    const queue = queueNow ? Promise.resolve({ items: queueNow }) : listOf("queue");
    Promise.all([queue, listOf("approved")])
      .then(([q, a]) => { if (alive) setLists({ queue: keep(q?.items), approved: keep(a?.items) }); })
      .catch((e) => { if (alive) setFailed(e.message || "The covers didn't load."); });
    return () => { alive = false; };
  }, [currentId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { closeRef.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape" && !busy.current) { e.preventDefault(); onClose(); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const full = picked.length >= room;
  const toggle = (id) => {
    if (picked.includes(id)) { setPicked(picked.filter((x) => x !== id)); setNote(""); return; }
    if (single) { setPicked([id]); setNote(""); return; } // one photo: a new pick takes the old one's place
    if (full) { setNote(`A carousel holds ${CAROUSEL_MAX} photos. This one has room for ${room} more.`); return; }
    setPicked([...picked, id]);
    setNote("");
  };
  // A hold shows the photo whole. The press keeps its finger (pointer capture), so letting go anywhere ends it.
  const down = (e, item) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    press.current = { id: item.id, x: e.clientX, y: e.clientY, peeked: false };
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const p = press.current;
      if (!p || p.id !== item.id) return;
      p.peeked = true;
      setPeek(item);
      navigator.vibrate?.(8);
    }, PEEK_MS);
  };
  const move = (e) => {
    const p = press.current;
    if (p && !p.peeked && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 10) { clearTimeout(timer.current); press.current = null; }
  };
  const up = () => {
    clearTimeout(timer.current);
    const p = press.current;
    if (!p?.peeked) return;
    setPeek(null);
    setTimeout(() => { if (press.current === p) press.current = null; }, 400); // the click after a hold is ignored
  };
  const cancel = () => { clearTimeout(timer.current); press.current = null; setPeek(null); };
  const click = (item) => {
    const p = press.current;
    press.current = null;
    if (p?.peeked) return;
    toggle(item.id);
  };
  const add = async () => {
    if (!picked.length || adding) return;
    setAdding(true);
    const why = await onAdd(picked);
    if (why) { setNote(why); setAdding(false); }
  };

  const grid = (items) => (
    <div className={full ? "approvedGrid qpGrid full" : "approvedGrid qpGrid"}>
      {items.map((it) => {
        const at = picked.indexOf(it.id);
        return (
          <button type="button" key={it.id} className="tile qpTile" aria-pressed={at >= 0}
            aria-label={`${displayTitle(it.title)}${at >= 0 ? `, picked, photo ${at + 1} of ${picked.length}` : ""}`}
            onPointerDown={(e) => down(e, it)} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel}
            onContextMenu={(e) => e.preventDefault()} onClick={() => click(it)}>
            <img src={it.imageUrl} alt="" loading="lazy" decoding="async" draggable={false} />
          </button>
        );
      })}
    </div>
  );
  const all = lists ? [...lists.queue, ...lists.approved] : [];
  // Pick and New Reel filter by shape, starting at the cover's own once it's known (part 89); Replace and Collage don't.
  const coverId = reel ? reel.cover.id : single ? null : currentId;
  const { aspects, loading: reading, failed: unread } = useAspects(lists ? all : [], coverId != null ? [coverId] : []);
  const [chosen, setChosen] = useState(null);
  const coverShape = coverId != null ? aspects[coverId] : null;
  useEffect(() => {
    if (coverId == null || chosen !== null) return;
    if (coverShape !== undefined) setChosen(coverShape ? [coverShape] : []);
    else if (unread) setChosen([]);
  }, [coverShape, unread]); // eslint-disable-line react-hooks/exhaustive-deps
  const shapes = chosen || [];
  const onShapes = coverId != null ? setChosen : null;
  const deciding = coverId != null && chosen === null; // the cover's shape isn't known yet, so nothing shows
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState(null); // { kind: "shuffle" | "match", ids, scores? }
  const [matching, setMatching] = useState(false);
  const fileRef = useRef(null);
  const reshuffle = () => {
    const ids = all.map((it) => it.id);
    const r = new Uint32Array(ids.length);
    crypto.getRandomValues(r);
    for (let i = ids.length - 1; i > 0; i--) { const j = r[i] % (i + 1); [ids[i], ids[j]] = [ids[j], ids[i]]; }
    setOrder({ kind: "shuffle", ids });
    setNote("Shuffled. Tap Shuffle again for another order.");
  };
  const match = async () => {
    if (matching) return;
    setMatching(true);
    try {
      const ranked = await reel.onMatch(all.map((it) => it.id));
      const hits = ranked.filter((r) => r.score > 0).length;
      setOrder({ kind: "match", ids: ranked.map((r) => r.id) });
      setNote(hits ? `${hits} ${hits === 1 ? "photo shares" : "photos share"} words with this cover. They're first.` : "None share a word with this cover's text yet.");
    } catch (e) { setNote(e.message); } finally { setMatching(false); }
  };
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = (it) => !words.length || words.every((w) => [it.title, it.description, it.quote].join(" ").toLowerCase().includes(w));
  const ordered = (items) => {
    if (!order) return items;
    const at = new Map(order.ids.map((id, i) => [id, i]));
    return [...items].sort((a, b) => (at.get(a.id) ?? 1e9) - (at.get(b.id) ?? 1e9));
  };
  const sections = !lists ? [] : reel
    ? [["library", "Library", ordered(byShape(all, aspects, shapes).filter(found))]]
    : [["queue", "Queue", byShape(lists.queue, aspects, shapes)], ["approved", "Approved", byShape(lists.approved, aspects, shapes)]];
  return (
    <div className={collage ? "sheetBackdrop above" : "sheetBackdrop"} onClick={(e) => { if (e.target === e.currentTarget && !adding) onClose(); }}>
      <div className="sheet qpSheet" role="dialog" aria-modal="true" aria-labelledby="pickTitle" aria-describedby="qpHint">
        <div className="qpHead">
          <h2 id="pickTitle">{reel ? "New Reel" : replace ? "Replace With" : collage ? "Add to Collage" : "Choose From Queue"}</h2>
          <button ref={closeRef} type="button" className="iconBtn" onClick={onClose} disabled={adding} aria-label="Close"><Icon name="close" /></button>
        </div>
        <p className="hint qpHint" id="qpHint">{reel
          ? (reel.fresh ? "Tap photos for a new reel, in the order you want them. The first one is its cover." : "Tap photos for the reel, in the order you want them. Each fills the reel's 9:16 frame, with no bars.")
          : replace ? "Tap the photo to put in this one's place. Hold one to see it whole. The text stays, and the old photo goes back to your queue."
            : collage ? "Tap a photo to lay it over yours. Hold one to see it whole."
            : "Tap a photo to pick it, and tap again to let it go. Hold one to see it whole. They join in the order you tap them."}</p>
        {reel && (
          <>
            <div className="reelSources" role="group" aria-label="Where the photos come from">
              <button type="button" className="reelSrc on" aria-pressed="true">uBee photos</button>
              <button type="button" className="reelSrc" onClick={() => fileRef.current?.click()} disabled={adding}>Camera roll</button>
              <button type="button" className="reelSrc" disabled title="The uBee video library fills from Google Drive folders, which aren't set up yet.">uBee videos</button>
              <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files[0]; e.target.value = ""; if (f) reel.onFile(f); }} />
            </div>
            <div className="reelTools">
              <label className="reelSearch">
                <Icon name="search" size={18} />
                <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search" aria-label="Search photos" />
              </label>
              <button type="button" className={order?.kind === "shuffle" ? "reelTool on" : "reelTool"} onClick={reshuffle} disabled={!lists}><Icon name="shuffle" size={18} /> Shuffle</button>
              <button type="button" className={order?.kind === "match" ? "reelTool on" : "reelTool"} onClick={match} disabled={!lists || matching}><Icon name="sparkle" size={18} /> {matching ? "Matching" : "Match"}</button>
            </div>
          </>
        )}
        {lists && onShapes && !deciding && <ShapeFilter items={all} aspects={aspects} value={shapes} onChange={onShapes} keep={coverShape ? [coverShape] : []} loading={reading} />}
        <div className="qpBody">
          {failed && <p className="problem" role="alert">{failed}</p>}
          {(!lists || deciding) && !failed && <p className="hint qpLoading">Loading your covers.</p>}
          {lists && !lists.queue.length && !lists.approved.length && <p className="hint qpLoading">No other covers in the queue or approved yet.</p>}
          {lists && !deciding && all.length > 0 && shapes.length > 0 && sections.every(([, , items]) => !items.length) && (
            <p className="hint qpLoading">{reading ? "Loading your covers." : "No photos in those shapes. Tap All to see every photo."}</p>
          )}
          {lists && !deciding && unread && shapes.length > 0 && <p className="hint qpLoading">Some photos' shapes didn't load, so they only show under All.</p>}
          {!deciding && sections.filter(([, , items]) => items.length).map(([key, name, items]) => (
            <section key={key} aria-labelledby={`pick-${key}`}>
              <h3 id={`pick-${key}`} className="qpSection">{name} <span>{items.length}</span></h3>
              {grid(items)}
            </section>
          ))}
        </div>
        <div className="qpFoot">
          <p className="hint" role="status" aria-live="polite">{note || (single ? (picked.length ? "1 picked." : "Pick one photo.") : picked.length ? `${picked.length} of ${room} picked.` : `Pick up to ${room}.`)}</p>
          <button type="button" className="qpAdd" disabled={!picked.length || adding} onClick={add}>
            {replace ? (adding ? "Replacing" : "Replace") : collage ? (adding ? "Adding" : "Add") : reel?.fresh ? (adding ? "Making it" : "Make the reel")
              : adding ? "Adding" : picked.length ? `Add ${picked.length}` : "Add"}
          </button>
        </div>
      </div>
      {peek && (
        <div className="qpPeek" aria-hidden="true">
          <img src={peek.imageUrl} alt="" draggable={false} />
        </div>
      )}
    </div>
  );
}

// The carousel's Download (1.40.0 part 27, room #1686 item 5): the photo on screen, or the whole carousel in order. The
// whole set is drawn when the menu opens, so it waits until that's done.
export function DownloadMenu({ slideLabel, count, allReady, onThis, onAll, onClose }) {
  const first = useRef(null);
  useEffect(() => { first.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") { e.preventDefault(); onClose(); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="sheetBackdrop" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="sheet addSlideSheet" role="dialog" aria-modal="true" aria-labelledby="dlTitle">
        <div className="sheetHead">
          <h2 id="dlTitle">Download</h2>
          <button type="button" className="iconBtn" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
        </div>
        <button ref={first} type="button" className="addSlideOption" onClick={onThis}>
          <Icon name="photo" size={22} /> Just this photo
          <span className="optionHint">{slideLabel}</span>
        </button>
        <button type="button" className="addSlideOption" disabled={!allReady} onClick={onAll}>
          <Icon name="grid" size={22} /> The whole carousel
          <span className="optionHint">{allReady ? `${count} photos, in order` : "Getting them ready"}</span>
        </button>
      </div>
    </div>
  );
}

// The minus on the cover (1.40.0 part 38, Arjang #1828): the cover can't just go, so she picks. Remove takes its photo out
// and the next photo becomes the cover, with the text staying. Reorder opens the hold-and-drag reorder.
export function CoverMinusMenu({ nextIsVideo, onRemove, onReorder, onClose }) {
  const first = useRef(null);
  useEffect(() => { first.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") { e.preventDefault(); onClose(); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="sheetBackdrop" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="sheet addSlideSheet" role="dialog" aria-modal="true" aria-labelledby="coverMinusTitle">
        <div className="sheetHead">
          <h2 id="coverMinusTitle">This is the cover</h2>
          <button type="button" className="iconBtn" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
        </div>
        <button ref={first} type="button" className="addSlideOption" disabled={nextIsVideo} onClick={onRemove}>
          <Icon name="minusCircle" size={22} /> Remove from the carousel
          <span className="optionHint">{nextIsVideo ? "The next one is a video, so it can't be the cover" : "The next photo becomes the cover. The text stays."}</span>
        </button>
        <button type="button" className="addSlideOption" onClick={onReorder}>
          <Icon name="reorder" size={22} /> Reorder
          <span className="optionHint">Hold and drag to move photos</span>
        </button>
      </div>
    </div>
  );
}

// A list, tried up to 3 times like the app's own load (part 89): a read is safe to ask again, and a call the space couldn't
// confirm the first time usually comes through the next.
export async function listOf(status) {
  for (let tries = 1; ; tries++) {
    try { return await api(`/api/items?status=${status}`); } catch (e) {
      if (tries === 3) throw e;
      await new Promise((r) => setTimeout(r, 600 * tries));
    }
  }
}

// Pick by shape (1.40.0 part 42, Arjang's call 18): chips for the photo shapes in the list, more than one at a time, so
// she can shuffle between two. None picked shows them all. Shapes come from the server, read from each photo's file.
// Part 89 (Arjang Dec 2, 1:44 PM): the shapes are asked for a few at a time, the ones she sees first first (the cover
// leads), so the first photos show while the rest are still being read, and a slow server never holds the whole list.
// A batch that fails is tried once more. { aspects, loading, failed }.
export const SHAPES = ["9:16", "3:4", "4:5", "1:1", "4:3", "3:2", "16:9", "21:9"];
const FIRST_BATCH = 48, BATCH = 120;
export function useAspects(items, first = []) {
  const [aspects, setAspects] = useState({});
  const [pending, setPending] = useState(0);
  const [failed, setFailed] = useState(false);
  const asked = useRef(new Set());
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const ids = [...new Set([...first, ...(items || []).map((it) => it.id)])].filter((id) => id != null && !asked.current.has(id));
  const key = ids.join(",");
  useEffect(() => {
    const todo = ids.filter((id) => !asked.current.has(id));
    if (!todo.length) return;
    todo.forEach((id) => asked.current.add(id));
    const batches = [todo.slice(0, FIRST_BATCH)];
    for (let i = FIRST_BATCH; i < todo.length; i += BATCH) batches.push(todo.slice(i, i + BATCH));
    setPending((n) => n + batches.length);
    (async () => {
      for (const batch of batches) {
        let got = null;
        for (let tries = 0; tries < 2 && !got; tries++) {
          try { got = (await post("/api/photos/aspects", { ids: batch }))?.aspects || {}; }
          catch { if (!tries) await new Promise((r) => setTimeout(r, 700)); }
        }
        if (!mounted.current) return;
        if (got) setAspects((a) => ({ ...a, ...got }));
        else setFailed(true);
        setPending((n) => n - 1);
      }
    })();
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return { aspects, loading: pending > 0, failed };
}
// Pick for me's reads (part 95, call 91): when the server asks for these covers' shapes, they're read in the same batches,
// each call tried twice. onRead(done) after each call. Answers { id: shape }.
export async function readShapes(ids, onRead = () => {}) {
  const shapes = {};
  const batches = [ids.slice(0, FIRST_BATCH)];
  for (let i = FIRST_BATCH; i < ids.length; i += BATCH) batches.push(ids.slice(i, i + BATCH));
  let done = 0;
  for (const batch of batches) {
    for (let tries = 0; ; tries++) {
      try { Object.assign(shapes, (await post("/api/photos/aspects", { ids: batch }))?.aspects || {}); break; }
      catch (e) { if (tries) throw e; await new Promise((r) => setTimeout(r, 700)); }
    }
    done += batch.length;
    onRead(done);
  }
  return shapes;
}
export const byShape = (items, aspects, shapes) => (shapes.length ? items.filter((it) => shapes.includes(aspects[it.id])) : items);
// The chips (part 89): every shape that has photos, the ones she picked, and the cover's own, so picking All never takes
// the others away. While the shapes are still being read, a count shows once it's known.
export function ShapeFilter({ items, aspects, value, onChange, keep = [], loading = false }) {
  const counts = {};
  for (const it of items || []) { const a = aspects[it.id]; if (a) counts[a] = (counts[a] || 0) + 1; }
  const shown = SHAPES.filter((x) => counts[x] || value.includes(x) || keep.includes(x));
  if (!shown.length && !value.length) return null;
  const flip = (x) => onChange(value.includes(x) ? value.filter((v) => v !== x) : [...value, x]);
  return (
    <div className="shapeFilter" role="group" aria-label="Show photos by shape">
      <button type="button" className={value.length ? "" : "on"} aria-pressed={!value.length} onClick={() => onChange([])}>All</button>
      {shown.map((x) => (
        <button type="button" key={x} className={value.includes(x) ? "on" : ""} aria-pressed={value.includes(x)} onClick={() => flip(x)}>
          {x}<span className="shapeCount">{counts[x] || (loading ? "" : 0)}</span>
        </button>
      ))}
    </div>
  );
}
