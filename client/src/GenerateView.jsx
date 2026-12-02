import { useEffect, useRef, useState } from "react";
import { api, post, upload } from "./api.js";
import Icon from "./icons.jsx";
import HiggsfieldConnect from "./HiggsfieldConnect.jsx";
import { Wheel } from "./Wheels.jsx";

// Generate and Regenerate (part 93, Arjang Dec 2, 2:44 PM): Higgsfield Soul 2 with one of her characters, laid out like
// Higgsfield's own app but read like a text thread: each run's photos, then the prompt under them (tap to see it all,
// Copy to take it), the newest at the bottom. It stays at the bottom unless she scrolls up, and then an arrow takes her
// back down. Generate opens from the + with her account's thread; Regenerate opens from the photo editor with that photo's
// own thread, starting from the photo and the prompt that made it (or her template when this app doesn't know it).
// It opens on her characters until she has chosen one, or when a new one was added since; then on the prompt with the
// last one she chose. The settings (shape, how many, quality, prompt enhance) sit behind the sliders button. Photos she
// taps are picked, and Add puts them in the cover's carousel. Higgsfield's General, Color Transfer, model and Upgrade
// aren't here; the model is always Soul 2.

const SHAPES = ["variety", "9:16", "3:4", "2:3", "1:1", "4:3", "3:2", "16:9"];
const shapeName = (r) => (r === "variety" ? "Variety" : r);
const RATIO = { "9:16": 9 / 16, "3:4": 3 / 4, "2:3": 2 / 3, "1:1": 1, "4:3": 4 / 3, "3:2": 3 / 2, "16:9": 16 / 9 };
const SETTINGS_KEY = "cr-gen-settings";
const readSettings = (fallbackRatio) => {
  try {
    const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
    return { ratio: SHAPES.includes(s.ratio) ? s.ratio : fallbackRatio, count: Number(s.count) >= 1 && Number(s.count) <= 8 ? Number(s.count) : 4,
      resolution: s.resolution === "720p" ? "720p" : "1080p", enhance: s.enhance !== false };
  } catch { return { ratio: fallbackRatio, count: 4, resolution: "1080p", enhance: true }; }
};
const secs = (ms) => `${Math.max(1, Math.round(ms / 1000))}s`;

