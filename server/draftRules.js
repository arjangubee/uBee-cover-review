// Which covers are drafts (1.40.0 part 69, Arjang's call 51), kept apart from the store so tests can read it.
// withPollen: the booking statuses that mean a format is with Pollen already (pollen.js LOCKED).

// What a draft shows: enough for its tile and to open it.
const tile = (i, at) => ({ id: i.id, status: i.status, title: i.title || "", imageUrl: i.imageUrl || "", quote: i.quote || "", changedAt: at });

/** The drafts, newest change first: { posts, reels }. A rejected cover is never a draft. */
export function draftsOf(items, withPollen) {
  const free = (booking) => !(booking && withPollen.includes(booking.status));
  const live = items.filter((i) => i.status !== "rejected");
  const posts = live.filter((i) => i.changedAt && free(i.pollen)).sort((a, b) => b.changedAt - a.changedAt).map((i) => tile(i, i.changedAt));
  const reels = live.filter((i) => i.reelChangedAt && free(i.pollenReel)).sort((a, b) => b.reelChangedAt - a.reelChangedAt).map((i) => tile(i, i.reelChangedAt));
  return { posts, reels };
}
