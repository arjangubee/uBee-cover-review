import { useEffect, useRef, useState } from "react";
import { carouselPlace, drawCover, ensureFonts, fontsVersion, hasCarousel, reelPlace } from "./renderCover.js";

// The cover on screen. It is drawn by drawCover, the same function that makes the posted JPEG, so the
// text wraps, sizes and sits exactly where it will post.

const images = new Map(); // photo address -> Promise of a loaded <img>, so going back and forth is instant
const ready = new Map(); // photo address -> the loaded <img>, for an instant first frame
const KEEP = 10; // full-size photos held in memory; a phone has little to spare

/** The photo from this app's own address, so the canvas can always read and export it. */
export const imageUrlFor = (item) => `/api/items/${item.id}/image?v=${encodeURIComponent(String(item.imageUrl || "").slice(-80))}`;

export function loadImage(url) {
  if (!images.has(url)) {
    const p = new Promise((resolve, reject) => {
      const img = new Image();
      img.decoding = "async";
      img.onload = () => { ready.set(url, img); resolve(img); };
      img.onerror = () => reject(new Error("The photo didn't load."));
      img.src = url;
    });
    images.set(url, p);
    p.catch(() => images.delete(url));
    while (images.size > KEEP) {
      const oldest = images.keys().next().value;
      images.delete(oldest);
      ready.delete(oldest);
    }
  }
  return images.get(url);
}

/**
 * The cover fit inside maxW x maxH. children({ cssW, cssH }) draws overlays on top, in CSS pixels. With slideAt (1.20.0,
 * Big Edit item 3) it's one of the cover's carousel photos instead, with the text she put on that photo.
 */
