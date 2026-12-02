import { useEffect, useRef, useState } from "react";
import { carouselPlace, drawCover, ensureFonts, hasCarousel, textBoxes } from "./renderCover.js";

// A grid preview (1.20.0, Big Edit item 19): the photo as a plain image, and with the text overlay on, the cover's text
// drawn over it the way the cover draws it, on the whole photo as the 4:5 tile crops it. The text is drawn only once the
// tile is near the screen, so a long queue stays light on a phone.
const TILE = 4 / 5;

export default function TileCover({ item, quoteOn }) {
  const [natural, setNatural] = useState(null);
  const [near, setNear] = useState(false);
  const img = useRef(null);
  const canvas = useRef(null);
  const hasText = textBoxes(item, quoteOn).length > 0;

  useEffect(() => {
    const el = img.current?.parentElement;
    if (!el || near || !hasText) return undefined;
    if (typeof IntersectionObserver === "undefined") { setNear(true); return undefined; }
    const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) setNear(true); }, { rootMargin: "300px" });
    io.observe(el);
    return () => io.disconnect();
  }, [near, hasText]);

  // The photo fills the tile like object-fit: cover, so the text covers the whole photo, overflowing the tile the same way.
  // Its size is its own (part 86, Arjang Dec 2, 11:47 AM): a page stylesheet that holds canvases to their box
  // (canvas { max-width: 100% }) squeezed a wide photo's text into the tile's width, nearer its left edge, so the grid
  // showed text the cover and its post don't have. A box around the canvas has the size and place, and the canvas
  // fills it, so a rule that holds a canvas to its box, or sets its width or height, leaves it the same.
  const a = natural ? natural.w / natural.h : TILE;
  const wPct = a > TILE ? (a / TILE) * 100 : 100, hPct = a > TILE ? 100 : (TILE / a) * 100;
  // A carousel's cover is drawn on the carousel's frame (part 86), as its post is: a photo taller than 3:4 is cropped
  // to it at her framing (carouselPlace). The tile shows the frame's middle, and the text is drawn on the frame.
  const place = natural && hasCarousel(item) ? carouselPlace(item, null, natural, natural) : null;
  const crop = place?.src && hPct > 100 ? { top: place.src.y / natural.h, h: place.src.h / natural.h } : null;
  // How far down the photo sits (object-position): centered, or with the frame's middle in the tile's middle.
  const P = crop ? Math.min(1, Math.max(0, ((crop.top + crop.h / 2) * hPct - 50) / (hPct - 100))) : 0.5;
  const box = crop ? { w: 100, h: crop.h * hPct, left: 0, top: (100 - hPct) * P + crop.top * hPct }
    : { w: wPct, h: hPct, left: (100 - wPct) / 2, top: (100 - hPct) / 2 };
  useEffect(() => {
    const c = canvas.current, tile = img.current?.parentElement;
    if (!c || !tile || !near) return undefined;
    let alive = true;
    ensureFonts(item, quoteOn).then(() => {
      if (!alive) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = (tile.clientWidth * box.w) / 100, h = (tile.clientHeight * box.h) / 100;
      c.width = Math.max(1, Math.round(w * dpr));
      c.height = Math.max(1, Math.round(h * dpr));
      drawCover(c.getContext("2d"), { ...item, imageEdit: null }, null, c.width, c.height, { quoteOn, safe: true });
    });
    return () => { alive = false; };
  });

  return (
    <>
      <img ref={img} src={item.imageUrl} alt="" loading="lazy" draggable={false} style={crop ? { objectPosition: `50% ${P * 100}%` } : undefined}
        onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth || 1, h: e.currentTarget.naturalHeight || 1 })} />
      {hasText && near && natural && (
        <span className="tileTextBox" aria-hidden="true"
          style={{ width: `${box.w}%`, height: `${box.h}%`, left: `${box.left}%`, top: `${box.top}%` }}>
          <canvas ref={canvas} className="tileText" style={{ width: "100%", height: "100%", maxWidth: "none", maxHeight: "none" }} />
        </span>
      )}
    </>
  );
}
