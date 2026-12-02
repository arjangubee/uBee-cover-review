import { useEffect, useRef, useState } from "react";
import Icon from "./icons.jsx";
import { carouselPlace, drawCover, hasCarousel, strokeLook } from "./renderCover.js";
import { imageUrlFor, loadImage } from "./CoverCanvas.jsx";
import { clampPan, pinchTo } from "./quickSortMath.js";

// Draw (part 92, Arjang Dec 2, 2:44 PM): she paints a mosaic or a blur onto the cover photo with a finger. Size and
// Strength set the brush. Two fingers pinch to zoom and move the photo, and a double tap while zoomed goes back to the
// whole photo. A tap paints a dot. Undo takes the last stroke back; Done keeps them as one step for the editor's Undo,
// and X leaves without the new ones. The text is hidden here: what she paints sits under it.
const TAP_MS = 300, TAP_PX = 24, MOVE_PX = 6;
const BRUSH_KEY = "cr-draw-brush";
const readBrush = () => {
  try {
    const b = JSON.parse(localStorage.getItem(BRUSH_KEY) || "{}");
    return { kind: b.kind === "mosaic" ? "mosaic" : "blur", size: Number(b.size) >= 1 && Number(b.size) <= 30 ? Number(b.size) : 8,
      strength: Number(b.strength) >= 0 && Number(b.strength) <= 1 ? Number(b.strength) : 0.6 };
  } catch { return { kind: "blur", size: 8, strength: 0.6 }; }
};

