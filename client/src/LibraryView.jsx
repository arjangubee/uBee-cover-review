import ApprovedGrid from "./ApprovedGrid.jsx";
import Icon from "./icons.jsx";
import { quoteShown } from "./quoteOverlay.js";
import { withLook } from "./renderCover.js";
import { displayTitle } from "./reviewMath.js";
import TileCover from "./TileCover.jsx";

// All covers, behind the back arrow: Queue, Approved and Passed as grids. Approved keeps Select and
// Schedule with Pollen. Tapping a cover opens it.

// Four lists (1.40.0 part 50, Damiana via Rose #1989): Queue, Approved, Skipped (the covers waiting out a skip) and
// Rejected (the Burn pile, part 48). Her own folders follow, then + to make one.
// Cover (part 97, Arjang Dec 4): the photos Quick Sort's swipe up keeps for covers of their own, beside Approved.
const TABS = [["queue", "Queue"], ["approved", "Approved"], ["cover", "Cover"], ["skipped", "Skipped"], ["rejected", "Rejected"]];
const ORDERS = [["random", "Random", "A new random order"], ["recent", "Recent", "The queue's own order"]];

// Quick Sort (1.40.0 part 79, Arjang Nov 30): beside Queue, it opens the fast sorter over the queue's photos.
export default function LibraryView({ list, setList, items, counts, pollenOn, onOpen, onSchedule, onUpload, onClose, canClose, onSongs, onQuickSort = null,
  look = null, quoteOverlay = null, quotesUnlocked = false, loadError = null, listFailed = false, deckOrder = "random", onDeckOrder = null, onReshuffle = null, folders = [], onNewFolder = null, onEditFolder = null }) {
  // Each preview shows its text the way its cover does (1.20.0, Big Edit item 19): the overlay rule, and the queue's look.
  const tile = (item) => {
    const it = withLook(item, look);
    return <TileCover item={it} quoteOn={Boolean(quoteShown(it, quoteOverlay) && quotesUnlocked)} />;
  };
  return (
    <section className="library" aria-label="All covers">
      <header className="libraryHead">
        {canClose
          ? <button type="button" className="iconBtn" onClick={onClose} aria-label="Back to the cover"><Icon name="back" /></button>
          : <span className="iconBtn" aria-hidden="true" />}
        <h1>Covers</h1>
        {onSongs && <button type="button" className="iconBtn" onClick={onSongs} aria-label="Songs from Symphony"><Icon name="note" /></button>}
        <label className="addPhotos">
          <Icon name="photoAdd" size={20} /> Add photos
          <input type="file" accept="image/*" multiple hidden onChange={(e) => { const files = [...e.target.files]; e.target.value = ""; if (files.length) onUpload(files); }} />
        </label>
      </header>
      <div className="listTabs" role="tablist" aria-label="Which covers">
        {onQuickSort && (
          <button type="button" className="quickTab" onClick={onQuickSort} aria-haspopup="dialog">
            <Icon name="swipe" size={16} /> Quick Sort
          </button>
        )}
        {[...TABS, ...folders.map((f) => [`folder:${f.id}`, f.name])].map(([id, name]) => (
          <button type="button" key={id} role="tab" aria-selected={list === id} className={list === id ? "on" : ""} onClick={() => setList(id)}
            ref={list === id ? (el) => el?.scrollIntoView?.({ block: "nearest", inline: "nearest" }) : undefined}>
            {name}{counts ? <span className="tabCount">{counts[id] ?? 0}</span> : null}
          </button>
        ))}
        {onNewFolder && <button type="button" className="newFolder" onClick={onNewFolder} aria-label="New folder"><Icon name="plus" size={18} /></button>}
      </div>
      {list.startsWith("folder:") && (() => {
        const f = folders.find((x) => `folder:${x.id}` === list);
        return f ? (
          <div className="folderBar">
            <p className="hint">{f.keywords}</p>
            {onEditFolder && <button type="button" className="linkBtn" onClick={() => onEditFolder(f)}>Edit</button>}
          </div>
        ) : null;
      })()}
      {list === "skipped" && <p className="hint folderBar">Skipped covers wait out 25 swipes, then go back into the shuffle. They're still in the queue.</p>}
      {/* The deck's order (1.40.0 part 18, room #1583): Random shuffles the deck, Recent keeps the queue's order. */}
      {list === "queue" && onDeckOrder && (
        <div className="deckOrder" role="radiogroup" aria-label="Deck order">
          {ORDERS.map(([id, name, hint]) => (
            <button type="button" key={id} role="radio" aria-checked={deckOrder === id} className={deckOrder === id ? "on" : ""}
              onClick={() => onDeckOrder(id)} title={hint}>
              <Icon name={id === "random" ? "shuffle" : "sort"} size={18} /> {name}
            </button>
          ))}
        </div>
      )}
      {/* Reshuffle (1.40.0 part 47, Arjang #1928): every container in a new random order. Approved and Rejected stay put. */}
      {list === "queue" && onReshuffle && (
        <button type="button" className="reshuffleBtn" onClick={onReshuffle}>
          <Icon name="shuffle" size={18} /> Reshuffle everything
        </button>
      )}
      {loadError /* 1.27.1: a call that didn't load says so and stays until it does, never an empty list */}
      {!items.length && !listFailed && (
        <div className="emptyState">
          <p>{list === "queue" ? "Nothing to review right now." : list === "approved" ? "No approved covers yet." : list === "cover" ? "Nothing in Cover yet."
            : list === "skipped" ? "Nothing skipped right now." : list === "rejected" ? "Nothing rejected yet." : "No covers match this folder's keywords yet."}</p>
          {list === "queue" && <p className="hint">Add photos here, or ask your Muse to bring in your Drive photos. No connectors needed.</p>}
          {list === "cover" && <p className="hint">Swipe a photo up in Quick Sort to keep it here for a cover of its own.</p>}
        </div>
      )}
      {items.length > 0 && (list === "approved" ? (
        <ApprovedGrid items={items} pollenOn={pollenOn} onOpen={onOpen} onSchedule={onSchedule} tile={tile} />
      ) : list === "rejected" ? (
        /* Rejected (1.40.0 part 48, Arjang #1933): Used is kept and never queued again; Burnt deletes 30 days after the burn. */
        [["used", "Used", "Their photo was used. Kept, and never queued again.", items.filter((i) => i.used)],
          ["burnt", "Burnt", "Deleted for good 30 days after you burn them. Rewind brings one back before then.", items.filter((i) => !i.used)]]
          .filter(([, , , list2]) => list2.length).map(([key, name, hint, list2]) => (
            <section key={key} className="rejectedPart" aria-labelledby={`rej-${key}`}>
              <h3 id={`rej-${key}`} className="qpSection">{name} <span>{list2.length}</span></h3>
              <p className="hint rejectedHint">{hint}</p>
              <div className="approvedGrid">
                {list2.map((item) => (
                  <button type="button" key={item.id} data-id={item.id} className="tile" onClick={() => onOpen(item)}
                    aria-label={`Open ${displayTitle(item.title)}${item.burnsAt ? `, deleted ${new Date(item.burnsAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}` : ""}`}>
                    {tile(item)}
                    {item.burnsAt && <span className="burnsAt" aria-hidden="true">{Math.max(0, Math.ceil((item.burnsAt - Date.now()) / 86400000))}d</span>}
                  </button>
                ))}
              </div>
            </section>
          ))
      ) : (
        <div className="approvedGrid">
          {items.map((item) => (
            <button type="button" key={item.id} data-id={item.id} className="tile" onClick={() => onOpen(item)} aria-label={`Open ${displayTitle(item.title)}`}>
              {tile(item)}
            </button>
          ))}
        </div>
      ))}
    </section>
  );
}
