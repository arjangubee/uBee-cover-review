import { useEffect, useRef, useState } from "react";
import { api, post } from "./api.js";
import Icon from "./icons.jsx";
import { displayTitle } from "./reviewMath.js";

// A carousel holds this many photos, its cover included (1.37.0, Arjang Nov 26). The server holds the same line.
export const CAROUSEL_MAX = 10;
const PEEK_MS = 350; // a press this long shows the photo whole; a shorter one is a tap

// The carousel's + (1.37.0, Arjang Nov 26; its Carousel options since 1.40.0 part 19, room #1582): Generate, Pick, Add and
// Pick from shuffle. Generate takes as many photos as she sets, the ones that best match the text on the cover. Pick is
// Choose From Queue. Add is her phone's own picker (Photo Library, Take Photo or Video, Choose File, and Google Drive under
// Browse when its app is on the phone). Pick from shuffle swipes through the queue one photo at a time.
export function AddSlideMenu({ room, onGenerate, onQueue, onFile, onShuffle, onUploadOwn, onClose }) {
  const fileRef = useRef(null);
  const ownRef = useRef(null);
  const [wantQuote, setWantQuote] = useState(true);
  const first = useRef(null);
  const full = room <= 0;
  const [count, setCount] = useState(Math.max(1, Math.min(3, room)));
  const [generating, setGenerating] = useState(false);
  const [note, setNote] = useState("");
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
    const why = await onGenerate(count);
    if (why) { setNote(why); setGenerating(false); }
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
        <div className="addSlideOption generateRow">
          <button ref={first} type="button" className="generateGo" disabled={full || generating} onClick={generate}>
            <Icon name="sparkle" size={22} /> {generating ? "Generating" : "Generate"}
          </button>
          <div className="countStep" role="group" aria-label="How many photos">
            <button type="button" className="countBtn" aria-label="One fewer" disabled={full || generating || count <= 1} onClick={() => setCount((n) => n - 1)}><Icon name="minus" size={18} /></button>
            <span aria-live="polite">{full ? 0 : count}</span>
            <button type="button" className="countBtn" aria-label="One more" disabled={full || generating || count >= room} onClick={() => setCount((n) => n + 1)}><Icon name="plus" size={18} /></button>
          </div>
        </div>
        {note && <p className="problem addSlideNote" role="alert">{note}</p>}
        <button type="button" className="addSlideOption" disabled={full || generating} onClick={onQueue}>
          <Icon name="grid" size={22} /> Pick
        </button>
        <button type="button" className="addSlideOption" disabled={full || generating} onClick={() => fileRef.current?.click()}>
          <Icon name="photoAdd" size={22} /> Add
          <span className="optionHint">Photos, camera, files or Drive</span>
        </button>
        <button type="button" className="addSlideOption" disabled={full || generating} onClick={onShuffle}>
          <Icon name="shuffle" size={22} /> Pick from shuffle
        </button>
        <input ref={fileRef} type="file" accept="image/*,video/*" hidden
          onChange={(e) => { const f = e.target.files[0]; e.target.value = ""; if (f) { onClose(); onFile(f); } }} />
        {/* Upload your own (1.40.0 part 20, Arjang #1596): her photo becomes this cover's photo, with Get quote on by default. */}
        {onUploadOwn && (
          <>
            <hr className="addSlideRule" />
            <div className="addSlideOption ownRow">
              <button type="button" className="generateGo" disabled={generating} onClick={() => ownRef.current?.click()}>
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
export default function QueuePicker({ currentId, room, onAdd, onClose, shapes = [], onShapes }) {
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
    Promise.all(["queue", "approved"].map((status) => api(`/api/items?status=${status}`)))
      .then(([q, a]) => {
        if (!alive) return;
        const keep = (r) => (r?.items || []).filter((it) => it.id !== currentId && it.imageUrl);
        setLists({ queue: keep(q), approved: keep(a) });
      })
      .catch((e) => { if (alive) setFailed(e.message || "The covers didn't load."); });
    return () => { alive = false; };
  }, [currentId]);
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
            <img src={it.imageUrl} alt="" loading="lazy" draggable={false} />
          </button>
        );
      })}
    </div>
  );
  const all = lists ? [...lists.queue, ...lists.approved] : [];
  const aspects = useAspects(all);
  const sections = lists ? [["queue", "Queue", byShape(lists.queue, aspects, shapes)], ["approved", "Approved", byShape(lists.approved, aspects, shapes)]] : [];
  return (
    <div className="sheetBackdrop" onClick={(e) => { if (e.target === e.currentTarget && !adding) onClose(); }}>
      <div className="sheet qpSheet" role="dialog" aria-modal="true" aria-labelledby="pickTitle" aria-describedby="qpHint">
        <div className="qpHead">
          <h2 id="pickTitle">Choose From Queue</h2>
          <button ref={closeRef} type="button" className="iconBtn" onClick={onClose} disabled={adding} aria-label="Close"><Icon name="close" /></button>
        </div>
        <p className="hint qpHint" id="qpHint">Tap a photo to pick it, and tap again to let it go. Hold one to see it whole. They join in the order you tap them.</p>
        {lists && onShapes && <ShapeFilter items={all} aspects={aspects} value={shapes} onChange={onShapes} />}
        <div className="qpBody">
          {failed && <p className="problem" role="alert">{failed}</p>}
          {!lists && !failed && <p className="hint qpLoading">Loading your covers.</p>}
          {lists && !lists.queue.length && !lists.approved.length && <p className="hint qpLoading">No other covers in the queue or approved yet.</p>}
          {lists && all.length > 0 && shapes.length > 0 && sections.every(([, , items]) => !items.length) && <p className="hint qpLoading">No photos in those shapes. Tap All to see every photo.</p>}
          {sections.filter(([, , items]) => items.length).map(([key, name, items]) => (
            <section key={key} aria-labelledby={`pick-${key}`}>
              <h3 id={`pick-${key}`} className="qpSection">{name} <span>{items.length}</span></h3>
              {grid(items)}
            </section>
          ))}
        </div>
        <div className="qpFoot">
          <p className="hint" role="status" aria-live="polite">{note || (picked.length ? `${picked.length} of ${room} picked.` : `Pick up to ${room}.`)}</p>
          <button type="button" className="qpAdd" disabled={!picked.length || adding} onClick={add}>
            {adding ? "Adding" : picked.length ? `Add ${picked.length}` : "Add"}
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

// Pick by shape (1.40.0 part 42, Arjang's call 18): chips for the photo shapes in the list, more than one at a time, so
// she can shuffle between two. None picked shows them all. Shapes come from the server, read from each photo's file.
export const SHAPES = ["9:16", "3:4", "4:5", "1:1", "4:3", "3:2", "16:9", "21:9"];
export function useAspects(items) {
  const [aspects, setAspects] = useState({});
  const ids = (items || []).map((it) => it.id).filter((id) => !(id in aspects));
  const key = ids.join(",");
  useEffect(() => {
    if (!ids.length) return undefined;
    let alive = true;
    post("/api/photos/aspects", { ids }).then((r) => { if (alive) setAspects((a) => ({ ...a, ...(r?.aspects || {}) })); }).catch(() => {});
    return () => { alive = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return aspects;
}
export const byShape = (items, aspects, shapes) => (shapes.length ? items.filter((it) => shapes.includes(aspects[it.id])) : items);
export function ShapeFilter({ items, aspects, value, onChange }) {
  const counts = {};
  for (const it of items || []) { const a = aspects[it.id]; if (a) counts[a] = (counts[a] || 0) + 1; }
  const shown = SHAPES.filter((x) => counts[x] || value.includes(x));
  if (shown.length < 2 && !value.length) return null;
  const flip = (x) => onChange(value.includes(x) ? value.filter((v) => v !== x) : [...value, x]);
  return (
    <div className="shapeFilter" role="group" aria-label="Show photos by shape">
      <button type="button" className={value.length ? "" : "on"} aria-pressed={!value.length} onClick={() => onChange([])}>All</button>
      {shown.map((x) => (
        <button type="button" key={x} className={value.includes(x) ? "on" : ""} aria-pressed={value.includes(x)} onClick={() => flip(x)}>
          {x}<span className="shapeCount">{counts[x] || 0}</span>
        </button>
      ))}
    </div>
  );
}
