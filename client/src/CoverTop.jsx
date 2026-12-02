import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Icon from "./icons.jsx";
import { api, post } from "./api.js";
import { hardRefresh } from "./release.js";
import { imageUrlFor, loadImage } from "./CoverCanvas.jsx";
import { aspectLabel, displayTitle, hookRange, parseSong, rankedPicks, spotifyEmbedUrl, symphonyPick } from "./reviewMath.js";
import { clipNow, clipSource, isSilent, unlockAudio } from "./songs/clipSource.js";
import { symphonyIdOf } from "./songs/songsData.js";

// The top of the review screen: the header row that stays put, the Post | Reel switch (named Review deck | Story view
// until 1.40.0 part 59),
// and the song row.

const LIST_WORDS = { queue: "in queue", approved: "approved", rejected: "passed" };


// The bee (1.40.0 part 69, Arjang Nov 29, 12:38 PM item 15): a tap turns the top bar into a row of places, Drafts, Chats,
// Beeline, Queue and Refresh, each with its icon. She swipes it either way and taps one to go there; the bee again brings
// the top bar back. Refresh (the bee's old job since 1.24.0) loads the latest version. Since part 84 (Arjang Dec 2) the
// row has two ends: it starts at Drafts and stops at Refresh, no longer looping.
export const NAV_PLACES = [["drafts", "Drafts", "folder"], ["chats", "Chats", "comment"], ["beeline", "Beeline", "hive"], ["queue", "Queue", "cards"], ["refresh", "Refresh", "refresh"]];
function NavLoop({ onGo }) {
  return (
    <nav className="navLoop" aria-label="Go to">
      {NAV_PLACES.map(([id, label, icon]) => (
        <button key={id} type="button" className="navPlace" onClick={() => onGo(id)}>
          <Icon name={icon} size={22} /> <span>{label}</span>
        </button>
      ))}
    </nav>
  );
}

