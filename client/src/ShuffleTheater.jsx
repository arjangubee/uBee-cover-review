import { useEffect, useRef, useState } from "react";
import Icon from "./icons.jsx";
import { displayTitle } from "./reviewMath.js";
import { SWIPE, progressFor, tiltFor } from "./swipe.js";
import { ShapeFilter, byShape, listOf, useAspects } from "./QueuePicker.jsx";

// Pick from shuffle (1.40.0 part 19, the creator's ask, room #1582): the cover she's on stays the cover, and she swipes
// through the queue one photo at a time, in the deck's order, looking for ones to add to its carousel. Theater mode: the
// rest of the screen dims and the quote is off while it's open (the page hides it). Right adds the photo, left skips it,
// the same sides as the deck. Done adds them all as one step for Undo, in the order she kept them. It stops taking more
// once the carousel is full. onAdd answers why they didn't join, or nothing once they did.
// Part 89 (Arjang Dec 2, 1:44 PM): only the cover's own shape at first, every time it opens, and she can add others. The
// next few photos load while she looks at this one, and the queue the app already has opens at once (queueNow). The cover
// at the top left and each pick under the photo show big in a tap; X or a tap outside goes back. Holding the picks and
// sliding her thumb flips through them, and letting go lands on one. X on a pick takes it out of her picks.
const HOLD_MS = 260; // a press on the picks this long starts flipping through them
const AHEAD = 3; // photos loaded ahead of the one on screen

