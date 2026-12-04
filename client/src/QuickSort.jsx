import { useCallback, useEffect, useRef, useState } from "react";
import { api, post } from "./api.js";
import Icon from "./icons.jsx";
import { clampPan, pinchTo } from "./quickSortMath.js";
import { axisFor, flyFor, flyUpFor, progressFor, releaseFor, stampFor, tiltFor, velocityOf } from "./swipe.js";

// Quick Sort (1.40.0 part 79, Arjang Nov 30, room #2343): a section beside Queue, Approved and the rest, for flying
// through the queue's photos. The photos show with no quote on them. Two fingers pinch to zoom at once, no button.
// It's all swipe: right approves and the next photo is there, with no menu in between (no Single, Carousel or Reel
// question); left trashes it (the Rejected pile). Undo takes back the last one. The buttons do the same as the swipes,
// and the arrow keys too on a computer.
// Part 88 (Arjang Dec 2, 1:44 PM): full screen. Each photo spans the screen from edge to edge at its own shape, on black,
// and the controls float over it, quiet until pressed. Burn is Trash, with the swipe row's bin. Going back right after a
// swipe waits for that decision, so the queue it goes back to never still shows the photo.
// Part 97 (Arjang Dec 4): swipe up puts the photo in Cover, a list beside Queue and Approved. A drag that's mostly
// upward is the Cover swipe (axisFor) and goes by the card's height; the star button and the up arrow do the same.
const DECISIONS = { 1: "approved", "-1": "rejected", up: "cover" };
const DOING = { approved: "approve", rejected: "trash", cover: "move" };
const UNDONE = { approved: "Back in the queue, not approved.", rejected: "Back in the queue, not trashed.", cover: "Back in the queue, not in Cover." };

