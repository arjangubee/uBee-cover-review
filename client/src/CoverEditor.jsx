import { useEffect, useMemo, useRef, useState } from "react";
import { imageUrlFor, loadImage } from "./CoverCanvas.jsx";
import { hexToHsv, hsvToHex, photoTone, randomWheelColor } from "./houseColor.js";
import Icon from "./icons.jsx";
import { FONT_LABELS, HALF_PRESETS, STYLE_DEFAULTS, textBlurOf, textStrokeOf, autoLineCount, canvasMeasureAt, carouselPlace, colorPatch, estimatedLineCount, hasCarousel, hasFace, presetOn, slideFont } from "./renderCover.js";

// The text editor that opens on the cover. Every change shows on the cover right away and saves as she goes (1.8):
// there is no Save or Cancel. Undo, after the editor closes, steps back one saved change at a time.

// Lines works like the original: on Auto it shows how many rows it draws; the first tap either way picks a number,
// fewer stops at 1, more has no cap but the word count (a row needs a word).
const lineWords = (n) => (n === 1 ? "1 line" : `${n} lines`);
const WEIGHTS = [[300, "Light"], [400, "Regular"], [500, "Medium"], [700, "Bold"]]; // Light since 1.20.0 (Big Edit item 5)
const ALIGNS = [["left", "L", "Left"], ["center", "C", "Center"], ["right", "R", "Right"], ["justify", "J", "Justify"]];

