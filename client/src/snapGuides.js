// Snap guides (1.24.0, Arjang #1083, Quill #1085). While a text box is dragged, its left edge, center and right edge
// catch the canvas's vertical center line and its thirds, and its top, middle and bottom catch the horizontal ones.
// Center lines win over thirds when both are in reach. X and Y snap on their own, and past the reach the box is free.

/** The reach of a guide, in screen px (CSS px, so it holds at any pixel density and zoom). */
export const SNAP_PX = 6;

/** The core guides, for the overlay: the vertical center and thirds, then the horizontal ones. */
export const GUIDE_IDS = ["xc", "x1", "x2", "yc", "y1", "y2"];

// 1.40.0 part 57 (Arjang Nov 29 items 10 and 11): the editorial margins on every shape, so a block's edge lines up with
// them, and on a 9:16 photo (the one that turns into a Reel) the Reels safe zone's edges. These are snap lines only:
// nothing holds a block back, and she can drag past any of them. In fractions of the photo.
const MARGIN_X = 0.06, MARGIN_Y = 0.05;
const REEL = { left: 48 / 1080, right: 904 / 1080, top: 230 / 1920, bottom: 1400 / 1920 };
const isReel = (w, h) => Math.abs(Math.log(w / h / (9 / 16))) < 0.04;

/**
 * The guides of a w x h canvas, per axis: the center line first, then the thirds, the margins, and on a 9:16 photo the
 * Reels safe zone. Made once per drag, from the photo's own drawn size, so they sit right on every shape.
 */
export function guidesFor(w, h) {
  const x = [{ id: "xc", at: w / 2, center: true }, { id: "x1", at: w / 3, center: false }, { id: "x2", at: (2 * w) / 3, center: false },
    { id: "xm1", at: MARGIN_X * w, center: false, edge: -1 }, { id: "xm2", at: (1 - MARGIN_X) * w, center: false, edge: 1 }];
  const y = [{ id: "yc", at: h / 2, center: true }, { id: "y1", at: h / 3, center: false }, { id: "y2", at: (2 * h) / 3, center: false },
    { id: "ym1", at: MARGIN_Y * h, center: false, edge: -1 }, { id: "ym2", at: (1 - MARGIN_Y) * h, center: false, edge: 1 }];
  if (w > 0 && h > 0 && isReel(w, h)) {
    x.push({ id: "xr1", at: REEL.left * w, center: false, edge: -1, reel: true }, { id: "xr2", at: REEL.right * w, center: false, edge: 1, reel: true });
    y.push({ id: "yr1", at: REEL.top * h, center: false, edge: -1, reel: true }, { id: "yr2", at: REEL.bottom * h, center: false, edge: 1, reel: true });
  }
  return { x, y };
}

// One axis: the box's low edge, center and high edge against each line. Writes the snapped center and its guide.
function snapAxis(c, half, lines, threshold, out, key, guideKey) {
  let best = null, bestDist = Infinity, shift = 0;
  for (let i = 0; i < lines.length; i++) {
    const g = lines[i];
    // A margin or safe edge catches the block's matching edge only (edge -1: its left or top edge, 1: its right or
    // bottom edge). The center and thirds catch any of the three.
    for (let k = -1; k <= 1; k++) {
      if (g.edge && k !== g.edge) continue;
      const d = g.at - (c + k * half);
      const dist = d < 0 ? -d : d;
      if (dist > threshold) continue;
      if (best === null || (g.center && !best.center) || (g.center === best.center && dist < bestDist)) {
        best = g;
        bestDist = dist;
        shift = d;
      }
    }
  }
  out[key] = c + shift;
  out[guideKey] = best;
}

/**
 * snap(position, bounds, guides, threshold): the dragged box's center { x, y }, its half size { halfW, halfH }, the
 * guides from guidesFor and the reach in px. Returns { x, y, xGuide, yGuide }: the center after snapping and the guide
 * each axis caught (null when free). It writes into `out` when given, so a drag makes no new objects as it moves.
 */
export function snap(position, bounds, guides, threshold, out = {}) {
  snapAxis(position.x, bounds.halfW, guides.x, threshold, out, "x", "xGuide");
  snapAxis(position.y, bounds.halfH, guides.y, threshold, out, "y", "yGuide");
  return out;
}

// The "Snap to guides" setting, on by default, kept on this device.
const KEY = "cr.snapGuides";
export function snapGuidesOn() {
  try { return localStorage.getItem(KEY) !== "off"; } catch { return true; }
}
export function setSnapGuidesOn(on) {
  try { localStorage.setItem(KEY, on ? "on" : "off"); } catch { /* storage off: snapping stays on */ }
}
