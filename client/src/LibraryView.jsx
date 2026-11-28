import ApprovedGrid from "./ApprovedGrid.jsx";
import Icon from "./icons.jsx";
import { quoteShown } from "./quoteOverlay.js";
import { withLook } from "./renderCover.js";
import { displayTitle } from "./reviewMath.js";
import TileCover from "./TileCover.jsx";

// All covers, behind the back arrow: Queue, Approved and Passed as grids. Approved keeps Select and
// Schedule with Pollen. Tapping a cover opens it.

const TABS = [["queue", "Queue"], ["approved", "Approved"], ["rejected", "Rejected"]]; // "Rejected" officially (1.40.0 part 48, call 24)
const ORDERS = [["random", "Random", "A new random order"], ["recent", "Recent", "The queue's own order"]];

export default function LibraryView({ list, setList, items, counts, pollenOn, onOpen, onSchedule, onUpload, onClose, canClose, onSongs,
  look = null, quoteOverlay = null, quotesUnlocked = false, loadError = null, listFailed = false, deckOrder = "random", onDeckOrder = null, onReshuffle = null }) {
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
      <div className="modeSwitch three" role="tablist" aria-label="Which covers">
        {TABS.map(([id, name]) => (
          <button type="button" key={id} role="tab" aria-selected={list === id} className={list === id ? "on" : ""} onClick={() => setList(id)}>
            {name}{counts ? ` (${counts[id] ?? 0})` : ""}
          </button>
        ))}
      </div>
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
          <p>{list === "queue" ? "Nothing to review right now." : list === "approved" ? "No approved covers yet." : "Nothing rejected yet."}</p>
          {list === "queue" && <p className="hint">Add photos here, or ask your Muse to bring in your Drive photos. No connectors needed.</p>}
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