export default function CoverEditor({
  draft, activeBox, setActiveBox, setBox, setItem, setImageEdit, palette, brandColors = [], locked = false, fonts, customColors, quotesUnlocked,
  pickMode, setPickMode, onRemoveBox, onNewBox, onAddMosaic, canAddBox, savedColors = [], onSaveColor, onRemoveSavedColor, photo = null,
  onBarColor, onSlideBar, onSlideFit, onRandomize = null, onSaveNow, randomLocks = null, onLock = null,
}) {
  // A held slider locks its setting for Randomize (part 80): which lock each slider holds.
  const lockOf = (key) => ({ lockKey: key, locks: randomLocks, onLock });
  // Custom colors (1.35.0, Arjang Nov 26) are the ones she saves on purpose with Save Color, as many as she likes. Remove
  // colors turns each one into a remove button until Done (1.9.1). Her recent colors sit in the fold too, as Recents, since
  // 1.40.0 part 59.
  const [removing, setRemoving] = useState(false);
  useEffect(() => { if (!savedColors.length) setRemoving(false); }, [savedColors.length]);
  const extras = draft.extraTexts || [];
  // The photo the editor is on (1.20.0, Big Edit item 3): the cover holds the quote and its own boxes; a carousel photo
  // holds only the boxes she put on it, and starts with none.
  const here = extras.map((b, i) => [b, i]).filter(([b]) => (photo === null ? b.slide == null : b.slide === photo)).map(([, i]) => i);
  const isMain = photo === null && activeBox === -1;
  const hasBox = isMain || here.includes(activeBox);
  const raw = isMain ? draft : (hasBox && extras[activeBox]) || {};
  // A carousel photo's box shows the cover's font until she picks one for it (1.40.0 part 72).
  const box = { ...STYLE_DEFAULTS, ...raw, ...(slideFont(draft, raw) ? { textFont: slideFont(draft, raw) } : {}) };
  const onPhotoBox = !isMain && Number.isInteger(raw.slide);
  const text = isMain ? draft.quote || "" : box.quote || "";
  const words = text.split(/\s+/).filter(Boolean).length;
  const measure = typeof document !== "undefined" ? canvasMeasureAt(box) : null;
  const autoRows = useMemo(() => (measure ? autoLineCount({ ...box, quote: text }, measure) : estimatedLineCount(text)),
    [text, box.fontSize, box.textFont, box.fontWeight, box.textWidth]); // eslint-disable-line react-hooks/exhaustive-deps
  const lines = box.lineCount > 0 ? box.lineCount : autoRows;
  // Light only where the font has a Light face (1.20.0): unknown until the sample is drawn, so it starts available.
  const [lightIn, setLightIn] = useState({});
  useEffect(() => {
    let alive = true;
    if (lightIn[box.textFont] === undefined) hasFace(box.textFont, 300).then((ok) => { if (alive) setLightIn((m) => ({ ...m, [box.textFont]: ok })); });
    return () => { alive = false; };
  }, [box.textFont]); // eslint-disable-line react-hooks/exhaustive-deps
  const noLight = lightIn[box.textFont] === false;
  // Every way to pick a color goes through here: after a 50% preset, the text is 100% again (1.20.0, Big Edit item 8).
  // The color section has three pages she swipes between (1.40.0 part 72, Arjang Nov 29, 3:26 PM items 3 and 4): Text
  // Color in the middle, Custom Colors to its left (swipe right), Background Color to its right (swipe left). Background
  // colors the bars around a carousel photo shown whole, from this photo on.
  const [page, setPage] = useState(null); // null: the page it opens on
  const carousel = hasCarousel(draft);
  const barColor = draft.barColor || "#000000";
  const slideHere = Number.isInteger(photo) ? (draft.slides || [])[photo] : null;
  // How this photo sits in the frame now, her pick or the rule's: it needs both photos' sizes.
  const [fitNow, setFitNow] = useState(null);
  useEffect(() => {
    let alive = true;
    setFitNow(slideHere?.fit || null);
    if (!slideHere || slideHere.fit || slideHere.mediaType === "video") return undefined;
    Promise.all([loadImage(imageUrlFor(draft)), loadImage(slideHere.mediaUrl)]).then(([c, p]) => {
      const place = carouselPlace(draft, slideHere, { w: c.naturalWidth, h: c.naturalHeight }, { w: p.naturalWidth, h: p.naturalHeight });
      if (alive && place) setFitNow(place.fit);
    }).catch(() => {});
    return () => { alive = false; };
  }, [slideHere?.mediaUrl, slideHere?.fit, draft.imageUrl, carousel]); // eslint-disable-line react-hooks/exhaustive-deps
  // Background only while bars show (1.40.0 part 66, Arjang Nov 29, 12:38 PM item 4): a photo shown whole in the frame.
  // The cover's own photo sets the frame, so it never has bars.
  const barsShowing = Boolean(carousel && slideHere && slideHere.mediaType !== "video" && fitNow === "bars");
  const shown = page || (hasBox ? "text" : "bg");
  const bg = shown === "bg";
  const current = bg ? (slideHere?.barColor || barColor) : box.textColor;
  const pickColor = (hex) => {
    if (!bg) { setBox(colorPatch(box, hex)); return; }
    if (!barsShowing) return;
    if (onSlideBar && Number.isInteger(photo)) onSlideBar(photo, hex); else onBarColor?.(hex);
  };
  const PAGES = ["custom", "text", "bg"];
  const turn = (d) => { const at = PAGES.indexOf(shown) + d; if (at >= 0 && at < PAGES.length) { setPage(PAGES[at]); setWheelOpen(false); setPickMode(false); } };
  const swipe = useRef(null);

  function eyedropper() {
    if (typeof window !== "undefined" && window.EyeDropper) {
      new window.EyeDropper().open().then((r) => pickColor(r.sRGBHex.toUpperCase())).catch(() => {});
      return;
    }
    setPickMode(!pickMode);
  }
  // Her own colors come first, in her order, then the 11 (1.20.0, Big Edit item 2). A color in both shows once, as hers.
  const own = new Set(brandColors.map((c) => c.hex.toUpperCase()));
  const colors = [...brandColors, ...palette.filter((c) => !own.has(c.hex.toUpperCase()))];
  // Random (1.26.0, Arjang #1092): a truly random hue from the wheel, lit to read on this photo behind the text.
  const randomColor = async () => {
    const slideUrl = Number.isInteger(photo) ? (draft.slides || []).find((sl) => sl.at === photo)?.mediaUrl : null; // a carousel photo
    const tone = (await photoTone(slideUrl || imageUrlFor(draft), box)) || { r: 128, g: 128, b: 128 };
    pickColor(randomWheelColor(tone));
  };
  const [wheelOpen, setWheelOpen] = useState(false);

  // How this carousel photo sits in the frame: Bars shows it whole, Fill crops it (part 39). Its own row since part 66, so
  // it's there whether or not bars show.
  const fitControl = carousel && slideHere && slideHere.mediaType !== "video" ? (
    <div className="segmented fitPick" role="group" aria-label="This photo in the carousel's frame">
      <button type="button" className={fitNow === "bars" ? "on" : ""} aria-pressed={fitNow === "bars"} onClick={() => onSlideFit?.(photo, "bars")}>Bars</button>
      <button type="button" className={fitNow === "fill" ? "on" : ""} aria-pressed={fitNow === "fill"} onClick={() => onSlideFit?.(photo, "fill")}>Fill</button>
    </div>
  ) : null;
  // On a carousel photo with no text yet, the color section shows on its own, on Background (part 72).
  const pageTitle = shown === "custom" ? "Custom Colors" : bg ? "Background Color" : "Text Color";
  const tools = (
    <>
      {/* The far-left picker opens on the color wheel (1.26.0, Arjang #1092). */}
      <button type="button" className={wheelOpen ? "swatch tool rainbow on" : "swatch tool rainbow"} aria-label="Pick any color on the wheel"
        aria-expanded={wheelOpen} onClick={() => setWheelOpen((v) => !v)}>
        <span className="plusDot" aria-hidden="true"><Icon name="plus" size={12} /></span>
      </button>
      {!(bg && !(typeof window !== "undefined" && window.EyeDropper)) && (
        <button type="button" className={pickMode ? "swatch tool on" : "swatch tool"} onClick={eyedropper} aria-pressed={pickMode} aria-label="Pick a color from the photo"><Icon name="eyedropper" size={20} /></button>
      )}
      <button type="button" className="swatch tool rainbow" onClick={randomColor} aria-label="Random color from the wheel"><Icon name="shuffle" size={18} /></button>
    </>
  );
  const colorSection = (
    <div className="colorPages" style={{ touchAction: "pan-y" }}
      onPointerDown={(e) => { swipe.current = { x: e.clientX, y: e.clientY, id: e.pointerId }; }}
      onPointerUp={(e) => {
        const w = swipe.current;
        swipe.current = null;
        if (!w || w.id !== e.pointerId) return;
        const dx = e.clientX - w.x, dy = e.clientY - w.y;
        if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5) turn(dx < 0 ? 1 : -1); // swipe left: Background; right: Custom
      }}
      onPointerCancel={() => { swipe.current = null; }}>
      <div className="colorPageHead">
        <span className="fieldLabel" aria-live="polite">{pageTitle}</span>
        <div className="colorDots" role="tablist" aria-label="Color pages">
          {PAGES.map((p) => (
            <button type="button" key={p} role="tab" aria-selected={shown === p} className={shown === p ? "colorDot on" : "colorDot"}
              aria-label={p === "custom" ? "Custom Colors" : p === "bg" ? "Background Color" : "Text Color"}
              onClick={() => { setPage(p); setWheelOpen(false); setPickMode(false); }} />
          ))}
        </div>
      </div>
      <div className={`colorPage ${shown}`} key={shown}>
        {shown === "text" && (hasBox ? (
          <div className="swatches" role="group" aria-label="Text color">
            {tools}
            {colors.map((c) => (
              <button type="button" key={c.hex} className={current === c.hex ? "swatch on" : "swatch"} style={{ background: c.hex }}
                aria-label={c.name} aria-pressed={current === c.hex} onClick={() => pickColor(c.hex)} />
            ))}
          </div>
        ) : <p className="hint colorHint">Add a text box to color its text.</p>)}
        {bg && (barsShowing ? (
          <>
            <p className="hint colorHint">The bars around this photo, and the photos after it, except ones you moved with Reorder.</p>
            <div className="swatches" role="group" aria-label="Background color">
              {tools}
              {colors.map((c) => (
                <button type="button" key={c.hex} className={current === c.hex ? "swatch on" : "swatch"} style={{ background: c.hex }}
                  aria-label={c.name} aria-pressed={current === c.hex} onClick={() => pickColor(c.hex)} />
              ))}
            </div>
          </>
        ) : <p className="hint colorHint">{carousel && slideHere ? "This photo fills the frame, so it has no background. Pick Bars to show one." : "A background shows around a carousel photo set to Bars."}</p>)}
        {shown === "custom" && (
          <>
            {/* Recents (1.40.0 part 59, Arjang Nov 29 item 18): her 5 newest colors from the wheel and the two 50% colors. */}
            <div className="colorGroup">
              <span className="colorGroupLabel">Recents</span>
              <div className="swatches">
                {customColors.slice(0, 5).map((hex) => (
                  <button type="button" key={`c${hex}`} className={box.textColor === hex ? "swatch on" : "swatch"} style={{ background: hex }}
                    aria-label={`Recent ${hex}`} aria-pressed={box.textColor === hex} disabled={!hasBox} onClick={() => setBox(colorPatch(box, hex))} />
                ))}
                {hasBox && HALF_PRESETS.map((p) => {
                  const on = presetOn(box, p);
                  return (
                    <button type="button" key={p.name} className={on ? "swatch half on" : "swatch half"} aria-label={p.name} aria-pressed={on}
                      style={{ "--tone": `${p.patch.textColor}80`, "--ink": p.patch.textColor === "#000000" ? "#FFFFFF" : "#000000" }}
                      onClick={() => setBox(p.patch)}>
                      <span aria-hidden="true">50%</span>
                    </button>
                  );
                })}
              </div>
              {!customColors.length && <p className="hint">Colors you pick on the wheel show here.</p>}
            </div>
            <div className="colorGroup">
              <span className="colorGroupLabel">Custom</span>
              {savedColors.length ? (
                <>
                  <div className="swatches">
                    {savedColors.map((hex) => (removing ? (
                      <button type="button" key={hex} className="swatch removing" style={{ background: hex }}
                        aria-label={`Remove custom ${hex}`} onClick={() => onRemoveSavedColor?.(hex)}>
                        <span className="removeDot" aria-hidden="true"><Icon name="close" size={12} /></span>
                      </button>
                    ) : (
                      <button type="button" key={hex} className={box.textColor === hex ? "swatch on" : "swatch"} style={{ background: hex }}
                        aria-label={`Custom ${hex}`} aria-pressed={box.textColor === hex} disabled={!hasBox} onClick={() => setBox(colorPatch(box, hex))} />
                    )))}
                  </div>
                  <div className="rowEnd">
                    {removing
                      ? <button type="button" className="linkBtn" onClick={() => setRemoving(false)}>Done</button>
                      : <button type="button" className="linkBtn muted" onClick={() => setRemoving(true)}>Remove colors</button>}
                  </div>
                </>
              ) : <p className="hint">Pick a color on the wheel and tap Save Color. It stays here until you remove it.</p>}
            </div>
          </>
        )}
      </div>
      {wheelOpen && shown !== "custom" && (bg ? barsShowing : hasBox) && (
        <ColorWheel value={current} onPick={pickColor} onDone={() => setWheelOpen(false)} saved={savedColors} onSave={onSaveColor} />
      )}
    </div>
  );
  return (
    <section className="editor" aria-label="Edit the text on this cover">
      {/* Top of the sheet, like the original: these sit over the lower part of the photo. */}
      <div className="editorTools">
        <button type="button" className="toolBtn" onClick={onNewBox} disabled={!canAddBox}><Icon name="text" size={20} /> New text box</button>
        {photo === null && <button type="button" className="toolBtn" onClick={onAddMosaic}><Icon name="mosaic" size={20} /> Face mosaic</button>}
      </div>
      {(photo === null ? here.length > 0 : here.length > 1) && (
        <div className="boxTabs" role="tablist" aria-label="Text boxes">
          {photo === null && <button role="tab" aria-selected={isMain} className={isMain ? "on" : ""} onClick={() => setActiveBox(-1)}>Quote</button>}
          {here.map((i, n) => (
            <button key={i} role="tab" aria-selected={activeBox === i} className={activeBox === i ? "on" : ""} onClick={() => setActiveBox(i)}>Text {n + 1}</button>
          ))}
        </div>
      )}
      {!hasBox && <p className="hint emptyPhoto">No text on this photo yet. Add a text box to write on it.</p>}
      {!hasBox && fitControl}
      {!hasBox && carousel && slideHere && slideHere.mediaType !== "video" && colorSection}

      {hasBox && (<>
      {/* Size took Text width's place at the top (1.35.0, Arjang Nov 26). Holding a slider locks its setting for Randomize since
          part 80; Stroke, which Randomize never changes, still goes back to its default when held. */}
      <div className="twoUp">
        {/* No size limit (1.40.0 part 57, Arjang Nov 29 item 7): on a box at its exact size the slider's end moves out as she
            reaches it, and she can type any size. An older box keeps its old range, since its column caps it anyway. */}
        {box.layoutV >= 2
          ? <Slider label="Size" typed value={box.fontSize} min={8} max={Math.max(300, Math.ceil(Number(box.fontSize) * 1.25))} def={STYLE_DEFAULTS.fontSize} onChange={(v) => setBox({ fontSize: v })} {...lockOf("size")} />
          : <Slider label="Size" value={box.fontSize} min={24} max={110} def={STYLE_DEFAULTS.fontSize} onChange={(v) => setBox({ fontSize: v })} {...lockOf("size")} />}
        <Slider label="Text height" value={box.heightScale} min={10} max={50} def={STYLE_DEFAULTS.heightScale} onChange={(v) => setBox({ heightScale: v })} {...lockOf("height")} />
      </div>

      <label className="fieldLabel" htmlFor="quoteField">{isMain ? "Quote" : "Text"}</label>
      <textarea id="quoteField" className="field" rows={3} value={text}
        onChange={(e) => (isMain ? setItem({ quote: e.target.value }) : setBox({ quote: e.target.value }))} />
      {/* The quote's on and off moved to the T icon by the pencil (1.13.9). */}
      {isMain && !quotesUnlocked && <p className="hint">Quotes are locked until they're yours. Take the quote quiz behind the info button.</p>}

      {/* Lines comes before Font and Align (1.40.0 part 59, Arjang Nov 29 item 22), with Randomize on its left (item 23):
          the same editorial draw as the Randomize layout button, on the text box she's on. */}
      <div className="rowBetween linesRow">
        {onRandomize && <button type="button" className="randomizeInline" onClick={onRandomize}><Icon name="sparkle" size={18} /> Randomize</button>}
        <div className="linesPicker" role="group" aria-label="Lines">
          <button type="button" aria-label="Fewer lines" disabled={!words || lines <= 1} onClick={() => setBox({ lineCount: Math.max(1, lines - 1) })}><Icon name="arrowLeft" /></button>
          <span aria-live="polite">{words ? lineWords(lines) : "No text"}{box.lineCount > 0 || !words ? "" : " \u00b7 auto"}</span>
          <button type="button" aria-label="More lines" disabled={!words || lines >= words} onClick={() => setBox({ lineCount: Math.min(words, lines + 1) })}><Icon name="arrowRight" /></button>
        </div>
      </div>

      {/* Font and Align sit right under the quote (1.35.0, Arjang Nov 26). */}
      <div className="fontAlign">
        <div>
          <label className="fieldLabel" htmlFor="fontField">Font</label>
          <div className="selectWrap">
            <select id="fontField" className="field" value={box.textFont}
              onChange={(e) => { onSaveNow?.(); setBox({ textFont: e.target.value, ...(onPhotoBox ? { fontSet: true } : {}) }); }}>
              {fonts.map((f) => <option key={f} value={f}>{FONT_LABELS[f] || f}</option>)}
            </select>
            <Icon name="chevronDown" size={18} className="selectChevron" />
          </div>
        </div>
        <div>
          <span className="fieldLabel">Align</span>
          <div className="segmented small" role="group" aria-label="Align">
            {ALIGNS.map(([v, short, long]) => (
              <button type="button" key={v} className={box.textAlign === v ? "on" : ""} aria-pressed={box.textAlign === v} aria-label={long} onClick={() => setBox({ textAlign: v })}>{short}</button>
            ))}
          </div>
        </div>
      </div>

      {/* Justified text gets its own width (1.20.0, Big Edit item 6): both sides of the column move in and out together. */}
      {box.textAlign === "justify" && (
        <Slider label="Justify width" value={box.textWidth} min={20} max={100} unit="%" inline def={STYLE_DEFAULTS.textWidth} onChange={(v) => setBox({ textWidth: v })} {...lockOf("placement")} />
      )}


      {fitControl}
      {colorSection}

      <span className="fieldLabel">Font weight</span>
      <div className="segmented" role="group" aria-label="Font weight">
        {WEIGHTS.map(([w, name]) => (
          <button type="button" key={w} className={Number(box.fontWeight) === w ? "on" : ""} style={{ fontWeight: w }} aria-pressed={Number(box.fontWeight) === w}
            disabled={w === 300 && noLight} onClick={() => setBox({ fontWeight: w })}>{name}</button>
        ))}
      </div>
      {noLight && <p className="hint weightHint">This font has no Light, so Light would look like Regular.</p>}

      {/* Image contrast left the editor (1.40.0 part 59, Arjang Nov 29 item 19). A cover that has it keeps drawing it. */}

      {/* The space between lines (1.20.0, Big Edit item 7): the box's line height, 60 to 200% of the text size. */}
      <Slider label="Line spacing" value={box.textHeight} min={60} max={200} unit="%" inline def={STYLE_DEFAULTS.textHeight} onChange={(v) => setBox({ textHeight: v })} {...lockOf("height")} />
      <Slider label="Opacity" value={box.opacity} min={25} max={100} unit="%" inline def={STYLE_DEFAULTS.opacity} onChange={(v) => setBox({ opacity: v })} {...lockOf("glass")} />
      <Slider label="Horizontal" value={box.horizontalPosition} min={0} max={100} unit="%" inline def={STYLE_DEFAULTS.horizontalPosition} onChange={(v) => setBox({ horizontalPosition: v })} {...lockOf("placement")} />
      <Slider label="Vertical" value={box.verticalPosition} min={0} max={100} unit="%" inline def={STYLE_DEFAULTS.verticalPosition} onChange={(v) => setBox({ verticalPosition: v })} {...lockOf("placement")} />
      {/* Blur and Stroke (1.40.0 part 60, Arjang Nov 29 item 20): both start subtle at 1 px. Holding one puts it back at 1. */}
      <Slider label="Blur" value={textBlurOf(box)} min={0} max={20} unit="px" inline def={1} onChange={(v) => setBox({ textBlur: v })} {...lockOf("glass")} />
      <Slider label="Stroke" value={textStrokeOf(box)} min={0} max={12} unit="px" inline def={1} onChange={(v) => setBox({ textStroke: v })} />

      {!isMain && <button type="button" className="dangerLink" onClick={onRemoveBox}>Remove this text box</button>}
      </>)}

      <label className="fieldLabel" htmlFor="noteField">Note for the next revision</label>
      <textarea id="noteField" className="field" rows={2} value={draft.note || ""} placeholder="Say it how you would say it"
        onChange={(e) => setItem({ note: e.target.value })} />
    </section>
  );
}

