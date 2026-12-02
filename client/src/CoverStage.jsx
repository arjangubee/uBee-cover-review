import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import ReelSafeZone from "./ReelSafeZone.jsx";
import CoverCanvas from "./CoverCanvas.jsx";
import Icon from "./icons.jsx";
import { STYLE_DEFAULTS, rewrapWidth, textHitBoxes } from "./renderCover.js";
import { SNAP_PX, guidesFor, snap, snapGuidesOn } from "./snapGuides.js";
import { SWIPE, WHEEL, buzzesMidDrag, flyFor, haptic, progressFor, releaseFor, stampFor, tiltFor, velocityOf, wheelStep } from "./swipe.js";

// The stage: a 4:5 frame like a post, and the cover on it is a card (1.34.0, Arjang: swipe like Tinder). Drag it right
// to approve, left to pass: it tilts with the finger, a big heart or X shows on it, and the next cover waits underneath.
// Her carousel photos sit on the same card: a tap on the right third of the photo's window shows the next one, the left
// third the one before, black bars included (1.40.0 part 26, the creator's ask, room #1686). The bars sit in their own
// strip above the photo, never on it, and holding the strip scrubs: her finger's place picks the photo. While she edits, only the photo she's editing shows (the cover, or since
// 1.20.0 the carousel photo she was on): tap a text box to pick it, drag it to move it, and on the cover the Face mosaic
// boxes can be dragged and resized right on the photo. On a computer, a click on the photo away from the text closes
// the editor.

const measureCtx = typeof document !== "undefined" ? document.createElement("canvas").getContext("2d") : null;
const TAP = 10; // a press that moves less than this many pixels is a tap (8 until part 66: a thumb's wiggle read as a swipe)
const FREE = 3; // a drag past this many pixels lets the box leave the safe rectangle for this session (1.13.8)
const HOLD_MS = 320; // a press held this long on a text box lifts it for placing (1.20.0, Big Edit item 9)
// A hold away from the text, to move the photo in its frame or swap the bars (part 67), is a real long press since part 84
// (Arjang Dec 2), so a thumb resting on the photo before it scrolls doesn't pick the photo up.
const PHOTO_HOLD_MS = 550;
const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
// A swipe down (part 76, Arjang #2267; a swipe up in part 68): past this many px, or a quick flick down, letting go draws a
// new layout. The card follows at PULL of the finger, so it feels held back.
// Part 80 (Arjang Dec 1 item 5: scrolling must never lock): part 76 kept every up-and-down touch on the card whenever the
// photo's top edge sat at the top of the screen, and a scroll that came to rest near there was pulled to it, so a drag on
// the photo often scrolled by hand with no glide, or not at all. Now the page always scrolls the page's own way, and a
// swipe down randomizes only from the top of the page, where a drag down has nothing to scroll (a pull to randomize).
const PULL_SWIPE = 60, PULL = 0.35;
const pageAtTop = () => (window.scrollY || document.scrollingElement?.scrollTop || 0) <= 0;

// The next cover, drawn under the card so a swipe uncovers it. It only shows while a card is moving.
const UnderCard = memo(function UnderCard({ item, quoteOn, maxW, maxH, story, safe }) {
  return <CoverCanvas item={item} quoteOn={quoteOn} maxW={maxW} maxH={maxH} story={story} safe={safe} />;
});

