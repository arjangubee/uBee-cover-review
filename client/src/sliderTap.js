// Slider taps (1.40.0 part 66, Arjang Nov 29, 12:38 PM item 6): a tap on a slider's bar to the left of its knob moves it
// back one step, and to the right moves it on one step, instead of jumping to where the finger landed. The knob itself
// still drags. Every range input in the app gets this, through one listener.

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

function step(el, dir) {
  const min = Number(el.min || 0), max = Number(el.max || 100), st = Number(el.step) > 0 ? Number(el.step) : 1;
  const next = Math.min(max, Math.max(min, Number(el.value) + dir * st));
  if (next === Number(el.value)) return;
  setValue.call(el, String(next));
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

function onPress(e) {
  const el = e.target;
  if (!setValue || !(el instanceof HTMLInputElement) || el.type !== "range" || el.disabled) return;
  const pt = e.touches ? e.touches[0] : e;
  if (!pt || (e.touches && e.touches.length > 1)) return;
  const dir = sideOfKnob(pt.clientX, el.getBoundingClientRect(), Number(el.value), Number(el.min || 0), Number(el.max || 100));
  if (!dir) return; // on the knob: a normal drag
  e.preventDefault(); // no jump to the finger
  step(el, dir);
}

let installed = false;
export function installSliderTaps(doc = document) {
  if (installed) return;
  installed = true;
  doc.addEventListener("touchstart", onPress, { capture: true, passive: false });
  doc.addEventListener("mousedown", onPress, { capture: true });
}