/** Holding a slider without sliding it puts it back to its default (1.35.0, Arjang Nov 26). A slide or a lift before the
 *  hold lands is an ordinary slide. A phone may jump the thumb to the finger as it lands, so a change that soon still
 *  counts as holding; a change after that is her sliding. Returns the pointer handlers, the input's change guard and
 *  whether it just reset (for a short flash). With action, the hold does that instead (part 80: a slider Randomize can
 *  change locks or unlocks it). */
const HOLD_RESET_MS = 600;
const LANDING_MS = 150;
function useHoldReset(def, apply, action = null) {
  const hold = useRef(null);
  const [flash, setFlash] = useState(false);
  const stop = () => { if (hold.current) { clearTimeout(hold.current.timer); hold.current = null; } };
  useEffect(() => () => stop(), []);
  useEffect(() => {
    if (!flash) return undefined;
    const t = setTimeout(() => setFlash(false), 500);
    return () => clearTimeout(t);
  }, [flash]);
  if (def == null && !action) return { handlers: {}, changed: () => {}, flash: false };
  const handlers = {
    onPointerDown(e) {
      stop();
      const h = { x: e.clientX, y: e.clientY, at: Date.now() };
      h.timer = setTimeout(() => {
        hold.current = null;
        if (action) action(); else apply(def);
        setFlash(true);
        try { navigator.vibrate?.(10); } catch { /* no vibration here */ }
      }, HOLD_RESET_MS);
      hold.current = h;
    },
    onPointerMove(e) { const h = hold.current; if (h && Math.hypot(e.clientX - h.x, e.clientY - h.y) > 6) stop(); },
    onPointerUp: stop, onPointerCancel: stop, onPointerLeave: stop,
  };
  const changed = () => { const h = hold.current; if (h && Date.now() - h.at > LANDING_MS) stop(); };
  return { handlers, changed, flash };
}