export default function CoverStage({
  item, quoteOn, slides, slide, setSlide, story, editing, editSlide = null, activeBox, onStartEdit, onSelectBox, onMoveBox,
  pickMode, onPick, onMosaicsChange, onDrawn, onZoom, zoomRef, onTapOff, free = null, onFree, onMoveText, onDropText,
  under = null, underQuoteOn = false, swipe = null, swipeRef = null, reelSafe = null, onRecropMove = null, onRecrop = null, onBarSwap = null,
  onSwipeDown = null, maxH = null, keepFocus = false,
}) {
  const stageRef = useRef(null);
  const canvasRef = useRef(null);
  const [stageW, setStageW] = useState(390);
  const total = 1 + slides.length;
  const single = editing || total === 1; // Story view steps through the carousel too, as the reel (1.40.0 part 44)
  // The deck holds each text box inside the safe rectangle until she drags it (1.13.8); the story view never does.
  const safe = !story;

  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return undefined;
    setStageW(el.clientWidth || 390);
    if (typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(([e]) => { if (e.contentRect.width) setStageW(e.contentRect.width); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // The Reel fills the width at 9:16, with no bars down the sides (1.40.0 part 60, Arjang Nov 29 item 26). Post stays 4:5.
  // Part 68 (Arjang Nov 29, 12:38 PM, second list item 7): on a phone the screen holds the top bar down to the icon row
  // with a sliver to spare, so the stage gives up height when the screen is short. The photo fits inside it.
  const naturalH = Math.round(story ? (stageW * 16) / 9 : (stageW * 5) / 4);
  const stageH = maxH && maxH > 200 ? Math.min(naturalH, Math.round(maxH)) : naturalH;
  const slideW = stageW; // every slide pages full width, like a carousel post
  // A tap shows the next photo or the one before (1.34.0, like Tinder: a sideways drag is a swipe now). The steppers
  // under the cover and Shift+arrow keys move it too.
  const stepSlide = (d) => setSlide((s) => Math.max(0, Math.min(total - 1, s + d)));
  // Left third back, right third on, the middle third nothing (part 26).
  const sideOf = (x, w) => (x < w / 3 ? -1 : x > (2 * w) / 3 ? 1 : 0);
  // A tap on the black around the photo moves too (part 26): the press didn't land on the photo, so its own handler
  // never saw it. Measured across the whole window.
  const barDown = useRef(null);
  const barTap = (e) => {
    const d0 = barDown.current;
    barDown.current = null;
    if (!d0 || Math.hypot(e.clientX - d0.x, e.clientY - d0.y) > TAP) return; // a swipe, not a tap
    // Only the black around a photo: the photo's own press already moved it.
    if (editing || single || total < 2 || !(e.target === e.currentTarget || e.target.classList?.contains("slideItem"))) return;
    const box = stageRef.current?.getBoundingClientRect();
    if (!box) return;
    const d = sideOf(e.clientX - box.left, box.width);
    if (d) stepSlide(d);
  };
  // The strip above the photo (part 26): a tap picks a photo, and a hold scrubs, each photo showing as her finger
  // passes it, in order.
  const scrub = useRef(null);
  const stripAt = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(total - 1, Math.floor(((e.clientX - box.left) / Math.max(1, box.width)) * total)));
  };
  const stripDown = (e) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const at = stripAt(e);
    scrub.current = { at };
    setSlide(at);
  };
  const stripMove = (e) => {
    if (!scrub.current) return;
    const at = stripAt(e);
    if (at !== scrub.current.at) { scrub.current.at = at; setSlide(at); navigator.vibrate?.(4); }
  };
  const stripUp = () => { scrub.current = null; };

  // Pointer work on a photo, the cover or a carousel photo (slideAt): tap to edit, drag a box, pick a color, and outside
  // the editor hold a box to lift it and place it (1.20.0, Big Edit item 9).
  const press = useRef(null);
  const dropNow = useRef(null);
  const [lift, setLift] = useState(null); // the box held up for placing: { index, slideAt }
  useEffect(() => () => clearTimeout(press.current?.timer), []);
  // Snap guides (1.24.0, Arjang #1083): the line(s) the dragged text sits on, { slideAt, x, y }, or null.
  const [guide, setGuide] = useState(null);
  const snapPos = useRef({ x: 0, y: 0 }).current, snapOut = useRef({}).current;
  useEffect(() => {
    const off = () => { if (document.hidden) { setGuide(null); if (press.current) press.current.gx = press.current.gy = null; } };
    document.addEventListener("visibilitychange", off);
    return () => document.removeEventListener("visibilitychange", off);
  }, []);
  // While a box is lifted, dragged or pinched, or a photo is moved in its frame, her finger is the stage's and the page
  // never scrolls under it. Every other touch on the photo scrolls the page as usual, in the editor too (part 80, Arjang
  // Dec 1 item 5: the user is never locked). The check reads the press as it is, so it can't get stuck on.
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return undefined;
    const hold = (e) => {
      const p = press.current;
      if (p) p.multi = e.touches.length > 1; // a two-finger drag doesn't snap
      if (p?.recrop && e.touches.length === 1) recropAxis(p, e.touches[0].clientX - p.x0, e.touches[0].clientY - p.y0);
      if (p && (p.lifted || p.drag || p.pinch || p.recrop) && e.cancelable) e.preventDefault();
    };
    el.addEventListener("touchmove", hold, { passive: false });
    // A new first finger means every earlier touch has lifted, so a press still open from one (its lift never arrived) is
    // over. It never blocks the page again (part 84, Arjang Dec 2: scrolling stopped after holding the photo).
    const fresh = (e) => {
      const p = press.current;
      if (e.touches.length !== 1 || !p || performance.now() - p.at < 80) return;
      dropNow.current?.(p);
    };
    el.addEventListener("touchstart", fresh, { passive: true, capture: true });
    // While she composes (part 73), a tap on the photo selects, moves or pinches text without taking the focus from the
    // text, so the keyboard stays up. Part 80: kept at the tap's end instead of its start, so a drag still scrolls.
    const keep = (e) => { if (keepRef.current && e.cancelable) e.preventDefault(); };
    el.addEventListener("touchend", keep, { passive: false });
    // A press whose element went away mid-press (a redraw, a new cover) never hears its finger lift: forget it then, so the
    // next touch isn't taken for a second finger.
    const ended = (e) => { const p = press.current; if (p && p.id === e.pointerId) { clearTimeout(p.timer); press.current = null; } };
    window.addEventListener("pointerup", ended);
    window.addEventListener("pointercancel", ended);
    return () => {
      el.removeEventListener("touchmove", hold); el.removeEventListener("touchend", keep); el.removeEventListener("touchstart", fresh, { capture: true });
      window.removeEventListener("pointerup", ended); window.removeEventListener("pointercancel", ended);
    };
  }, []);
  const keepRef = useRef(keepFocus);
  keepRef.current = keepFocus;
  const boxesAt = (cssW, cssH, slideAt) => (measureCtx ? textHitBoxes(item, cssW, cssH, measureCtx, quoteOn, { safe, free, slideAt }) : []);
  function hitAt(x, y, cssW, cssH, slideAt) {
    if (!measureCtx) return null;
    const boxes = boxesAt(cssW, cssH, slideAt);
    const pad = 10;
    const hit = boxes.reverse().find((b) => x >= b.left - pad && x <= b.right + pad && y >= b.top - pad && y <= b.bottom + pad);
    return hit ? hit.index : null;
  }
  // 1.40.0 part 57 (Arjang Nov 29 item 11): the safe zone never holds a block back. Its edges are snap lines (on a 9:16
  // photo), like the margins, the thirds and the center, and she can drag past every one of them.
  function grab(p, cssW, cssH, slideAt) {
    const b = boxesAt(cssW, cssH, slideAt).find((bx) => bx.index === p.hit);
    if (!b) return;
    Object.assign(p, { halfW: b.halfW, halfH: b.halfH,
      snapOn: snapGuidesOn(), guides: null, gx: null, gy: null, slideAt, cssW, cssH,
      // a box re-wraps narrower to follow a drag: landscape (1.27.0), every ratio (1.29.0). A box at its exact size
      // (part 57) keeps its rows: it goes where she puts it, past the edge if she wants.
      w0: b.exact ? null : b.textWidth, w: null });
  }
  // Two fingers on a text box (1.35.0, Arjang Nov 26) pinch it bigger or smaller, and move it with them: in the editor
  // the second finger joins a press on a box; outside it, two fingers on a box lift it at once. Since part 57 the size has
  // no upper limit (Arjang Nov 29 item 7), and the floor is 8.
  const sizeOf = (index) => {
    const b = index === -1 ? item : (item.extraTexts || [])[index];
    return Number(b?.fontSize) || STYLE_DEFAULTS.fontSize;
  };
  function startPinch(p, e, cssW, cssH, slideAt) {
    const b = boxesAt(cssW, cssH, slideAt).find((bx) => bx.index === p.hit);
    const r = e.currentTarget.getBoundingClientRect();
    const s0 = sizeOf(p.hit);
    p.pinch = { id: e.pointerId, x: e.clientX, y: e.clientY, d0: Math.max(12, Math.hypot(e.clientX - p.cx, e.clientY - p.cy)), s0,
      lo: Math.min(8, s0), hi: Infinity, mid0: { x: (e.clientX + p.cx) / 2, y: (e.clientY + p.cy) / 2 },
      c0: b ? { x: (b.centerX * r.width) / cssW, y: (b.centerY * r.height) / cssH } : { x: p.cx - r.left, y: p.cy - r.top } };
    if (p.gx || p.gy) { p.gx = p.gy = null; setGuide(null); }
  }
  function applyPinch(p, e, slideAt) {
    const q = p.pinch, r = e.currentTarget.getBoundingClientRect();
    const d = Math.hypot(q.x - p.cx, q.y - p.cy);
    const size = Math.round(Math.min(q.hi, Math.max(q.lo, (q.s0 * d) / q.d0)));
    const mid = { x: (q.x + p.cx) / 2, y: (q.y + p.cy) / 2 };
    const h = Math.round(Math.min(100, Math.max(0, ((q.c0.x + mid.x - q.mid0.x) / r.width) * 100)));
    const v = Math.round(Math.min(100, Math.max(0, ((q.c0.y + mid.y - q.mid0.y) / r.height) * 100)));
    if (!p.freed) { p.freed = true; onFree?.(p.hit); }
    p.moved = true;
    if (!p.lifted) onMoveBox(p.hit, h, v, null, size);
    else { p.placed = true; onMoveText(p.hit, h, v, slideAt, null, size); }
  }
  // A press that's over (its finger lifted where the stage couldn't hear it): whatever it held goes back to rest, a photo
  // moved in its frame stays where it was put (part 84).
  function dropPress(p) {
    clearTimeout(p.timer);
    if (press.current === p) press.current = null;
    if (p.gx || p.gy) setGuide(null);
    if (p.lifted) setLift(null);
    if (p.recrop) endRecrop(p);
    if (p.placed) onDropText?.();
  }
  dropNow.current = dropPress; // the touch listener below lives across renders, so it calls this one
  // Moving the photo in its frame follows only the way it can move (part 84). If the photo can only go side to side and
  // the first move is up or down (or the other way round), the move is the page's: the photo lets go and the page scrolls.
  function recropAxis(p, dx, dy) {
    const r = p.recrop;
    if (!r || r.axis || Math.hypot(dx, dy) < 6) return;
    const sideways = Math.abs(dx) > Math.abs(dy);
    const can = sideways ? r.w - r.src.w > 1 : r.h - r.src.h > 1;
    if (can) { r.axis = sideways ? "x" : "y"; return; }
    p.recrop = null;
    p.drag = false;
    p.moved = true; // not a tap either
  }
  // Holds away from the text (1.40.0 part 67, Arjang Nov 29, 12:38 PM items 1 and 2). On a photo cropped to the carousel's
  // frame, a hold picks the photo up and a drag moves it inside the frame. On the bars around a photo shown whole, a hold
  // in the middle third swaps them between black and white, for every photo in the carousel.
  function holdAway(p, el, cssW, cssH, slideAt, place) {
    if (editing || story || !place || p.hit != null) return;
    const inBars = (() => {
      const b = place.bars;
      if (!b || p.x < cssW / 3 || p.x > (2 * cssW) / 3) return false;
      const top = b.y * cssH, bottom = (b.y + b.h) * cssH;
      return p.y < top || p.y > bottom;
    })();
    if (!inBars && !place.src) return;
    p.timer = setTimeout(() => {
      if (press.current !== p || p.moved) return;
      navigator.vibrate?.(10);
      if (inBars) { p.done = true; onBarSwap?.(); return; }
      const slideNow = slideAt === null ? null : (item.slides || [])[slideAt];
      p.recrop = { slideAt, src: place.src, w: p.natural.w, h: p.natural.h, f0: { ...((slideNow ? slideNow.focus : item.coverFocus) || { x: 0.5, y: 0.5 }) } };
      p.drag = true; // the swipe lets go of this press
      try { el.setPointerCapture?.(p.id); } catch { /* the pointer may be gone already */ }
    }, PHOTO_HOLD_MS); // from here the stage's touchmove check keeps the page still (part 80), on the way the photo can move
  }
  function recropAt(p, e, cssW, cssH) {
    const r = p.recrop, s = r.src;
    const k = s.w / cssW; // photo pixels per screen pixel
    const left = s.x - (e.clientX - p.x0) * k, top = s.y - (e.clientY - p.y0) * k;
    const fx = r.w - s.w > 1 ? Math.min(1, Math.max(0, left / (r.w - s.w))) : 0.5;
    const fy = r.h - s.h > 1 ? Math.min(1, Math.max(0, top / (r.h - s.h))) : 0.5;
    r.f = { x: Math.round(fx * 1000) / 1000, y: Math.round(fy * 1000) / 1000 };
    onRecropMove?.(r.slideAt, r.f);
  }
  function endRecrop(p) {
    const r = p.recrop;
    if (r?.f) onRecrop?.(r.slideAt, r.f0, r.f);
  }
  const pointer = (cssW, cssH, slideAt = null, place = null, natural = null) => ({
    onPointerDown(e) {
      if (keepRef.current) e.preventDefault(); // the focus stays in the composer's text (part 73)
      let p0 = press.current;
      // A new first finger (isPrimary) means the earlier press is over, even if its lift never reached us (part 84).
      if (p0 && p0.id !== e.pointerId && e.isPrimary && performance.now() - p0.at > 80) { dropPress(p0); p0 = null; }
      if (p0 && p0.id !== e.pointerId) {
        // A second finger: only on a text box she's moving or holding, and only one pinch at a time.
        if (p0.pinch || p0.hit == null || p0.mouse || pickMode || e.pointerType === "mouse") return;
        if (!p0.drag) {
          if (editing || !onMoveText || p0.moved) return;
          clearTimeout(p0.timer); // two fingers on the box lift it right away
          p0.lifted = true;
          p0.drag = true;
          try { e.currentTarget.setPointerCapture?.(p0.id); } catch { /* the first finger may be gone already */ }
          grab(p0, cssW, cssH, slideAt);
          setLift({ index: p0.hit, slideAt });
        }
        try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch { /* the pointer may be gone already */ }
        startPinch(p0, e, cssW, cssH, slideAt);
        return;
      }
      const r = e.currentTarget.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      const hit = hitAt(x, y, cssW, cssH, slideAt);
      // In the editor a press on any text box picks it and drags it at once (1.20.0, Big Edit item 9).
      const p = { id: e.pointerId, x0: e.clientX, y0: e.clientY, cx: e.clientX, cy: e.clientY, x, y, hit, moved: false, mouse: e.pointerType === "mouse",
        drag: editing && !pickMode && hit != null, lifted: false, natural, at: performance.now() };
      press.current = p;
      if (hit == null && natural) holdAway(p, e.currentTarget, cssW, cssH, slideAt, place); // part 67
      if (p.drag) {
        e.currentTarget.setPointerCapture?.(e.pointerId);
        if (hit !== activeBox) onSelectBox(hit);
        grab(p, cssW, cssH, slideAt);
      } else if (!editing && hit != null && onMoveText) {
        // Outside the editor a held box lifts: her thumb places it and letting go saves the spot. A tap still opens the editor.
        const el = e.currentTarget, id = e.pointerId;
        p.timer = setTimeout(() => {
          if (press.current !== p || p.moved) return;
          p.lifted = true;
          p.drag = true;
          try { el.setPointerCapture?.(id); } catch { /* the pointer may be gone already */ }
          grab(p, cssW, cssH, slideAt);
          navigator.vibrate?.(10);
          setLift({ index: hit, slideAt });
        }, HOLD_MS);
      }
    },
    onPointerMove(e) {
      const p = press.current;
      if (!p) return;
      if (p.pinch) {
        if (e.pointerId === p.pinch.id) { p.pinch.x = e.clientX; p.pinch.y = e.clientY; } else if (e.pointerId === p.id) { p.cx = e.clientX; p.cy = e.clientY; } else return;
        applyPinch(p, e, slideAt);
        return;
      }
      if (e.pointerId !== p.id || p.pinched) return; // after a pinch the box stays where the fingers left it
      if (p.recrop) recropAxis(p, e.clientX - p.x0, e.clientY - p.y0); // part 84: only the way it can move
      if (p.recrop) { p.moved = true; recropAt(p, e, cssW, cssH); return; } // part 67: the photo moves in its frame
      p.cx = e.clientX; p.cy = e.clientY;
      if (Math.abs(e.clientX - p.x0) > TAP || Math.abs(e.clientY - p.y0) > TAP) { p.moved = true; if (!p.lifted) clearTimeout(p.timer); }
      if (!p.drag) return;
      if (!p.freed && Math.hypot(e.clientX - p.x0, e.clientY - p.y0) > FREE) { p.freed = true; onFree?.(p.hit); }
      const r = e.currentTarget.getBoundingClientRect();
      let x = e.clientX - r.left, y = e.clientY - r.top;
      // Snap guides, in screen px so they hold at any size and zoom. Alt/Option or a second finger lets the text go free.
      let gx = null, gy = null;
      if (p.snapOn && p.halfW != null && !e.altKey && !p.multi) {
        if (!p.guides) {
          p.guides = guidesFor(r.width, r.height);
          p.bounds = { halfW: (p.halfW * r.width) / p.cssW, halfH: (p.halfH * r.height) / p.cssH };
        }
        snapPos.x = x; snapPos.y = y;
        snap(snapPos, p.bounds, p.guides, SNAP_PX, snapOut);
        x = snapOut.x; y = snapOut.y; gx = snapOut.xGuide; gy = snapOut.yGuide;
      }
      // A drag past where the block's edge meets the photo's edge re-wraps it narrower instead of stopping (1.27.0, Quill
      // #1145; every ratio since 1.29.0, Quill #1212), down to 38%, so the center keeps following her. The photo's own frame
      // is the hard edge; the safe zone stays a magnet (crossing locks), never a wall.
      if (p.w0) p.w = rewrapWidth((x * p.cssW) / r.width, p.halfW, p.w0, 0, p.cssW);
      if (gx !== p.gx || gy !== p.gy) {
        if (!p.mouse && ((gx && gx !== p.gx) || (gy && gy !== p.gy))) navigator.vibrate?.(8); // one light tick per snap
        p.gx = gx; p.gy = gy;
        setGuide(gx || gy ? { slideAt, x: gx ? gx.id : null, y: gy ? gy.id : null } : null);
      }
      const h = Math.min(100, Math.max(0, (x / r.width) * 100));
      const v = Math.min(100, Math.max(0, (y / r.height) * 100));
      const hx = gx ? Math.round(h * 1000) / 1000 : Math.round(h), vy = gy ? Math.round(v * 1000) / 1000 : Math.round(v);
      // Back toward the middle in the same drag, the box widens again, never past the width it started this drag with.
      const w = p.w0 ? (p.w ?? p.w0) : null;
      if (!p.lifted) onMoveBox(p.hit, hx, vy, w);
      else if (p.moved) { p.placed = true; onMoveText(p.hit, hx, vy, slideAt, w); } // past a tap's wiggle
    },
    onPointerUp(e) {
      const p = press.current;
      if (!p) return;
      if (p.pinch && e.pointerId === p.pinch.id) { p.pinch = null; p.pinched = true; return; } // the first finger finishes it
      if (e.pointerId !== p.id) return;
      press.current = null;
      clearTimeout(p.timer);
      if (p.gx || p.gy) setGuide(null);
      if (p.lifted) setLift(null);
      if (p.recrop) { endRecrop(p); return; } // part 67
      if (p.done) return; // the hold already did its thing (the bars' color)
      if (p.placed) { onDropText?.(); return; } // placed: the editor stays closed
      if (p.moved) return; // a lift let go without moving is still a tap (1.13.6): it opens the editor
      if (pickMode) return sampleColor(p.x, p.y, cssW);
      // A click away from the text closes the editor on a computer (1.20.0, Big Edit item 3). A tap on a phone doesn't:
      // there her thumb often lands just off the text while she works. Outside the editor, a tap away from the text
      // shows the next carousel photo on the right half and the one before on the left half (1.34.0, like Tinder).
      // Part 66 (Arjang Nov 29, 12:38 PM item 14): outside the editor a tap on the left or right third of a carousel or a
      // reel always moves, even on the text (hero text covers most of the photo now). The text opens from the middle third.
      if (!editing && !single && total > 1 && sideOf(p.x, cssW)) { stepSlide(sideOf(p.x, cssW)); return; }
      if (p.hit == null) {
        if (editing) { if (p.mouse) onTapOff?.(); return; }
        if (!single && total > 1) { const d = sideOf(p.x, cssW); if (d) stepSlide(d); } // the middle third does nothing
        return;
      }
      if (editing) onSelectBox(p.hit);
      else onStartEdit(p.hit, slideAt);
    },
    onPointerCancel(e) {
      const p = press.current;
      if (!p) return;
      if (p.pinch && e.pointerId === p.pinch.id) { p.pinch = null; p.pinched = true; return; }
      if (e.pointerId !== p.id) return;
      press.current = null;
      clearTimeout(p.timer);
      if (p.gx || p.gy) setGuide(null);
      if (p.lifted) setLift(null);
      if (p.recrop) endRecrop(p); // part 67: it stays where she had it
      if (p.placed) onDropText?.(); // it stays where she had it
    },
  });

  function sampleColor(x, y, cssW) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const scale = canvas.width / cssW;
    try {
      const [r, g, b] = canvas.getContext("2d").getImageData(Math.round(x * scale), Math.round(y * scale), 1, 1).data;
      onPick(`#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`.toUpperCase());
    } catch {
      onPick(null);
    }
  }

  // ---------- The swipe (1.34.0, Arjang: exactly like Tinder) ----------
  // The card follows her finger and tilts the way a card held at that spot swings. A heart (right) or an X (left) shows
  // on it, faint at first, then solid and bigger once letting go would send it, with a tap of the phone at that moment.
  // Let go past that line, or flick it, and the card flies off and the decision is made; short of it, it springs back,
  // and she can catch it again on the way. What flies off is a copy, so the next cover, drawn underneath the whole time,
  // is hers to swipe the moment it's uncovered. Everything that moves during a drag is set on the elements directly, so
  // React never redraws the cover mid-gesture.
  const cardRef = useRef(null);
  const stampsRef = useRef(null);
  const likeRef = useRef(null);
  const nopeRef = useRef(null);
  const ghostsRef = useRef(null); // the copies of sent cards, flying off
  const gesture = useRef(null); // a press on the card that may turn into a swipe
  const lastGrab = useRef(null); // where the last swipe held the card, to catch it again as it springs back
  const flight = useRef(null); // the card on its way back, or the cover it's waiting on: { timer, back } or { id, waiting, timer }
  const modeRef = useRef("idle");
  const [mode, setModeState] = useState("idle"); // idle | drag | fly | swap | enter
  const setMode = (m) => { modeRef.current = m; setModeState(m); };
  const [flying, setFlying] = useState(0); // copies still flying off
  const [frozenUnder, setFrozenUnder] = useState(null); // { item, quoteOn }: the cover underneath, held still while a card moves
  const freeze = () => setFrozenUnder({ item: under, quoteOn: underQuoteOn });
  const [drawnHere, setDrawnHere] = useState(null);
  const drawnRef = useRef(null);
  const drawn = useCallback((id) => { drawnRef.current = id; setDrawnHere(id); onDrawn?.(id); }, [onDrawn]);
  const canSwipe = Boolean(swipe) && !editing && !pickMode;
  const swipeDownOn = canSwipe && Boolean(onSwipeDown);
  const swipeNow = useRef(swipe);
  swipeNow.current = swipe;
  const timers = useRef(new Set());
  const later = (fn, ms) => { const t = setTimeout(() => { timers.current.delete(t); fn(); }, ms); timers.current.add(t); return t; };
  useEffect(() => () => { clearTimeout(flight.current?.timer); timers.current.forEach(clearTimeout); }, []);

  function setCard(dx, dy, tilt, ms = 0, ease = "ease") {
    const el = cardRef.current;
    if (!el) return;
    el.style.transition = ms ? `transform ${ms}ms ${ease}` : "none";
    el.style.transform = dx || dy || tilt ? `translate3d(${dx}px, ${dy}px, 0) rotate(${tilt}deg)` : "";
  }
  function paintStamp(el, on, look, ms) {
    el.style.transition = ms ? `opacity ${ms}ms ease, transform ${ms}ms ease` : "none";
    el.style.opacity = on ? String(look.opacity) : "0";
    el.style.setProperty("--s", on ? String(look.scale) : "0.8");
  }
  function paintStamps(dir, p, ms = 0) {
    const look = stampFor(p);
    if (likeRef.current) paintStamp(likeRef.current, dir === 1, look, ms);
    if (nopeRef.current) paintStamp(nopeRef.current, dir === -1, look, ms);
  }
  // The heart and X sit on the photo itself, whatever its shape: measured while the card is still at rest.
  function placeStamps() {
    const card = cardRef.current, box = stampsRef.current;
    if (!card || !box) return;
    const media = card.querySelector(single ? ".stageSingle .coverWrap" : ".slideItem.current .coverWrap, .slideItem.current video");
    const c = card.getBoundingClientRect(), m = media ? media.getBoundingClientRect() : c;
    Object.assign(box.style, { left: `${m.left - c.left}px`, top: `${m.top - c.top}px`, width: `${m.width}px`, height: `${m.height}px` });
    box.style.setProperty("--mw", `${m.width}px`);
  }
  // Where the card is headed, for the swipe row's buttons. A card flying off hands the row back only if nothing newer
  // has taken it since.
  const lastIntent = useRef(null);
  const intent = (next) => { lastIntent.current = next; swipeNow.current?.onIntent?.(next); };

  function cardDown(e) {
    if (!canSwipe || gesture.current) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (drawnRef.current !== item.id) return; // the cover isn't on screen yet
    if (e.target.closest?.("button, a, input, textarea, select, .mosaicBox")) return;
    if (e.target.closest?.("video") && e.clientY > e.target.getBoundingClientRect().bottom - 56) return; // its play bar
    const el = cardRef.current, L = lastGrab.current, f = flight.current;
    if (modeRef.current === "drag" && f?.back && L) {
      // Caught on its way back: it stops where it is and follows her again from there. The press is the card's alone:
      // no tap, and no hold that lifts a text box.
      clearTimeout(f.timer);
      flight.current = null;
      if (press.current) { clearTimeout(press.current.timer); press.current = null; }
      const t = getComputedStyle(el).transform;
      let x = 0, y = 0;
      try { const m = new DOMMatrixReadOnly(t && t !== "none" ? t : undefined); x = m.m41; y = m.m42; } catch { /* from the middle */ }
      setCard(x, y, tiltFor(x, L.w, L.low));
      gesture.current = { ...L, id: e.pointerId, x0: e.clientX - x, y0: e.clientY - y, on: true, off: false, dx: x, dy: y, lead: 0, solid: false,
        itemId: item.id, samples: [{ t: e.timeStamp, x: e.clientX, y: e.clientY }] };
      try { el.setPointerCapture(e.pointerId); } catch { /* the pointer may be gone already */ }
      return;
    }
    if (modeRef.current !== "idle") return;
    const r = el.getBoundingClientRect();
    gesture.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, ox: e.clientX - r.left, oy: e.clientY - r.top, w: r.width, h: r.height,
      low: e.clientY - r.top > r.height / 2, on: false, off: false, dx: 0, dy: 0, lead: 0, solid: false, itemId: item.id,
      armed: swipeDownOn && pageAtTop(), // part 80: a swipe down counts only from the top of the page
      samples: [{ t: e.timeStamp, x: e.clientX, y: e.clientY }] };
  }
  function cardMove(e) {
    const g = gesture.current;
    if (!g || g.id !== e.pointerId || g.off) return;
    const dx = e.clientX - g.x0, dy = e.clientY - g.y0;
    if (!g.on && !g.down) {
      const p = press.current;
      if (p?.lifted || p?.drag) { g.off = true; return; } // she's placing a text box
      if (Math.abs(dx) < SWIPE.slop && Math.abs(dy) < SWIPE.slop) return;
      if (Math.abs(dx) < Math.abs(dy)) {
        // More up or down than sideways: the page's, to scroll. Part 80: at the top of the page a drag down has nothing to
        // scroll (no pull to refresh, part 77), so there it's the card's, and letting go past the line draws a new layout.
        if (!swipeDownOn || !g.armed || dy <= 0) { g.off = true; return; } // the page scrolls
        if (p) { clearTimeout(p.timer); p.moved = true; }
        g.down = true;
        try { cardRef.current.setPointerCapture(e.pointerId); } catch { /* the pointer may be gone already */ }
      }
    }
    if (g.down) {
      g.dy = dy;
      g.samples.push({ t: e.timeStamp, x: e.clientX, y: e.clientY });
      if (g.samples.length > 10) g.samples.shift();
      setCard(0, Math.max(0, dy) * PULL, 0);
      const ready = dy >= PULL_SWIPE;
      if (ready !== Boolean(g.pullReady)) { g.pullReady = ready; cardRef.current?.classList.toggle("pullReady", ready); if (ready && buzzesMidDrag()) haptic(); }
      return;
    }
    if (!g.on) {
      g.on = true;
      const held = press.current;
      if (held) { clearTimeout(held.timer); held.moved = true; } // no lift and no tap: this press is a swipe
      try { cardRef.current.setPointerCapture(e.pointerId); } catch { /* the pointer may be gone already */ }
      placeStamps();
      cardRef.current.style.transformOrigin = `${g.ox}px ${g.oy}px`;
      lastGrab.current = { ox: g.ox, oy: g.oy, w: g.w, h: g.h, low: g.low };
      freeze();
      setMode("drag");
    }
    g.dx = dx; g.dy = dy;
    g.samples.push({ t: e.timeStamp, x: e.clientX, y: e.clientY });
    if (g.samples.length > 10) g.samples.shift();
    setCard(dx, dy, tiltFor(dx, g.w, g.low));
    const dir = Math.sign(dx), p = progressFor(dx, g.w);
    paintStamps(dir, p);
    const lead = Math.abs(dx) >= SWIPE.lead ? dir : 0, solid = p >= 1;
    if (solid && !g.solid && buzzesMidDrag()) haptic(); // the heart or X turns solid and grows: letting go now sends it
    if (lead !== g.lead || solid !== g.solid) {
      g.lead = lead; g.solid = solid;
      intent(lead ? { dir: lead, solid, phase: "drag" } : null);
    }
  }
  function cardUp(e) {
    const g = gesture.current;
    if (!g || g.id !== e.pointerId) return;
    gesture.current = null;
    if (g.down) {
      const last = g.samples[g.samples.length - 1];
      const v = e.timeStamp - last.t > 80 ? { x: 0, y: 0 } : velocityOf(g.samples);
      const go = g.dy >= PULL_SWIPE || (g.dy >= SWIPE.flickMin && v.y >= SWIPE.flick);
      pullBack();
      if (go && g.itemId === item.id) { if (!buzzesMidDrag()) haptic(); onSwipeDown?.(); }
      return;
    }
    if (!g.on) return; // a tap or a scroll: the photo's own press handles it
    if (press.current) { clearTimeout(press.current.timer); press.current = null; }
    // A flick's speed is the finger's while it moved; one that stopped before lifting doesn't flick.
    const last = g.samples[g.samples.length - 1];
    const v = e.timeStamp - last.t > 80 ? { x: 0, y: 0 } : velocityOf(g.samples);
    let dir = releaseFor(g.dx, v.x, g.w);
    if (dir && (g.itemId !== item.id || swipeNow.current?.canSend?.(dir) === false)) dir = 0;
    if (dir) {
      if (!buzzesMidDrag()) haptic(); // an iPhone taps as the card goes: it can't mid-drag
      send(dir, { dx: g.dx, dy: g.dy, vx: v.x, vy: v.y, w: g.w, h: g.h, tilt: tiltFor(g.dx, g.w, g.low) });
    } else springBack();
  }
  function cardCancel(e) {
    const g = gesture.current;
    if (!g || g.id !== e.pointerId) return;
    gesture.current = null;
    if (g.down) { pullBack(); return; }
    if (!g.on) return;
    if (press.current) { clearTimeout(press.current.timer); press.current = null; }
    springBack();
  }
  // A swipe down pulls the card down a little and lets it settle back as the new layout lands (part 68, down since 76).
  function pullBack() {
    const el = cardRef.current;
    el?.classList.remove("pullReady");
    if (!el || !el.style.transform) return;
    setCard(0, 0, 0, reducedMotion() ? 0 : 320, "cubic-bezier(0.22, 1, 0.36, 1)");
    later(() => { if (el && !gesture.current && modeRef.current === "idle") el.style.transition = ""; }, 340);
  }
  function springBack() {
    const reduce = reducedMotion();
    setCard(0, 0, 0, reduce ? 0 : 420, "cubic-bezier(0.2, 1.3, 0.35, 1)");
    paintStamps(0, 0, reduce ? 0 : 180);
    intent(null);
    clearTimeout(flight.current?.timer);
    flight.current = { back: true, timer: setTimeout(() => {
      flight.current = null;
      const el = cardRef.current;
      if (el) { el.style.transition = ""; el.style.transformOrigin = ""; }
      setMode("idle");
      setFrozenUnder(null);
    }, reduce ? 0 : 430) };
  }
  // A copy of the card as it is right now, photo and all, to fly off in its place.
  function ghostOf(card) {
    const ghost = card.cloneNode(true);
    ghost.classList.add("swipeGhost");
    ghost.setAttribute("aria-hidden", "true");
    ghost.inert = true;
    // Canvases come over blank: the one on show gets its picture (the other photos are out of sight, and stay empty).
    const from = [...card.querySelectorAll("canvas")], to = ghost.querySelectorAll("canvas");
    const shown = card.querySelector(single ? ".coverCanvas" : ".slideItem.current canvas");
    const i = from.indexOf(shown), c = from[i], t = to[i];
    if (c && t && c.width && c.height) {
      t.width = c.width; t.height = c.height;
      try { t.getContext("2d").drawImage(c, 0, 0); } catch { /* left blank */ }
    }
    ghost.querySelectorAll("video").forEach((v) => v.replaceWith(Object.assign(document.createElement("div"), { className: "ghostVideo" })));
    return ghost;
  }
  // Sends the card off to one side. A copy flies; the card itself goes back to rest, hidden until the next cover is
  // drawn on it, and the decision goes up at once. The last cover flies off first, since the deck empties after it.
  function send(dir, g) {
    const id = item.id, card = cardRef.current, box = ghostsRef.current;
    const fly = flyFor({ dir, ...g });
    const ms = reducedMotion() ? 0 : fly.ms;
    const look = stampFor(Math.max(1.2, progressFor(g.dx, g.w))); // solid the whole way out
    const flyIntent = { dir, solid: true, phase: "fly" };
    intent(flyIntent);
    const ghost = card && box ? ghostOf(card) : null;
    if (ghost) {
      box.append(ghost);
      setFlying((n) => n + 1);
      void ghost.getBoundingClientRect(); // the browser takes in where it starts, so the throw animates
      ghost.style.transition = ms ? `transform ${ms}ms cubic-bezier(0.3, 0.6, 0.45, 1)` : "none";
      ghost.style.transform = `translate3d(${fly.x}px, ${fly.y}px, 0) rotate(${fly.tilt}deg)`;
      for (const [sel, side] of [[".stamp.like", 1], [".stamp.nope", -1]]) {
        const st = ghost.querySelector(sel);
        if (st) paintStamp(st, side === dir, look, ms ? 120 : 0);
      }
      later(() => {
        ghost.remove();
        setFlying((n) => Math.max(0, n - 1));
        if (lastIntent.current !== flyIntent) return; // she's already on the next one
        const pop = { dir, phase: "pop" };
        intent(pop);
        later(() => { if (lastIntent.current === pop) intent(null); }, 420);
      }, ms + 16);
      card.style.visibility = "hidden";
      setCard(0, 0, 0);
      card.style.transformOrigin = "";
      paintStamps(0, 0);
    }
    if (ghost && under) { land(id, dir); return; }
    // The last cover, or no copy to fly: the card itself goes, and the decision follows it.
    if (!ghost) {
      paintStamps(dir, Math.max(1.2, progressFor(g.dx, g.w)), ms ? 120 : 0);
      setCard(fly.x, fly.y, fly.tilt, ms, "cubic-bezier(0.3, 0.6, 0.45, 1)");
    }
    setMode("fly");
    clearTimeout(flight.current?.timer);
    flight.current = { id, dir, timer: setTimeout(() => land(id, dir), ms + 16) };
  }
  function land(id, dir) {
    const el = cardRef.current;
    if (el) { el.style.visibility = "hidden"; setCard(0, 0, 0); el.style.transformOrigin = ""; }
    paintStamps(0, 0);
    clearTimeout(flight.current?.timer);
    flight.current = { id, dir, waiting: true, timer: setTimeout(reveal, 1500) }; // shown again even if the next never draws
    drawnRef.current = null; // the next cover shows once it's drawn on this card
    setDrawnHere(null);
    setMode("swap");
    const leaves = swipeNow.current?.onSwipe?.(dir, id);
    if (leaves === false) reveal();
  }
  function reveal() {
    const el = cardRef.current;
    if (el) el.style.visibility = "";
    clearTimeout(flight.current?.timer);
    flight.current = null;
    setMode("idle");
    setFrozenUnder(null);
  }
  // The cover that took its place is drawn: the card shows again, right where the one underneath already is.
  useLayoutEffect(() => {
    const f = flight.current;
    if (mode === "swap" && f?.waiting && drawnHere === item.id && item.id !== f.id) reveal();
  }, [mode, drawnHere, item.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // A cover that changes under a drag (a reload) ends the drag where it is.
  useEffect(() => {
    if (modeRef.current !== "drag" || !gesture.current) return;
    gesture.current = null;
    springBack();
  }, [item.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // The heart and X buttons send the card the same way (Tinder's buttons), with the same tap of the phone.
  const fly = (dir) => {
    if (!canSwipe || modeRef.current !== "idle" || drawnRef.current !== item.id || !cardRef.current) return false;
    if (swipeNow.current?.canSend?.(dir) === false) return true; // it said why; nothing moves
    placeStamps();
    const r = cardRef.current.getBoundingClientRect();
    cardRef.current.style.transformOrigin = "50% 50%";
    freeze();
    haptic();
    send(dir, { dx: 0, dy: 0, vx: dir * 1.8, vy: 0, w: r.width, h: r.height, tilt: 0 });
    return true;
  };
  if (swipeRef) swipeRef.current = { fly, busy: () => modeRef.current !== "idle" };

  // A two-finger swipe on a trackpad (1.39.0, Arjang via Rose #1383, Quill #1384) sends wheel events, not a pointer.
  // Sideways, the card follows the fingers like a drag, and at the drag's line it flies off: right approves, left passes.
  // One swipe sends one card: the rest of it, glide included, is locked until the wheel goes quiet. Up or down scrolls
  // the page as before, and the browser never turns a sideways swipe on the card into back or forward. While she
  // edits, a sheet or menu is open, or she's typing, the wheel is left alone.
  const wheel = useRef(null);
  const typing = () => {
    const el = document.activeElement;
    if (!el) return false;
    if (el.isContentEditable || el.tagName === "TEXTAREA") return true;
    return el.tagName === "INPUT" && ["", "text", "search", "email", "url", "tel", "password", "number"].includes((el.getAttribute("type") || "").toLowerCase());
  };
  const wheelOff = () => !canSwipe || Boolean(swipeNow.current?.wheelOff) || typing();
  function endWheel(g) {
    if (wheel.current !== g) return;
    wheel.current = null;
    if (g.on && !g.locked && modeRef.current === "drag" && !gesture.current) springBack(); // short of the line
  }
  function wheelMove(g, e) {
    const card = cardRef.current, step = wheelStep(e, card?.clientWidth || 400);
    if (!g.axis) {
      g.sx += step.x; g.sy += step.y;
      if (Math.abs(g.sx) + Math.abs(g.sy) < WHEEL.slop) {
        if (Math.abs(step.x) > Math.abs(step.y)) e.preventDefault(); // not a swipe yet, and not back or forward either
        return;
      }
      g.axis = Math.abs(g.sx) > Math.abs(g.sy) ? "x" : "y";
      step.x = g.sx; // the travel before the way was picked counts too
    }
    if (g.axis !== "x") return; // up or down: the page scrolls
    e.preventDefault();
    if (g.locked) return;
    if (!g.on) {
      // The card moves only from rest, with its cover drawn, and not while a finger or the mouse holds it.
      if (!card || modeRef.current !== "idle" || gesture.current || drawnRef.current !== item.id || wheelOff()) { g.locked = true; return; }
      const r = card.getBoundingClientRect(), ox = e.clientX - r.left, oy = e.clientY - r.top;
      Object.assign(g, { on: true, w: r.width, h: r.height, low: oy > r.height / 2, itemId: item.id });
      placeStamps();
      card.style.transformOrigin = `${ox}px ${oy}px`;
      lastGrab.current = { ox, oy, w: r.width, h: r.height, low: g.low };
      freeze();
      setMode("drag");
    }
    g.dx += step.x;
    const dir = Math.sign(g.dx), p = progressFor(g.dx, g.w);
    setCard(g.dx, 0, tiltFor(g.dx, g.w, g.low));
    paintStamps(dir, p);
    const lead = Math.abs(g.dx) >= SWIPE.lead ? dir : 0, solid = p >= 1;
    if (lead !== g.lead || solid !== g.solid) {
      g.lead = lead; g.solid = solid;
      intent(lead ? { dir: lead, solid, phase: "drag" } : null);
    }
    if (!solid) return;
    g.locked = true; // at the line it goes, or it's refused and comes back, and that's this swipe done
    if (g.itemId !== item.id || swipeNow.current?.canSend?.(dir) === false) { springBack(); return; }
    send(dir, { dx: g.dx, dy: 0, vx: dir * 1.6, vy: 0, w: g.w, h: g.h, tilt: tiltFor(g.dx, g.w, g.low) });
  }
  const onWheel = useRef(null);
  onWheel.current = (e) => {
    if (e.ctrlKey) return; // a pinch zooms the page
    let g = wheel.current;
    if (!g) {
      if (wheelOff()) return;
      g = wheel.current = { sx: 0, sy: 0, axis: null, on: false, locked: false, dx: 0, lead: 0, solid: false, timer: null };
    }
    wheelMove(g, e);
    clearTimeout(g.timer);
    g.timer = setTimeout(() => endWheel(g), g.locked ? WHEEL.settle : WHEEL.end);
  };
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return undefined;
    const listen = (e) => onWheel.current?.(e);
    el.addEventListener("wheel", listen, { passive: false }); // passive listeners can't stop back and forward
    return () => { el.removeEventListener("wheel", listen); clearTimeout(wheel.current?.timer); };
  }, []);
  // A cover that changes under a trackpad swipe (a reload) sends the card back, and the rest of the swipe stays locked.
  useEffect(() => {
    const g = wheel.current;
    if (!g?.on || g.locked || modeRef.current !== "drag") return;
    g.locked = true;
    springBack();
  }, [item.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Rewind (1.34.0): the cover she brings back flies in from the side it left by, over the one she was on, which waits
  // underneath. It shows once its photo is drawn on this card, so nothing of the cover before it flies in.
  const enterFrom = swipe?.enterFrom ?? null;
  useLayoutEffect(() => {
    if (!enterFrom || enterFrom.id !== item.id || modeRef.current !== "idle" || !cardRef.current) return;
    const el = cardRef.current;
    el.style.visibility = "hidden";
    el.style.transformOrigin = "50% 50%";
    setCard(enterFrom.dir * (el.clientWidth + el.clientHeight * 0.5 + 40), 0, enterFrom.dir * 16);
    drawnRef.current = null;
    setDrawnHere(null);
    setMode("enter");
  }, [enterFrom?.id, item.id, mode]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    if (mode !== "enter" || drawnHere !== item.id || !cardRef.current) return undefined;
    const el = cardRef.current;
    el.style.visibility = "";
    const reduce = reducedMotion();
    void el.getBoundingClientRect(); // the browser takes in where it starts, so the move in animates
    setCard(0, 0, 0, reduce ? 0 : 380, "cubic-bezier(0.2, 0.9, 0.25, 1)");
    const t = setTimeout(() => {
      el.style.transition = ""; el.style.transformOrigin = "";
      setMode("idle");
      setFrozenUnder(null);
      swipeNow.current?.onEntered?.();
    }, reduce ? 20 : 400);
    return () => clearTimeout(t);
  }, [mode, drawnHere, item.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // A rewind that never arrives (its cover isn't on this card after all) lets the card go back to normal.
  useEffect(() => {
    if (enterFrom || modeRef.current !== "enter") return;
    const el = cardRef.current;
    if (el) { el.style.visibility = ""; setCard(0, 0, 0); el.style.transformOrigin = ""; }
    setMode("idle");
    setFrozenUnder(null);
  }, [enterFrom]); // eslint-disable-line react-hooks/exhaustive-deps
  const below = frozenUnder ?? { item: under, quoteOn: underQuoteOn };

  // The magnifier (1.7) flies up whatever she's looking at: the cover, or a photo slide with its own text (1.20.0).
  const shownSlide = !single && slide > 0 ? slides[slide - 1] : null;
  const zoomable = Boolean(onZoom) && !story && shownSlide?.mediaType !== "video";
  // From the card itself: the cover drawn underneath for the swipe has a canvas too.
  const zoomSource = () => cardRef.current?.querySelector(single ? ".coverCanvas" : ".slideItem.current .coverCanvas, .slideItem.current img") || null;
  // Its button is in the action row now (1.14.1, Arjang #790 item 2): it opens the zoom through zoomRef.
  useLayoutEffect(() => {
    if (!zoomRef) return undefined;
    zoomRef.current = zoomable ? () => { if (zoomSource()) onZoom({ source: zoomSource, slideUrl: shownSlide?.mediaUrl || null, slideAt: shownSlide ? shownSlide.at : null }); } : null;
    return () => { zoomRef.current = null; };
  });

  // slideAt null is the cover; a number is that carousel photo, drawn with the text she put on it (1.20.0).
  const cover = (maxW, maxH, slideAt = null) => (
    <CoverCanvas item={item} quoteOn={quoteOn} maxW={maxW} maxH={maxH} story={story} safe={safe} free={free} slideAt={slideAt}
      canvasRef={single || slideAt === null ? canvasRef : undefined} onDrawn={slideAt === null ? drawn : undefined}
      className={[editing && "editing", pickMode && "picking"].filter(Boolean).join(" ")}>
      {({ cssW, cssH, natural, place }) => (
        <>
          <div className="hitLayer" style={{ touchAction: editing ? "pan-y" : "auto" }} {...pointer(cssW, cssH, slideAt, place, natural)} />
          <div className="snapLines" aria-hidden="true">
            {(() => {
              const g = guidesFor(cssW, cssH), on = (id) => guide && guide.slideAt === slideAt && (guide.x === id || guide.y === id);
              return [...g.x.map((l) => ({ ...l, axis: "x" })), ...g.y.map((l) => ({ ...l, axis: "y" }))].map((l) => (
                <span key={l.id} className={["snapLine", l.axis === "x" ? "vert" : "horiz", l.center && "center", l.reel && "reel", on(l.id) && "on"].filter(Boolean).join(" ")}
                  style={l.axis === "x" ? { left: `${(l.at / cssW) * 100}%` } : { top: `${(l.at / cssH) * 100}%` }} />
              ));
            })()}
          </div>
          {lift && lift.slideAt === slideAt && (() => {
            const b = boxesAt(cssW, cssH, slideAt).find((x) => x.index === lift.index);
            return b ? <div className="liftRing" aria-hidden="true" style={{ left: b.left - 8, top: b.top - 8, width: b.right - b.left + 16, height: b.bottom - b.top + 16 }} /> : null;
          })()}
          {story && reelSafe != null && <ReelSafeZone opacity={reelSafe} />}
          {editing && slideAt === null && (item.imageEdit?.mosaics || []).map((m, i) => (
            <MosaicBox key={i} m={m} cssW={cssW} cssH={cssH}
              onChange={(next) => onMosaicsChange((item.imageEdit.mosaics || []).map((x, j) => (j === i ? next : x)))}
              onRemove={() => onMosaicsChange((item.imageEdit.mosaics || []).filter((_, j) => j !== i))} />
          ))}
        </>
      )}
    </CoverCanvas>
  );

  const bars = !single && total > 1;
  const stageClass = ["stage", mode !== "idle" && "swiping", (mode !== "idle" || flying > 0) && "moving"].filter(Boolean).join(" ");
  return (
    <>
    {bars && ( /* Tinder's bars, one for each photo, the one showing lit, in a strip above the photo (part 26). */
      <div className="slideBars" role="slider" aria-label="Photos" aria-valuemin={1} aria-valuemax={total} aria-valuenow={slide + 1}
        aria-valuetext={`Photo ${slide + 1} of ${total}`} tabIndex={0}
        onPointerDown={stripDown} onPointerMove={stripMove} onPointerUp={stripUp} onPointerCancel={stripUp}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") { e.preventDefault(); stepSlide(-1); }
          else if (e.key === "ArrowRight") { e.preventDefault(); stepSlide(1); }
        }}>
        {Array.from({ length: total }, (_, i) => <span key={i} className={i === slide ? "slideBar on" : "slideBar"} aria-hidden="true"><span /></span>)}
      </div>
    )}
    <div className={stageClass} ref={stageRef} style={{ height: stageH }}
      onClick={(e) => { if (editing && (e.target === e.currentTarget || e.target.classList.contains("stageSingle") || e.target.classList.contains("swipeCard"))) onTapOff?.(); }}>
      {swipe && below.item && (
        <div className="swipeUnder" aria-hidden="true">
          <UnderCard key={below.item.id} item={below.item} quoteOn={below.quoteOn} maxW={stageW} maxH={stageH} story={story} safe={safe} />
        </div>
      )}
      <div className="swipeCard" ref={cardRef} style={canSwipe ? { touchAction: "pan-y" } : undefined}
        onPointerDown={cardDown} onPointerMove={cardMove} onPointerUp={cardUp} onPointerCancel={cardCancel}
        onLostPointerCapture={(e) => { if (e.target === e.currentTarget) cardCancel(e); /* the photo's own one bubbles here too */ }}>
        {single ? (
          <div className="stageSingle">{cover(stageW, stageH, editing ? editSlide : null)}</div>
        ) : (
          <div className="track" style={{ transform: `translate3d(${-slide * slideW}px, 0, 0)` }} aria-label="Slides" role="group"
            onPointerDownCapture={(e) => { barDown.current = { x: e.clientX, y: e.clientY }; }} onClick={barTap}>
            <div className={slide === 0 ? "slideItem current" : "slideItem"} style={{ width: slideW }} inert={slide === 0 ? undefined : true}>{cover(slideW, stageH)}</div>
            {slides.map((s, i) => (
              <div key={`${s.mediaUrl}-${i}`} className={slide === i + 1 ? "slideItem current" : "slideItem"} style={{ width: slideW }} inert={slide === i + 1 ? undefined : true}>
                {s.mediaType === "video"
                  ? <video src={s.mediaUrl} muted playsInline controls preload="metadata" aria-label={`Slide ${i + 2}`} />
                  : cover(slideW, stageH, s.at)}
              </div>
            ))}
          </div>
        )}
        <div className="swipeStamps" ref={stampsRef} aria-hidden="true">
          <span className="stamp like" ref={likeRef}>
            <svg viewBox="0 0 100 100"><path d="M50 90C23 70 4 52 4 30.5 4 15.6 15.3 5 29 5c9.3 0 16.6 5 21 12.6C54.4 10 61.7 5 71 5c13.7 0 25 10.6 25 25.5C96 52 77 70 50 90z" /></svg>
          </span>
          <span className="stamp nope" ref={nopeRef}>
            <svg viewBox="0 0 100 100"><rect x="41" y="1" width="18" height="98" rx="4" transform="rotate(45 50 50)" /><rect x="41" y="1" width="18" height="98" rx="4" transform="rotate(-45 50 50)" /></svg>
          </span>
        </div>
      </div>
      <div className="swipeGhosts" ref={ghostsRef} aria-hidden="true" />
      {bars && <span className="srOnly" aria-live="polite">Photo {slide + 1} of {total}</span>}
      {pickMode && <p className="pickHint" role="status">Tap the photo to pick a color</p>}
    </div>
    </>
  );
}

/** A Face mosaic box: drag to move, drag the corner to resize, the x removes it. Values are % of the photo. */
function MosaicBox({ m, cssW, cssH, onChange, onRemove }) {
  const start = useRef(null);
  const begin = (mode) => (e) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    start.current = { mode, x: e.clientX, y: e.clientY, m };
  };
  const move = (e) => {
    const s = start.current;
    if (!s) return;
    const dx = ((e.clientX - s.x) / cssW) * 100, dy = ((e.clientY - s.y) / cssH) * 100;
    const r = (v) => Math.round(v * 10) / 10;
    if (s.mode === "move") onChange({ ...s.m, x: r(Math.min(100 - s.m.w, Math.max(0, s.m.x + dx))), y: r(Math.min(100 - s.m.h, Math.max(0, s.m.y + dy))) });
    else onChange({ ...s.m, w: r(Math.min(100 - s.m.x, Math.max(4, s.m.w + dx))), h: r(Math.min(100 - s.m.y, Math.max(4, s.m.h + dy))) });
  };
  const end = () => { start.current = null; };
  return (
    <div className="mosaicBox" style={{ left: `${m.x}%`, top: `${m.y}%`, width: `${m.w}%`, height: `${m.h}%` }}
      onPointerDown={begin("move")} onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
      <button type="button" className="mosaicX" aria-label={m.kind === "blur" ? "Remove this blur" : "Remove this mosaic"} onPointerDown={(e) => e.stopPropagation()} onClick={onRemove}><Icon name="close" size={14} /></button>
      <span className="mosaicHandle" aria-hidden="true" onPointerDown={begin("size")} onPointerMove={move} onPointerUp={end} onPointerCancel={end} />
    </div>
  );
}
