import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { imageUrlFor, loadImage } from "./CoverCanvas.jsx";
import { hexToHsv, hsvToHex, photoTone, randomWheelColor } from "./houseColor.js";
import Icon from "./icons.jsx";
import { FONT_LABELS, HALF_PRESETS, STYLE_DEFAULTS, textBlurOf, textStrokeOf, autoLineCount, canvasMeasureAt, carouselPlace, colorPatch, estimatedLineCount, hasCarousel, hasFace, justifyLines, presetOn, slideFont } from "./renderCover.js";

// The text editor that opens on the cover. Every change shows on the cover right away and saves as she goes (1.8):
// there is no Save or Cancel. Undo, after the editor closes, steps back one saved change at a time.

// Lines works like the original: on Auto it shows how many rows it draws; the first tap either way picks a number,
// fewer stops at 1, more has no cap but the word count (a row needs a word).
const lineWords = (n) => (n === 1 ? "1 line" : `${n} lines`);
const WEIGHTS = [[300, "Light"], [400, "Regular"], [500, "Medium"], [700, "Bold"]]; // Light since 1.20.0 (Big Edit item 5)
const ALIGNS = [["left", "L", "Left"], ["center", "C", "Center"], ["right", "R", "Right"], ["justify", "J", "Justify"]];