/** A labelled slider: label and value on one line, the track under them (or beside, when inline). Hold it to reset.
 *  Part 80 (Arjang Dec 1, 10:11 PM): a slider whose setting Randomize can change (lockKey) locks or unlocks that setting
 *  when held instead, the same lock as the Randomize menu's. A locked slider shows it quietly: a small lock by its name
 *  and on its knob, and a softer fill. It still slides. */
function Slider({ label, value, min, max, unit = "", inline = false, def = null, typed = false, onChange, lockKey = null, locks = null, onLock = null }) {
  const id = `s-${label.replace(/\s+/g, "-").toLowerCase()}`;
  const v = Math.round(Number(value));
  const canLock = Boolean(lockKey && onLock && locks);
  const locked = canLock && Boolean(locks[lockKey]);
  const reset = useHoldReset(def, onChange, canLock ? () => { onLock(lockKey, !locked); } : null);
  const says = canLock ? (locked ? "Locked for Randomize. Press and hold to unlock it" : "Press and hold to lock it for Randomize")
    : def != null ? `Press and hold to reset to ${def}${unit}` : undefined;
  return (
    <div className={[inline ? "slider inline" : "slider", locked && "locked", reset.flash && "justReset"].filter(Boolean).join(" ")}>
      <label htmlFor={id}>{label}{locked && <span className="sliderLock" aria-hidden="true"><Icon name="lock" size={12} /></span>}</label>
      {typed ? (
        <input className="sliderNum" type="number" inputMode="numeric" min={min} value={v} aria-label={`${label}, typed`}
          onChange={(e) => { const n = Number(e.target.value); if (Number.isFinite(n) && n >= min) onChange(Math.round(n)); }} />
      ) : <output htmlFor={id}>{v}{unit}</output>}
      <input id={id} type="range" min={min} max={max} value={v} onChange={(e) => { reset.changed(); onChange(Number(e.target.value)); }}
        aria-description={says} {...reset.handlers}
        style={{ "--pct": `${Math.min(100, Math.max(0, ((v - min) / (max - min)) * 100))}%` }} />
    </div>
  );
}

