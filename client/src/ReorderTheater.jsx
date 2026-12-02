import { useEffect, useRef, useState } from "react";
import Icon from "./icons.jsx";
import { SLOP, heldSide, movedOrder } from "./reorderMath.js";

// Reorder (1.40.0 part 38, Arjang #1828): the carousel's photos one at a time, like a scrapbook. She holds a photo and it
// lifts. Done saves the whole new order as one step for Undo. Whatever photo ends up first is the cover's photo, and the
// text stays on it, so a video can't go first. A short tutorial (fading words and a white line) shows each time it opens.
// Part 80 (Arjang Dec 1 item 4): the drag does the moving. Held on the left side of the screen, the photo moves one place
// earlier at once, and one more each moment she stays there; held on the right, later. The order changes as it goes (the
// dots and the photo it passed show it), and letting go anywhere drops it where it is. No holding still to drop it.
const HOLD_MS = 320; // a press this long picks the photo up
const FLIP_MS = 520; // held at a side: one place at once, then one more each FLIP_MS while she stays

export default function ReorderTheater({ entries, startAt = 0, onDone, onClose }) {
  const [list, setList] = useState(entries);
  const [view, setView] = useState(Math.min(startAt, entries.length - 1));
  const [held, setHeld] = useState(null); // { key, from, at, dir, dx, zone }: at is its place now, dir the way it last moved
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
  const listRef = useRef(list);
  listRef.current = list;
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
  // The order with one photo moved, or null when the cover rule says no (a video can't be first).
  const moved = (from, to) => movedOrder(listRef.current, from, to);
  // Moves one photo to a new place, if the cover rule allows it (the arrow buttons). Answers whether it moved.
  const place = (from, to) => {
    if (from === to) return true;
    const next = moved(from, to);
    if (!next) { setNote("A video can't be the cover. Put a photo first."); return false; }
    setList(next);
    setView(to);
    setNote(to === 0 ? "This photo is the cover now. The text stays on the cover." : `Moved to ${to + 1} of ${n}.`);
    navigator.vibrate?.(12);
    return true;
  };
  // One step of a held photo toward the side she holds it on, then again each FLIP_MS while she stays there.
  const step = (zone) => {
    const h = heldRef.current;
    if (!h || zone === "mid") return;
    const dir = zone === "left" ? -1 : 1, to = h.at + dir;
    if (to >= 0 && to < listRef.current.length) {
      const next = moved(h.at, to);
      if (next) {
        listRef.current = next;
        setList(next);
        setView(to);
        const nh = { ...h, at: to, dir };
        heldRef.current = nh;
        setHeld(nh);
        setNote("");
        turn(zone);
        navigator.vibrate?.(12);
      } else setNote("A video can't be the cover. Put a photo first.");
    }
    clearTimeout(timer.current);
    timer.current = setTimeout(() => step(zone), FLIP_MS);
  };

  // The side she holds it on (reorderMath.js): dragged that way far enough, or dragged that way into that side of the screen.
  const zoneOf = (x, dx) => {
    const box = stage.current?.getBoundingClientRect();
    return box ? heldSide((x - box.left) / box.width, dx, box.width) : "mid";
  };

  const down = (e) => {
    if (e.button !== 0 || saving) return;
    setTutorial(false);
    e.currentTarget.setPointerCapture?.(e.pointerId);
    press.current = { x: e.clientX, y: e.clientY, moved: false };
    clearTimeout(holdTimer.current);
    holdTimer.current = setTimeout(() => {
      if (!press.current || press.current.moved) return;
      const h = { key: list[view].key, from: view, at: view, dir: 0, dx: 0, zone: "mid" };
      heldRef.current = h;
      setHeld(h);
      setNote("");
      navigator.vibrate?.(14);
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
    const zone = zoneOf(e.clientX, dx);
    if (zone !== h.zone) {
      const nh = { ...h, dx, zone };
      heldRef.current = nh;
      setHeld(nh);
      clearTimeout(timer.current);
      if (zone !== "mid") step(zone); // at once, as it reaches the side
    } else setHeld({ ...h, dx });
  };
  const up = (e) => {
    const p = press.current;
    press.current = null;
    clearTimeout(holdTimer.current);
    clearTimeout(timer.current);
    const h = heldRef.current;
    if (h) {
      heldRef.current = null;
      setHeld(null);
      if (h.at !== h.from) {
        setNote(h.at === 0 ? "This photo is the cover now. The text stays on the cover." : `Moved to ${h.at + 1} of ${n}.`);
        navigator.vibrate?.(12);
      }
      return;
    }
    // Not holding: a swipe browses.
    if (p && p.moved) {
      const dx = e.clientX - p.x;
      if (dx < -40 && view < n - 1) { setView(view + 1); turn("right"); }
      else if (dx > 40 && view > 0) { setView(view - 1); turn("left"); }
    }
  };
  // A cancelled press keeps whatever moves it already made, like letting go.
  const cancel = () => { press.current = null; clearTimeout(holdTimer.current); clearTimeout(timer.current); heldRef.current = null; setHeld(null); };

  const done = async () => {
    if (saving) return;
    if (!changed) { onClose(); return; }
    setSaving(true);
    const why = await onDone(list);
    if (why) { setNote(why); setSaving(false); }
  };

  // What shows: the photo she holds, lifted, in its place now; the photo it just passed peeks out on the side it went to.
  const behind = held && held.dir ? list[held.at - held.dir] || null : null;
  const shown = held ? list[held.at] : list[view];
  const spot = held ? held.at : view;
  const lift = held ? 1.1 : 1;
  const dx = held ? Math.max(-120, Math.min(120, held.dx * 0.6)) : 0;
  const status = note || (held
    ? (held.at === held.from ? "Hold it on the left or right to move it." : `${held.at + 1} of ${n}. Let go to drop it here.`)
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
            style={{ "--peek": held.dir < 0 ? "22%" : "-22%" }}>
            <Media entry={behind} />
          </div>
        )}
        {shown && (
          <div key={shown.key}
            className={`theaterCard reorderCard${held ? " held" : ""}${!held && flip ? ` flip-${flip}` : ""}`}
            style={{ transform: `translateX(${dx}px) scale(${lift})` }}
            onAnimationEnd={() => { if (!held) setFlip(null); }}
            onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel} onContextMenu={(e) => e.preventDefault()}>
            <Media entry={shown} alt={`Photo ${spot + 1} of ${n}`} />
            {spot === 0 && <span className="reorderTag">Cover</span>}
          </div>
        )}
        {held && <span className={`reorderZone left${held.zone === "left" ? " on" : ""}`} aria-hidden="true" />}
        {held && <span className={`reorderZone right${held.zone === "right" ? " on" : ""}`} aria-hidden="true" />}
        {tutorial && (
          <div className="reorderTutorial" aria-hidden="true">
            <span className="tutLine" /><span className="tutDot" />
            <p>Hold a photo to pick it up.<br />Hold it on the left or right to move it. Let go to drop it.</p>
          </div>
        )}
      </div>
      <div className="reorderDots" aria-hidden="true">
        {list.map((e, i) => <span key={e.key} className={`${i === spot ? "on" : ""}${held && i === spot ? " target" : ""}`} />)}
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