export default function QuickSort({ onClose }) {
  const [deck, setDeck] = useState(null); // the queue's covers, in its own order
  const [error, setError] = useState("");
  const [done, setDone] = useState([]); // [{ item, decision }], newest last, for Undo
  const [note, setNote] = useState("");
  const [zoom, setZoom] = useState({ scale: 1, tx: 0, ty: 0 });
  const card = useRef(null);
  const frame = useRef(null);
  const g = useRef(null);
  const pointers = useRef(new Map());
  const pinch = useRef(null);
  const flying = useRef(false);
  const changed = useRef(0);
  const inFlight = useRef(new Set()); // decisions on their way to the server (part 88)
  const close = useCallback(() => onClose(changed.current, Promise.allSettled([...inFlight.current])), [onClose]);

  useEffect(() => {
    api("/api/items?status=queue").then((r) => setDeck((r.items || []).filter((i) => i.imageUrl))).catch((e) => setError(e.message));
  }, []);
  const top = deck?.[0] || null;
  const next = deck?.[1] || null;
  useEffect(() => { setZoom({ scale: 1, tx: 0, ty: 0 }); }, [top?.id]);
  useEffect(() => { // the photo after next is fetched ahead, so each one is there the moment she needs it
    const after = deck?.[2];
    if (after?.imageUrl) { const im = new Image(); im.src = after.imageUrl; }
  }, [deck]);

  const setCard = (dx, dy, tilt, ms = 0, ease = "ease") => {
    const el = card.current;
    if (!el) return;
    el.style.transition = ms ? `transform ${ms}ms ${ease}` : "none";
    el.style.transform = dx || dy || tilt ? `translate(${dx}px, ${dy}px) rotate(${tilt}deg)` : "";
  };
  const paint = (dir, p) => {
    const el = card.current;
    if (!el) return;
    for (const [side, cls] of [[1, ".qsStamp.like"], [-1, ".qsStamp.trash"], ["up", ".qsStamp.cover"]]) {
      const s = el.querySelector(cls);
      if (!s) continue;
      const st = dir === side ? stampFor(p) : { opacity: 0, scale: 0.8 };
      s.style.opacity = String(st.opacity);
      s.style.transform = `scale(${st.scale})`;
    }
  };

  // dir: 1 approves, -1 trashes, "up" puts it in Cover (part 97).
  const decide = useCallback(async (dir, flight = null) => {
    const item = deck?.[0];
    if (!item || flying.current) return;
    flying.current = true;
    const decision = DECISIONS[dir];
    changed.current += 1; // counted now, so going back mid-flight still refreshes the queue (part 88)
    let settle;
    const sent = new Promise((r) => { settle = r; });
    inFlight.current.add(sent);
    const el = card.current, box = el?.getBoundingClientRect();
    const size = { w: box?.width || 360, h: box?.height || 480 };
    const f = dir === "up" ? flyUpFor({ ...size, ...(flight || {}) }) : flyFor({ dir, ...size, ...(flight || {}) });
    setCard(f.x, f.y, f.tilt, f.ms, "cubic-bezier(0.2, 0.7, 0.3, 1)");
    paint(dir, 1.2);
    await new Promise((r) => setTimeout(r, f.ms));
    setDeck((d) => (d ? d.filter((x) => x.id !== item.id) : d));
    setCard(0, 0, 0);
    paint(0, 0);
    flying.current = false;
    setNote("");
    try {
      await post(`/api/items/${item.id}/decide`, { decision });
      setDone((list) => [...list, { item, decision }]);
    } catch (e) {
      setDeck((d) => (d ? [item, ...d] : d)); // it didn't happen: the photo comes back on top
      setNote(`Couldn't ${DOING[decision]} that photo${decision === "cover" ? " to Cover" : ""}: ${e.message}`);
    } finally {
      inFlight.current.delete(sent);
      settle();
    }
  }, [deck]);

  const undo = async () => {
    const last = done[done.length - 1];
    if (!last || flying.current) return;
    try {
      await post(`/api/items/${last.item.id}/decide`, { decision: "queue" });
      changed.current += 1;
      setDone((list) => list.slice(0, -1));
      setDeck((d) => [last.item, ...(d || []).filter((x) => x.id !== last.item.id)]);
      setNote(UNDONE[last.decision]);
    } catch (e) { setNote(`Couldn't undo that: ${e.message}`); }
  };

  useEffect(() => {
    const key = (e) => {
      if (e.key === "Escape") close();
      else if (e.key === "ArrowRight") decide(1);
      else if (e.key === "ArrowLeft") decide(-1);
      else if (e.key === "ArrowUp") { e.preventDefault(); decide("up"); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [decide, close]);

  // Points from the photo's middle, for the zoom math.
  const fromMiddle = (e) => {
    const r = frame.current.getBoundingClientRect();
    return { x: e.clientX - (r.left + r.width / 2), y: e.clientY - (r.top + r.height / 2) };
  };
  const down = (e) => {
    if (flying.current || !top) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, fromMiddle(e));
    if (pointers.current.size === 2) { // a pinch starts: the swipe, if any, stops where it is
      const [a, b] = [...pointers.current.values()];
      pinch.current = { a, b, ...zoom };
      if (g.current?.on) { setCard(0, 0, 0, 200); paint(0, 0); }
      g.current = null;
      return;
    }
    const r = card.current.getBoundingClientRect();
    g.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, w: r.width, h: r.height, low: e.clientY - r.top > r.height / 2, on: false, dx: 0, dy: 0,
      axis: "x", pan: zoom.scale > 1 ? { ...zoom } : null, samples: [{ t: e.timeStamp, x: e.clientX, y: e.clientY }] };
  };
  const move = (e) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, fromMiddle(e));
    const r = frame.current.getBoundingClientRect();
    if (pinch.current && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      setZoom(clampPan(pinchTo(pinch.current, a, b), r.width, r.height));
      return;
    }
    const s = g.current;
    if (!s || s.id !== e.pointerId) return;
    const dx = e.clientX - s.x0, dy = e.clientY - s.y0;
    if (s.pan) { setZoom(clampPan({ scale: s.pan.scale, tx: s.pan.tx + dx, ty: s.pan.ty + dy }, r.width, r.height)); return; } // zoomed: one finger moves the photo
    if (!s.on && Math.hypot(dx, dy) < 10) return;
    if (!s.on) s.axis = axisFor(dx, dy); // the way it set off decides: mostly up is the Cover swipe (part 97)
    s.on = true;
    s.dx = dx;
    s.dy = dy;
    s.samples.push({ t: e.timeStamp, x: e.clientX, y: e.clientY });
    if (s.samples.length > 10) s.samples.shift();
    if (s.axis === "up") {
      setCard(dx * 0.2, Math.min(0, dy), 0);
      paint("up", progressFor(Math.min(0, dy), s.h));
      return;
    }
    setCard(dx, dy * 0.2, tiltFor(dx, s.w, s.low));
    paint(Math.sign(dx), progressFor(dx, s.w));
  };
  const up = (e) => {
    pointers.current.delete(e.pointerId);
    if (pinch.current) {
      if (pointers.current.size < 2) {
        pinch.current = null;
        if (pointers.current.size === 1) { // the finger still down carries on moving the photo
          const [id, at] = [...pointers.current.entries()][0];
          const r = frame.current.getBoundingClientRect();
          g.current = { id, x0: at.x + r.left + r.width / 2, y0: at.y + r.top + r.height / 2, on: true, pan: { ...zoom }, samples: [] };
        }
      }
      return;
    }
    const s = g.current;
    g.current = null;
    if (!s || s.id !== e.pointerId || s.pan || !s.on) return;
    const last = s.samples[s.samples.length - 1];
    const v = e.timeStamp - last.t > 80 ? { x: 0, y: 0 } : velocityOf(s.samples);
    const dir = s.axis === "up" ? (releaseFor(-s.dy, -v.y, s.h) === 1 ? "up" : 0) : releaseFor(s.dx, v.x, s.w);
    if (dir === "up") decide("up", { dy: Math.min(0, s.dy), vy: v.y });
    else if (dir) decide(dir, { dx: s.dx, vx: v.x, tilt: tiltFor(s.dx, s.w, s.low) });
    else { setCard(0, 0, 0, 320, "cubic-bezier(0.22, 1, 0.36, 1)"); paint(0, 0); }
  };
  const cancel = (e) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    if (g.current?.id === e.pointerId) { g.current = null; setCard(0, 0, 0, 200); paint(0, 0); }
  };
  const doubleTap = () => setZoom((z) => (z.scale > 1 ? { scale: 1, tx: 0, ty: 0 } : { scale: 2.5, tx: 0, ty: 0 }));

  const left = deck ? deck.length : 0;
  return (
    <div className="quickSort" role="dialog" aria-modal="true" aria-labelledby="qsTitle">
      <div className="qsStage" ref={frame}>
        {!deck && !error && <p className="hint qsEmpty">Loading the queue.</p>}
        {error && <p className="hint qsEmpty" role="alert">{error}</p>}
        {deck && !top && <div className="qsEmpty"><p className="emptyTitle">Every photo is sorted.</p><p className="hint">New photos land in the queue and show up here.</p></div>}
        {next && <img className="qsUnder" src={next.imageUrl} alt="" draggable={false} aria-hidden="true" />}
        {top && (
          <div className="qsCard" ref={card} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel} onLostPointerCapture={cancel}
            onDoubleClick={doubleTap} onContextMenu={(e) => e.preventDefault()}>
            <img key={top.id} src={top.imageUrl} alt={top.title ? `Photo: ${top.title}` : "The photo to sort"} draggable={false}
              style={{ transform: `translate(${zoom.tx}px, ${zoom.ty}px) scale(${zoom.scale})` }} />
            <span className="qsStamp like" aria-hidden="true"><Icon name="heart" size={56} /></span>
            <span className="qsStamp trash" aria-hidden="true"><Icon name="trash" size={52} /></span>
            <span className="qsStamp cover" aria-hidden="true"><Icon name="star" size={54} /></span>
          </div>
        )}
      </div>
      {/* Over the photo, quiet until pressed (part 88). */}
      <header className="qsHead">
        <button type="button" className="iconBtn qsBack" onClick={close} aria-label="Back to all covers"><Icon name="back" /></button>
        <h1 id="qsTitle" className="srOnly">Quick Sort</h1>
        <span className="qsCount" aria-live="polite">{deck ? `${left} left` : ""}</span>
      </header>
      <div className="qsFoot">
        <p className="hint qsNote" role="status" aria-live="polite">{note || (top ? "Swipe right to approve, left to trash, up for Cover. Pinch to zoom." : "")}</p>
        <div className="qsRow" role="toolbar" aria-label="Sort this photo">
          <button type="button" className="qsBtn undo" onClick={undo} disabled={!done.length} aria-label="Undo the last one"><Icon name="undo" size={22} /></button>
          <button type="button" className="qsBtn trash" onClick={() => decide(-1)} disabled={!top} aria-label="Trash this photo"><Icon name="trash" size={26} /></button>
          <button type="button" className="qsBtn cover" onClick={() => decide("up")} disabled={!top} aria-label="Put this photo in Cover"><Icon name="star" size={28} /></button>
          <button type="button" className="qsBtn like" onClick={() => decide(1)} disabled={!top} aria-label="Approve this photo"><Icon name="heart" size={30} /></button>
        </div>
      </div>
    </div>
  );
}
