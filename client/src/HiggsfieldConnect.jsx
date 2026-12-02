import { useState } from "react";

// Connect Higgsfield (1.40.0 part 85, call 46 path 2): the owner pastes the API key ID, its secret and the creator's
// Soul 2 ID from the same Higgsfield API account (console.higgsfield.ai). The app checks the key with Higgsfield without
// making a photo, keeps all three in its own settings, and never shows them again. Nothing goes through a chat.
// Used in the photo editor's Regenerate tool (compact: its problem line above says what's missing) and in the info sheet.
export default function HiggsfieldConnect({ onConnect, compact = false }) {
  const [keyId, setKeyId] = useState("");
  const [keySecret, setKeySecret] = useState("");
  const [soulId, setSoulId] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const filled = keyId.trim() && keySecret.trim() && soulId.trim();

  async function submit(e) {
    e.preventDefault();
    if (!filled || busy) return;
    setBusy(true);
    setNote("");
    try {
      await onConnect({ keyId: keyId.trim(), keySecret: keySecret.trim(), soulId: soulId.trim() });
      setKeyId(""); setKeySecret(""); setSoulId("");
    } catch (err) {
      setNote(err.message || "That didn't connect. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className={compact ? "hfConnect compact" : "hfConnect"} onSubmit={submit}>
      {!compact && <p className="hint">The API key from console.higgsfield.ai, and her Soul 2 ID from the same account. They stay in this app.</p>}
      <input className="field" autoComplete="off" autoCapitalize="off" spellCheck={false} value={keyId} onChange={(e) => setKeyId(e.target.value)}
        placeholder="API key ID" aria-label="Higgsfield API key ID" />
      <input className="field" type="password" autoComplete="off" value={keySecret} onChange={(e) => setKeySecret(e.target.value)}
        placeholder="API key secret" aria-label="Higgsfield API key secret" />
      <input className="field" autoComplete="off" autoCapitalize="off" spellCheck={false} value={soulId} onChange={(e) => setSoulId(e.target.value)}
        placeholder="Soul 2 ID" aria-label="Soul 2 ID" />
      <button type="submit" className="secondaryBtn" disabled={!filled || busy}>{busy ? "Checking the key" : "Connect Higgsfield"}</button>
      {note && <p className="problem" role="alert">{note}</p>}
    </form>
  );
}