/** The color wheel (1.26.0, Arjang #1092): hue around the ring, white toward the middle, brightness on the slider. The
 *  text follows her finger; the color she lands on joins her recent colors when it saves. Save Color (1.35.0) keeps it
 *  in her Custom colors too, for good. */
function ColorWheel({ value, onPick, onDone, saved = [], onSave }) {
  const [hsv, setHsv] = useState(() => hexToHsv(value));
  const wheel = useRef(null), held = useRef(false);
  const hex = hsvToHex(hsv.h, hsv.s, hsv.v);
  const move = (e) => {
    const r = wheel.current.getBoundingClientRect(), x = e.clientX - (r.left + r.width / 2), y = e.clientY - (r.top + r.height / 2);
    const next = { h: ((Math.atan2(x, -y) * 180) / Math.PI + 360) % 360, s: Math.min(1, Math.hypot(x, y) / (r.width / 2)), v: hsv.v || 1 };
    setHsv(next);
    onPick(hsvToHex(next.h, next.s, next.v));
  };
  const bright = (pct) => { const next = { ...hsv, v: pct / 100 }; setHsv(next); onPick(hsvToHex(next.h, next.s, next.v)); };
  const reset = useHoldReset(100, bright);
  const isSaved = saved.includes(hex.toUpperCase());
  const rad = (hsv.h * Math.PI) / 180;
  return (
    <div className="wheelPop" role="group" aria-label="Color wheel">
      <div ref={wheel} className="wheel" style={{ "--dim": 1 - hsv.v }}
        onPointerDown={(e) => { held.current = true; e.currentTarget.setPointerCapture?.(e.pointerId); move(e); }}
        onPointerMove={(e) => { if (held.current) move(e); }}
        onPointerUp={() => { held.current = false; }} onPointerCancel={() => { held.current = false; }}>
        <span className="wheelDot" style={{ left: `${50 + Math.sin(rad) * hsv.s * 50}%`, top: `${50 - Math.cos(rad) * hsv.s * 50}%`, background: hex }} />
      </div>
      <div className="wheelSide">
        <span className="wheelNow" style={{ background: hex }} aria-hidden="true" />
        <input type="range" min="5" max="100" value={Math.round(hsv.v * 100)} aria-label="Brightness" aria-description="Press and hold to reset to full brightness"
          onChange={(e) => { reset.changed(); bright(Number(e.target.value)); }} {...reset.handlers} />
        <span className="wheelHex">{hex}</span>
        <div className="wheelActions">
          <button type="button" className="linkBtn" onClick={onDone}>Done</button>
          {onSave && (
            <button type="button" className={isSaved ? "saveColorBtn saved" : "saveColorBtn"} disabled={isSaved} onClick={() => onSave(hex.toUpperCase())}
              aria-label={isSaved ? `${hex} is in your custom colors` : `Save ${hex} to your custom colors`}>
              {isSaved ? <><Icon name="check" size={16} /> Saved</> : "Save Color"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