export default function DrawView({ item, onDone, onClose }) {
  const [img, setImg] = useState(null);
  const [failed, setFailed] = useState(false);
  const [strokes, setStrokes] = useState(() => item.imageEdit?.strokes || []);
  const [brush, setBrushNow] = useState(readBrush);
  const [view, setView] = useState({ scale: 1, tx: 0, ty: 0 });
  const [box, setBox] = useState(null); // the stage's room, in CSS pixels
  const [ring, setRing] = useState(false); // the brush's size, shown for a moment while she sets it
  const stage = useRef(null), frame = useRef(null), canvas = useRef(null), overlay = useRef(null);
  const ptrs = useRef(new Map());
  const live = useRef(null); // the stroke under her finger: { id, points, x, y, t, moved }
  const pinch = useRef(null);
  const settled = useRef(true); // after a pinch, nothing paints until every finger is up
  const lastTap = useRef(null);
  const ringTimer = useRef(null);
  const added = strokes.length - (item.imageEdit?.strokes || []).length;

  const setBrush = (patch) => setBrushNow((b) => {
    const next = { ...b, ...patch };
    try { localStorage.setItem(BRUSH_KEY, JSON.stringify(next)); } catch { /* fine */ }
    return next;
  });

  useEffect(() => {
    let alive = true;
    loadImage(imageUrlFor(item)).then((i) => { if (alive) setImg(i); }).catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [item.id, item.imageUrl]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = stage.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(([e]) => setBox({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => () => { clearTimeout(ringTimer.current); clearTimeout(lastTap.current?.timer); }, []);
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") { e.preventDefault(); onClose(); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // The cover's frame, drawn the way the editor draws it, fit into the stage.
  const natural = img ? { w: img.naturalWidth, h: img.naturalHeight } : null;
  const place = natural && hasCarousel(item) ? carouselPlace(item, null, natural, natural) : null;
  const aspect = place ? place.frameA : natural ? natural.w / natural.h : 4 / 5;
  let cssW = 0, cssH = 0;
  if (box) { cssW = Math.min(box.w, box.h * aspect); cssH = cssW / aspect; }
  const dpr = Math.min(2.5, typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1);
  const W = Math.max(1, Math.round(cssW * dpr)), H = Math.max(1, Math.round(cssH * dpr));
  useEffect(() => {
    const c = canvas.current;
    if (!c || !img || !cssW) return;
    c.width = W; c.height = H;
    drawCover(c.getContext("2d"), { ...item, extraTexts: [], imageEdit: { ...(item.imageEdit || {}), strokes } }, img, W, H,
      { quoteOn: false, src: place?.src || null, bars: place?.bars || null });
    const o = overlay.current;
    if (o) { o.width = W; o.height = H; }
  }, [img, strokes, W, H]); // eslint-disable-line react-hooks/exhaustive-deps

  // Where a finger is, as percents of the photo (the frame's on-screen box already has the zoom in it).
  const pctAt = (x, y) => {
    const r = frame.current.getBoundingClientRect();
    const c = (v) => Math.min(100, Math.max(0, v));
    return [c(((x - r.left) / r.width) * 100), c(((y - r.top) / r.height) * 100)];
  };
  const drawLive = (points, ghost = false) => {
    const o = overlay.current;
    if (!o) return;
    const g = o.getContext("2d");
    g.clearRect(0, 0, o.width, o.height);
    if (!points?.length) return;
    const { width } = strokeLook({ ...brush }, o.width, o.height);
    g.strokeStyle = g.fillStyle = ghost ? "rgba(255, 255, 255, 0.35)" : "rgba(255, 255, 255, 0.5)";
    g.lineCap = "round"; g.lineJoin = "round"; g.lineWidth = width;
    const pts = points.map(([x, y]) => [(x * o.width) / 100, (y * o.height) / 100]);
    if (pts.length === 1) { g.beginPath(); g.arc(pts[0][0], pts[0][1], width / 2, 0, Math.PI * 2); g.fill(); return; }
    g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
    for (const p of pts.slice(1)) g.lineTo(p[0], p[1]);
    g.stroke();
  };
  const commit = (points) => {
    if (!points?.length) return;
    setStrokes((s) => [...s, { kind: brush.kind, size: brush.size, strength: brush.strength, points: points.map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]) }]);
    drawLive(null);
  };
  const fromMiddle = (p) => {
    const r = stage.current.getBoundingClientRect();
    return { x: p.x - (r.left + r.width / 2), y: p.y - (r.top + r.height / 2) };
  };

  const down = (e) => {
    if (!img) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.current.size === 1) {
      settled.current = true;
      live.current = { id: e.pointerId, points: [pctAt(e.clientX, e.clientY)], x: e.clientX, y: e.clientY, t: Date.now(), moved: false };
      drawLive(live.current.points);
    } else if (ptrs.current.size === 2) {
      live.current = null; // a second finger: it was a pinch, not a stroke
      drawLive(null);
      settled.current = false;
      const [a, b] = [...ptrs.current.values()];
      pinch.current = { a: fromMiddle(a), b: fromMiddle(b), ...view };
    }
  };
  const move = (e) => {
    if (!ptrs.current.has(e.pointerId)) return;
    ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current && ptrs.current.size >= 2) {
      const [a, b] = [...ptrs.current.values()];
      setView(clampPan(pinchTo(pinch.current, fromMiddle(a), fromMiddle(b)), cssW, cssH));
      return;
    }
    const l = live.current;
    if (!l || l.id !== e.pointerId) return;
    if (!l.moved && Math.hypot(e.clientX - l.x, e.clientY - l.y) < MOVE_PX) return;
    l.moved = true;
    const p = pctAt(e.clientX, e.clientY), last = l.points[l.points.length - 1];
    if (Math.hypot(p[0] - last[0], p[1] - last[1]) < 0.25) return;
    if (l.points.length < 400) l.points.push(p);
    drawLive(l.points);
  };
  const up = (e) => {
    if (!ptrs.current.has(e.pointerId)) return;
    ptrs.current.delete(e.pointerId);
    if (pinch.current && ptrs.current.size < 2) pinch.current = null;
    const l = live.current;
    if (!l || l.id !== e.pointerId) return;
    live.current = null;
    if (!settled.current) { drawLive(null); return; }
    if (l.moved) { commit(l.points); return; }
    // A tap paints a dot. Two quick taps while zoomed go back to the whole photo instead, and paint nothing.
    const zoomed = view.scale > 1.01, now = Date.now(), prev = lastTap.current;
    if (zoomed && prev && now - prev.t < TAP_MS && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < TAP_PX) {
      clearTimeout(prev.timer);
      lastTap.current = null;
      drawLive(null);
      setView({ scale: 1, tx: 0, ty: 0 });
      return;
    }
    const dot = l.points.slice(0, 1);
    if (zoomed) {
      drawLive(dot, true);
      lastTap.current = { t: now, x: e.clientX, y: e.clientY, timer: setTimeout(() => { lastTap.current = null; commit(dot); }, TAP_MS) };
    } else {
      lastTap.current = { t: now, x: e.clientX, y: e.clientY, timer: null };
      commit(dot);
    }
  };
  const cancel = (e) => {
    ptrs.current.delete(e.pointerId);
    if (ptrs.current.size < 2) pinch.current = null;
    if (live.current?.id === e.pointerId) { live.current = null; drawLive(null); }
  };

  const showRing = () => {
    setRing(true);
    clearTimeout(ringTimer.current);
    ringTimer.current = setTimeout(() => setRing(false), 700);
  };
  const ringPx = cssW ? (strokeLook(brush, cssW, cssH).width) * view.scale : 0;
  const pct = (v, lo, hi) => `${((v - lo) / (hi - lo)) * 100}%`;
  return (
    <div className="drawView" role="dialog" aria-modal="true" aria-labelledby="drawTitle">
      <div className="drawHead">
        <button type="button" className="iconBtn" onClick={onClose} aria-label="Leave without these strokes"><Icon name="close" /></button>
        <h2 id="drawTitle">Draw</h2>
        <button type="button" className="iconBtn" onClick={() => setStrokes((s) => s.slice(0, -1))} disabled={!strokes.length} aria-label="Undo the last stroke"><Icon name="undo" /></button>
        <button type="button" className="drawDone" onClick={() => onDone(strokes)}>Done</button>
      </div>
      <div className="drawStage" ref={stage} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel}
        onContextMenu={(e) => e.preventDefault()}>
        {failed && <p className="hint drawNote" role="alert">The photo didn't load. Close Draw and try again.</p>}
        {!img && !failed && <p className="hint drawNote">Loading the photo.</p>}
        {img && cssW > 0 && (
          <div className="drawFrame" ref={frame}
            style={{ width: cssW, height: cssH, transform: `translate(${view.tx}px, ${view.ty}px) scale(${view.scale})` }}>
            <canvas ref={canvas} className="drawCanvas" role="img" aria-label="The cover photo. Paint with one finger, pinch with two." />
            <canvas ref={overlay} className="drawCanvas drawLive" aria-hidden="true" />
          </div>
        )}
        {ring && ringPx > 0 && <span className="drawRing" aria-hidden="true" style={{ width: ringPx, height: ringPx }} />}
      </div>
      <div className="drawTools">
        <div className="drawKinds" role="radiogroup" aria-label="Brush">
          {[["mosaic", "Mosaic"], ["blur", "Blur"]].map(([k, name]) => (
            <button type="button" key={k} role="radio" aria-checked={brush.kind === k} className={brush.kind === k ? "on" : ""} onClick={() => setBrush({ kind: k })}>
              <Icon name={k} size={20} /> {name}
            </button>
          ))}
        </div>
        <label className="drawSlider">
          <span>Size</span>
          <input type="range" min="1" max="30" step="0.5" value={brush.size} style={{ "--pct": pct(brush.size, 1, 30) }}
            onChange={(e) => { setBrush({ size: Number(e.target.value) }); showRing(); }} aria-valuetext={`${brush.size}`} />
          <output>{Math.round(brush.size)}</output>
        </label>
        <label className="drawSlider">
          <span>Strength</span>
          <input type="range" min="0" max="100" value={Math.round(brush.strength * 100)} style={{ "--pct": pct(brush.strength, 0, 1) }}
            onChange={(e) => setBrush({ strength: Number(e.target.value) / 100 })} aria-valuetext={`${Math.round(brush.strength * 100)}%`} />
          <output>{Math.round(brush.strength * 100)}</output>
        </label>
        <p className="hint drawHint" role="status" aria-live="polite">
          {added > 0 ? `${added} ${added === 1 ? "stroke" : "strokes"} so far. Done keeps them.` : "Paint with one finger. Pinch with two to zoom, and double tap to see it all."}
        </p>
      </div>
    </div>
  );
}
