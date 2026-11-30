// No pull to refresh (1.40.0 part 77, Arjang Nov 30): a swipe down on the cover was refreshing the app instead of
// randomizing it. Refresh is the bee menu's Refresh alone, so a drag down that starts with the page already at its top,
// and nothing under the finger that can scroll up, is kept from the browser (and from an app that hosts the page). CSS
// overscroll-behavior covers browsers that honor it; this covers the rest. Drags that are more sideways than down, and
// pinches, pass as before.

/** Whether something under the finger can still scroll up, so the drag is that list's to scroll. */
export function canScrollUp(el, stopAt) {
  for (let n = el; n && n !== stopAt; n = n.parentElement) {
    if (n.scrollTop > 0) {
      const y = typeof getComputedStyle === "function" ? getComputedStyle(n).overflowY : "auto";
      if (/(auto|scroll|overlay)/.test(y)) return true;
    }
  }
  return false;
}

/** Whether a drag from (x0, y0) to (x, y) is a pull down that would refresh: mostly down, with the page at its top. */
export function isPullDown({ x0, y0, x, y, pageTop }) {
  const dy = y - y0, dx = x - x0;
  return dy > 0 && Math.abs(dy) >= Math.abs(dx) && pageTop <= 0;
}

export function stopPullRefresh(doc = document, win = window) {
  if (!doc?.addEventListener || doc.documentElement?.dataset?.noPullRefresh) return;
  doc.documentElement.dataset.noPullRefresh = "on";
  let start = null;
  doc.addEventListener("touchstart", (e) => {
    start = e.touches.length === 1 ? { x0: e.touches[0].clientX, y0: e.touches[0].clientY } : null;
  }, { passive: true, capture: true });
  doc.addEventListener("touchmove", (e) => {
    if (!start || e.touches.length !== 1 || !e.cancelable) return;
    const pageTop = win.scrollY || doc.scrollingElement?.scrollTop || 0;
    if (!isPullDown({ ...start, x: e.touches[0].clientX, y: e.touches[0].clientY, pageTop })) return;
    if (canScrollUp(e.target, doc.body)) return;
    e.preventDefault();
  }, { passive: false, capture: true });
  doc.addEventListener("touchend", () => { start = null; }, { passive: true, capture: true });
}
