import { useEffect, useRef } from "react";
import Icon from "./icons.jsx";
import { FONT_LABELS } from "./renderCover.js";

// The T menu and the text composer (1.40.0 part 73, Arjang Nov 29, 3:26 PM item 2).
//
// A tap on the T opens a small see-through menu above it: New Text Box, and Quote. (A hold on the T still hides or shows
// quotes on every cover.) New Text Box opens the composer: the page brings the photo's top edge to the top of the screen,
// the top bar slides away, the keyboard comes up, and the text she types shows on the photo as she types. Just above the
// keyboard sits one bar of five buttons, left to right: Size (hold: Height), Font (hold: Weight), Randomize, Color, and
// Blur (hold: Glass). Every change saves as she goes. The keyboard's return key closes it and keeps what she typed.
// Part 77: a small lock shows on a button whose setting Randomize keeps.

import { BLURS, GLASS, HEIGHTS, SIZES, WEIGHTS, nextFont, nextOf } from "./composeMath.js";

export { WEIGHTS };
const HOLD_MS = 450;
// Part 77 (Arjang Nov 30): a value set through a hold locks that setting for every Randomize (the bar's, the button's and
// the swipe down), on every slide, until she unlocks it in the Randomize menu. Height, Weight and Glass are reached by a
// hold; Color and the bar's Randomize lock on a hold of their own (the color, and the placement).
export const COMPOSE_HOLD_LOCKS = { height: "height", weight: "weight", glass: "glass" };

// The T menu: above the T button, small and see-through. anchor is the T button's box on screen.
export function TMenu({ anchor, onPhoto, quoteOn, photoQuote = false, photoText, onNewBox, onQuote, onPhotoText, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    ref.current?.querySelector("button")?.focus({ preventScroll: true });
    // A tap on the T itself is the T's own: it closes the menu (part 82), so it isn't a tap away.
    const away = (e) => { if (!ref.current?.contains(e.target) && !e.target.closest?.(".quoteBtn")) onClose(); };
    const esc = (e) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("pointerdown", away, true);
    window.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away, true); window.removeEventListener("keydown", esc); };
  }, [onClose]);
  const left = Math.max(8, Math.min(window.innerWidth - 208, anchor.left + anchor.width / 2 - 100));
  const bottom = Math.max(8, window.innerHeight - anchor.top + 8);
  return (
    <div className="tMenu" ref={ref} role="menu" aria-label="Text" style={{ left, bottom }}>
      <button type="button" role="menuitem" className="tMenuItem" onClick={onNewBox}><Icon name="text" size={20} /> New Text Box</button>
      <button type="button" role="menuitem" className="tMenuItem" onClick={onQuote}>
        <Icon name={(onPhoto ? photoQuote : quoteOn) ? "textOff" : "sparkle"} size={20} />
        {onPhoto ? (photoQuote ? "Take the quote off this photo" : "Quote on this photo") : quoteOn ? "Hide the quote" : "Quote"}
      </button>
      {onPhoto && photoText != null && (
        <button type="button" role="menuitem" className="tMenuItem" onClick={onPhotoText}>
          <Icon name={photoText ? "textOff" : "text"} size={20} /> {photoText ? "Hide this photo's text" : "Show this photo's text"}
        </button>
      )}
    </div>
  );
}

// One button of the bar: a tap does its job, a hold switches it to its other job (Size and Height, Font and Weight,
// Blur and Glass). Presses never take the focus, so the keyboard stays up: the touch's own click is cancelled (a phone
// moves the focus on it), and onKeep puts the focus back in the text in case anything took it (part 82, Arjang Dec 2).
function BarButton({ label, icon, swatch = null, onTap, onHold = null, wide = false, ariaLabel, locked = false, onKeep = null }) {
  const press = useRef(null);
  useEffect(() => () => clearTimeout(press.current?.timer), []);
  return (
    <button type="button" className={["composeBtn", wide && "wide", locked && "locked"].filter(Boolean).join(" ")} aria-label={locked ? `${ariaLabel || label}. Locked for Randomize` : ariaLabel || label}
      onPointerDown={(e) => {
        e.preventDefault(); // keeps the focus in the text, so the keyboard stays up
        if (e.pointerType === "mouse" && e.button !== 0) return;
        const p = { held: false, x: e.clientX, y: e.clientY };
        if (onHold) p.timer = setTimeout(() => { p.held = true; navigator.vibrate?.(10); onHold(); }, HOLD_MS);
        press.current = p;
      }}
      onMouseDown={(e) => e.preventDefault()}
      onTouchEnd={(e) => { if (e.cancelable) e.preventDefault(); }}
      onPointerMove={(e) => { const p = press.current; if (p && !p.held && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 12) { clearTimeout(p.timer); press.current = null; } }}
      onPointerUp={() => { const p = press.current; press.current = null; if (!p) return; clearTimeout(p.timer); if (!p.held) onTap(); onKeep?.(); }}
      onPointerCancel={() => { clearTimeout(press.current?.timer); press.current = null; }}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); if (e.shiftKey && onHold) onHold(); else onTap(); } }}>
      {swatch ? <span className="composeSwatch" style={{ background: swatch }} aria-hidden="true" /> : <Icon name={icon} size={20} />}
      <span className="composeLabel">{label}</span>
      {locked && <span className="composeLock" aria-hidden="true"><Icon name="lock" size={11} /></span>}
    </button>
  );
}

