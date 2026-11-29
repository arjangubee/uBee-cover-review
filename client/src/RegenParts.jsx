import { useEffect, useRef, useState } from "react";
import Icon from "./icons.jsx";

// Regenerate's pieces outside the editor (1.40.0 part 64, Arjang Nov 29 item 29): the beacon under the cover's slide
// stepper while the new photos are made and once they're ready, the picker for the 8 of them, and the question a download
// asks while a picked photo is still being Pressure-Washed.

/** The glowing beacon: on its way (a pulse and the time left), ready (tap to pick), or what went wrong. */
export function RegenBeacon({ regen, onOpen, onClear }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (regen?.status !== "running") return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [regen?.status]);
  if (!regen) return null;
  if (regen.status === "running") {
    const left = Math.max(0, Math.round((regen.startedAt + (regen.eta || 45) * 1000 - now) / 1000));
    return (
      <p className="regenBeacon running" role="status" aria-live="polite">
        <span className="beaconDot" aria-hidden="true" />
        {left > 0 ? `Your images will be ready in about ${left} seconds.` : "Your images are almost ready."}
      </p>
    );
  }
  if (regen.status === "ready") {
    const fresh = regen.images.length - (regen.picked || []).length;
    return (
      <div className="regenBeacon ready">
        <button type="button" className="beaconOpen" onClick={onOpen}>
          <span className="beaconDot" aria-hidden="true" />
          {fresh > 0 ? `${regen.images.length} new photos are ready. Tap to pick.` : "Your new photos. Tap to pick more."}
        </button>
        <button type="button" className="iconBtn small" onClick={onClear} aria-label="Done with the new photos"><Icon name="close" size={18} /></button>
      </div>
    );
  }
  return (
    <div className="regenBeacon failed" role="alert">
      <span>{regen.error || "The new photos didn't come through."}</span>
      <button type="button" className="iconBtn small" onClick={onClear} aria-label="Dismiss"><Icon name="close" size={18} /></button>
    </div>
  );
}

/** The 8 new photos: tap any to pick them, and Add puts each in the carousel. Ones already added say so. */
export function RegenPicker({ regen, room, onAdd, onClose }) {
  const [picked, setPicked] = useState([]);
  const [adding, setAdding] = useState(false);
  const [note, setNote] = useState("");
  const closeRef = useRef(null);
  useEffect(() => {
    closeRef.current?.focus({ preventScroll: true });
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const used = new Set(regen.picked || []);
  const toggle = (n) => {
    if (used.has(n)) return;
    if (picked.includes(n)) { setPicked(picked.filter((x) => x !== n)); setNote(""); return; }
    if (picked.length >= room) { setNote(room > 0 ? `The carousel has room for ${room} more.` : "The carousel is full. Remove a photo to add one."); return; }
    setPicked([...picked, n]);
    setNote("");
  };
  const add = async () => {
    if (!picked.length || adding) return;
    setAdding(true);
    const why = await onAdd(picked);
    if (why) { setNote(why); setAdding(false); }
  };
  return (
    <div className="sheetBackdrop" onClick={(e) => { if (e.target === e.currentTarget && !adding) onClose(); }}>
      <div className="sheet qpSheet regenPick" role="dialog" aria-modal="true" aria-labelledby="regenTitle" aria-describedby="regenHint">
        <div className="qpHead">
          <h2 id="regenTitle">New Photos</h2>
          <button ref={closeRef} type="button" className="iconBtn" onClick={onClose} disabled={adding} aria-label="Close"><Icon name="close" /></button>
        </div>
        <p className="hint qpHint" id="regenHint">Tap the ones you want. Each joins the end of the carousel, washed clean of where it was made.</p>
        <div className="qpBody">
        <div className="approvedGrid qpGrid regenGrid">
          {regen.images.map((img) => {
            const at = picked.indexOf(img.n), done = used.has(img.n);
            return (
              <button key={img.n} type="button" className={done ? "tile qpTile done" : "tile qpTile"} onClick={() => toggle(img.n)}
                aria-pressed={at >= 0} disabled={done} aria-label={`New photo ${img.n}${done ? ", added" : at >= 0 ? ", picked" : ""}`}>
                <img src={img.url} alt="" draggable={false} loading="lazy" />
                {at >= 0 && <span className="qpBadge">{at + 1}</span>}
                {done && <span className="qpDone">Added</span>}
              </button>
            );
          })}
        </div>
        {regen.ask && regen.prompt && (
          <details className="regenSent">
            <summary>What was sent</summary>
            <p>{regen.prompt}</p>
            <p className="hint">{regen.promptSource === "model" ? "Your template, filled in by your Muse." : "Your template, filled in from your words, with Higgsfield's prompt enhance on."}</p>
          </details>
        )}
        </div>
        <div className="qpFoot">
          <p className="hint" role="status" aria-live="polite">{note || (picked.length ? `${picked.length} picked.` : "Pick one or more.")}</p>
          <button type="button" className="qpAdd" disabled={!picked.length || adding} onClick={add}>
            {adding ? "Adding" : picked.length ? `Add ${picked.length}` : "Add"}
          </button>
        </div>
      </div>
    </div>
  );
}

/** A download while a picked photo is still being washed: wait for the clean copy, or take it as it is. */
export function WashAsk({ waiting, onWait, onAnyway, onClose }) {
  const firstRef = useRef(null);
  useEffect(() => { firstRef.current?.focus({ preventScroll: true }); }, []);
  return (
    <div className="sheetBackdrop" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="sheet washAsk" role="alertdialog" aria-modal="true" aria-labelledby="washTitle" aria-describedby="washText">
        <h2 id="washTitle">Still cleaning this photo</h2>
        <p id="washText" className="hint">A new photo is being washed of its metadata. Wait for the clean copy, or download it as it is now.</p>
        <div className="washRow">
          <button ref={firstRef} type="button" className="primaryBtn" onClick={onWait} disabled={waiting === "waiting"}>
            {waiting === "waiting" ? "Cleaning" : waiting === "clean" ? "Download the clean copy" : "Wait"}
          </button>
          <button type="button" className="secondaryBtn" onClick={onAnyway}>Download anyway</button>
        </div>
      </div>
    </div>
  );
}
