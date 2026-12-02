// Line icons for the review screen, drawn for this app: one 24px grid, one stroke weight.

const PATHS = {
  back: <path d="M15 5l-7 7 7 7" />,
  forward: <path d="M9 5l7 7-7 7" />,
  skip: <><path d="M5 5.5l7 6.5-7 6.5z" /><path d="M12 5.5l7 6.5-7 6.5z" /><path d="M20.5 5v14" /></>, // 1.32.0: Skip to the end
  arrowLeft: <><path d="M20 12H5" /><path d="M10 7l-5 5 5 5" /></>,
  arrowRight: <><path d="M4 12h15" /><path d="M14 7l5 5-5 5" /></>,
  info: <><circle cx="12" cy="12" r="9.25" /><path d="M12 11v6" /><circle cx="12" cy="7.6" r="0.6" fill="currentColor" /></>,
  undo: <><path d="M5.6 9.5A7.5 7.5 0 1 1 4.6 14" /><path d="M5.3 4.6v5.2h5.2" /></>,
  redo: <><path d="M18.4 9.5A7.5 7.5 0 1 0 19.4 14" /><path d="M18.7 4.6v5.2h-5.2" /></>,
  heart: <path d="M12 20.3s-7.4-4.4-9.1-9.1C1.7 7.8 3.8 4.6 7.1 4.6c2 0 3.6 1.1 4.9 3 1.3-1.9 2.9-3 4.9-3 3.3 0 5.4 3.2 4.2 6.6-1.7 4.7-9.1 9.1-9.1 9.1z" />,
  repost: <><path d="M17 2.8l3.2 3.2L17 9.2" /><path d="M3.8 11.2V10a4 4 0 0 1 4-4h12.4" /><path d="M7 21.2L3.8 18 7 14.8" /><path d="M20.2 12.8V14a4 4 0 0 1-4 4H3.8" /></>,
  download: <><path d="M12 3.5v11.5" /><path d="M7 10l5 5 5-5" /><path d="M4.5 20h15" /></>,
  dislike: <><path d="M7.5 3.5h9.3a2 2 0 0 1 1.9 1.5l1.7 6.6a2 2 0 0 1-1.9 2.5h-4.6l.8 3.7a2.1 2.1 0 0 1-2 2.6l-5.2-6.8z" /><path d="M3.5 3.5h4v10.2h-4z" /></>,
  comment: <path d="M4.5 5.5a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9.2L4.5 20.5z" />,
  edit: <><path d="M14.6 4.4l3.9 3.9L8.3 18.5l-4.8.9.9-4.8z" /><path d="M12.6 6.4l3.9 3.9" /><path d="M13 20h7.5" /></>,
  plus: <><path d="M12 5v14" /><path d="M5 12h14" /></>,
  minus: <path d="M5 12h14" />,
  trash: <><path d="M4 7h16" /><path d="M10 11v6M14 11v6" /><path d="M6 7l1 12.2A2 2 0 0 0 9 21h6a2 2 0 0 0 2-1.8L18 7" /><path d="M9 7V4.8A.8.8 0 0 1 9.8 4h4.4a.8.8 0 0 1 .8.8V7" /></>, // 1.40.0 part 59: the rejected pile
  flame: <path d="M12 21c-4 0-6.8-2.7-6.8-6.4 0-3.2 2.1-5.3 3.6-7 .4 1.8 1.4 3 2.6 3.6C11 7.6 12.4 5 15 3c-.2 2.7.6 4.6 2 6.4 1.3 1.6 1.9 3.2 1.9 5.2C18.9 18.3 16 21 12 21z" />, // 1.40.0 part 45: Burn
  reorder: <><path d="M8 4v16" /><path d="M4.5 7.5 8 4l3.5 3.5" /><path d="M16 20V4" /><path d="M12.5 16.5 16 20l3.5-3.5" /></>, // 1.40.0 part 38
  sparkle: <><path d="M10.5 3.5l1.6 4.6 4.6 1.6-4.6 1.6-1.6 4.6-1.6-4.6-4.6-1.6 4.6-1.6z" /><path d="M17.5 14.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z" /></>,
  play: <path d="M8.5 5.8v12.4l9.8-6.2z" fill="currentColor" stroke="none" />,
  pause: <><path d="M8.5 6v12" /><path d="M15.5 6v12" /></>,
  shuffle: <><path d="M16.5 4h3.5v3.5" /><path d="M4 19.5L20 4" /><path d="M20 16.5V20h-3.5" /><path d="M14.5 14.5L20 20" /><path d="M4 4.5l5.2 5.2" /></>,
  star: <path d="M12 3.6l2.6 5.3 5.8.9-4.2 4.1 1 5.8L12 17l-5.2 2.7 1-5.8-4.2-4.1 5.8-.9z" />,
  check: <path d="M6.8 12.6l3.4 3.4 7-7.2" />,
  text: <><path d="M5.5 6.5V5h13v1.5" /><path d="M12 5v14" /><path d="M9.2 19h5.6" /></>,
  textOff: <><path d="M5.5 6.5V5h13v1.5" /><path d="M12 5v14" /><path d="M9.2 19h5.6" /><path d="M4 4l16 16" /></>,
  mosaic: <><rect x="4" y="4" width="6.5" height="6.5" rx="1.2" /><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.2" /><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.2" /><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.2" /></>,
  arrowDown: <><path d="M12 5v14" /><path d="M6 13l6 6 6-6" /></>, // part 93: back to the newest
  sliders: <><path d="M6 4v6" /><path d="M6 14v6" /><path d="M12 4v2" /><path d="M12 10v10" /><path d="M18 4v10" /><path d="M18 18v2" /><path d="M4 12h4" /><path d="M10 8h4" /><path d="M16 16h4" /></>, // part 93: settings
  brush: <><path d="M19.5 4.5c-1.2-1.2-6.4 3.6-9.1 6.8l1.8 1.8c3.2-2.7 8.5-7.4 7.3-8.6z" /><path d="M10.4 11.3c-1.6.2-3 1.4-3.2 3.1-.2 1.5-.9 2.6-2.7 3.4 2.8 1.2 6.2.6 7.6-1.7.8-1.3.5-2.6.1-3z" /></>, // part 92
  blur: <><path d="M12 3.5c3.4 4.2 5.6 7.4 5.6 10.3a5.6 5.6 0 0 1-11.2 0c0-2.9 2.2-6.1 5.6-10.3z" /><path d="M9.2 14.2a2.9 2.9 0 0 0 2.4 2.7" /></>, // part 91
  eyedropper: <><path d="M14.2 5.6l4.2 4.2" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3l-2.3 2.3-3-3z" /><path d="M14.4 7.8L6 16.2l-1 3.8 3.8-1 8.4-8.4" /></>,
  close: <><path d="M6 6l12 12" /><path d="M18 6L6 18" /></>,
  grid: <><rect x="4" y="4" width="6.5" height="6.5" rx="1" /><rect x="13.5" y="4" width="6.5" height="6.5" rx="1" /><rect x="4" y="13.5" width="6.5" height="6.5" rx="1" /><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1" /></>,
  photoAdd: <><rect x="3.5" y="5" width="14" height="14" rx="2.5" /><path d="M3.5 15.5l4-4 3.5 3.5 2-2 4.5 4.5" /><path d="M19.5 3v5.5" /><path d="M16.75 5.75h5.5" /></>,
  photo: <><rect x="3.5" y="4.5" width="17" height="15" rx="2.5" /><path d="M3.5 16l4.5-4.5 4 4 2.5-2.5 6 6" /><circle cx="15.5" cy="9" r="1.6" /></>, // 1.36.0: Replace Photo
  // 1.40.0 part 62: the photo editor and its tools
  crop: <><path d="M7 3v14h14" /><path d="M3 7h14v14" /></>,
  rotate: <><path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3" /><path d="M6.5 2.8v4h4" /></>,
  mirror: <><path d="M12 3v18" strokeDasharray="2 2.5" /><path d="M9 7 4 17h5z" /><path d="M15 7l5 10h-5z" /></>,
  resize: <><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M8 13v3h3" /><path d="M16 11V8h-3" /><path d="M8 16l8-8" /></>,
  filter: <><circle cx="9" cy="9.5" r="5" /><circle cx="15" cy="9.5" r="5" /><circle cx="12" cy="14.5" r="5" /></>,
  // 1.40.0 part 68: Randomize layout, a die
  dice: <><rect x="4" y="4" width="16" height="16" rx="3.5" /><circle cx="8.5" cy="8.5" r="1.1" fill="currentColor" stroke="none" /><circle cx="15.5" cy="8.5" r="1.1" fill="currentColor" stroke="none" /><circle cx="12" cy="12" r="1.1" fill="currentColor" stroke="none" /><circle cx="8.5" cy="15.5" r="1.1" fill="currentColor" stroke="none" /><circle cx="15.5" cy="15.5" r="1.1" fill="currentColor" stroke="none" /></>,
  // 1.40.0 part 66: Swipe to pick, a card flicked to the side
  swipe: <><rect x="6" y="4" width="10" height="14" rx="2" transform="rotate(-12 11 11)" /><path d="M17.5 8.5c1.6 1 2.6 2.6 2.8 4.5" /><path d="M18.6 14.8l1.8-1.6 1.3 2" /></>,
  collage: <><rect x="3.5" y="3.5" width="11" height="13" rx="1.8" /><rect x="9.5" y="8.5" width="11" height="12" rx="1.8" /></>,
  // 1.40.0 part 69: the bee's places. Drafts is a folder, Beeline a honeycomb cell, Queue a stack of cards.
  folder: <path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2.2h7a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" />,
  hive: <><path d="M12 3.2l7.6 4.4v8.8L12 20.8l-7.6-4.4V7.6z" /><path d="M12 8.2l3.3 1.9v3.8L12 15.8l-3.3-1.9v-3.8z" /></>,
  cards: <><rect x="6.5" y="7" width="11" height="13.5" rx="2" /><path d="M8.5 4.5h7a2 2 0 0 1 2 2" /></>,
  photoEdit: <><rect x="3.5" y="4.5" width="13" height="12" rx="2" /><path d="M3.5 13.5l3.5-3.5 3 3 2-2 4.5 4.5" /><path d="M19.5 9v11" /><path d="M17 12h5" /><path d="M17 17.5h5" /></>,
  chevronDown: <path d="M6 9.5l6 6 6-6" />,
  copy: <><rect x="8.5" y="8.5" width="11" height="11" rx="2" /><path d="M15.5 8.5V6.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2" /></>,
  refresh: <><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" /><path d="M19.8 4.2v4.6h-4.6" /></>,
  zoom: <><circle cx="10.5" cy="10.5" r="6.25" /><path d="M15.1 15.1L20 20" /><path d="M10.5 7.9v5.2" /><path d="M7.9 10.5h5.2" /></>,
  // The Songs screen (1.12), from Symphony's set on the same grid.
  search: <><circle cx="10.5" cy="10.5" r="6.25" /><path d="M15.1 15.1L20 20" /></>,
  external: <><path d="M13.5 4.5h6v6" /><path d="M19.5 4.5L11 13" /><path d="M17 14v4.5a1 1 0 0 1-1 1H5.5a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1H10" /></>,
  note: <><path d="M9 18.2V5.5l10-2v12.2" /><circle cx="6.5" cy="18.2" r="2.5" /><circle cx="16.5" cy="15.7" r="2.5" /></>,
  hot: <path d="M12 21c-3.9 0-6.5-2.6-6.5-6.1 0-3.3 2.4-5.4 3.6-7.9.4 1.6 1.2 2.7 2.3 3.3.2-2.7 1.4-5.4 3.6-7.3.2 3.3 3.5 6 3.5 10.6 0 4.3-2.6 7.4-6.5 7.4z" />,
  library: <><path d="M5 4v16" /><path d="M10 4v16" /><path d="M14.5 4.6l4.8 15" /></>,
  collapse: <path d="M5.5 9l6.5 6.5L18.5 9" />,
  more: <><circle cx="5.5" cy="12" r="1.3" fill="currentColor" stroke="none" /><circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none" /><circle cx="18.5" cy="12" r="1.3" fill="currentColor" stroke="none" /></>,
  lock: <><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></>,
  unlock: <><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 7.6-1.7" /></>,
  minusCircle: <><circle cx="12" cy="12" r="9" /><path d="M8 12h8" /></>,
  plusCircle: <><circle cx="12" cy="12" r="9.25" /><path d="M12 8v8" /><path d="M8 12h8" /></>,
  shieldCheck: <><path d="M12 3.2l7 2.9v5.6c0 4.4-3 7.8-7 9.1-4-1.3-7-4.7-7-9.1V6.1z" /><path d="M8.8 12.1l2.3 2.3 4.3-4.5" /></>, // 1.40.0: Symphony picked this song
  checkCircle: <><circle cx="12" cy="12" r="10" fill="currentColor" stroke="none" /><path d="M7.6 12.4l3 3 5.8-6" stroke="#000" strokeWidth="2.2" /></>,
  prev: <><path d="M6.5 5.5v13" /><path d="M18.5 5.8v12.4l-9.6-6.2z" fill="currentColor" stroke="none" /></>,
  next: <><path d="M17.5 5.5v13" /><path d="M5.5 5.8v12.4l9.6-6.2z" fill="currentColor" stroke="none" /></>,
  sort: <><path d="M8 4.5v15" /><path d="M4.5 8L8 4.5 11.5 8" /><path d="M16 19.5v-15" /><path d="M12.5 16l3.5 3.5 3.5-3.5" /></>,
  video: <><rect x="3.5" y="5.5" width="17" height="13" rx="2.5" /><path d="M10.2 9.4v5.2l4.4-2.6z" fill="currentColor" stroke="none" /></>,
  clip: <><circle cx="12" cy="12" r="9" fill="currentColor" stroke="none" /><path d="M12 7v7.2" stroke="#000" strokeWidth="2" /><path d="M8.8 11.4L12 14.6l3.2-3.2" stroke="#000" strokeWidth="2" /></>,
  // The Beeline screen (1.16): attach, and a file in the room.
  attach: <path d="M20.5 11.6l-8.2 8.2a5.3 5.3 0 0 1-7.5-7.5l8.2-8.2a3.5 3.5 0 0 1 5 5l-8.2 8.2a1.8 1.8 0 0 1-2.5-2.5l7.6-7.6" />,
  file: <><path d="M14 3.5H7a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-10z" /><path d="M14 3.5v5h5" /></>,
};

/** An icon by name. Decorative by default; give it a label when it stands alone. */
export default function Icon({ name, size = 24, filled = false, label, className }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill={filled ? "currentColor" : "none"}
      stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"
      role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : "true"} focusable="false">
      {PATHS[name]}
    </svg>
  );
}