export default function CoverCanvas({ item, quoteOn, maxW, maxH, story = false, detail = 1, safe = false, free = null, slideAt = null, canvasRef, onDrawn, children, className = "", ...rest }) {
  const ref = useRef(null);
  const base = useRef({ key: "", canvas: null });
  const reported = useRef(null);
  const slide = slideAt === null ? null : (item.slides || [])[slideAt] || null;
  const url = slide ? slide.mediaUrl : imageUrlFor(item);
  // The photo belongs to one address: while the next cover's photo loads, nothing of the last one shows.
  const [photo, setPhoto] = useState(() => ({ url, img: ready.get(url) || null, failed: false }));
  const [, setFontsReady] = useState(0);

  useEffect(() => {
    let alive = true;
    const hit = ready.get(url);
    setPhoto({ url, img: hit || null, failed: false });
    if (!hit) {
      loadImage(url).then((i) => { if (alive) setPhoto({ url, img: i, failed: false }); })
        .catch(() => { if (alive) setPhoto({ url, img: null, failed: true }); });
    }
    return () => { alive = false; };
  }, [url]);
  const img = photo.url === url ? photo.img : null;
  const failed = photo.url === url && photo.failed;

  // fontsVersion: her own fonts can arrive after the first draw (1.20.0); then they load and the cover draws again.
  const fontKey = JSON.stringify([quoteOn, item.textFont, item.fontWeight, (item.extraTexts || []).map((b) => [b.textFont, b.fontWeight]), fontsVersion()]);
  useEffect(() => {
    let alive = true;
    ensureFonts(item, quoteOn).then(() => { if (alive) setFontsReady((n) => n + 1); });
    return () => { alive = false; };
  }, [fontKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // In a carousel every photo takes the frame the cover sets (1.40.0 part 39), so a carousel photo needs the cover's size.
  const coverUrl = imageUrlFor(item);
  const framed = !story && hasCarousel(item);
  const [coverSize, setCoverSize] = useState(null);
  useEffect(() => {
    if (!framed || !slide) return undefined;
    let alive = true;
    const hit = ready.get(coverUrl);
    if (hit) setCoverSize({ url: coverUrl, w: hit.naturalWidth, h: hit.naturalHeight });
    else loadImage(coverUrl).then((i) => { if (alive) setCoverSize({ url: coverUrl, w: i.naturalWidth, h: i.naturalHeight }); }).catch(() => {});
    return () => { alive = false; };
  }, [framed, Boolean(slide), coverUrl]); // eslint-disable-line react-hooks/exhaustive-deps
  const natural = img ? { w: img.naturalWidth, h: img.naturalHeight } : null;
  const cover = !framed ? null : slide ? (coverSize?.url === coverUrl ? coverSize : null) : natural;
  const place = framed ? carouselPlace(item, slide, cover, natural) : null;
  const aspect = story ? 9 / 16 : place ? place.frameA : natural ? natural.w / natural.h : 4 / 5;
  let cssW = Math.max(1, maxW), cssH = cssW / aspect;
  if (cssH > maxH) { cssH = Math.max(1, maxH); cssW = cssH * aspect; }

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !img) return;
    // detail > 1 (the magnifier) draws sharper, up to the photo's own pixels and at most 2048 across.
    const screen = Math.min(3, window.devicePixelRatio || 1);
    const dpr = detail > 1 ? Math.max(screen, Math.min(screen * detail, natural.w / cssW, 2048 / cssW)) : screen;
    const W = Math.max(1, Math.round(cssW * dpr)), H = Math.max(1, Math.round(cssH * dpr));
    if (canvas.width !== W) canvas.width = W;
    if (canvas.height !== H) canvas.height = H;
    // Story view is the reel (part 44): a portrait photo fills 9:16, the cover at her framing and each carousel photo
    // centered; a square or landscape photo shows whole with black bars (part 83, Arjang Dec 2).
    const inReel = story ? reelPlace(natural.w, natural.h, slide ? 50 : item.storyPanX, slide ? 50 : item.storyPanY) : null;
    const src = story ? inReel.src : place?.src || null;
    const bars = story ? inReel.bars : place?.bars || null;
    const edit = (!slide && item.imageEdit) || {}; // contrast and mosaics belong to the cover photo
    // The photo with its contrast and mosaic is drawn once per change; text redraws on top of it.
    const key = [img.src, W, H, edit.contrast || "normal", JSON.stringify([edit.mosaics || [], edit.strokes || []]), src ? [src.x, src.y, src.w, src.h].join(",") : "", bars ? JSON.stringify(bars) : ""].join("|");
    if (base.current.key !== key) {
      const layer = base.current.canvas || document.createElement("canvas");
      layer.width = W;
      layer.height = H;
      drawCover(layer.getContext("2d"), { ...item, extraTexts: [] }, img, W, H, { quoteOn: false, src, slideAt, bars });
      base.current = { key, canvas: layer };
    }
    drawCover(canvas.getContext("2d"), { ...item, imageEdit: null }, base.current.canvas, W, H, { quoteOn, safe, free, slideAt }); // safe: the deck's hold (1.13.8)
    if (reported.current !== url) { reported.current = url; if (!slide) onDrawn?.(item.id); }
  });
  useEffect(() => { if (!img) reported.current = null; }, [img]);

  const setRef = (el) => { ref.current = el; if (canvasRef) canvasRef.current = el; };
  const label = slide
    ? ["Carousel photo", ...(item.extraTexts || []).filter((b) => b.slide === slideAt).map((b) => b.quote)].filter(Boolean).join(". ")
    : [item.title, quoteOn && item.quote ? `Quote: ${item.quote}` : "", ...(item.extraTexts || []).filter((b) => b.slide == null).map((b) => b.quote)].filter(Boolean).join(". ");
  return (
    <div className={`coverWrap ${className}`} data-photo={slide ? `slide-${slideAt}` : "cover"} style={{ width: cssW, height: cssH }} {...rest}>
      {failed ? (
        <div className="coverMissing" role="img" aria-label="The photo didn't load">The photo didn't load. Ask your Muse to import it again.</div>
      ) : img ? (
        <canvas ref={setRef} className="coverCanvas" role="img" aria-label={label || "Cover"} />
      ) : (
        <div className="coverLoading" role="img" aria-label="Loading the photo"><span className="loadingDot" /></div>
      )}
      {!failed && img && children?.({ cssW, cssH, natural, place })}
    </div>
  );
}