export default function GenerateView({ mode = "generate", cover, photo = null, room = 19, onAdd, onClose, say = () => {} }) {
  const regen = mode === "regenerate";
  const title = regen ? "Regenerate" : "Generate";
  const [hfs, setHfs] = useState(null); // characters and the connection
  const [failed, setFailed] = useState("");
  const [screen, setScreen] = useState(null); // "connect" | "characters" | "prompt"
  const [canBack, setCanBack] = useState(false); // the picker was opened from the prompt, so it can go back to it
  const [runs, setRuns] = useState([]);
  const [seed, setSeed] = useState(null);
  const [text, setText] = useState("");
  const [settings, setSettingsNow] = useState(() => readSettings("3:4"));
  const [sheet, setSheet] = useState(false);
  const [panel, setPanel] = useState(false); // the Higgsfield connection, opened from the header
  const [picked, setPicked] = useState({}); // run id -> [n]
  const [open, setOpen] = useState({}); // prompts shown whole
  const [sending, setSending] = useState(false);
  const [adding, setAdding] = useState(false);
  const [note, setNote] = useState("");
  const [atBottom, setAtBottom] = useState(true);
  const [now, setNow] = useState(Date.now());
  const thread = useRef(null);
  const stick = useRef(true);
  const field = useRef(null);
  const typed = useRef(false);

  const saveSettings = (next) => { setSettingsNow(next); try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(next)); } catch { /* fine */ } };
  const character = hfs?.characters?.find((c) => c.id === hfs.lastCharacter) || null;
  // When the picker opens on its own (no character chosen yet, or a new one since), a tap on a character is the only
  // way on. Opened from the prompt, it can go back.
  const toPicker = (fromPrompt) => { setCanBack(Boolean(fromPrompt && character)); setScreen("characters"); };
  const back = screen === "characters" && canBack && Boolean(character);

  const loadState = async () => {
    const s = await api("/api/higgsfield");
    setHfs(s);
    return s;
  };
  const loadRuns = async () => {
    const r = regen ? await api(`/api/items/${cover.id}/gen?photo=${encodeURIComponent(photo?.url || cover.imageUrl || "")}`) : await api("/api/gen");
    setRuns(r.runs || []);
    if (regen && r.seed) {
      setSeed(r.seed);
      if (!typed.current) setText(r.seed.prompt || "");
      if (r.shape && !localStorage.getItem(SETTINGS_KEY)) setSettingsNow((s) => ({ ...s, ratio: SHAPES.includes(r.shape) ? r.shape : s.ratio }));
    }
    return r.runs || [];
  };
  useEffect(() => {
    let alive = true;
    Promise.all([loadState(), loadRuns()]).then(([s]) => {
      if (!alive) return;
      const chars = s.characters || [];
      setScreen(!chars.length ? "connect" : s.choose ? "characters" : "prompt");
    }).catch((e) => { if (alive) setFailed(e.message || "Higgsfield didn't load."); });
    return () => { alive = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // While a run is on its way: the clock ticks and the thread is asked again every 2.5 seconds.
  const running = runs.some((r) => r.status === "running");
  useEffect(() => {
    if (!running) return undefined;
    const t = setInterval(() => { setNow(Date.now()); loadRuns().catch(() => {}); }, 2500);
    const c = setInterval(() => setNow(Date.now()), 1000);
    return () => { clearInterval(t); clearInterval(c); };
  }, [running]); // eslint-disable-line react-hooks/exhaustive-deps

  // The newest stays in view: when she's at the bottom, new photos keep her there.
  const scrollKey = JSON.stringify(runs.map((r) => [r.id, r.images.length, r.status])) + (screen || "");
  useEffect(() => {
    const el = thread.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [scrollKey]);
  const onScroll = () => {
    const el = thread.current;
    if (!el) return;
    const bottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    stick.current = bottom;
    setAtBottom(bottom);
  };
  const toBottom = () => {
    const el = thread.current;
    if (!el) return;
    stick.current = true;
    el.scrollTo({ top: el.scrollHeight, behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };

  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      if (sheet) setSheet(false); else if (panel) setPanel(false); else if (back) setScreen("prompt"); else onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const choose = async (id) => {
    try { setHfs(await post(`/api/higgsfield/characters/${id}/choose`)); setScreen("prompt"); setTimeout(() => field.current?.focus({ preventScroll: true }), 50); }
    catch (e) { setNote(e.message); }
  };
  const generate = async (e) => {
    e?.preventDefault();
    const ask = text.trim();
    if (sending || ask.length < 3 || !character) return;
    setSending(true);
    setNote("");
    try {
      const r = await post("/api/gen", { from: mode, itemId: cover.id, photoUrl: photo?.url || null, character: character.id, ask,
        source: regen && seed && ask === String(seed.prompt || "").trim() ? seed.source : "own", ...settings });
      stick.current = true;
      setRuns((list) => [...list, r.run]);
      if (!regen) { setText(""); typed.current = false; }
    } catch (err) { setNote(err.message); } finally { setSending(false); }
  };
  const pickedCount = Object.values(picked).reduce((n, l) => n + l.length, 0);
  const toggle = (run, n) => {
    if ((run.picked || []).includes(n)) return;
    setPicked((p) => {
      const l = p[run.id] || [];
      if (l.includes(n)) return { ...p, [run.id]: l.filter((x) => x !== n) };
      if (pickedCount >= room) { setNote(room > 0 ? `The carousel has room for ${room} more.` : "The carousel is full. Remove a photo to add one."); return p; }
      return { ...p, [run.id]: [...l, n] };
    });
  };
  const add = async () => {
    if (!pickedCount || adding) return;
    setAdding(true);
    setNote("");
    for (const [runId, ns] of Object.entries(picked)) {
      if (!ns.length) continue;
      const why = await onAdd(runId, ns);
      if (why) { setNote(why); setAdding(false); return; }
    }
    setPicked({});
    setAdding(false);
    await loadRuns().catch(() => {});
    say(pickedCount === 1 ? "Added to the carousel." : `${pickedCount} added to the carousel.`);
  };
  const copy = async (words) => {
    try { await navigator.clipboard.writeText(words); setNote("Copied."); } catch { setNote("Copy didn't work here. Hold the prompt to select it."); }
  };

  const summary = `${shapeName(settings.ratio)} · ${settings.count} · ${settings.resolution}`;
  const promptBlock = (key, words, extra = null) => (
    <div className="genPrompt">
      <button type="button" className={open[key] ? "genWords open" : "genWords"} onClick={() => setOpen((o) => ({ ...o, [key]: !o[key] }))}
        aria-expanded={Boolean(open[key])} aria-label={open[key] ? "Show less of the prompt" : "Show all of the prompt"}>{words}</button>
      <div className="genPromptRow">
        {extra}
        <button type="button" className="genCopy" onClick={() => copy(words)}><Icon name="copy" size={16} /> Copy</button>
      </div>
    </div>
  );

  // ---------- Screens ----------
  const head = (
    <div className="genHead">
      <button type="button" className="iconBtn" onClick={back ? () => setScreen("prompt") : onClose}
        aria-label={back ? "Back to the prompt" : `Close ${title}`}><Icon name={back ? "back" : "close"} /></button>
      <h2 id="genTitle">{screen === "characters" ? "Characters" : title}</h2>
      <button type="button" className={panel ? "genHfBtn on" : "genHfBtn"} aria-expanded={panel} onClick={() => setPanel((v) => !v)}>
        Higgsfield <Icon name="chevronDown" size={16} />
      </button>
    </div>
  );
  return (
    <div className="genView" role="dialog" aria-modal="true" aria-labelledby="genTitle">
      {head}
      {panel && hfs && (
        <HiggsfieldPanel state={hfs} onState={(s) => { setHfs(s); if (!(s.characters || []).length) setScreen("connect"); }}
          onManage={() => { setPanel(false); toPicker(screen === "prompt"); }} />
      )}
      {failed && <p className="problem genNote" role="alert">{failed}</p>}
      {!failed && !screen && <p className="hint genNote">Loading Higgsfield.</p>}
      {screen === "connect" && hfs && (
        <div className="genConnect">
          <p className="hint">{hfs.connected ? "Add a character: her Soul 2 ID from the Higgsfield API account." : "Connect Higgsfield with the API key from console.higgsfield.ai and her Soul 2 ID from the same account. They stay in this app."}</p>
          {!hfs.connected ? (
            <HiggsfieldConnect compact onConnect={async (body) => {
              await post("/api/connectors/higgsfield", body);
              const s = await loadState();
              if ((s.characters || []).length) toPicker(false); else setScreen("connect");
            }} />
          ) : <AddCharacter onState={(s) => { setHfs(s); toPicker(false); }} />}
        </div>
      )}
      {screen === "characters" && hfs && (
        <CharacterPicker state={hfs} onState={setHfs} onChoose={choose} />
      )}
      {screen === "prompt" && (
        <>
          <div className="genThread" ref={thread} onScroll={onScroll}>
            {regen && (
              <section className="genEntry start" aria-label="The photo you're regenerating">
                <p className="genStatus">The photo</p>
                <div className="genImages one"><span className="genImg"><img src={photo?.display || photo?.url || cover.imageUrl} alt="The photo you're regenerating" /></span></div>
                {seed && promptBlock("seed", seed.prompt, <span className="genSource">{seed.source === "photo" ? "The prompt that made it" : "From your template"}</span>)}
              </section>
            )}
            {!runs.length && !regen && <p className="hint genEmpty">Write what the photos should show, then Generate. They show up here, newest at the bottom.</p>}
            {runs.map((run) => {
              const mine = picked[run.id] || [];
              const total = run.images.length + (run.status === "running" ? run.pending.length : 0);
              return (
                <section key={run.id} className="genEntry" aria-label={`${run.character?.name || "Her"} photos`}>
                  <p className="genStatus">
                    {run.status === "running" ? <><span className="beaconDot" aria-hidden="true" /> Making {run.count === 1 ? "1 photo" : `${run.count} photos`} · {secs(now - run.startedAt)}</>
                      : run.status === "failed" ? <span className="genFail">{run.error || "These didn't come through."}</span>
                      : <>{run.character?.name || "Done"} · {secs((run.readyAt || now) - run.startedAt)}{run.error ? ` · ${run.error}` : ""}</>}
                  </p>
                  {total > 0 && (
                    <div className={total === 1 ? "genImages one" : "genImages"}>
                      {run.images.map((img) => {
                        const at = mine.indexOf(img.n), done = (run.picked || []).includes(img.n);
                        return (
                          <button type="button" key={img.n} className={done ? "genImg done" : at >= 0 ? "genImg on" : "genImg"} onClick={() => toggle(run, img.n)}
                            aria-pressed={at >= 0} disabled={done} aria-label={`Photo ${img.n}${done ? ", added" : at >= 0 ? ", picked" : ""}`}
                            style={{ aspectRatio: String(RATIO[img.ratio] || 0.75) }}>
                            <img src={img.url} alt="" loading="lazy" decoding="async" draggable={false} />
                            {at >= 0 && <span className="genCheck"><Icon name="check" size={16} /></span>}
                            {done && <span className="genAdded">Added</span>}
                          </button>
                        );
                      })}
                      {run.status === "running" && run.pending.map((r, i) => (
                        <span key={`p${i}`} className="genImg waiting" style={{ aspectRatio: String(RATIO[r] || 0.75) }} aria-label="On its way" />
                      ))}
                    </div>
                  )}
                  {promptBlock(run.id, run.ask || run.prompt,
                    <span className="genSource">{shapeName(run.ratio)} · {run.resolution}{run.enhance ? " · enhanced" : ""}</span>)}
                </section>
              );
            })}
          </div>
          {!atBottom && (
            <button type="button" className="genJump" onClick={toBottom} aria-label="Jump to the newest"><Icon name="arrowDown" size={20} /></button>
          )}
          {pickedCount > 0 && (
            <div className="genAddBar">
              <span>{pickedCount === 1 ? "1 picked" : `${pickedCount} picked`}</span>
              <button type="button" className="genAddBtn" onClick={add} disabled={adding}>{adding ? "Adding" : `Add ${pickedCount} to the carousel`}</button>
            </div>
          )}
          <form className="genBar" onSubmit={generate}>
            {note && <p className="hint genBarNote" role="status" aria-live="polite">{note}</p>}
            <div className="genBarTop">
              <button type="button" className="genChar" onClick={() => toPicker(true)} aria-label={`Character: ${character?.name || "none"}. Switch character`}>
                {character?.picture ? <img src={character.picture} alt="" /> : <span className="genCharBlank"><Icon name="photo" size={14} /></span>}
                <span>{character?.name || "Pick a character"}</span>
                <Icon name="refresh" size={16} />
              </button>
            </div>
            <textarea ref={field} className="genText" rows={2} value={text} placeholder="What should the photos show?"
              onChange={(e) => { typed.current = true; setText(e.target.value); }} aria-label="What the photos should show" />
            <div className="genBarBottom">
              <button type="button" className="genSettingsBtn" onClick={() => setSheet(true)} aria-haspopup="dialog" aria-label={`Settings: ${summary}`}>
                <Icon name="sliders" size={20} /><span>{summary}</span>
              </button>
              <button type="submit" className="genGo" disabled={sending || text.trim().length < 3 || !character}>
                <Icon name="sparkle" size={18} /> {sending ? "Sending" : "Generate"}
              </button>
            </div>
          </form>
        </>
      )}
      {sheet && <GenSettings value={settings} onApply={(v) => { saveSettings(v); setSheet(false); }} onClose={() => setSheet(false)} />}
    </div>
  );
}

/** The settings behind the sliders button, like Higgsfield's own: shape, how many, quality and prompt enhance. Apply keeps
 *  them; X leaves them as they were. Higgsfield's API makes 720p or 1080p; it has no 2k. */
export function GenSettings({ value, onApply, onClose }) {
  const [v, setV] = useState(value);
  const [row, setRow] = useState(null);
  const pick = (key, x) => { setV((o) => ({ ...o, [key]: x })); setRow(null); };
  return (
    <div className="sheetBackdrop above" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="sheet genSheet" role="dialog" aria-modal="true" aria-labelledby="genSetTitle">
        <div className="sheetHead">
          <h2 id="genSetTitle">Settings</h2>
          <button type="button" className="iconBtn" onClick={onClose} aria-label="Close without changes"><Icon name="close" /></button>
        </div>
        <button type="button" className="genRow" aria-expanded={row === "ratio"} onClick={() => setRow(row === "ratio" ? null : "ratio")}>
          <Icon name="crop" size={20} /><span>Aspect ratio</span><b>{shapeName(v.ratio)}</b><Icon name="chevronDown" size={18} />
        </button>
        {row === "ratio" && (
          <div className="genChoices" role="listbox" aria-label="Aspect ratio">
            {SHAPES.map((r) => (
              <button type="button" key={r} role="option" aria-selected={v.ratio === r} className={v.ratio === r ? "on" : ""} onClick={() => pick("ratio", r)}>
                {v.ratio === r && <Icon name="check" size={16} />}{shapeName(r)}{r === "variety" && <small>Three 9:16, two 3:4, two 4:3, one 16:9 per 8</small>}
              </button>
            ))}
          </div>
        )}
        <button type="button" className="genRow" aria-expanded={row === "count"} onClick={() => setRow(row === "count" ? null : "count")}>
          <Icon name="cards" size={20} /><span>Batch size</span><b>{v.count === 1 ? "1 image" : `${v.count} images`}</b><Icon name="chevronDown" size={18} />
        </button>
        {row === "count" && (
          <div className="genWheel">
            <Wheel label="Batch size" options={[1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ value: n, label: String(n) }))} value={v.count} onChange={(n) => setV((o) => ({ ...o, count: n }))} />
          </div>
        )}
        <button type="button" className="genRow" aria-expanded={row === "quality"} onClick={() => setRow(row === "quality" ? null : "quality")}>
          <Icon name="sparkle" size={20} /><span>Quality</span><b>{v.resolution}</b><Icon name="chevronDown" size={18} />
        </button>
        {row === "quality" && (
          <div className="genChoices" role="listbox" aria-label="Quality">
            {["720p", "1080p"].map((q) => (
              <button type="button" key={q} role="option" aria-selected={v.resolution === q} className={v.resolution === q ? "on" : ""} onClick={() => pick("resolution", q)}>
                {v.resolution === q && <Icon name="check" size={16} />}{q}{q === "1080p" && <small>The most Higgsfield's API makes</small>}
              </button>
            ))}
          </div>
        )}
        <div className="genRow static">
          <Icon name="edit" size={20} /><span>Enhance prompt</span>
          <button type="button" role="switch" aria-checked={v.enhance} className="callSwitch genSwitch" onClick={() => setV((o) => ({ ...o, enhance: !o.enhance }))}>
            <span className="track" aria-hidden="true"><span className="knob" /></span><span className="srOnly">Enhance prompt</span>
          </button>
        </div>
        <button type="button" className="genApply" onClick={() => onApply(v)}>Apply</button>
      </div>
    </div>
  );
}

/** Her characters: a card each, the one she chose last outlined. One character fills the screen. A tap chooses it; the
 *  dots on a card rename it, change its picture or remove it. The last card adds one by its Soul 2 ID. */
export function CharacterPicker({ state, onState, onChoose }) {
  const [menu, setMenu] = useState(null);
  const [renaming, setRenaming] = useState(null);
  const [name, setName] = useState("");
  const [armed, setArmed] = useState(null);
  const [adding, setAdding] = useState(false);
  const [note, setNote] = useState("");
  const fileRef = useRef(null);
  const target = useRef(null);
  const list = state.characters || [];
  const act = async (fn) => { setNote(""); try { onState(await fn()); } catch (e) { setNote(e.message); } };
  return (
    <div className={list.length === 1 ? "genChars single" : "genChars"}>
      {note && <p className="problem" role="alert">{note}</p>}
      <div className="genCharGrid">
        {list.map((c) => (
          <div key={c.id} className={c.id === state.lastCharacter ? "genCard on" : "genCard"}>
            <button type="button" className="genCardMain" onClick={() => onChoose(c.id)} aria-label={`Choose ${c.name}`}>
              {c.picture ? <img src={c.picture} alt="" draggable={false} /> : <span className="genCardBlank"><Icon name="photo" size={32} /></span>}
              <span className="genCardName">{c.name}</span>
            </button>
            {!c.fixed && (
              <button type="button" className="genCardMore" aria-label={`More for ${c.name}`} aria-expanded={menu === c.id}
                onClick={() => { setMenu(menu === c.id ? null : c.id); setArmed(null); setRenaming(null); }}><Icon name="more" size={20} /></button>
            )}
            {menu === c.id && (
              <div className="genCardMenu" role="menu">
                {renaming === c.id ? (
                  <form onSubmit={(e) => { e.preventDefault(); if (name.trim()) act(() => post(`/api/higgsfield/characters/${c.id}`, { name: name.trim() })).then(() => { setRenaming(null); setMenu(null); }); }}>
                    <input className="field" autoFocus value={name} maxLength={40} onChange={(e) => setName(e.target.value)} aria-label={`New name for ${c.name}`} />
                    <button type="submit" className="secondaryBtn" disabled={!name.trim()}>Save</button>
                  </form>
                ) : (
                  <>
                    <button type="button" role="menuitem" onClick={() => { setRenaming(c.id); setName(c.name); }}>Rename</button>
                    <button type="button" role="menuitem" onClick={() => { target.current = c.id; fileRef.current?.click(); }}>Change picture</button>
                    <button type="button" role="menuitem" className="danger" onClick={() => {
                      if (armed !== c.id) { setArmed(c.id); return; }
                      act(() => api(`/api/higgsfield/characters/${c.id}`, { method: "DELETE" })).then(() => { setMenu(null); setArmed(null); });
                    }}>{armed === c.id ? "Tap again to remove" : "Remove"}</button>
                  </>
                )}
              </div>
            )}
          </div>
        ))}
        <div className="genCard add">
          {adding ? <AddCharacter onState={(s) => { onState(s); setAdding(false); }} onCancel={() => setAdding(false)} />
            : <button type="button" className="genCardMain" onClick={() => setAdding(true)}><span className="genCardBlank"><Icon name="plus" size={32} /></span><span className="genCardName">Add a character</span></button>}
        </div>
      </div>
      <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => {
        const f = e.target.files[0]; e.target.value = "";
        if (f && target.current) act(() => upload(`/api/higgsfield/characters/${target.current}/picture`, "photo", f)).then(() => setMenu(null));
      }} />
    </div>
  );
}

/** A character by its Soul 2 ID, with a name she can leave blank (Higgsfield's name for it is used). */
export function AddCharacter({ onState, onCancel = null }) {
  const [soul, setSoul] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  return (
    <form className="genAddChar" onSubmit={async (e) => {
      e.preventDefault();
      if (!soul.trim() || busy) return;
      setBusy(true); setNote("");
      try { onState(await post("/api/higgsfield/characters", { soulId: soul.trim(), name: name.trim() })); }
      catch (err) { setNote(err.message); } finally { setBusy(false); }
    }}>
      <input className="field" autoComplete="off" autoCapitalize="off" spellCheck={false} value={soul} onChange={(e) => setSoul(e.target.value)} placeholder="Soul 2 ID" aria-label="Soul 2 ID" />
      <input className="field" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="Name (optional)" aria-label="Name" />
      <div className="genAddRow">
        {onCancel && <button type="button" className="linkBtn muted" onClick={onCancel}>Cancel</button>}
        <button type="submit" className="secondaryBtn" disabled={!soul.trim() || busy}>{busy ? "Checking" : "Add"}</button>
      </div>
      {note && <p className="problem" role="alert">{note}</p>}
    </form>
  );
}

/** The Higgsfield connection, opened from Generate's and Regenerate's header and shown in the info sheet: connected or
 *  not, her characters, and Disconnect (a second tap confirms). */
export function HiggsfieldPanel({ state, onState, onManage = null }) {
  const [armed, setArmed] = useState(false);
  const [note, setNote] = useState("");
  const n = (state.characters || []).length;
  return (
    <div className="genPanel">
      {state.connected || state.ready ? (
        <>
          <p>{state.connected ? "Higgsfield is connected" : "Higgsfield is set up in this space's settings"}{n ? `, with ${n === 1 ? "1 character" : `${n} characters`}.` : "."}</p>
          <div className="genPanelRow">
            {onManage && <button type="button" className="secondaryBtn" onClick={onManage}>Characters</button>}
            {state.connected && (
              <button type="button" className={armed ? "secondaryBtn danger" : "secondaryBtn"} onClick={async () => {
                if (!armed) { setArmed(true); return; }
                try { await api("/api/connectors/higgsfield", { method: "DELETE" }); onState(await api("/api/higgsfield")); setArmed(false); } catch (e) { setNote(e.message); }
              }}>{armed ? "Tap again to disconnect" : "Disconnect"}</button>
            )}
          </div>
        </>
      ) : (
        <>
          <p className="hint">{state.problem || "Connect Higgsfield to make photos of her."}</p>
          <HiggsfieldConnect compact onConnect={async (body) => { await post("/api/connectors/higgsfield", body); onState(await api("/api/higgsfield")); }} />
        </>
      )}
      {note && <p className="problem" role="alert">{note}</p>}
    </div>
  );
}

/** The info sheet's Higgsfield section (part 93): it reads the connection itself. */
export function HiggsfieldInfo({ onChange = null }) {
  const [state, setState] = useState(null);
  useEffect(() => {
    api("/api/higgsfield").then(setState).catch(() => setState({ ready: false, connected: false, characters: [], problem: "Higgsfield isn't answering. Try again." }));
  }, []);
  if (!state) return <p className="hint">Checking Higgsfield.</p>;
  return <HiggsfieldPanel state={state} onState={(s) => { setState(s); onChange?.(s); }} />;
}
