// The text editor sheet's swipes (1.40.0 part 82, Arjang Dec 2). It rests at 56% of the screen and swipes up to 88%. A
// swipe down brings it from 88% back to 56%, or slides it away from 56%. A hard swipe down (a flick) closes it from either
// stop, and a long drag down from 88% carries on past 56% and away. Only the pencil opens it again.

export const FLICK = 0.8; // px per ms down as the finger leaves: a hard swipe
export const FLICK_MIN = 24; // a flick still has to travel this far, so a twitch isn't one

/** Adds where the finger is now to its trail (the last 8 points). The lift itself, where the last move left it, isn't new. */
export function track(trail, y, t = performance.now()) {
  if (trail.length && trail[trail.length - 1].y === y) return trail;
  trail.push({ y, t });
  if (trail.length > 8) trail.shift();
  return trail;
}

/** How fast the finger was going down as it left (px per ms), from its last tenth of a second of moving. A finger that
 *  stopped before letting go wasn't swiping. */
export function speedOf(trail, end = performance.now()) {
  if (trail.length < 2) return 0;
  const last = trail[trail.length - 1];
  if (end - last.t > 120) return 0;
  const first = trail.find((p) => last.t - p.t <= 100) || trail[0];
  return last.t > first.t ? (last.y - first.y) / (last.t - first.t) : 0;
}

/** Where a swipe that let go dy px down (up is below 0) at `speed` takes the sheet: "close", "tall" (88%) or "rest" (56%).
 *  span: the distance between the stops; threshold: how far down from 56% closes it. */
export function sheetRelease({ dy, speed = 0, tall, span, threshold }) {
  if (dy > FLICK_MIN && speed > FLICK) return "close";
  const step = 0.25 * span; // a quarter of the way to the other stop is enough to go there
  if (!tall && dy < 0) return -dy > step ? "tall" : "rest";
  if (tall && dy > span + threshold) return "close";
  if (tall && dy > 0) return dy > step ? "rest" : "tall";
  if (!tall && dy > threshold) return "close";
  return tall ? "tall" : "rest";
}
