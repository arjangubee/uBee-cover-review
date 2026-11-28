// The reel's safe zone (1.40.0 part 43, Arjang #1860): over Story view's 9:16 frame, the places a phone's Reels screen
// covers, drawn the way they sit there (from Arjang's screenshots): the header up top, the column of buttons down the
// right, the name and caption at the bottom left, and the comment bar. The clear rectangle is where text stays seen.
// It's a guide on screen only, never drawn into anything that posts. Its opacity is hers, on a translucent slider.

// The frame is 1080 x 1920. Every number below is in those units.
export const REEL_SAFE = { left: 48, right: 1080 - 176, top: 230, bottom: 1400 };

export default function ReelSafeZone({ opacity = 0.6 }) {
  const s = REEL_SAFE;
  const ink = "#fff";
  const icons = [
    // heart, comment, repost, send, bookmark, then the menu lines, from the top of the column down
    "M0 -14c-6 -12 -26 -12 -26 4c0 12 26 30 26 30s26 -18 26 -30c0 -16 -20 -16 -26 -4z",
    "M-24 0a24 22 0 1 1 10 18l-14 6l4 -14a24 22 0 0 1 0 -10z",
    "M-22 -8h34l-8 -8M22 8h-34l8 8M-22 -8v8M22 8v-8",
    "M-24 -20l50 18l-50 22l10 -20z",
    "M-18 -24h36v48l-18 -14l-18 14z",
    "M-20 -6h40M-20 6h28",
  ];
  return (
    <svg className="reelSafe" viewBox="0 0 1080 1920" preserveAspectRatio="none" aria-hidden="true" style={{ opacity }}>
      <defs>
        <mask id="reelSafeHole">
          <rect width="1080" height="1920" fill="#fff" />
          <rect x={s.left} y={s.top} width={s.right - s.left} height={s.bottom - s.top} rx="18" fill="#000" />
        </mask>
      </defs>
      {/* What the Reels screen covers, dimmed, with the safe rectangle clear. */}
      <rect width="1080" height="1920" fill="rgba(0,0,0,0.42)" mask="url(#reelSafeHole)" />
      <rect x={s.left} y={s.top} width={s.right - s.left} height={s.bottom - s.top} rx="18" fill="none" stroke={ink} strokeOpacity="0.7" strokeWidth="3" strokeDasharray="14 12" />
      <g fill="none" stroke={ink} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round">
        {/* The header: back, the two tabs, the filter button. */}
        <path d="M74 120l-20 22l20 22" />
        <rect x="300" y="118" width="170" height="40" rx="10" fill={ink} fillOpacity="0.85" stroke="none" />
        <rect x="500" y="118" width="190" height="40" rx="10" fill={ink} fillOpacity="0.45" stroke="none" />
        <path d="M968 126h44M968 158h44M982 118v16M998 150v16" />
        {/* The right column, each button with its count under it. */}
        {icons.map((d, i) => (
          <g key={i} transform={`translate(1008 ${880 + i * 150})`}>
            <path d={d} />
            {i < 5 && <rect x="-22" y="46" width="44" height="14" rx="7" fill={ink} fillOpacity="0.6" stroke="none" />}
          </g>
        ))}
        {/* The bottom left: picture, name, caption. */}
        <circle cx="96" cy="1560" r="44" />
        <rect x="160" y="1540" width="230" height="30" rx="15" fill={ink} fillOpacity="0.8" stroke="none" />
        <rect x="420" y="1532" width="150" height="48" rx="14" />
        <rect x="52" y="1640" width="640" height="26" rx="13" fill={ink} fillOpacity="0.6" stroke="none" />
        <rect x="52" y="1690" width="420" height="22" rx="11" fill={ink} fillOpacity="0.4" stroke="none" />
        {/* The comment bar. */}
        <rect x="40" y="1790" width="1000" height="92" rx="46" fill={ink} fillOpacity="0.14" stroke="none" />
        <rect x="90" y="1826" width="260" height="20" rx="10" fill={ink} fillOpacity="0.5" stroke="none" />
      </g>
    </svg>
  );
}