export function CoverHeader({ list, count, position, total, canUndo, canRedo, onBack, onInfo, onSearch, onUndo, onRedo, onNav, locked = false, away = false }) {
  const [navOpen, setNavOpen] = useState(false);
  // "Cover 12 of 172" when it fits, "12 of 172" when the row is tight.
  const countRef = useRef(null);
  useLayoutEffect(() => {
    const el = countRef.current;
    if (!el) return undefined;
    const fit = () => {
      el.classList.remove("short");
      if (el.scrollWidth > el.clientWidth) el.classList.add("short");
    };
    fit();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(fit) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [position, total, count, list, navOpen]);
  const go = (id) => {
    if (id === "refresh") { hardRefresh(); return; }
    setNavOpen(false);
    onNav?.(id);
  };
  return (
    <header className={["topbar", away && "away", navOpen && "navOpen"].filter(Boolean).join(" ")} inert={away ? true : undefined}>
      {navOpen ? <NavLoop onGo={go} /> : (
        <>
          <button type="button" className="iconBtn" onClick={onBack} disabled={locked} aria-label="All covers"><Icon name="back" /></button>
          <button type="button" className={`queuePill ${list}`} onClick={onBack} disabled={locked} aria-label={`${count} ${LIST_WORDS[list]}. Show all covers`}>
            <span className="pillFace">
              <span className="dot" aria-hidden="true" />
              <span>{count}<span className="pillWords"> {LIST_WORDS[list]}</span></span>
            </span>
          </button>
          <button type="button" className="iconBtn info" onClick={onInfo} disabled={locked} aria-label="Setup and help"><Icon name="info" /></button>
          {/* Search covers by a word or a number (1.33.0, Arjang Nov 26). */}
          <button type="button" className="iconBtn search" onClick={onSearch} disabled={locked} aria-label="Search covers"><Icon name="search" /></button>
          <span className="coverCount" ref={countRef} aria-live="polite">{total ? <><span className="word">Cover </span>{position} of {total}</> : null}</span>
          {/* Undo and redo work with the editor open too (1.13.5), so they follow the stack, not the editor. */}
          <button type="button" className="iconBtn small" onClick={onUndo} disabled={!canUndo} aria-label="Undo"><Icon name="undo" size={22} /></button>
          <button type="button" className="iconBtn small" onClick={onRedo} disabled={!canRedo} aria-label="Redo"><Icon name="redo" size={22} /></button>
        </>
      )}
      <button type="button" className={navOpen ? "beeBtn on" : "beeBtn"} onClick={() => setNavOpen((o) => !o)} disabled={locked && !navOpen}
        aria-expanded={navOpen} aria-label={navOpen ? "Back to the top bar" : "Go to Drafts, Chats, Beeline, Queue or Refresh"}>
        <img src="/brand/ubee-bee-chartreuse.png" alt="" className="bee" />
      </button>
    </header>
  );
}

// Drafts sits right of Reel (part 69, item 9): it opens the Post Drafts and Reel Drafts folders.
export function ModeSwitch({ story, setStory, disabled, away = false, onDrafts }) {
  return (
    <div className={["modeSwitch", onDrafts && "withDrafts", away && "away"].filter(Boolean).join(" ")} inert={away ? true : undefined}>
      <div className="modeTabs" role="tablist" aria-label="View">
        <button type="button" role="tab" aria-selected={!story} className={!story ? "on" : ""} onClick={() => setStory(false)}>Post</button>
        <button type="button" role="tab" aria-selected={story} className={story ? "on" : ""} disabled={disabled} onClick={() => setStory(true)}>Reel</button>
      </div>
      {onDrafts && <button type="button" className="draftsBtn" onClick={onDrafts} aria-haspopup="dialog"><Icon name="folder" size={20} /> Drafts</button>}
    </div>
  );
}

// The play button works like the original's: with a Spotify link it opens Spotify's own player for this cover's
// song, and she taps play inside it (that keeps iOS happy about audio). Closing it, or moving to another cover,
// removes the player, so playback stops. A song with only a preview plays the preview, as in 1.4. A downloaded song
// (1.11) plays its hook clip from this app, ahead of any Spotify link. With Symphony connected (1.12), the note opens
// the Songs screen for this cover.
const NO_CLIP = "This song's clip didn't load.";
// The wash check's words (1.40.0 part 70, Arjang Nov 29, 12:38 PM, second list item 5): [clean, not clean].
const WASH_WORDS = {
  place: ["No location", "Its location (GPS or a place name)"],
  credentials: ["No AI content credentials", "AI content credentials (C2PA)"],
  label: ["No AI label", "An AI label in its metadata"],
  tool: ["No AI tool in its metadata", "An AI tool named in its metadata"],
  name: ["No AI tool in its name", "An AI tool in its name or title"],
};
export function SongRow({ item, onShuffle, onSetSong, onDraft, onSongs, onPlayer, onWashed }) {
  const { artist, title } = parseSong(item.song);
  // A Symphony clip plays from the address the server gives for it (1.13.2): asked for as soon as the cover shows,
  // and read again on every tap, so an address that expires is asked for again.
  const symId = symphonyIdOf(item.songFile);
  const tap = useRef(0); // the latest tap: an address that comes back after another tap, or another cover, doesn't start
  // 1.40.0 part 53 (Damiana via Rose #2032): a Symphony clip is a clip on its own, with or without a stored preview
  // address, so the green button always plays the hook from its timestamp. The Spotify card never opens from it: a song
  // with no clip plays its preview, and one with only a Spotify link has no play button.
  const clip = symId ? `symphony:${symId}` : item.songFile && item.songPreviewUrl ? item.songPreviewUrl : "";
  const preview = clip || item.songPreviewUrl;
  // Part 55 (Arjang's call 30): until Symphony has a cover's clip, play falls back to the Spotify card, the only way that
  // song plays. A cover with a clip never opens it.
  const embed = spotifyEmbedUrl(item.songSpotifyUrl);
  const [cardOpen, setCardOpen] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [clipNote, setClipNote] = useState("");
  const verified = symphonyPick(item); // 1.40.0 part 31: a scored pick, else an older Symphony why
  const [whyOpen, setWhyOpen] = useState(false);
  const whyRef = useRef(null);
  useEffect(() => { setWhyOpen(false); }, [item.id, item.song]);
  // The wash check (part 70): read from the photo's bytes when the cover shows, and again after a wash.
  const [wash, setWash] = useState(null);
  const [washOpen, setWashOpen] = useState(false);
  const [washing, setWashing] = useState(false);
  useEffect(() => { setWash(null); setWashOpen(false); }, [item.id]);
  useEffect(() => { // after a wash the panel stays open and shows the new check
    let alive = true;
    api(`/api/items/${item.id}/wash-check`).then((r) => { if (alive) setWash(r); }).catch(() => { if (alive) setWash({ failed: true }); });
    return () => { alive = false; };
  }, [item.id, item.imageUrl, item.title]);
  const washNow = async () => {
    setWashing(true);
    try {
      const r = await post(`/api/items/${item.id}/wash`, {});
      if (r?.item) onWashed?.(r.item);
      if (r?.report) setWash(r.report);
    } catch (e) {
      setWash((w) => ({ ...w, problem: e.message }));
    }
    setWashing(false);
  };
  // A title longer than its row scrolls slowly back and forth (part 70, item 5): shift is how far it has to go.
  const ownerRef = useRef(null), ownerText = useRef(null);
  const [shift, setShift] = useState(0);
  // The song's name does the same in its own row (part 84, Arjang Dec 2), so the whole name shows without more room.
  const songRef = useRef(null), songText = useRef(null);
  const [songShift, setSongShift] = useState(0);
  useEffect(() => {
    if (!whyOpen && !washOpen) return undefined;
    const close = () => { setWhyOpen(false); setWashOpen(false); };
    const away = (e) => { if (whyRef.current && !whyRef.current.contains(e.target)) close(); };
    const esc = (e) => { if (e.key === "Escape") close(); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
  }, [whyOpen, washOpen]);
  const audio = useRef(null);
  // The photo's ratio beside its number (1.29.0, Quill #1212), from the photo's own pixels.
  const [ratio, setRatio] = useState("");
  useEffect(() => {
    let alive = true;
    setRatio("");
    loadImage(imageUrlFor(item)).then((img) => { if (alive) setRatio(aspectLabel(img.naturalWidth, img.naturalHeight)); }).catch(() => {});
    return () => { alive = false; };
  }, [item.id, item.imageUrl]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const box = ownerRef.current, text = ownerText.current;
    if (!box || !text) return undefined;
    const fit = () => { const d = Math.ceil(text.getBoundingClientRect().width - box.clientWidth); setShift(d > 4 ? d : 0); };
    fit();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(fit) : null;
    ro?.observe(box);
    return () => ro?.disconnect();
  }, [item.title, ratio]);
  useLayoutEffect(() => {
    const box = songRef.current, text = songText.current;
    if (!box || !text) return undefined;
    const fit = () => { const d = Math.ceil(text.getBoundingClientRect().width - box.clientWidth); setSongShift(d > 4 ? d : 0); };
    fit();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(fit) : null;
    ro?.observe(box);
    return () => ro?.disconnect();
  }, [item.song]);
  useEffect(() => {
    tap.current += 1;
    setPlaying(false);
    audio.current?.pause();
    setClipNote("");
    setCardOpen(false);
  }, [item.id, item.song, item.songFile, item.songSpotifyUrl, item.songPreviewUrl]);

  useEffect(() => {
    if (symId) clipSource(symId);
  }, [symId]);

  // No clip plays: the Spotify card when the song has a link (call 30), else a line that says so.
  function noClip() {
    if (embed) { setClipNote(""); setCardOpen(true); } else setClipNote(NO_CLIP);
  }
  function toggle() {
    if (cardOpen) { setCardOpen(false); return; }
    if (!preview) { if (embed) setCardOpen(true); return; }
    const a = audio.current;
    if (!a) return;
    if (playing) { a.pause(); setPlaying(false); return; }
    if (symId) {
      const mine = ++tap.current;
      // Part 54 (Arjang, Nov 28 9:35 PM): the clip's address from the server first, then the address stored on the
      // cover. A tap never does nothing: when neither plays, a line under the song says so.
      const stored = item.songPreviewUrl || "";
      const go = (u, next) => {
        if (mine !== tap.current) return;
        const after = next && next !== u ? next : "";
        if (!u) { if (after) { go(after, ""); return; } setPlaying(false); noClip(); return; }
        if (a.src !== new URL(u, window.location.href).href) a.src = u;
        a.play().then(() => { setPlaying(true); setClipNote(""); }).catch(() => {
          if (mine !== tap.current) return;
          if (after) go(after, "");
          else { setPlaying(false); noClip(); }
        });
      };
      const now = clipNow(symId);
      if (now) go(now, stored); else { unlockAudio(a); clipSource(symId).then((u) => go(u, stored)); }
      return;
    }
    if (isSilent(a)) a.src = preview;
    a.play().then(() => { setPlaying(true); setClipNote(""); }).catch(() => { setPlaying(false); noClip(); });
  }

  // 1.14.1 (Arjang #790 item 3): the Spotify card opens right above the song row, over the space the header and the view
  // switch leave as they move up, so the cover never moves. Since part 55 it opens only for a song with no clip.
  const shown = Boolean(embed && cardOpen);
  useEffect(() => { onPlayer?.(shown); }, [shown, onPlayer]);
  useEffect(() => () => onPlayer?.(false), [onPlayer]);
  return (
    <div className="songWrap" ref={whyRef}>
    {verified && whyOpen && (
      <div className="symWhy" id={`symwhy-${item.id}`} role="region" aria-label="Why Symphony picked this song">
        <div className="symWhyHead">
          <Icon name="shieldCheck" size={18} />
          <strong>Picked by Symphony{verified.score != null && <span className="symScore"> {verified.score}/{verified.max}</span>}</strong>
          <button type="button" className="iconBtn symWhyClose" onClick={() => setWhyOpen(false)} aria-label="Close"><Icon name="close" size={18} /></button>
        </div>
        {verified.reasons ? (
          <>
            <ul className="symReasons">
              {verified.reasons.map((r) => (
                <li key={r.n}><strong>{r.label}{verified.rubric === "v2" ? (r.max ? ` ${r.points}/${r.max}` : " (note)") : ""}.</strong> {r.detail}</li>
              ))}
            </ul>
            {verified.clipWhy && <p className="symClipWhy"><strong>Why this part.</strong> {verified.clipWhy}</p>}
          </>
        ) : <p className="symWhyText">{verified.text}</p>}
        <p className="symWhyFoot">For {verified.song}{verified.recordedAt ? ` · ${new Date(verified.recordedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}` : ""}</p>
      </div>
    )}
    {/* Not Symphony's pick (1.40.0 part 40, Arjang's call 19): the shield shows grey, and a tap says why. */}
    {!verified && item.song && whyOpen && (
      <div className="symWhy" id={`symwhy-${item.id}`} role="region" aria-label="Not Symphony's pick">
        <div className="symWhyHead off">
          <Icon name="shieldCheck" size={18} />
          <strong>Not Symphony's pick</strong>
          <button type="button" className="iconBtn symWhyClose" onClick={() => setWhyOpen(false)} aria-label="Close"><Icon name="close" size={18} /></button>
        </div>
        <p className="symWhyText">{rankedPicks(item).length
          ? "Symphony picked another song for this cover. Tap shuffle to go to its pick."
          : "Symphony hasn't picked a song for this cover yet."}</p>
      </div>
    )}
    {washOpen && wash && (
      <div className="symWhy washWhy" id={`wash-${item.id}`} role="region" aria-label="Pressure-Wash check">
        <div className={["symWhyHead", wash.clean ? "wash" : "off"].join(" ")}>
          <Icon name={wash.clean ? "checkCircle" : "info"} size={18} />
          <strong>{wash.failed ? "Couldn't read this photo" : wash.kind === "video" ? "A video" : wash.clean ? "Pressure-washed" : "Not washed yet"}</strong>
          <button type="button" className="iconBtn symWhyClose" onClick={() => setWashOpen(false)} aria-label="Close"><Icon name="close" size={18} /></button>
        </div>
        {wash.checks?.length > 0 && (
          <ul className="washChecks">
            {wash.checks.map((c) => (
              <li key={c.key} className={c.ok ? "ok" : "no"}><Icon name={c.ok ? "check" : "close"} size={16} /> {WASH_WORDS[c.key]?.[c.ok ? 0 : 1] || c.key}</li>
            ))}
          </ul>
        )}
        {wash.clean === false && (
          <>
            <button type="button" className="washGo" onClick={washNow} disabled={washing}>{washing ? "Washing" : "Wash it"}</button>
            <p className="symWhyText">{wash.ai ? "It has signs of AI, so every metadata block comes off and it gets a random name." : "It keeps its own metadata. Only the location comes off."}</p>
          </>
        )}
        {wash.problem && <p className="problem" role="alert">{wash.problem}</p>}
        {wash.name && <p className="symWhyFoot">{wash.name}</p>}
      </div>
    )}
    {shown && (
      <iframe key={`${item.id}-${embed}`} className="spotifyEmbed" src={embed} title={`Spotify player for ${item.song || "this song"}`}
        allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture" loading="lazy" />
    )}
    <div className="songRow">
      <div className="songMeta">
        {/* The shield sits on the title row, right before the play button (part 53, Damiana via Rose #2032). */}
        <div className="songTitleRow">
          <strong className={shift ? "songOwner marquee" : "songOwner"} ref={ownerRef}
            style={shift ? { "--shift": `-${shift}px`, "--dur": `${Math.max(5, Math.round(shift / 22 + 3))}s` } : undefined}>
            <span className="ownerText" ref={ownerText}>{displayTitle(item.title)}{ratio && <span className="ratioTag"> {ratio}</span>}</span>
          </strong>
          {/* The wash check (part 70): green once the photo carries nothing to wash, and a tap says what it checked. */}
          <button type="button" className={["washBadge", !wash || wash.failed ? "idle" : wash.clean ? "clean" : "dirty", washOpen && "open"].filter(Boolean).join(" ")}
            onClick={() => { setWhyOpen(false); setWashOpen((o) => !o); }} aria-expanded={washOpen} aria-controls={`wash-${item.id}`}
            aria-label={!wash ? "Checking the photo for metadata" : wash.failed ? "Couldn't check the photo. Show more" : wash.clean ? "Pressure-washed. Show the checks" : "Not washed yet. Show what it carries"}>
            <Icon name={wash && wash.clean === false ? "info" : "checkCircle"} size={18} />
          </button>
          {verified && (
            <button type="button" className={whyOpen ? "symBadge open" : "symBadge"} onClick={() => { setWashOpen(false); setWhyOpen((o) => !o); }}
              aria-expanded={whyOpen} aria-controls={`symwhy-${item.id}`}
              aria-label={verified.score != null ? `Symphony picked this song, ${verified.score} of ${verified.max} ${verified.rubric === "v2" ? "points" : "reasons"}. Show why` : "Symphony picked this song. Show why"}>
              <Icon name="shieldCheck" size={18} />
              {verified.score != null && <span className="symBadgeScore" aria-hidden="true">{verified.score}/{verified.max}</span>}
            </button>
          )}
          {!verified && item.song && (
            <button type="button" className={whyOpen ? "symBadge off open" : "symBadge off"} onClick={() => { setWashOpen(false); setWhyOpen((o) => !o); }}
              aria-expanded={whyOpen} aria-controls={`symwhy-${item.id}`} aria-label="Not Symphony's pick. Show why">
              <Icon name="shieldCheck" size={18} />
            </button>
          )}
        </div>
        {/* The song's name isn't hers to type (1.40.0 part 66, Arjang Nov 29, 12:38 PM item 4): shuffle and Songs change it. */}
        <div className="songLineRow">
          <span className={songShift ? "songLine marquee" : "songLine"} ref={songRef} aria-label={`Song: ${item.song || "none yet"}`}
            style={songShift ? { "--shift": `-${songShift}px`, "--dur": `${Math.max(5, Math.round(songShift / 22 + 3))}s` } : undefined}>
            <span className="songText" ref={songText}>
              {item.song ? <>{artist && <>{artist} · </>}<span>{title}</span></> : <span>No song yet. Tap shuffle for one.</span>}
            </span>
          </span>
          {hookRange(item) && <span className="hookRange" aria-label={`Hook from ${hookRange(item)}`}>{hookRange(item)}</span>}
        </div>
      </div>
      {preview || embed ? (
        <>
          <button type="button" className={shown ? "playBtn open" : "playBtn"} onClick={toggle} aria-expanded={embed ? shown : undefined}
            aria-label={shown ? "Close the Spotify player" : !preview ? "Play the song on Spotify" : clip ? (playing ? "Pause the hook" : "Play the hook") : (playing ? "Pause the song preview" : "Play the song preview")}>
            <Icon name={playing || shown ? "pause" : "play"} size={26} /></button>
          {preview && <audio ref={audio} src={symId ? undefined : preview} preload="none" onEnded={() => setPlaying(false)} />}
        </>
      ) : null}
      {onSongs && <button type="button" className="iconBtn" onClick={onSongs} aria-label="Pick a song from Symphony"><Icon name="note" /></button>}
      <button type="button" className="iconBtn" onClick={onShuffle} aria-label="Shuffle the song"><Icon name="shuffle" /></button>
    </div>
    <p className="clipNote" role="status">{clipNote}</p>
    </div>
  );
}
