import { useEffect, useRef, useState } from "react";
import { api } from "./api.js";
import { imageUrlFor } from "./CoverCanvas.jsx";
import Icon from "./icons.jsx";

// Drafts (1.40.0 part 69, Arjang Nov 29, 12:38 PM item 9, and call 51): covers and reels she changed that aren't with
// Pollen yet. Two folders, Post Drafts and Reel Drafts, each a window with a collage of the drafts inside. A folder
// opens to its drafts, newest change first; a draft opens on the review screen, in Post or Reel.
const FOLDERS = [["posts", "Post Drafts", "post"], ["reels", "Reel Drafts", "reel"]];
const LIST_NAMES = { queue: "In queue", approved: "Approved", cover: "Cover" };

function Collage({ drafts }) {
  const four = drafts.slice(0, 4);
  return (
    <span className={`draftCollage n${four.length}`} aria-hidden="true">
      {four.map((d) => <img key={d.id} src={imageUrlFor(d)} alt="" loading="lazy" />)}
      {!four.length && <Icon name="collage" size={30} />}
    </span>
  );
}

export default function DraftsSheet({ onOpen, onClose }) {
  const [drafts, setDrafts] = useState(null);
  const [problem, setProblem] = useState(null);
  const [folder, setFolder] = useState(null); // null: the two folders; "posts" or "reels": one opened
  const closeBtn = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    api("/api/drafts").then(setDrafts).catch((e) => setProblem(e.message));
    closeBtn.current?.focus({ preventScroll: true });
    const onKey = (e) => { if (e.key === "Escape") onCloseRef.current(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const open = FOLDERS.find(([key]) => key === folder);
  const list = open && drafts ? drafts[open[0]] : [];
  return (
    <div className="sheetBackdrop" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="sheet draftsSheet" role="dialog" aria-modal="true" aria-labelledby="draftsTitle">
        <div className="sheetHead">
          {open && <button type="button" className="iconBtn" onClick={() => setFolder(null)} aria-label="Back to Drafts"><Icon name="back" /></button>}
          <h2 id="draftsTitle">{open ? open[1] : "Drafts"}</h2>
          <button type="button" className="iconBtn" ref={closeBtn} onClick={onClose} aria-label="Close"><Icon name="close" /></button>
        </div>
        {problem && <p className="problem" role="alert">{problem}</p>}
        {!drafts && !problem && <p className="hint">Finding your drafts…</p>}
        {drafts && !open && (
          <>
            <p className="hint draftsHint">Covers and reels you changed that aren&rsquo;t with Pollen yet.</p>
            <div className="draftFolders">
              {FOLDERS.map(([key, name]) => (
                <button key={key} type="button" className="draftFolder" onClick={() => setFolder(key)}
                  aria-label={`${name}: ${drafts[key].length} ${drafts[key].length === 1 ? "draft" : "drafts"}`}>
                  <Collage drafts={drafts[key]} />
                  <span className="draftFolderName">{name}</span>
                  <span className="draftFolderCount">{drafts[key].length}</span>
                </button>
              ))}
            </div>
          </>
        )}
        {drafts && open && (list.length ? (
          <ul className="draftGrid" aria-label={open[1]}>
            {list.map((d) => (
              <li key={d.id}>
                <button type="button" className="draftTile" onClick={() => onOpen(d, open[2])}>
                  <img src={imageUrlFor(d)} alt="" loading="lazy" />
                  <span className="draftTileId">#{String(d.id).padStart(3, "0")}{LIST_NAMES[d.status] ? ` · ${LIST_NAMES[d.status]}` : ""}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="hint">No {open[2]} drafts. A {open[2]} you change shows here until it&rsquo;s with Pollen.</p>)}
      </div>
    </div>
  );
}