export default function CoverEditor({
  draft, activeBox, setActiveBox, setBox, setItem, setImageEdit, palette, brandColors = [], locked = false, fonts, customColors, quotesUnlocked,
  pickMode, setPickMode, onRemoveBox, onNewBox, onAddMosaic, onDraw = null, canAddBox, savedColors = [], onSaveColor, onRemoveSavedColor, photo = null,
  onBarColor, onSlideBar, onSlideFit, onRandomize = null, onSaveNow, randomLocks = null, onLock = null, sticky = {}, onSticky = null, pickRef = null,
}) {
  // Each slider's name locks its setting for Randomize (part 82): which lock each slider holds.
  const lockOf = (key) => ({ lockKey: key, locks: randomLocks, onLock });
  // Custom colors (1.35.0, Arjang Nov 26) are the ones she saves on purpose with Save Color, as many as she likes. Remove
  // colors turns each one into a remove button until Done (1.9.1). Her recent colors sit in the fold too, as Recents, since
  // 1.40.0 part 59.
  const [removing, setRemoving] = useState(false);
  useEffect(() => { if (!savedColors.length) setRemoving(false); }, [savedColors.length]);
  // A text box tab armed to remove (part 82): a red minus until she taps it, picks another box, or waits 3 seconds.
  const [armed, setArmed] = useState(null);
  const [boxMenu, setBoxMenu] = useState(false); // Mosaic's choices (part 91): a mosaic or a blur
  useEffect(() => { if (armed == null) return undefined; const t = setTimeout(() => setArmed(null), 3000); return () => clearTimeout(t); }, [armed]);
  useEffect(() => { setArmed(null); }, [activeBox, photo]);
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
  // Justify width on a box at its exact size (part 82, Arjang Dec 2): wider spreads its rows; narrower than its longest
  // line gives the text the fewest more lines that fit, the way a narrower column would. One drag remembers the Lines it
  // started from, so dragging back out returns to them (Auto stays Auto).
  const justifyDrag = useRef(null);
  const justifyWidth = (v) => {
    if (!(box.layoutV >= 2) || !measure || !words) return { textWidth: v };
    const key = `${photo}|${activeBox}`, now = Date.now();
    let drag = justifyDrag.current;
    if (!drag || drag.key !== key || now - drag.at > 1200) drag = { key, base: box.lineCount > 0 ? box.lineCount : 0 };
    drag.at = now;
    justifyDrag.current = drag;
    return { textWidth: v, lineCount: justifyLines({ ...box, quote: text }, v, drag.base, measure) };
  };
  // Light only where the font has a Light face (1.20.0): unknown until the sample is drawn, so it starts available.
  const [lightIn, setLightIn] = useState({});
  useEffect(() => {
    let alive = true;
    if (lightIn[box.textFont] === undefined) hasFace(box.textFont, 300).then((ok) => { if (alive) setLightIn((m) => ({ ...m, [box.textFont]: ok })); });
    return () => { alive = false; };
  }, [box.textFont]); // eslint-disable-line react-hooks/exhaustive-deps
  const noLight = lightIn[box.textFont] === false;
  // Every way to pick a color goes through here: after a 50% preset, the text is 100% again (1.20.0, Big Edit item 8).
  // The color deck (part 82, Arjang Dec 2; pages since part 72): Custom Colors, Text Color and Background Color sit side by
  // side in one row that follows her finger and snaps to a page. Every page is two rows tall and starts with the same
  // three tools (the wheel, the picker and random), like the middle one. Colors past two rows go on another page of their
  // kind. Background colors the bars around a carousel photo shown whole, from this photo on.
  const [page, setPage] = useState(null); // a page's id; null: the page it opens on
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
  // Her own colors come first, in her order, then the 11 (1.20.0, Big Edit item 2). A color in both shows once, as hers.
  const own = new Set(brandColors.map((c) => c.hex.toUpperCase()));
  const colors = [...brandColors, ...palette.filter((c) => !own.has(c.hex.toUpperCase()))];
  // Custom: the two 50% colors, her 5 newest colors from the wheel (Recents, part 59), then the ones she saved.
  const savedUp = new Set(savedColors.map((h) => String(h).toUpperCase()));
  const customCells = [
    ...HALF_PRESETS.map((preset) => ({ key: preset.name, preset })),
    ...customColors.slice(0, 5).filter((h) => !savedUp.has(String(h).toUpperCase())).map((hex) => ({ key: `r${hex}`, hex, label: `Recent ${hex}` })),
    ...savedColors.map((hex) => ({ key: `s${hex}`, hex, label: `Custom ${hex}`, saved: true })),
  ];
  const deckPages = [
    ...chunk(customCells).map((cells, k) => ({ id: `custom${k}`, kind: "custom", cells })).reverse(),
    ...chunk(colors).map((cells, k) => ({ id: `text${k}`, kind: "text", cells })),
    ...chunk(colors).map((cells, k) => ({ id: `bg${k}`, kind: "bg", cells })),
  ];
  const shownPage = deckPages.find((p) => p.id === page) || deckPages.find((p) => p.id === (hasBox ? "text0" : "bg0"));
  const shownAt = deckPages.indexOf(shownPage);
  const shown = shownPage.kind;
  const bg = shown === "bg";
  const current = bg ? (slideHere?.barColor || barColor) : box.textColor;
  const pickColor = (hex) => {
    if (!bg) { if (hasBox) setBox(colorPatch(box, hex)); return; }
    if (!barsShowing) return;
    if (onSlideBar && Number.isInteger(photo)) onSlideBar(photo, hex); else onBarColor?.(hex);
  };
  // A color picked off the photo (the picker, on a phone without the browser's own) lands on the page she's on.
  useEffect(() => { if (pickRef) pickRef.current = pickColor; });
  useEffect(() => () => { if (pickRef) pickRef.current = null; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const turnTo = (id) => { setPage(id); setWheelOpen(false); setPickMode(false); };
  // The deck scrolls natively, so the page follows her finger. When it comes to rest, the page it rests on is the one
  // shown; a tap on a dot (or a new page to start on) scrolls there.
  const deck = useRef(null);
  const deckMove = useRef({ busy: false, timer: 0, placed: false });
  const deckNow = useRef(null);
  deckNow.current = { pages: deckPages, id: shownPage.id };
  useLayoutEffect(() => {
    const el = deck.current, m = deckMove.current;
    if (!el) { m.placed = false; return; }
    if (m.busy) return;
    const left = shownAt * el.clientWidth;
    if (Math.abs(el.scrollLeft - left) > 1) el.scrollTo({ left, behavior: m.placed && !stillMotion() ? "smooth" : "auto" });
    m.placed = true;
  });
  useEffect(() => () => clearTimeout(deckMove.current.timer), []);
  const onDeckScroll = () => {
    const el = deck.current, m = deckMove.current;
    if (!el) return;
    m.busy = true;
    clearTimeout(m.timer);
    m.timer = setTimeout(() => {
      m.busy = false;
      const { pages, id } = deckNow.current;
      const p = pages[Math.round(el.scrollLeft / Math.max(1, el.clientWidth))];
      if (p && p.id !== id) turnTo(p.id);
    }, 110);
  };

  function eyedropper() {
    if (typeof window !== "undefined" && window.EyeDropper) {
      new window.EyeDropper().open().then((r) => pickColor(r.sRGBHex.toUpperCase())).catch(() => {});
      return;
    }
    setPickMode(!pickMode);
  }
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
  const titleOf = (kind) => (kind === "custom" ? "Custom Colors" : kind === "bg" ? "Background Color" : "Text Color");
  // A section title that locks a Randomize setting, the way a slider's name does (part 87).
  const lockTitle = (key, label) => {
    if (!onLock || !randomLocks) return <span className="fieldLabel" aria-live="polite">{label}</span>;
    const locked = Boolean(randomLocks[key]);
    return (
      <button type="button" className={locked ? "fieldLabel lockLabel locked" : "fieldLabel lockLabel"} aria-pressed={locked}
        aria-label={`${label}: ${locked ? "locked for Randomize. Tap to unlock" : "tap to lock it for Randomize"}`} onClick={() => onLock(key, !locked)}>
        {label}<span className="sliderLock" aria-hidden="true"><Icon name={locked ? "lock" : "unlock"} size={11} /></span>
      </button>
    );
  };
  const tools = (
    <>
      {/* The far-left picker opens on the color wheel (1.26.0, Arjang #1092). */}
      <button type="button" className={wheelOpen ? "swatch tool rainbow on" : "swatch tool rainbow"} aria-label="Pick any color on the wheel"
        aria-expanded={wheelOpen} onClick={() => setWheelOpen((v) => !v)}>
        <span className="plusDot" aria-hidden="true"><Icon name="plus" size={12} /></span>
      </button>
      <button type="button" className={pickMode ? "swatch tool on" : "swatch tool"} onClick={eyedropper} aria-pressed={pickMode} aria-label="Pick a color from the photo"><Icon name="eyedropper" size={20} /></button>
      <button type="button" className="swatch tool rainbow" onClick={randomColor} aria-label="Random color from the wheel"><Icon name="shuffle" size={18} /></button>
    </>
  );
  // Empty cells keep every page two rows tall.
  const fill = (n) => Array.from({ length: Math.max(0, DECK_CELLS - n) }, (_, i) => <span key={`gap${i}`} className="swatchGap" aria-hidden="true" />);
  const paneBody = (p) => {
    const live = p.kind === "bg" ? barsShowing : hasBox;
    const note = p.kind === "bg"
      ? (carousel && slideHere ? "This photo fills the frame, so it has no background. Pick Bars to show one." : "A background shows around a carousel photo set to Bars.")
      : "Add a text box to color its text.";
    let cells;
    if (p.kind === "custom") {
      cells = p.cells.map((c) => {
        if (c.preset) {
          const on = presetOn(box, c.preset);
          return (
            <button type="button" key={c.key} className={on ? "swatch half on" : "swatch half"} aria-label={c.preset.name} aria-pressed={on}
              style={{ "--tone": `${c.preset.patch.textColor}80`, "--ink": c.preset.patch.textColor === "#000000" ? "#FFFFFF" : "#000000" }}
              onClick={() => setBox(c.preset.patch)}>
              <span aria-hidden="true">50%</span>
            </button>
          );
        }
        if (c.saved && removing) {
          return (
            <button type="button" key={c.key} className="swatch removing" style={{ background: c.hex }} aria-label={`Remove custom ${c.hex}`}
              onClick={() => onRemoveSavedColor?.(c.hex)}>
              <span className="removeDot" aria-hidden="true"><Icon name="close" size={12} /></span>
            </button>
          );
        }
        return (
          <button type="button" key={c.key} className={box.textColor === c.hex ? "swatch on" : "swatch"} style={{ background: c.hex }}
            aria-label={c.label} aria-pressed={box.textColor === c.hex} onClick={() => setBox(colorPatch(box, c.hex))} />
        );
      });
      if (p.id === "custom0" && p.cells.length <= HALF_PRESETS.length) {
        cells.push(<p key="note" className="hint deckNote">Colors from the wheel show here.</p>);
      } else cells.push(...fill(p.cells.length));
    } else {
      cells = [...p.cells.map((c) => (
        <button type="button" key={c.hex} className={(p.kind === "bg" ? slideHere?.barColor || barColor : box.textColor) === c.hex ? "swatch on" : "swatch"}
          style={{ background: c.hex }} aria-label={c.name} aria-pressed={(p.kind === "bg" ? slideHere?.barColor || barColor : box.textColor) === c.hex}
          onClick={() => (p.kind === "bg" ? (onSlideBar && Number.isInteger(photo) ? onSlideBar(photo, c.hex) : onBarColor?.(c.hex)) : setBox(colorPatch(box, c.hex)))} />
      )), ...fill(p.cells.length)];
    }
    return (
      <>
        <div className={live ? "deckGrid" : "deckGrid hidden"} role="group" aria-label={titleOf(p.kind)} aria-hidden={live ? undefined : "true"}
          aria-description={p.kind === "bg" ? "The bars around this photo, and the photos after it, except ones you moved with Reorder." : undefined}>
          {tools}
          {cells}
        </div>
        {!live && <p className="hint deckEmpty">{note}</p>}
      </>
    );
  };
  const colorSection = (
    <div className="colorPages">
      <div className="colorPageHead">
        {/* Text Color and Background Color lock at their titles, like the sliders (part 87, Arjang Dec 2, 1:44 PM). */}
        {shown === "text" ? lockTitle("color", "Text Color") : shown === "bg" ? lockTitle("background", "Background Color")
          : <span className="fieldLabel" aria-live="polite">{titleOf(shown)}</span>}
        {shown === "custom" && savedColors.length > 0 && hasBox && (removing
          ? <button type="button" className="linkBtn deckLink" onClick={() => setRemoving(false)}>Done</button>
          : <button type="button" className="linkBtn muted deckLink" onClick={() => setRemoving(true)}>Remove colors</button>)}
        <div className="colorDots" role="tablist" aria-label="Color pages">
          {deckPages.map((p) => (
            <button type="button" key={p.id} role="tab" aria-selected={shownPage.id === p.id} className={shownPage.id === p.id ? "colorDot on" : "colorDot"}
              aria-label={titleOf(p.kind)} onClick={() => turnTo(p.id)} />
          ))}
        </div>
      </div>
      <div className="colorDeck" ref={deck} onScroll={onDeckScroll}>
        {deckPages.map((p) => (
          <div key={p.id} className={`colorPane ${p.kind}`}>{paneBody(p)}</div>
        ))}
      </div>
      {wheelOpen && (bg ? barsShowing : hasBox) && (
        <ColorWheel value={current} onPick={pickColor} onDone={() => setWheelOpen(false)} saved={savedColors} onSave={onSaveColor} />
      )}
    </div>
  );
  return (
    <section className="editor" aria-label="Edit the text on this cover">
      {/* Top of the sheet, like the original: these sit over the lower part of the photo. */}
      <div className="editorTools">
        <button type="button" className="toolBtn" onClick={onNewBox} disabled={!canAddBox}><Icon name="text" size={20} /> New text box</button>
        {photo === null && (
          <button type="button" className={boxMenu ? "toolBtn on" : "toolBtn"} aria-expanded={boxMenu} aria-controls="boxKinds" onClick={() => setBoxMenu((v) => !v)}>
            <Icon name="mosaic" size={20} /> Mosaic
          </button>
        )}
      </div>
      {/* Part 91 (Arjang Dec 2, 1:44 PM): Mosaic gives a choice, a mosaic or a blur. Each adds a box she drags over what
          to hide. Draw (part 92, 2:44 PM) paints either one with her finger. */}
      {photo === null && boxMenu && (
        <div className="editorTools boxKinds" id="boxKinds" role="group" aria-label="Hide part of the photo">
          <button type="button" className="toolBtn" onClick={() => { setBoxMenu(false); onAddMosaic("mosaic"); }}><Icon name="mosaic" size={20} /> Mosaic</button>
          <button type="button" className="toolBtn" onClick={() => { setBoxMenu(false); onAddMosaic("blur"); }}><Icon name="blur" size={20} /> Blur</button>
          {onDraw && <button type="button" className="toolBtn" onClick={() => { setBoxMenu(false); onDraw(); }}><Icon name="brush" size={20} /> Draw</button>}
        </div>
      )}
      {/* The text boxes (part 82, Arjang Dec 2): Remove this text box sits right after them, under the tools and over the
          sliders. A tap on the box she's on turns its tab into a red minus, and a tap on the minus removes that box. */}
      {here.length > 0 && (
        <div className="boxTabs" role="tablist" aria-label="Text boxes">
          {photo === null && <button role="tab" aria-selected={isMain} className={isMain ? "on" : ""} onClick={() => { setArmed(null); setActiveBox(-1); }}>Quote</button>}
          {here.map((i, n) => (armed === i ? (
            <button key={i} type="button" className="boxTabMinus" aria-label={`Remove Text ${n + 1}`}
              onClick={() => { setArmed(null); onRemoveBox(); }}><Icon name="minus" size={20} /></button>
          ) : (
            <button key={i} role="tab" aria-selected={activeBox === i} className={activeBox === i ? "on" : ""}
              aria-description={activeBox === i ? "Tap again to remove this text box" : undefined}
              onClick={() => { if (activeBox === i) setArmed(i); else { setArmed(null); setActiveBox(i); } }}>Text {n + 1}</button>
          )))}
          {!isMain && hasBox && armed == null && <button type="button" className="boxRemove" onClick={() => { setArmed(null); onRemoveBox(); }}>Remove this text box</button>}
        </div>
      )}
      {!hasBox && <p className="hint emptyPhoto">No text on this photo yet. Add a text box to write on it.</p>}
      {!hasBox && fitControl}
      {!hasBox && carousel && slideHere && slideHere.mediaType !== "video" && colorSection}

      {hasBox && (<>
      {/* Size took Text width's place at the top (1.35.0, Arjang Nov 26). Holding any slider puts it back to its default; a
          tap on its name locks it for Randomize (part 82). */}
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
          {/* Font lock (part 82, Arjang Dec 2): a tap on Font keeps this font on every queued cover and every photo from now
              on, until she taps it again. Picking another font while it's locked moves the lock to that font. */}
          {onSticky ? (
            <button type="button" className={sticky.textFont ? "fieldLabel lockLabel locked" : "fieldLabel lockLabel"} aria-pressed={Boolean(sticky.textFont)}
              aria-label={sticky.textFont ? `Font locked to ${FONT_LABELS[sticky.textFont] || sticky.textFont} for every slide. Tap to unlock` : "Font: tap to lock this font for every slide from now on"}
              onClick={() => onSticky({ textFont: sticky.textFont ? null : box.textFont })}>
              Font<span className="sliderLock" aria-hidden="true"><Icon name={sticky.textFont ? "lock" : "unlock"} size={11} /></span>
            </button>
          ) : <label className="fieldLabel" htmlFor="fontField">Font</label>}
          <div className="selectWrap">
            <select id="fontField" className="field" value={box.textFont} aria-label="Font"
              onChange={(e) => { onSaveNow?.(); setBox({ textFont: e.target.value, ...(onPhotoBox ? { fontSet: true } : {}) }); if (sticky.textFont) onSticky?.({ textFont: e.target.value }); }}>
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
        <Slider label="Justify width" value={box.textWidth} min={20} max={100} unit="%" inline def={STYLE_DEFAULTS.textWidth} onChange={(v) => setBox(justifyWidth(v))} {...lockOf("placement")} />
      )}


      {fitControl}
      {colorSection}

      {/* Weight lock (part 82, Arjang Dec 2): holding a weight keeps it on every queued cover and every photo from now on,
          like the Font lock; a tap on Font weight, or holding the locked weight again, unlocks it. */}
      {onSticky ? (
        <button type="button" className={sticky.fontWeight ? "fieldLabel lockLabel locked" : "fieldLabel lockLabel"} aria-pressed={Boolean(sticky.fontWeight)}
          aria-label={sticky.fontWeight ? "Font weight locked for every slide. Tap to unlock" : "Font weight: tap to lock this weight for every slide from now on"}
          onClick={() => onSticky({ fontWeight: sticky.fontWeight ? null : Number(box.fontWeight) || 500 })}>
          Font weight<span className="sliderLock" aria-hidden="true"><Icon name={sticky.fontWeight ? "lock" : "unlock"} size={11} /></span>
        </button>
      ) : <span className="fieldLabel">Font weight</span>}
      <div className="segmented" role="group" aria-label="Font weight">
        {WEIGHTS.map(([w, name]) => (
          <WeightButton key={w} weight={w} name={name} on={Number(box.fontWeight) === w} locked={Number(sticky.fontWeight) === w} disabled={w === 300 && noLight}
            onTap={() => { setBox({ fontWeight: w }); if (sticky.fontWeight) onSticky?.({ fontWeight: w }); }}
            onHold={onSticky ? () => { onSticky({ fontWeight: Number(sticky.fontWeight) === w ? null : w }); setBox({ fontWeight: w }); } : null} />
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
      <Slider label="Stroke" value={textStrokeOf(box)} min={0} max={12} unit="px" inline def={1} onChange={(v) => setBox({ textStroke: v })} {...lockOf("stroke")} />

      </>)}

    </section>
  );
}

/** Holding a slider without sliding it puts it back to its default (1.35.0, Arjang Nov 26). A slide or a lift before the
 *  hold lands is an ordinary slide. A phone may jump the thumb to the finger as it lands, so a change that soon still
 *  counts as holding; a change after that is her sliding. Returns the pointer handlers, the input's change guard and
 *  whether it just reset (for a short flash). */
const HOLD_RESET_MS = 600;
const LANDING_MS = 150;
function useHoldReset(def, apply) {
  const hold = useRef(null);
  const [flash, setFlash] = useState(false);
  const stop = () => { if (hold.current) { clearTimeout(hold.current.timer); hold.current = null; } };
  useEffect(() => () => stop(), []);
  useEffect(() => {
    if (!flash) return undefined;
    const t = setTimeout(() => setFlash(false), 500);
    return () => clearTimeout(t);
  }, [flash]);
  if (def == null) return { handlers: {}, changed: () => {}, flash: false };
  const handlers = {
    onPointerDown(e) {
      stop();
      const h = { x: e.clientX, y: e.clientY, at: Date.now() };
      h.timer = setTimeout(() => {
        hold.current = null;
        apply(def);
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

/** One Font weight button (part 82): a tap sets the weight, a hold locks it for every slide from now on (or unlocks it). */
const WEIGHT_HOLD_MS = 500;
function WeightButton({ weight, name, on, locked, disabled, onTap, onHold }) {
  const press = useRef(null);
  useEffect(() => () => clearTimeout(press.current?.timer), []);
  return (
    <button type="button" className={[on && "on", locked && "weightLocked"].filter(Boolean).join(" ")} style={{ fontWeight: weight }} aria-pressed={on}
      aria-description={onHold ? (locked ? "Locked for every slide. Press and hold to unlock" : "Press and hold to lock this weight for every slide") : undefined}
      disabled={disabled}
      onPointerDown={(e) => {
        if (!onHold || (e.pointerType === "mouse" && e.button !== 0)) return;
        const p = { x: e.clientX, y: e.clientY, held: false };
        p.timer = setTimeout(() => { p.held = true; navigator.vibrate?.(10); onHold(); }, WEIGHT_HOLD_MS);
        press.current = p;
      }}
      onPointerMove={(e) => { const p = press.current; if (p && !p.held && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 10) { clearTimeout(p.timer); press.current = null; } }}
      onPointerUp={() => clearTimeout(press.current?.timer)} onPointerCancel={() => { clearTimeout(press.current?.timer); press.current = null; }}
      onContextMenu={(e) => e.preventDefault()}
      onClick={() => { const p = press.current; press.current = null; if (p?.held) return; onTap(); }}>
      {name}{locked && <span className="weightLock" aria-hidden="true"><Icon name="lock" size={10} /></span>}
    </button>
  );
}

/** A labelled slider: label and value on one line, the track under them (or beside, when inline). Hold it to reset.
 *  Part 82 (Arjang Dec 2): its name is its lock. A tap on the name locks or unlocks that setting for Randomize (the same
 *  locks as the Randomize menu's); a small lock beside the name turns green while it's locked. Holding the slider puts it
 *  back to its default again (part 81's hold-to-lock is gone: it fought the reset). */
// The color deck's pages (part 82): three tools and eleven colors make two rows of seven.
const DECK_CELLS = 11;
const chunk = (list) => { const out = []; for (let i = 0; i < list.length; i += DECK_CELLS) out.push(list.slice(i, i + DECK_CELLS)); return out.length ? out : [[]]; };
const stillMotion = () => typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

function Slider({ label, value, min, max, unit = "", inline = false, def = null, typed = false, onChange, lockKey = null, locks = null, onLock = null }) {
  const id = `s-${label.replace(/\s+/g, "-").toLowerCase()}`;
  const v = Math.round(Number(value));
  const reset = useHoldReset(def, onChange);
  const canLock = Boolean(lockKey && onLock && locks);
  const locked = canLock && Boolean(locks[lockKey]);
  return (
    <div className={[inline ? "slider inline" : "slider", locked && "locked", reset.flash && "justReset"].filter(Boolean).join(" ")}>
      {canLock ? (
        <button type="button" className={locked ? "sliderName locked" : "sliderName"} aria-pressed={locked}
          aria-label={`${label}: ${locked ? "locked for Randomize. Tap to unlock" : "tap to lock it for Randomize"}`}
          onClick={() => onLock(lockKey, !locked)}>
          {label}<span className="sliderLock" aria-hidden="true"><Icon name={locked ? "lock" : "unlock"} size={11} /></span>
        </button>
      ) : <label htmlFor={id}>{label}</label>}
      {typed ? (
        <input className="sliderNum" type="number" inputMode="numeric" min={min} value={v} aria-label={`${label}, typed`}
          onChange={(e) => { const n = Number(e.target.value); if (Number.isFinite(n) && n >= min) onChange(Math.round(n)); }} />
      ) : <output htmlFor={id}>{v}{unit}</output>}
      <input id={id} type="range" min={min} max={max} value={v} onChange={(e) => { reset.changed(); onChange(Number(e.target.value)); }}
        aria-label={label} aria-description={def != null ? `Press and hold to reset to ${def}${unit}` : undefined} {...reset.handlers}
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
