import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Icon from "./icons.jsx";
import { loadImage } from "./CoverCanvas.jsx";
import { COLLAGE_MAX, DEFAULT_EDIT, FILTERS, FULL, RATIOS, applyFilter, bakePhoto, cleanEdit, dragCrop, dragLayer, fitRatio, isPlain, layerHeight, mirrorEdit, newLayer, ratioValue, rotateEdit, turned } from "./photoEdit.js";
import HiggsfieldConnect from "./HiggsfieldConnect.jsx";

// The photo editor (1.40.0 part 62, Arjang Nov 29 item 29): the tool row left of the pencil opens it on the photo she's
// on, the cover's own photo or a carousel photo. Crop dims the rest of the photo and has sides and corners to drag, with
// Resize (the frame sizes) and Fit (the biggest box that fits). Rotate turns it a quarter clockwise, Mirror flips it,
// Resize picks a frame size, and Filter puts a look on it. Done bakes a new photo from the original; the text stays.
// Every edit starts again from the original photo, so a second crop can still reach what the first one cut.

const TOOLS = [
  { id: "crop", label: "Crop", icon: "crop" },
  { id: "rotate", label: "Rotate", icon: "rotate", action: true },
  { id: "mirror", label: "Mirror", icon: "mirror", action: true },
  { id: "resize", label: "Resize", icon: "resize" },
  { id: "filter", label: "Filter", icon: "filter" },
  { id: "collage", label: "Collage", icon: "collage" }, // part 65: photos laid over hers
  { id: "regen", label: "Regenerate", icon: "sparkle" }, // part 64: new photos of her from Higgsfield
  { id: "photos", label: "Photos", icon: "photoAdd" }, // part 63: Add, Remove, Replace
  { id: "reorder", label: "Reorder", icon: "reorder", action: true }, // part 63: the hold-and-drag reorder
  { id: "cover", label: "Cover", icon: "star", action: true }, // part 84: this photo becomes the cover
];
const HANDLES = ["n", "s", "e", "w", "ne", "nw", "se", "sw"];
const PREVIEW_SIDE = 1600;

