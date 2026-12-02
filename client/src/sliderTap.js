// Slider taps (1.40.0 part 66, Arjang Nov 29, 12:38 PM item 6): a tap on a slider's bar to the left of its knob moves it
// back one step, and to the right moves it on one step, instead of jumping to where the finger landed. The knob itself
// still drags. Every range input in the app gets this, through one set of listeners. Since part 80 a finger's step comes
// as it lifts, so a drag that starts on a slider still scrolls the page.

const KNOB = 34; // the knob's width in styles.css
const SLOP = 6; // a press this close to the knob is on it

/** Where the knob's middle is, in page pixels. */
export function knobX(rect, value, min, max) {
  const span = max - min || 1;
  return rect.left + KNOB / 2 + ((value - min) / span) * (rect.width - KNOB);
}

/** -1, 0 or 1: a press left of the knob, on it, or right of it. */
export function sideOfKnob(x, rect, value, min, max) {
  const k = knobX(rect, value, min, max);
  if (Math.abs(x - k) <= KNOB / 2 + SLOP) return 0;
  return x < k ? -1 : 1;
}

const setValue = typeof HTMLInputElement === "undefined" ? null : Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;

let ours = false; // our own input and change events, which always go through
function setTo(el, value) {
  if (String(value) === el.value) return;
  setValue.call(el, String(value));
  ours = true;
  try {
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  } finally { ours = false; }
}
function stepFrom(el, from, dir) {
  const min = Number(el.min || 0), max = Number(el.max || 100), st = Number(el.step) > 0 ? Number(el.step) : 1;
  return Math.min(max, Math.max(min, Number(from) + dir * st));
}
function rangeAt(e) {
  const el = e.target;
  if (!setValue || !(el instanceof HTMLInputElement) || el.type !== "range" || el.disabled) return null;
  return el;
}

// The mouse: the press itself steps, as before.
function onMouse(e) {
  const el = rangeAt(e);
  if (!el) return;
  const dir = sideOfKnob(e.clientX, el.getBoundingClientRect(), Number(el.value), Number(el.min || 0), Number(el.max || 100));
  if (!dir) return; // on the knob: a normal drag
  e.preventDefault(); // no jump to the pointer
  setTo(el, stepFrom(el, el.value, dir));
}

// A finger (part 80, Arjang Dec 1 item 5: scrolling is never locked): the step waits for the lift, so a drag that starts
// on a slider's bar scrolls the page instead of being held. Whatever the phone did to the slider as the finger landed is
// put back, so a scroll leaves it as it was and a tap moves it exactly one step.
const TAP_MOVE = 8;
let pending = null; // { el, dir, x, y, from }
function onTouchStart(e) {
  pending = null;
  const el = rangeAt(e);
  if (!el || e.touches.length !== 1) return;
  const t = e.touches[0];
  const from = el.value;
  const dir = sideOfKnob(t.clientX, el.getBoundingClientRect(), Number(from), Number(el.min || 0), Number(el.max || 100));
  if (dir) pending = { el, dir, x: t.clientX, y: t.clientY, from };
}
function onTouchMove(e) {
  const p = pending;
  if (!p) return;
  const t = e.touches[0];
  if (!t || Math.hypot(t.clientX - p.x, t.clientY - p.y) <= TAP_MOVE) return;
  pending = null;
  setTo(p.el, p.from); // a scroll, not a tap: the slider stays where it was
}
// While a finger rests beside the knob, the phone's own jump to the finger never reaches the page: the slider stays put
// until the lift decides it was a tap (one step) or the move decides it was a drag or a scroll.
function onJump(e) {
  const p = pending;
  if (ours || !p || e.target !== p.el) return;
  e.stopImmediatePropagation();
  setValue.call(p.el, p.from);
}
function onTouchEnd(e) {
  const p = pending;
  pending = null;
  if (!p) return;
  if (e.cancelable) e.preventDefault(); // no click, and no jump to the finger
  setTo(p.el, stepFrom(p.el, p.from, p.dir));
}

let installed = false;
export function installSliderTaps(doc = document) {
  if (installed) return;
  installed = true;
  doc.addEventListener("touchstart", onTouchStart, { capture: true, passive: true });
  doc.addEventListener("touchmove", onTouchMove, { capture: true, passive: true });
  doc.addEventListener("touchend", onTouchEnd, { capture: true, passive: false });
  doc.addEventListener("touchcancel", () => { pending = null; }, { capture: true, passive: true });
  doc.addEventListener("input", onJump, { capture: true });
  doc.addEventListener("change", onJump, { capture: true });
  doc.addEventListener("mousedown", onMouse, { capture: true });
}
