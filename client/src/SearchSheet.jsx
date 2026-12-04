import { useEffect, useRef, useState } from "react";
import { api, post } from "./api.js";
import { imageUrlFor } from "./CoverCanvas.jsx";
import Icon from "./icons.jsx";

const LIST_NAMES = { queue: "In queue", approved: "Approved", cover: "Cover", rejected: "Rejected" };
const TAG_GROUPS = [["emotions", "Feelings"], ["things", "Things"], ["actions", "Actions"], ["quotes", "From quotes"], ["songs", "Artists"]];

// Search covers (1.33.0, Arjang Nov 26): a word from the photo's description and the rest (wisteria, bike, sunset), or
// a cover's number (003, 046, 277). Every list is searched; tapping a cover opens it.
// 1.40.0 part 50 (Damiana via Rose #1989): Save keeps what she typed as a keyword chip, there every time she opens Search
// until she taps its x. Tapping chips turns them on, and every chip that's on joins what she types, so they combine. With
// nothing typed, tags from her own covers are one tap away: feelings, things, actions, quote words and artists.
export default function SearchSheet({ onPick, onClose }) {
  const [q, setQ] = useState("");
  const [saved, setSaved] = useState([]);
  const [on, setOn] = useState([]);
  const [tags, setTags] = useState(null);
  useEffect(() => {
    api("/api/search/keywords").then((r) => setSaved(r?.keywords || [])).catch(() => {});
    api("/api/search/tags").then(setTags).catch(() => {});
  }, []);
  const term = [...on, q.trim()].filter(Boolean).join(" ");
  const save = async () => {
    const k = q.trim();
    if (!k) return;
    try { const r = await post("/api/search/keywords", { keyword: k }); setSaved(r.keywords); setOn((v) => [...new Set([...v, k.toLowerCase()])]); setQ(""); } catch { /* stays typed */ }
  };
  const drop = async (k) => {
    setOn((v) => v.filter((x) => x !== k));
    try { const r = await api(`/api/search/keywords?keyword=${encodeURIComponent(k)}`, { method: "DELETE" }); setSaved(r.keywords); } catch { /* fine */ }
  };
  const flip = (k) => setOn((v) => (v.includes(k) ? v.filter((x) => x !== k) : [...v, k]));
  const [found, setFound] = useState(null); // null until a search answers
  const input = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    input.current?.focus();
    const onKey = (e) => { if (e.key === "Escape") onCloseRef.current(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    if (!term) { setFound(null); return undefined; }
    let alive = true;
    const t = setTimeout(async () => {
      try {
        const r = await api(`/api/items/search?q=${encodeURIComponent(term)}`);
        if (alive) setFound(Array.isArray(r?.items) ? r.items : []);
      } catch {
        if (alive) setFound([]);
      }
    }, 200);
    return () => { alive = false; clearTimeout(t); };
  }, [term]);
  return (
    <div className="sheetBackdrop" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="sheet searchSheet" role="dialog" aria-modal="true" aria-labelledby="searchTitle">
        <div className="sheetHead">
          <h2 id="searchTitle">Search covers</h2>
          <button type="button" className="iconBtn" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
        </div>
        <div className="searchRow">
          <input ref={input} className="field" type="search" value={q} onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && q.trim()) save(); }}
            placeholder="A word like wisteria, or a number like 046" aria-label="Search by a word or a cover number" />
          <button type="button" className="saveKey" onClick={save} disabled={!q.trim()}>Save</button>
        </div>
        {saved.length > 0 && (
          <div className="keyChips" role="group" aria-label="Saved keywords">
            {saved.map((k) => (
              <span key={k} className={on.includes(k) ? "keyChip on" : "keyChip"}>
                <button type="button" className="keyChipWord" aria-pressed={on.includes(k)} onClick={() => flip(k)}>{k}</button>
                <button type="button" className="keyChipX" aria-label={`Remove the saved keyword ${k}`} onClick={() => drop(k)}><Icon name="close" size={14} /></button>
              </span>
            ))}
          </div>
        )}
        {!term && tags && TAG_GROUPS.filter(([key]) => tags[key]?.length).map(([key, title]) => (
          <div key={key} className="tagGroup">
            <span className="tagGroupName">{title}</span>
            <div className="tagRow">{tags[key].map((t) => <button type="button" key={t} className="tagChip" onClick={() => setQ(t)}>{t}</button>)}</div>
          </div>
        ))}
        {found && (found.length ? (
          <ul className="searchResults" aria-label="Covers found">
            {found.map((it) => (
              <li key={it.id}>
                <button type="button" className="searchHit" onClick={() => onPick(it)}>
                  <img src={imageUrlFor(it)} alt="" loading="lazy" />
                  <span className="searchWords">
                    <span className="searchId">#{String(it.id).padStart(3, "0")} · {LIST_NAMES[it.status] || it.status}</span>
                    <span className="searchLine">{it.description || it.title}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="hint">No covers match &ldquo;{term}&rdquo;.</p>)}
      </div>
    </div>
  );
}
