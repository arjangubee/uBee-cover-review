// Reorder's drag (1.40.0 part 80, Arjang Dec 1 item 4): which side a held photo is held on, and the order after one move.

export const SIDE = 0.24; // each side zone, as a share of the stage's width
export const PULL = 0.18; // a drag this far (a share of the stage's width) to a side counts as holding it there, wherever it started
export const SLOP = 10;

/**
 * The side a held photo is held on: "left", "right" or "mid". f is the finger's place across the stage (0 to 1), dx how far
 * it has moved since the press, width the stage's width. Dragged that way far enough, or dragged that way into that side of
 * the screen. A photo picked up near an edge doesn't move until she drags it.
 */
export function heldSide(f, dx, width) {
  const far = width * PULL;
  if (dx < -far || (f < SIDE && dx < -SLOP)) return "left";
  if (dx > far || (f > 1 - SIDE && dx > SLOP)) return "right";
  return "mid";
}

/** The list with one entry moved from one place to another, or null when a video would end up first (the cover's place). */
export function movedOrder(list, from, to) {
  const next = [...list];
  const [e] = next.splice(from, 1);
  next.splice(to, 0, e);
  return next[0]?.video ? null : next;
}
