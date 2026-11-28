import { useEffect, useRef, useState } from "react";
import Icon from "./icons.jsx";

// Reorder (1.40.0 part 38, Arjang #1828): the carousel's photos one at a time, like a scrapbook. She holds a photo and it
// lifts. Dragged to a side and held there, the photos behind it flip past one at a time. Held still in the middle, the
// place settles and grows: let go there and the photo drops in. Let go anywhere else and it springs back. Done saves the
// whole new order as one step for Undo. Whatever photo ends up first is the cover's photo, and the text stays on it, so a
// video can't go first. A short tutorial (fading words and a white line) shows each time it opens.
const HOLD_MS = 320; // a press this long picks the photo up
const SETTLE_MS = 480; // held still in the middle this long, the place settles
const FLIP_MS = 520; // held at a side this long, one flip, and again while she stays
const SIDE = 0.24; // each side zone, as a share of the stage's width
const SLOP = 10;

export default function ReorderTheater({ entries, startAt = 0, onDone, onClose }) {
  const [list, setList] = useState(entries);
  const [view, setView] = useState(Math.min(startAt, entries.length - 1));
  const [held, setHeld] = useState(null); // { key, from, target, settled, dx, zone }
  const [flip, setFlip] = useState(null); // "left" | "right", for the page-turn animation
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [tutorial, setTutorial] = useState(true);
  const press = useRef(null);
  const timer = useRef(null);
  const holdTimer = useRef(null);
  const stage = useRef(null);
  const heldRef = useRef(null);
  heldRef.current = held;
  const doneRef = useRef(null);

  const n = list.length;
  const changed = list.some((e, i) => e.key !== entries[i].key);
  useEffect(() => { doneRef.current?.focus(); }, []);
  useEffect(() => { const t = setTimeout(() => setTutorial(false), 5200); return () => clearTimeout(t); }, []);
  useEffect(() => () => { clearTimeout(timer.current); clearTimeout(holdTimer.current); }, []);
  useEffect(() => {
    const onKey = (e) => {
      if (saving) return;
      if (e.key === "Escape") { e.preventDefault(); onClose(); }
      else if (e.key === "ArrowRight") { e.preventDefault(); setView((v) => Math.min(n - 1, v + 1)); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); setView((v) => Math.max(0, v - 1)); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const turn = (dir) => { setFlip(dir); navigator.vibrate?.(6); };
  // Moves one photo to a new place, if the cover rule allows it. Answers whether it moved.
  const place = (from, to) => {
    if (from === to) return true;
    const next = [...list];
    const [e] = next.splice(from, 1);
    next.splice(to, 0, e);
    if (next[0].video) { setNote("A video can't be the cover. Put a photo first."); return false; }
    setList(next);
    setView(to);
    setNote(to === 0 ? "This photo is the cover now. The text stays on the cover." : `Moved to ${to + 1} of ${n}.`);
    navigator.vibrate?.(12);
    return true;
  };

  // The zone timers: a side flips the place one step, again and again while she stays; the middle settles it.
  const arm = (zone) => {
    clearTimeout(timer.current);
    if (zone === "mid") {
      timer.current = setTimeout(() => { setHeld((h) => (h ? { ...h, settled: true } : h)); navigator.vibrate?.(10); }, SETTLE_MS);
      return;
    }
    const step = () => {
      const h = heldRef.current;
      if (!h) return;
      const target = Math.max(0, Math.min(n - 1, h.target + (zone === "left" ? -1 : 1)));
      if (target !== h.target) { setHeld({ ...h, target, settled: false }); turn(zone); }
      timer.current = setTimeout(step, FLIP_MS);
    };
    timer.current = setTimeout(step, FLIP_MS);
  };

  const zoneOf = (x) => {
    const box = stage.current?.getBoundingClientRect();
    if (!box) return "mid";
    const f = (x - box.left) / box.width;
    return f < SIDE ? "left" : f > 1 - SIDE ? "right" : "mid";
  };

  const down = (e) => {
    if (e.button !== 0 || saving) return;
    setTutorial(false);
    e.currentTarget.setPointerCapture?.(e.pointerId);
    press.current = { x: e.clientX, y: e.clientY, moved: false };
    clearTimeout(holdTimer.current);
    holdTimer.current = setTimeout(() => {
      if (!press.current || press.current.moved) return;
      const h = { key: list[view].key, from: view, target: view, settled: false, dx: 0, zone: "mid" };
      setHeld(h);
      setNote("");
      navigator.vibrate?.(14);
      arm("mid");
    }, HOLD_MS);
  };
  const move = (e) => {
    const p = press.current;
    if (!p) return;
    const dx = e.clientX - p.x;
    const h = heldRef.current;
    if (!h) {
      if (Math.abs(dx) > SLOP || Math.abs(e.clientY - p.y) > SLOP) { p.moved = true; clearTimeout(holdTimer.current); }
      return;
    }
    const zone = zoneOf(e.clientX);
    if (zone !== h.zone) { setHeld({ ...h, dx, zone, settled: false }); arm(zone); }
    else setHeld({ ...h, dx });
  };
  const up = (e) => {
    const p = press.current;
    press.current = null;
    clearTimeout(holdTimer.current);
    clearTimeout(timer.current);
    const h = heldRef.current;
    if (h) {
      setHeld(null);
      if (h.target === h.from) return;
      if (h.settled) place(h.from, h.target);
      else setNote("Hold it still in the middle to drop it there.");
      return;
    }
    // Not holding: a swipe browses.
    if (p && p.moved) {
      const dx = e.clientX - p.x;
      if (dx < -40 && view < n - 1) { setView(view + 1); turn("right"); }
      else if (dx > 40 && view > 0) { setView(view - 1); turn("left"); }
    }
  };
  const cancel = () => { press.current = null; clearTimeout(holdTimer.current); clearTimeout(timer.current); setHeld(null); };

  const done = async () => {
    if (saving) return;
    if (!changed) { onClose(); return; }
    setSaving(true);
    const why = await onDone(list);
    if (why) { setNote(why); setSaving(false); }
  };

  // What shows: the photo she holds floats over the one now in its target place (the photos without it), page by page.
  const rest = held ? list.filter((e) => e.key !== held.key) : list;
  // The photo whose place it would take, peeking out from behind it on the side it came from. None until it moves.
  const behind = held && held.target !== held.from ? rest[Math.min(held.target, rest.length - 1)] : null;
  const shown = held ? list[held.from] : list[view];
  const spot = held ? held.target : view;
  const lift = held ? (held.settled ? 1.12 : 1.06) : 1;
  const dx = held ? Math.max(-120, Math.min(120, held.dx * 0.6)) : 0;
  const status = note || (held
    ? (held.target === held.from ? "Drag to a side to flip through." : held.settled ? `Let go to drop it in as ${held.target + 1} of ${n}.` : `Hold still to drop it in as ${held.target + 1} of ${n}.`)
    : `${view + 1} of ${n}${view === 0 ? ", the cover" : ""}. Hold a photo to move it.`);

  return (
    <div className="theater reorder" role="dialog" aria-modal="true" aria-labelledby="reorderTitle" aria-describedby="reorderStatus">
      <div className="theaterHead">
        <div className="theaterCover"><span><span id="reorderTitle">Reorder</span><small>The first photo is the cover</small></span></div>
        <button type="button" className="iconBtn" onClick={onClose} disabled={saving} aria-label="Close without saving"><Icon name="close" /></button>
      </div>
      <div className="theaterStage" ref={stage}>
        {behind && (
          <div key={`b-${behind.key}-${spot}`} className={`reorderBehind${flip ? ` flip-${flip}` : ""}`} onAnimationEnd={() => setFlip(null)} aria-hidden="true"
            style={{ "--peek": held.target > held.from ? "22%" : "-22%" }}>
            <Media entry={behind} />
          </div>
        )}
        {shown && (
          <div key={shown.key}
            className={`theaterCard reorderCard${held ? " held" : ""}${held?.settled ? " settled" : ""}${!held && flip ? ` flip-${flip}` : ""}`}
            style={{ transform: `translateX(${dx}px) scale(${lift})` }}
            onAnimationEnd={() => { if (!held) setFlip(null); }}
            onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel} onContextMenu={(e) => e.preventDefault()}>
            <Media entry={shown} alt={`Photo ${(held ? held.from : view) + 1} of ${n}`} />
            {(held ? held.from : view) === 0 && !held && <span className="reorderTag">Cover</span>}
          </div>
        )}
        {held && <span className={`reorderZone left${held.zone === "left" ? " on" : ""}`} aria-hidden="true" />}
        {held && <span className={`reorderZone right${held.zone === "right" ? " on" : ""}`} aria-hidden="true" />}
        {tutorial && (
          <div className="reorderTutorial" aria-hidden="true">
            <span className="tutLine" /><span className="tutDot" />
            <p>Hold a photo to pick it up.<br />Drag to a side to flip. Hold in the middle to drop.</p>
          </div>
        )}
      </div>
      <div className="reorderDots" aria-hidden="true">
        {list.map((e, i) => <span key={e.key} className={`${i === spot ? "on" : ""}${held && i === spot ? " target" : ""}${held?.settled && i === spot ? " settled" : ""}`} />)}
      </div>
      <p className="hint theaterStatus" id="reorderStatus" role="status" aria-live="polite">{status}</p>
      <div className="theaterButtons">
        <button type="button" className="theaterSkip reorderMove" disabled={saving || view === 0} onClick={() => place(view, view - 1)} aria-label="Move this photo earlier"><Icon name="back" size={26} /></button>
        <button ref={doneRef} type="button" className="theaterDone" disabled={saving} onClick={done}>{saving ? "Saving" : changed ? "Done, save order" : "Done"}</button>
        <button type="button" className="theaterKeep reorderMove" disabled={saving || view === n - 1} onClick={() => place(view, view + 1)} aria-label="Move this photo later"><Icon name="forward" size={26} /></button>
      </div>
    </div>
  );
}

function Media({ entry, alt = "" }) {
  return entry.video
    ? <video src={entry.src} muted playsInline preload="metadata" aria-label={alt || undefined} />
    : <img src={entry.src} alt={alt} draggable={false} />;
}
