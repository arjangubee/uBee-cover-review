// The Queue grid's look, kept (1.40.0 part 86, Arjang Dec 2, 11:47 AM: "the text in queue view NEEDS to dictate the
// text formatting in the actual posts ... I love the placement in queue view").
//
// In the live space the grid drew a wide photo's text squeezed. A tile draws its cover's text on a canvas the size of
// the whole photo as the 4:5 tile crops it, so on a photo wider than the tile that canvas is wider than the tile. The
// space's page held every canvas to its box's width, so the text drew narrower and nearer the photo's left edge than
// the cover draws it: every point at f times its distance from the photo's left edge, f = 4/5 over the photo's shape.
// That's the look he loved. The tile can't be squeezed any more (TileCover), so this pass writes the same look into
// each such cover once, and the cover, its post and the grid all draw it.
// - Which covers: queued, not changed by her since Drafts began stamping changes (changedAt), on a photo wider than
//   the tile. Others drew in the grid as they draw.
// - Which boxes: the cover's quote and its text boxes on the cover itself. Boxes on carousel photos aren't in the grid.
// - What changes: horizontalPosition and widthScale (the text's width stretch, 30 is none) times f. At layoutV 2,
//   textWidth (the block's width) times f too, so a justified box spreads to the width it drew at. An older box
//   (layoutV 1) keeps its column, which sets its size. Its size, Lines, height and place down the photo stay.
// - A carousel's cover: the grid drew its text on its whole photo, but its post (and the deck) draws it on the
//   carousel's frame, at least 3:4 (frameAspectOf), so a cover photo taller than 3:4 is cropped to it at her framing
//   (coverFocus). On such a cover each box's verticalPosition moves from the photo's height to the frame's, so the text
//   stays where the grid showed it. Its size and its place across stay: the frame is as wide as the photo. The tile
//   draws on the frame now too.
// - Once per account (settings gridLookAt). Covers that come later draw as they're laid out, in the grid too.
// Each cover keeps what it had (gridLook.was), so the pass can be taken back.

/** The grid's tile shape (width over height), and the tallest a carousel's frame is (renderCover's TALLEST). */
export const TILE = 4 / 5;
export const TALLEST = 3 / 4;
const round1 = (x) => Math.round(x * 10) / 10;
const num = (v, d) => (v != null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : d);
const onCover = (b) => b && (b.slide === undefined || b.slide === null);
const hasText = (b) => Boolean(String(b?.quote || "").trim());

const round4 = (x) => Math.round(x * 1e4) / 1e4;
const liveSlides = (item) => (Array.isArray(item.slides) ? item.slides : []).some((x) => x && !x.deletedAt);

/** How much the grid squeezed a photo of this shape (width over height): 1 for a photo no wider than the tile. */
export const gridSqueeze = (aspect) => (Number(aspect) > TILE ? TILE / Number(aspect) : 1);

/** One box as the grid drew it at squeeze f: the fields that change, and what it had. Missing fields read as defaults. */
export function squeezedBox(box, f) {
  const next = {
    horizontalPosition: round1(num(box.horizontalPosition, 50) * f),
    widthScale: Math.min(50, Math.max(10, round1(num(box.widthScale, 30) * f))),
  };
  const was = { horizontalPosition: box.horizontalPosition ?? null, widthScale: box.widthScale ?? null };
  if (num(box.layoutV, 1) >= 2) {
    next.textWidth = Math.min(100, Math.max(20, Math.round(num(box.textWidth, 84) * f)));
    was.textWidth = box.textWidth ?? null;
  }
  return { next, was };
}

/**
 * The frame a carousel's cover draws on, as a crop of its photo (renderCover's placeInFrame with fit "fill"): its top
 * and height in fractions of the photo's height. Null when the cover draws on its whole photo: no live carousel photos,
 * or a photo 3:4 or wider.
 */
export function coverFrame(item, aspect) {
  const a = Number(aspect);
  if (!liveSlides(item) || !(a > 0) || a >= TALLEST || Math.abs(a - TALLEST) < 0.005) return null;
  const y = Number(item.coverFocus?.y);
  const fy = Number.isFinite(y) ? Math.min(1, Math.max(0, y)) : 0.5;
  const h = a / TALLEST;
  return { top: (1 - h) * fy, h };
}

/** One box moved from its photo's height to its frame's: the field that changes, and what it had. */
export function framedBox(box, frame) {
  const v = num(box.verticalPosition, 50) / 100;
  return { next: { verticalPosition: round1(((v - frame.top) / frame.h) * 100) }, was: { verticalPosition: box.verticalPosition ?? null } };
}

/** Writes the grid's look into one cover (aspect: its photo's width over height). True when it changed. */
export function keepGridLook(item, aspect, at = Date.now()) {
  if (!item || item.status !== "queue" || item.changedAt || item.gridLook) return false;
  const f = gridSqueeze(aspect);
  const frame = f < 1 ? null : coverFrame(item, aspect);
  if (!(f < 1) && !frame) return false;
  const move = (b) => (frame ? framedBox(b, frame) : squeezedBox(b, f));
  const was = { main: null, extras: [] };
  if (hasText(item)) {
    const s = move(item);
    Object.assign(item, s.next);
    was.main = s.was;
  }
  if (Array.isArray(item.extraTexts)) {
    item.extraTexts = item.extraTexts.map((b, i) => {
      if (!onCover(b) || !hasText(b)) return b;
      const s = move(b);
      was.extras.push({ at: i, ...s.was });
      return { ...b, ...s.next };
    });
  }
  if (!was.main && !was.extras.length) return false;
  item.gridLook = { v: 1, ...(frame ? { frame: TALLEST, top: round4(frame.top), h: round4(frame.h) } : { f: round4(f) }), at, was };
  return true;
}
