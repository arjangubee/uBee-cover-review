// The composer's steps (1.40.0 part 73, Arjang Nov 29, 3:26 PM item 2), kept apart so the tests can read them.

/** Size: Big, Med and Small, as the text's size. */
export const SIZES = [["Big", 150], ["Med", 96], ["Small", 56]];
export const HEIGHTS = [30, 36, 42];
export const WEIGHTS = [400, 500, 700];
export const BLURS = [1, 2, 3];
export const GLASS = [80, 60, 40]; // opacity, with no blur

/** The next step after `now` in a list, going round. A value between steps goes to the next one up (or the first). */
export function nextOf(list, now) {
  const n = Number(now);
  const at = list.indexOf(n);
  if (at >= 0) return list[(at + 1) % list.length];
  const up = [...list].sort((a, b) => a - b).find((v) => v > n);
  return up ?? list[0];
}
/** The next font after `now`, going round her fonts. */
export const nextFont = (fonts, now) => (fonts.length ? fonts[(Math.max(-1, fonts.indexOf(now)) + 1) % fonts.length] : now);

