// Quick Sort's zoom (1.40.0 part 79, Arjang Nov 30): two fingers pinch the photo bigger, straight away, with no zoom
// button. The point between the fingers stays under them. One finger moves a zoomed photo around; it can't slide off.

export const ZOOM_MAX = 6;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/**
 * The zoom while two fingers move: start is { a, b, scale, tx, ty } when the second finger landed, a and b where the
 * fingers are now. Points are measured from the photo's middle. Answers { scale, tx, ty }.
 */
export function pinchTo(start, a, b) {
  const d0 = dist(start.a, start.b), d = dist(a, b);
  const scale = clamp(start.scale * (d0 > 0 ? d / d0 : 1), 1, ZOOM_MAX);
  const c0 = mid(start.a, start.b), c = mid(a, b), k = scale / start.scale;
  return { scale, tx: c.x - (c0.x - start.tx) * k, ty: c.y - (c0.y - start.ty) * k };
}

/** Keeps a photo w x h, zoomed by scale, covering its spot: it moves at most half its extra size each way. */
export function clampPan({ scale, tx, ty }, w, h) {
  if (!(scale > 1)) return { scale: 1, tx: 0, ty: 0 };
  const mx = (w * (scale - 1)) / 2, my = (h * (scale - 1)) / 2;
  return { scale, tx: clamp(tx, -mx, mx), ty: clamp(ty, -my, my) };
}
