import { useEffect, useRef, useState } from "react";
import { api, post } from "./api.js";
import Icon from "./icons.jsx";

// A folder of her own (1.40.0 part 50, Damiana via Rose #1989): a name, and keywords that pick its covers. Any cover that
// matches any keyword is in it (the same match Search uses), best match first, never a Rejected one. Suggested tags from
// her covers are one tap to add. Editing a folder can also remove it; the covers stay where they are.
export default function FolderSheet({ folder = null, onSaved, onRemoved, onClose }) {
  const [name, setName] = useState(folder?.name || "");
  const [keywords, setKeywords] = useState(folder?.keywords || "");
  const [tags, setTags] = useState(null);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const first = useRef(null);
  useEffect(() => { first.current?.focus(); api("/api/search/tags").then(setTags).catch(() => setTags(null)); }, []);
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") { e.preventDefault(); onClose(); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const have = keywords.split(/[,\n;]+/).map((k) => k.trim().toLowerCase()).filter(Boolean);
  const addTag = (t) => { if (!have.includes(t)) setKeywords((k) => (k.trim() ? `${k.trim().replace(/,$/, "")}, ${t}` : t)); };
  const save = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const body = { name, keywords };
      const r = folder ? await api(`/api/folders/${folder.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
        : await post("/api/folders", body);
      onSaved(r.folder);
    } catch (e) { setNote(e.message); setSaving(false); }
  };
  const remove = async () => {
    try { await api(`/api/folders/${folder.id}`, { method: "DELETE" }); onRemoved(folder); } catch (e) { setNote(e.message); }
  };
  const groups = tags ? [["Feelings", tags.emotions], ["Things", tags.things], ["Actions", tags.actions], ["From quotes", tags.quotes], ["Artists", tags.songs]] : [];
  return (
    <div className="sheetBackdrop" onClick={(e) => { if (e.target === e.currentTarget && !saving) onClose(); }}>
      <div className="sheet folderSheet" role="dialog" aria-modal="true" aria-labelledby="folderTitle">
        <div className="sheetHead">
          <h2 id="folderTitle">{folder ? "Edit folder" : "New folder"}</h2>
          <button type="button" className="iconBtn" onClick={onClose} disabled={saving} aria-label="Close"><Icon name="close" /></button>
        </div>
        <label className="fieldLabel" htmlFor="folderName">Name</label>
        <input ref={first} id="folderName" className="field" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="Cozy winter" />
        <label className="fieldLabel" htmlFor="folderKeys">Keywords</label>
        <textarea id="folderKeys" className="field" rows={3} maxLength={1000} value={keywords} onChange={(e) => setKeywords(e.target.value)}
          placeholder="snow, sweater, fireplace, Christmas" aria-describedby="folderHint" />
        <p className="hint" id="folderHint">Separate them with commas. Every cover that matches any keyword goes in, from the photo, quote, song or description.</p>
        {groups.filter(([, list]) => list?.length).map(([title, list]) => (
          <div key={title} className="tagGroup">
            <span className="tagGroupName">{title}</span>
            <div className="tagRow">
              {list.map((t) => <button type="button" key={t} className={have.includes(t) ? "tagChip on" : "tagChip"} aria-pressed={have.includes(t)} onClick={() => addTag(t)}>{t}</button>)}
            </div>
          </div>
        ))}
        {note && <p className="problem" role="alert">{note}</p>}
        <div className="folderFoot">
          {folder && <button type="button" className="linkBtn danger" onClick={remove} disabled={saving}>Remove folder</button>}
          <button type="button" className="qpAdd" onClick={save} disabled={saving || !name.trim() || !keywords.trim()}>{saving ? "Saving" : folder ? "Save" : "Make folder"}</button>
        </div>
      </div>
    </div>
  );
}