export default function ShuffleTheater({ cover, room, skipIds = [], onAdd, onClose, queueNow = null }) {
  const [photos, setPhotos] = useState(null);
  const [failed, setFailed] = useState(null);
  const [seen, setSeen] = useState([]); // the ones she kept or skipped, so a change of shapes never shows one twice
  const [kept, setKept] = useState([]);
  const [drag, setDrag] = useState(null); // { dx, low } while a finger is on the photo
  const [note, setNote] = useState("");
  const [adding, setAdding] = useState(false);
  const [look, setLook] = useState(null); // "cover", or a pick's id: shown big where the photo was
  const press = useRef(null);
  const doneRef = useRef(null);
  const strip = useRef(null);
  const scrub = useRef(null); // a press on the picks: { id, x, y, timer, on }
  const stage = useRef(null);
  const [stageH, setStageH] = useState(null); // the photo fits the room between the chips and the picks (part 89)
  const busy = useRef(false);
  busy.current = adding;

  useEffect(() => {
    let alive = true;
    const skip = new Set([cover.id, ...skipIds]);
    const keep = (list) => (list || []).filter((it) => it.imageUrl && !skip.has(it.id));
    if (queueNow) { setPhotos(keep(queueNow)); return undefined; }
    listOf("queue")
      .then((r) => { if (alive) setPhotos(keep(r?.items)); })
      .catch((e) => { if (alive) setFailed(e.message || "The queue didn't load."); });
    return () => { alive = false; };
  }, [cover.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const { aspects, loading: reading, failed: unread } = useAspects(photos || [], [cover.id]);
  const [chosen, setChosen] = useState(null);
  const coverShape = aspects[cover.id];
  useEffect(() => {
    if (chosen !== null) return;
    if (coverShape !== undefined) setChosen(coverShape ? [coverShape] : []);
    else if (unread) setChosen([]);
  }, [coverShape, unread]); // eslint-disable-line react-hooks/exhaustive-deps
  const shapes = chosen || [];
  const full = kept.length >= room;
  const inShape = photos && chosen !== null ? byShape(photos, aspects, shapes).filter((p) => !seen.includes(p.id)) : [];
  const photo = photos && !full ? inShape[0] || null : null;
  const left = inShape.length;
  const byId = new Map((photos || []).map((p) => [p.id, p]));

  // The next few photos load while she looks at this one, so a swipe never waits on the network.
  const ahead = useRef(new Map());
  const nextUrls = inShape.slice(1, 1 + AHEAD).map((p) => p.imageUrl);
  useEffect(() => {
    for (const url of nextUrls) {
      if (ahead.current.has(url)) continue;
      const img = new Image();
      img.decoding = "async";
      img.src = url;
      ahead.current.set(url, img);
      if (ahead.current.size > 12) ahead.current.delete(ahead.current.keys().next().value);
    }
  }, [nextUrls.join("|")]); // eslint-disable-line react-hooks/exhaustive-deps

  const next = (keep) => {
    if (!photo || adding || look != null) return;
    if (keep) {
      const now = [...kept, photo.id];
      setKept(now);
      setNote(now.length >= room ? `The carousel is full now. Tap Done to add ${now.length === 1 ? "it" : "them"}.` : "");
      navigator.vibrate?.(8);
    } else setNote("");
    setSeen((v) => [...v, photo.id]);
  };
  const done = async () => {
    if (adding) return;
    if (!kept.length) { onClose(); return; }
    setAdding(true);
    const why = await onAdd(kept);
    if (why) { setNote(why); setAdding(false); }
  };
  // X on a pick seen big: out of her picks. It stays seen, so it doesn't come round again.
  const takeOut = () => {
    if (look == null || look === "cover") return;
    setKept((k) => k.filter((id) => id !== look));
    setLook(null);
    setNote("Taken out of your picks.");
  };

  useEffect(() => { doneRef.current?.focus(); }, []);
  useEffect(() => {
    const el = stage.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(([e]) => setStageH(Math.floor(e.contentRect.height)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const onKey = (e) => {
      if (busy.current) return;
      if (e.key === "Escape") { e.preventDefault(); if (look != null) setLook(null); else onClose(); }
      else if (look != null) return;
      else if (e.key === "ArrowRight") { e.preventDefault(); next(true); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); next(false); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // The swipe: the photo follows the finger and tilts, and letting go past the line (or a flick) sends it that way.
  const down = (e) => {
    if (e.button !== 0 || !photo) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const box = e.currentTarget.getBoundingClientRect();
    press.current = { x: e.clientX, t: performance.now(), w: box.width, low: e.clientY > box.top + box.height / 2, moved: false };
  };
  const move = (e) => {
    const p = press.current;
    if (!p) return;
    const dx = e.clientX - p.x;
    if (!p.moved && Math.abs(dx) < SWIPE.slop) return;
    p.moved = true;
    setDrag({ dx, low: p.low, w: p.w });
  };
  const up = (e) => {
    const p = press.current;
    press.current = null;
    if (!p) return;
    const dx = e.clientX - p.x, ms = Math.max(1, performance.now() - p.t);
    setDrag(null);
    if (!p.moved) return;
    const flick = Math.abs(dx) >= SWIPE.flickMin && Math.abs(dx) / ms >= SWIPE.flick;
    if (progressFor(dx, p.w) >= 1 || flick) next(dx > 0);
  };
  const cancel = () => { press.current = null; setDrag(null); };

  // The picks: a tap shows one big. A hold, then sliding her thumb, flips through them; letting go lands on one.
  const pickAt = (x) => {
    const tiles = [...(strip.current?.querySelectorAll("[data-pick]") || [])];
    let best = null, gap = Infinity;
    for (const t of tiles) {
      const r = t.getBoundingClientRect();
      const d = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
      if (d < gap) { gap = d; best = t; }
    }
    return best ? Number(best.dataset.pick) : null;
  };
  const stripDown = (e) => {
    if (e.button !== 0) return;
    const id = pickAt(e.clientX);
    const s = { id, x: e.clientX, y: e.clientY, on: false, pointer: e.pointerId, el: e.currentTarget };
    s.timer = setTimeout(() => {
      if (scrub.current !== s) return;
      s.on = true;
      try { s.el.setPointerCapture?.(s.pointer); } catch { /* the press already ended */ }
      setLook(s.id);
      navigator.vibrate?.(8);
    }, HOLD_MS);
    scrub.current = s;
  };
  const stripMove = (e) => {
    const s = scrub.current;
    if (!s) return;
    if (!s.on) {
      if (Math.hypot(e.clientX - s.x, e.clientY - s.y) > 8) { clearTimeout(s.timer); scrub.current = null; } // she's scrolling the picks
      return;
    }
    const el = strip.current;
    if (el) { // near an end, the picks scroll along with her thumb
      const r = el.getBoundingClientRect();
      if (e.clientX < r.left + 28) el.scrollLeft -= 10;
      else if (e.clientX > r.right - 28) el.scrollLeft += 10;
    }
    const id = pickAt(e.clientX);
    if (id != null && id !== s.id) { s.id = id; setLook(id); navigator.vibrate?.(4); }
  };
  const stripUp = () => { const s = scrub.current; scrub.current = null; if (s) clearTimeout(s.timer); }; // a tap is the pick's own click
  const stripCancel = () => { const s = scrub.current; scrub.current = null; if (s) clearTimeout(s.timer); };
  // While she flips through the picks, the page doesn't scroll them under her thumb.
  useEffect(() => {
    const el = strip.current;
    if (!el) return undefined;
    const hold = (e) => { if (scrub.current?.on) e.preventDefault(); };
    el.addEventListener("touchmove", hold, { passive: false });
    return () => el.removeEventListener("touchmove", hold);
  }, [kept.length > 0]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (scrub.current) clearTimeout(scrub.current.timer); }, []);

  // A tap outside the photo shown big goes back to swiping, and does nothing else.
  const outside = (e) => {
    if (look == null) return;
    if (e.target.closest?.(".theaterLook img, .theaterLookX, .theaterKept")) return;
    e.stopPropagation();
    e.preventDefault();
    setLook(null);
  };

  const shown = look === "cover" ? cover : look != null ? byId.get(look) || null : null;
  const at = look != null && look !== "cover" ? kept.indexOf(look) : -1;
  const p = drag ? progressFor(drag.dx, drag.w) : 0;
  const style = drag ? { transform: `translateX(${drag.dx}px) rotate(${tiltFor(drag.dx, drag.w, drag.low)}deg)`, transition: "none" } : undefined;
  const waiting = !photos || chosen === null || (!photo && reading);
  const status = look === "cover" ? "The cover. Tap X or outside it to go back."
    : at >= 0 ? `Pick ${at + 1} of ${kept.length}. X takes it out. Tap outside to keep it.`
    : note || (failed || full ? "" : waiting ? "Loading your queue."
      : !photo ? (shapes.length ? "That's every photo in those shapes. Tap All for the rest." : "That's every photo in the queue.")
      : `${left} to go. Right adds it, left skips it.`);
  return (
    <div className={look != null ? "theater looking" : "theater"} role="dialog" aria-modal="true" aria-labelledby="theaterTitle" aria-describedby="theaterStatus"
      style={stageH ? { "--stage-h": `${stageH}px` } : undefined} onClickCapture={outside}>
      <div className="theaterHead">
        <div className="theaterCover">
          <button type="button" className="theaterCoverBtn" aria-label="See the cover big" aria-pressed={look === "cover"}
            onClick={() => setLook((v) => (v === "cover" ? null : "cover"))}>
            <img src={cover.imageUrl} alt="" draggable={false} />
          </button>
          <span><span id="theaterTitle">Swipe to pick</span><small>For {displayTitle(cover.title) || "this cover"}</small></span>
        </div>
        <button type="button" className="iconBtn" onClick={onClose} disabled={adding} aria-label="Close without adding"><Icon name="close" /></button>
      </div>
      {photos && chosen !== null && (
        <ShapeFilter items={photos} aspects={aspects} value={shapes} onChange={setChosen} keep={coverShape ? [coverShape] : []} loading={reading} />
      )}
      <div className="theaterStage" ref={stage}>
        {failed && <p className="problem" role="alert">{failed}</p>}
        {shown ? (
          <div className="theaterLook">
            <img key={`look-${shown.id}`} src={shown.imageUrl} alt={displayTitle(shown.title) || (look === "cover" ? "The cover" : "A photo you picked")} draggable={false} />
            <button type="button" className={look === "cover" ? "theaterLookX" : "theaterLookX out"} onClick={look === "cover" ? () => setLook(null) : takeOut}
              aria-label={look === "cover" ? "Back to swiping" : "Take it out of your picks"}>
              <Icon name="close" size={22} />
            </button>
          </div>
        ) : photo && (
          <div className="theaterCard" style={style} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel}
            onContextMenu={(e) => e.preventDefault()}>
            <img key={photo.id} src={photo.imageUrl} alt={displayTitle(photo.title) || "A photo from the queue"} draggable={false} />
            {drag && p > 0.2 && (
              <span className={`theaterMark ${drag.dx > 0 ? "keep" : "skip"}`} style={{ opacity: Math.min(1, p) }} aria-hidden="true">
                <Icon name={drag.dx > 0 ? "plus" : "close"} size={44} />
              </span>
            )}
          </div>
        )}
      </div>
      {kept.length > 0 && (
        <div className="theaterKept" ref={strip} role="group" aria-label={`${kept.length} picked. Tap one to see it big, or hold and slide to flip through them.`}
          onPointerDown={stripDown} onPointerMove={stripMove} onPointerUp={stripUp} onPointerCancel={stripCancel} onContextMenu={(e) => e.preventDefault()}>
          {kept.map((id, i) => {
            const it = byId.get(id);
            return it ? (
              <button type="button" key={id} data-pick={id} className={look === id ? "on" : ""} aria-pressed={look === id}
                aria-label={`Pick ${i + 1} of ${kept.length}`} onClick={() => setLook(id)}>
                <img src={it.imageUrl} alt="" draggable={false} />
              </button>
            ) : null;
          })}
        </div>
      )}
      <p className="hint theaterStatus" id="theaterStatus" role="status" aria-live="polite">{status}</p>
      <div className="theaterButtons">
        <button type="button" className="theaterSkip" disabled={!photo || adding || look != null} onClick={() => next(false)} aria-label="Skip this photo"><Icon name="close" size={28} /></button>
        <button ref={doneRef} type="button" className="theaterDone" disabled={adding} onClick={done}>
          {adding ? "Adding" : kept.length ? `Done, add ${kept.length}` : "Done"}
        </button>
        <button type="button" className="theaterKeep" disabled={!photo || adding || look != null} onClick={() => next(true)} aria-label="Add this photo"><Icon name="plus" size={28} /></button>
      </div>
    </div>
  );
}