// The bar above the keyboard. box: the text box as it draws now. lift: how far the keyboard covers the bottom of the
// screen. modes and their switches live with the page, so a hold's switch survives a new box.
export function ComposeBar({ box, fonts, colors, lift, modes, onMode, onChange, onRandomize, held = {}, onLock, onKeep = null }) {
  const size = SIZES.find(([, px]) => Math.abs(px - Number(box.fontSize)) < 1)?.[0] || "Size";
  const fontName = FONT_LABELS[box.textFont] || box.textFont;
  const color = String(box.textColor || "#FFFFFF").toUpperCase();
  const colorList = colors.map((c) => c.hex.toUpperCase());
  return (
    // It rests right on the keyboard (part 82). A touch anywhere on it keeps the keyboard up, the gaps between buttons too.
    <div className="composeBar" role="toolbar" aria-label="Text style" style={{ bottom: lift + 4 }}
      onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()} onTouchEnd={(e) => { if (e.cancelable) e.preventDefault(); }}>
      {modes.size === "size"
        ? <BarButton onKeep={onKeep} label={size} icon="resize" ariaLabel={`Size ${size}. Tap for the next size, hold for Height`}
            onTap={() => onChange({ fontSize: nextOf(SIZES.map(([, px]) => px), box.fontSize) }, "size")} onHold={() => onMode("size", "height")} locked={held.size === true} />
        : <BarButton onKeep={onKeep} label={`Height ${box.heightScale}`} icon="sort" ariaLabel={`Text height ${box.heightScale}. Tap for the next, hold for Size`}
            onTap={() => onChange({ heightScale: nextOf(HEIGHTS, box.heightScale) }, "height")} onHold={() => onMode("size", "size")} locked={held.height === true} />}
      {modes.font === "font"
        ? <BarButton onKeep={onKeep} label={fontName} icon="text" ariaLabel={`Font ${fontName}. Tap for the next font, hold for Weight`}
            onTap={() => onChange({ textFont: nextFont(fonts, box.textFont) }, "font")} onHold={() => onMode("font", "weight")} locked={held.font === true} />
        : <BarButton onKeep={onKeep} label={`Weight ${box.fontWeight}`} icon="text" ariaLabel={`Weight ${box.fontWeight}. Tap for the next, hold for Font`}
            onTap={() => onChange({ fontWeight: nextOf(WEIGHTS, box.fontWeight) }, "weight")} onHold={() => onMode("font", "font")} locked={held.weight === true} />}
      <BarButton onKeep={onKeep} label="Randomize" icon="dice" wide onTap={onRandomize} ariaLabel="Randomize the layout. Hold to lock the placement"
        onHold={onLock ? () => onLock("placement") : null} locked={held.placement === true} />
      <BarButton onKeep={onKeep} label="Color" swatch={color} ariaLabel="Color. Tap for the next color, hold to lock it" locked={held.color === true}
        onHold={onLock ? () => onLock("color") : null}
        onTap={() => onChange(colorList.length ? { textColor: colorList[(colorList.indexOf(color) + 1) % colorList.length], opacity: Number(box.opacity) < 100 && modes.glass !== "glass" ? 100 : box.opacity } : {}, "color")} />
      {modes.glass === "blur"
        ? <BarButton onKeep={onKeep} label={`Blur ${Math.max(0, Number(box.textBlur))}`} icon="filter" ariaLabel="Blur. Tap for 1, 2 or 3 px, hold for Glass"
            onTap={() => onChange({ textBlur: nextOf(BLURS, box.textBlur), opacity: 100 }, "blur")} onHold={() => onMode("glass", "glass")} locked={held.glass === true} />
        : <BarButton onKeep={onKeep} label={`Glass ${box.opacity}%`} icon="filter" ariaLabel="Glass. Tap for the next see-through level, hold for Blur"
            onTap={() => onChange({ opacity: nextOf(GLASS, box.opacity), textBlur: 0 }, "glass")} onHold={() => onMode("glass", "blur")} locked={held.glass === true} />}
    </div>
  );
}