// carousel (part 63): { count, canRemove, removeNote, isCover } for the Photos tool. onMedia(kind, file) runs Add, Remove,
// Replace (from the queue, or a file), Reorder and Cover (part 84: this photo becomes the cover); they act on the carousel,
// so they wait until her photo edit is saved or reset.
// regen (part 64): { ready, problem, etaSeconds, running, prompt } and onRegen(words, aspect, onStage) start 8 new photos.
// Until it's ready, onConnectHiggsfield({ keyId, keySecret, soulId }) connects it right there (part 85).
// Part 74: she writes it in her own words, and her prompt template fills in the blanks; onStage names the step.
// onCollage(kind, file) (part 65): "queue" or "file", answers the new layer's photo address, or null.
// onRegenOpen (part 93): Regenerate opens its own screen, the same as Generate's, starting from this photo.
export default function PhotoEditor({ sourceUrl, initial, label, onCancel, onSave, carousel = null, onMedia = null, regen = null, onRegen = null, onRegenOpen = null, onCollage = null,
  onConnectHiggsfield = null }) {
  const [img, setImg] = useState(null);
  const [failed, setFailed] = useState(false);
  const [edit, setEdit] = useState(() => cleanEdit({ ...DEFAULT_EDIT, ...(initial || {}) }));
  const [tool, setTool] = useState("crop");
  const [saving, setSaving] = useState(false);
  const [stage, setStage] = useState({ w: 0, h: 0 });
  const stageRef = useRef(null);
  const canvasHost = useRef(null);
  const drag = useRef(null);
  const doneRef = useRef(null);
  const fileRef = useRef(null);
  const [replacing, setReplacing] = useState(false);
  const [prompt, setPrompt] = useState(() => regen?.prompt || "");
  const [regenStep, setRegenStep] = useState("");
  const [selected, setSelected] = useState(null); // the collage layer she's on
  const [layerCrop, setLayerCrop] = useState(null); // the collage layer being cropped
  const [layerImgs, setLayerImgs] = useState(() => new Map());
  const [adding, setAdding] = useState(false);
  const layerFile = useRef(null);
  const [sending, setSending] = useState(false);
  const [note, setNote] = useState("");

  useEffect(() => {
    let live = true;
    loadImage(sourceUrl).then((i) => live && setImg(i)).catch(() => live && setFailed(true));
    return () => { live = false; };
  }, [sourceUrl]);
  // Every collage photo, loaded, for the bake.
  const layerSrcs = edit.collage.map((l) => l.src).join("|");
  useEffect(() => {
    let live = true;
    const srcs = [...new Set(edit.collage.map((l) => l.src))].filter((x) => !layerImgs.has(x));
    if (!srcs.length) return undefined;
    Promise.all(srcs.map((x) => loadImage(x).then((i) => [x, i]).catch(() => null))).then((got) => {
      if (!live) return;
      setLayerImgs((m) => { const n = new Map(m); got.filter(Boolean).forEach(([k, v]) => n.set(k, v)); return n; });
    });
    return () => { live = false; };
  }, [layerSrcs]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return undefined;
    const measure = () => setStage({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    // Escape closes the editor, unless a picker sits over it (the collage's), which closes first.
    const onKey = (e) => { if (e.key === "Escape" && !document.querySelector(".sheetBackdrop.above")) { e.stopPropagation(); e.preventDefault(); onCancel(); } };
    window.addEventListener("keydown", onKey, true);
    doneRef.current?.focus({ preventScroll: true });
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onCancel]);

  const W = img?.naturalWidth || 1, H = img?.naturalHeight || 1;
  const t = turned(W, H, edit.rotate);
  // The whole photo, turned, mirrored and filtered, drawn small for the screen. The crop is shown, not drawn, so a drag
  // never redraws it.
  const preview = useMemo(() => (img ? bakePhoto(img, { ...edit, crop: FULL }, { maxSide: PREVIEW_SIDE, crop: null }) : null),
    [img, edit.rotate, edit.mirror, edit.filter]); // eslint-disable-line react-hooks/exhaustive-deps
  // The preview canvas goes into its holder whenever either one is new.
  const holdPreview = (el) => {
    canvasHost.current = el;
    if (!el || !preview || el.firstChild === preview) return;
    preview.className = "pePreview";
    preview.setAttribute("aria-hidden", "true");
    el.replaceChildren(preview);
  };

  // Crop and Resize show the whole photo with the box on it; the other tools show the photo as it will be.
  const boxing = tool === "crop" || tool === "resize";
  const region = boxing ? FULL : edit.crop;
  const k = stage.w && stage.h ? Math.min(stage.w / (region.w * t.w), stage.h / (region.h * t.h)) : 0;
  const view = { w: region.w * t.w * k, h: region.h * t.h * k };
  const full = { w: t.w * k, h: t.h * k, left: -region.x * t.w * k, top: -region.y * t.h * k };
  const box = { left: edit.crop.x * full.w, top: edit.crop.y * full.h, width: edit.crop.w * full.w, height: edit.crop.h * full.h };
  const want = edit.ratio === "free" ? null : ratioValue(edit.ratio, t.w, t.h);
  // A collage layer's own crop (part 65): its whole photo fit in the stage, with its box.
  const cropLayer = layerCrop !== null ? edit.collage[layerCrop] : null;
  const cropImg = cropLayer ? layerImgs.get(cropLayer.src) : null;
  const lk = cropImg && stage.w ? Math.min(stage.w / cropImg.naturalWidth, stage.h / cropImg.naturalHeight) : 0;
  const lfit = cropImg ? { w: cropImg.naturalWidth * lk, h: cropImg.naturalHeight * lk } : { w: 0, h: 0 };

  // Filter swatches: her photo, small and cropped, in each look.
  const swatches = useMemo(() => {
    if (!img || tool !== "filter") return null;
    const base = bakePhoto(img, { ...edit, filter: "none" }, { maxSide: 140 });
    return FILTERS.map((f) => {
      const c = document.createElement("canvas");
      c.width = base.width; c.height = base.height;
      const ctx = c.getContext("2d");
      ctx.drawImage(base, 0, 0);
      if (f.id !== "none") { const px = ctx.getImageData(0, 0, c.width, c.height); applyFilter(px.data, f.id); ctx.putImageData(px, 0, 0); }
      return { ...f, url: c.toDataURL("image/jpeg", 0.8) };
    });
  }, [img, tool, edit.rotate, edit.mirror, edit.crop]); // eslint-disable-line react-hooks/exhaustive-deps

  function act(id) {
    setNote("");
    if (id === "rotate") setEdit((e) => rotateEdit(e, W, H));
    else if (id === "mirror") setEdit((e) => mirrorEdit(e));
    else if (id === "reorder") media("reorder");
    else if (id === "cover") media("cover");
    else { setTool(id); setReplacing(false); setSelected(null); setLayerCrop(null); }
  }
  // Add, Remove, Replace and Reorder change the carousel itself, so an unsaved edit has to be saved or reset first.
  function media(kind, file) {
    if (!onMedia) return;
    if (JSON.stringify(cleanEdit(edit)) !== JSON.stringify(cleanEdit({ ...DEFAULT_EDIT, ...(initial || {}) }))) { setNote("Save your edit with Done first, or Cancel it."); return; }
    if (kind === "reorder" && !(carousel?.count > 0)) { setNote("Add a photo first. Reorder moves the carousel's photos."); return; }
    if (kind === "cover" && carousel?.isCover) { setNote("This photo is the cover already."); return; }
    if (kind === "remove" && !carousel?.canRemove) { setNote(carousel?.removeNote || "This photo can't be removed."); return; }
    onMedia(kind, file);
  }
  const pickRatio = (id) => setEdit((e) => { const tt = turned(W, H, e.rotate); return { ...e, ratio: id, crop: fitRatio(id, tt.w, tt.h, e.crop) }; });
  const fit = () => setEdit((e) => { const tt = turned(W, H, e.rotate); return { ...e, crop: fitRatio(e.ratio, tt.w, tt.h) }; });
  const reset = () => setEdit(cleanEdit(DEFAULT_EDIT));

  // ---------- Dragging the box: a side, a corner, or the middle to move it ----------
  function down(e, handle) {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const from = layerCrop !== null ? edit.collage[layerCrop]?.crop : edit.crop;
    drag.current = { id: e.pointerId, handle, x: e.clientX, y: e.clientY, from, layer: layerCrop };
  }
  function move(e) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    if (d.kind === "layer") { moveLayer(e); return; }
    if (d.layer !== null && d.layer !== undefined) { // a collage layer's own crop (part 65)
      if (!lfit.w) return;
      const crop = dragCrop(d.from, d.handle, (e.clientX - d.x) / lfit.w, (e.clientY - d.y) / lfit.h);
      setEdit((x) => ({ ...x, collage: x.collage.map((l, i) => (i === d.layer ? { ...l, crop } : l)) }));
      return;
    }
    if (!full.w) return;
    const dx = (e.clientX - d.x) / full.w, dy = (e.clientY - d.y) / full.h;
    const crop = dragCrop(d.from, d.handle, dx, dy, want, t.w, t.h);
    setEdit((x) => ({ ...x, crop }));
  }
  // ---------- Collage layers: tap to pick one, drag to move it, a corner to resize it (part 65) ----------
  function downLayer(e, i, handle) {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setSelected(i);
    setNote("");
    drag.current = { id: e.pointerId, kind: "layer", i, handle, x: e.clientX, y: e.clientY, from: edit.collage[i] };
  }
  function moveLayer(e) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId || d.kind !== "layer" || !view.w) return;
    const l = dragLayer(d.from, d.handle, (e.clientX - d.x) / view.w, (e.clientY - d.y) / view.h, view.w, view.h);
    setEdit((x) => ({ ...x, collage: x.collage.map((o, j) => (j === d.i ? l : o)) }));
  }
  async function addLayer(kind, file) {
    if (!onCollage || adding) return;
    if (edit.collage.length >= COLLAGE_MAX) { setNote(`A collage holds ${COLLAGE_MAX} photos on top of yours.`); return; }
    setAdding(true);
    setNote("");
    try {
      const src = await onCollage(kind, file);
      if (!src) return;
      const li = await loadImage(src);
      setLayerImgs((m) => new Map(m).set(src, li));
      const nl = newLayer(src, (li.naturalWidth || 1) / (li.naturalHeight || 1), view.w || 1, view.h || 1);
      setEdit((x) => ({ ...x, collage: [...x.collage, nl] }));
      setSelected(edit.collage.length);
    } catch (err) { setNote(err.message || "That photo didn't come through."); }
    finally { setAdding(false); }
  }
  const layerAct = (kind) => {
    if (selected === null) return;
    if (kind === "crop") { setLayerCrop(selected); return; }
    if (kind === "front") { setEdit((x) => { const c = [...x.collage]; const [l] = c.splice(selected, 1); c.push(l); return { ...x, collage: c }; }); setSelected(edit.collage.length - 1); return; }
    if (kind === "remove") { setEdit((x) => ({ ...x, collage: x.collage.filter((_, j) => j !== selected) })); setSelected(null); }
  };
  function up(e) { if (drag.current?.id === e.pointerId) drag.current = null; }
  // Arrow keys move the box from a keyboard; with Shift they grow it.
  function key(e) {
    const step = 0.01, map = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const m = map[e.key];
    if (!m) return;
    e.preventDefault();
    setEdit((x) => ({ ...x, crop: dragCrop(x.crop, e.shiftKey ? "se" : "move", m[0], m[1], want, t.w, t.h) }));
  }

  async function done() {
    if (!img || saving) return;
    setSaving(true);
    try {
      const clean = cleanEdit(edit);
      if (isPlain(clean)) { await onSave({ plain: true, edit: clean }); return; }
      const canvas = bakePhoto(img, clean, { layers: layerImgs });
      const blob = await new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("The photo couldn't be saved."))), "image/jpeg", 0.92));
      await onSave({ blob, edit: clean, width: canvas.width, height: canvas.height });
    } finally { setSaving(false); }
  }

  const changed = !isPlain(edit);
  return (
    <div className="photoEditor" role="dialog" aria-modal="true" aria-label={`Edit ${label}`}>
      <header className="peTop">
        <button type="button" className="peText" onClick={onCancel}>Cancel</button>
        <span className="peTitle">Edit {label}</span>
        <div className="peTopEnd">
          <button type="button" className="peText" onClick={reset} disabled={!changed || saving}>Reset</button>
          <button type="button" ref={doneRef} className="peDone" onClick={done} disabled={!img || saving}>{saving ? "Saving" : "Done"}</button>
        </div>
      </header>
      <div className="peStage" ref={stageRef}>
        {failed && <p className="problem peNote">The photo didn't load. Close the editor and try again.</p>}
        {!img && !failed && <p className="hint peNote">Opening the photo.</p>}
        {cropLayer && lk > 0 && (
          <div className="pePhoto boxing" style={{ width: lfit.w, height: lfit.h }}>
            <img className="pePreview" src={cropLayer.src} alt="" draggable={false} />
            <div className="peCrop" style={{ left: cropLayer.crop.x * lfit.w, top: cropLayer.crop.y * lfit.h, width: cropLayer.crop.w * lfit.w, height: cropLayer.crop.h * lfit.h }}
              tabIndex={0} role="group" aria-label="Crop box for this collage photo. Drag a side or a corner, or the middle to move it."
              onPointerDown={(e) => down(e, "move")} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
              <span className="peGrid" aria-hidden="true" />
              {HANDLES.map((h) => (
                <span key={h} className={`peHandle ${h}`} aria-hidden="true" onPointerDown={(e) => down(e, h)} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
              ))}
            </div>
          </div>
        )}
        {img && k > 0 && !cropLayer && (
          <div className={boxing ? "pePhoto boxing" : "pePhoto"} style={{ width: view.w, height: view.h }}
            onPointerDown={() => { if (tool === "collage") setSelected(null); }}>
            <div className="peFull" ref={holdPreview} style={{ width: full.w, height: full.h, left: full.left, top: full.top }} />
            {tool === "collage" && edit.collage.map((l, i) => {
              const lw = l.w * view.w, lh = layerHeight(l, view.w, view.h) * view.h;
              const iw = lw / l.crop.w, ih = iw / l.aspect;
              return (
                <div key={`${l.src}-${i}`} className={selected === i ? "peLayer on" : "peLayer"} style={{ left: l.x * view.w, top: l.y * view.h, width: lw, height: lh }}
                  onPointerDown={(e) => downLayer(e, i, "move")} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
                  role="button" tabIndex={0} aria-label={`Collage photo ${i + 1}${selected === i ? ", picked" : ""}`} aria-pressed={selected === i}
                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSelected(i); } }}>
                  <span className="peLayerClip"><img src={l.src} alt="" draggable={false} style={{ width: iw, height: ih, left: -l.crop.x * iw, top: -l.crop.y * ih }} /></span>
                  {selected === i && ["nw", "ne", "sw", "se"].map((h) => (
                    <span key={h} className={`peHandle ${h}`} aria-hidden="true" onPointerDown={(e) => downLayer(e, i, h)} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
                  ))}
                </div>
              );
            })}
            {tool !== "collage" && edit.collage.length > 0 && !boxing && edit.collage.map((l, i) => {
              const lw = l.w * view.w, lh = layerHeight(l, view.w, view.h) * view.h, iw = lw / l.crop.w, ih = iw / l.aspect;
              return <span key={`${l.src}-v${i}`} className="peLayer still" aria-hidden="true" style={{ left: l.x * view.w, top: l.y * view.h, width: lw, height: lh }}>
                <span className="peLayerClip"><img src={l.src} alt="" draggable={false} style={{ width: iw, height: ih, left: -l.crop.x * iw, top: -l.crop.y * ih }} /></span></span>;
            })}
            {boxing && (
              <div className="peCrop" style={box} tabIndex={0} role="group" aria-label="Crop box. Drag a side or a corner, or the middle to move it. Arrow keys move it; Shift and an arrow resize it."
                onPointerDown={(e) => down(e, "move")} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key}>
                <span className="peGrid" aria-hidden="true" />
                {HANDLES.map((h) => (
                  <span key={h} className={`peHandle ${h}`} aria-hidden="true"
                    onPointerDown={(e) => down(e, h)} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
                ))}
              </div>
            )}
          </div>
        )}
      </div>
      <div className="peControls">
        {tool === "crop" && (
          <div className="peRow">
            <button type="button" className="peChip" onClick={() => setTool("resize")}><Icon name="resize" size={18} /> Resize</button>
            <button type="button" className="peChip" onClick={fit}>Fit</button>
          </div>
        )}
        {tool === "resize" && (
          <div className="peRow peScroll" role="radiogroup" aria-label="Frame size">
            {RATIOS.map((r) => (
              <button key={r.id} type="button" role="radio" aria-checked={edit.ratio === r.id} className={edit.ratio === r.id ? "peChip on" : "peChip"} onClick={() => pickRatio(r.id)}>
                {r.label}
              </button>
            ))}
          </div>
        )}
        {tool === "photos" && !replacing && (
          <div className="peRow" role="group" aria-label="The carousel's photos">
            <button type="button" className="peChip" onClick={() => media("add")}><Icon name="plus" size={18} /> Add</button>
            <button type="button" className="peChip" onClick={() => media("remove")}><Icon name="minus" size={18} /> Remove</button>
            <button type="button" className="peChip" onClick={() => { setNote(""); setReplacing(true); }}><Icon name="refresh" size={18} /> Replace</button>
          </div>
        )}
        {tool === "photos" && replacing && (
          <div className="peRow" role="group" aria-label="Replace with">
            <button type="button" className="peChip" onClick={() => media("replace-queue")}>From your queue</button>
            <button type="button" className="peChip" onClick={() => fileRef.current?.click()}>Upload a photo</button>
            <button type="button" className="peText" onClick={() => setReplacing(false)}>Back</button>
            <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) media("replace-file", f); }} />
          </div>
        )}
        {tool === "collage" && (
          <div className="peRow peScroll" role="group" aria-label="Collage">
            {layerCrop !== null ? (
              <button type="button" className="peChip on" onClick={() => setLayerCrop(null)}>Done cropping</button>
            ) : (
              <>
                {selected !== null && <>
                  <button type="button" className="peChip" onClick={() => layerAct("crop")}><Icon name="crop" size={18} /> Crop</button>
                  <button type="button" className="peChip" onClick={() => layerAct("front")}>To front</button>
                  <button type="button" className="peChip" onClick={() => layerAct("remove")}><Icon name="minus" size={18} /> Remove</button>
                </>}
                <button type="button" className="peChip" disabled={adding} onClick={() => addLayer("queue")}><Icon name="plus" size={18} /> From your queue</button>
                <button type="button" className="peChip" disabled={adding} onClick={() => layerFile.current?.click()}>Upload a photo</button>
                <input ref={layerFile} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) addLayer("file", f); }} />
              </>
            )}
          </div>
        )}
        {tool === "regen" && regen && !regen.ready && onConnectHiggsfield && (
          <div className="peRegen">
            <p className="hint">{regen.problem}</p>
            <HiggsfieldConnect compact onConnect={onConnectHiggsfield} />
          </div>
        )}
        {tool === "regen" && !(regen && !regen.ready && onConnectHiggsfield) && (
          <form className="peRegen" onSubmit={async (e) => {
            e.preventDefault();
            if (!onRegen || sending || !regen?.ready || regen.running || prompt.trim().length < 3) return;
            setSending(true);
            try { const why = await onRegen(prompt.trim(), t.w / t.h, setRegenStep); if (why) setNote(why); } finally { setSending(false); setRegenStep(""); }
          }}>
            <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} maxLength={1500} aria-label="What the new photos should show, in your words"
              placeholder="What the new photos should show, in your words" disabled={!regen?.ready} />
            <div className="peRegenRow">
              <p className="hint">{!regen ? "Checking Regenerate." : !regen.ready ? regen.problem : regen.running ? "New photos for this cover are already on their way."
                : `Your template fills in the rest. 8 new photos, ready in about ${regen.etaSeconds} seconds.`}</p>
              <button type="submit" className="peRegenGo" disabled={!regen?.ready || regen.running || sending || prompt.trim().length < 3}>{sending ? regenStep || "Sending" : "Make 8"}</button>
            </div>
          </form>
        )}
        {tool === "filter" && (
          <div className="peRow peScroll peFilters" role="radiogroup" aria-label="Filter">
            {(swatches || FILTERS).map((f) => (
              <button key={f.id} type="button" role="radio" aria-checked={edit.filter === f.id} className={edit.filter === f.id ? "peSwatch on" : "peSwatch"}
                onClick={() => setEdit((e) => ({ ...e, filter: f.id }))}>
                {f.url ? <img src={f.url} alt="" draggable={false} /> : <span className="peSwatchBlank" />}
                <span>{f.label}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      {note && <p className="hint peHint" role="status" aria-live="polite">{note}</p>}
      <nav className="peTools" role="toolbar" aria-label="Photo tools">
        {TOOLS.filter((x) => (onMedia || !["photos", "reorder", "cover"].includes(x.id)) && (x.id !== "cover" || carousel?.count > 0)
          && (onRegen || onRegenOpen || x.id !== "regen") && (onCollage || x.id !== "collage")).map((x) => (
          <button key={x.id} type="button" className={!x.action && tool === x.id ? "peTool on" : "peTool"} onClick={() => (x.id === "regen" && onRegenOpen ? onRegenOpen() : act(x.id))}
            aria-pressed={x.action ? undefined : tool === x.id}>
            <Icon name={x.icon} size={24} /><span>{x.label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
