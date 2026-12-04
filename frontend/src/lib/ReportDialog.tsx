import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { api, ApiError } from "../api";

const WHAT: [string, string][] = [["game", "🎮 Playing a game"], ["youtube", "▶️ Watching YouTube"], ["tv", "📺 Watching TV"],
  ["phone", "📱 On a phone or tablet"], ["other", "✋ Something else"]];

/** 🚩 Report someone breaking the oath. Only the parents see it (and who sent it). */
export default function ReportDialog({ meId, onClose }: { meId?: string; onClose: () => void }) {
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const [who, setWho] = useState("");
  const [what, setWhat] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  useEffect(() => { api.signInList().then((ms) => setPeople(ms.filter((m) => m.id !== meId))).catch(() => undefined); }, [meId]);
  const ok = who && what && (what !== "other" || note.trim().length >= 3);
  return createPortal(
    <div className="help" role="dialog" aria-modal="true" aria-label="Report" onClick={onClose}>
      <div className="help-card rpd" onClick={(e) => e.stopPropagation()}>
        <button className="help-x" onClick={onClose} aria-label="Close">✕</button>
        {sent ? (
          <div className="rpd-done">
            <span aria-hidden="true">🤫</span>
            <h3>Sent to your parents</h3>
            <p>Thank you for being honest. Only your parents see this.</p>
            <button className="primary" onClick={onClose}>OK</button>
          </div>
        ) : (
          <form onSubmit={async (e) => {
            e.preventDefault(); if (!ok) return; setBusy(true); setError("");
            try { await api.sendReport(who, what, note); setSent(true); } catch (err) { setError(err instanceof ApiError ? err.message : "Could not send it"); } finally { setBusy(false); }
          }}>
            <h3>🚩 Report</h3>
            <p className="note">Saw someone breaking the oath? Only your parents will see this. Please be honest: reporting someone falsely is breaking Honor too.</p>
            <label className="field"><span className="field-label">Who?</span>
              <select value={who} onChange={(e) => setWho(e.target.value)} required>
                <option value="">Choose…</option>
                {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <span className="field-label">What were they doing?</span>
            <div className="rpd-what">
              {WHAT.map(([k, l]) => <button type="button" key={k} className={what === k ? "on" : ""} aria-pressed={what === k} onClick={() => setWhat(k)}>{l}</button>)}
            </div>
            <label className="field"><span className="field-label">{what === "other" ? "What happened?" : "Anything to add? (optional)"}</span>
              <input maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. in the lounge after Asr" />
            </label>
            {error && <p className="err">{error}</p>}
            <div className="rpd-btns"><button type="button" onClick={onClose}>Cancel</button><button className="primary" disabled={!ok || busy}>{busy ? "Sending…" : "Send to parents"}</button></div>
          </form>
        )}
      </div>
    </div>,
    document.body,
  );
}
