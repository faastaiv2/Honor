import { useEffect, useState, type FormEvent } from "react";
import { api, ApiError, type AdminMember, type PopupData } from "../api";

export const POPUP_STYLES: { key: string; name: string }[] = [
  { key: "sky", name: "Sky" }, { key: "party", name: "Party" }, { key: "gold", name: "Gold" },
  { key: "night", name: "Night" }, { key: "mint", name: "Mint" }, { key: "alert", name: "Important" },
];
export const POPUP_PAGES: { link: string; name: string }[] = [
  { link: "", name: "No page (just close)" }, { link: "/", name: "Today" }, { link: "/leaderboard", name: "Leaderboard" },
  { link: "/achievements", name: "Achievements" }, { link: "/news", name: "Community" }, { link: "/events", name: "Events" },
  { link: "/events?tab=friends", name: "Friends quest" }, { link: "/profile", name: "Shop (Avatar)" }, { link: "/ranks", name: "Ranks" },
  { link: "/ranks?rank=quest", name: "Legendary Quest" },
];

/** The pop-up card itself (used for members and for the admin's live preview). */
export function PopupCard({ p, onGo, onClose }: { p: Omit<PopupData, "id">; onGo?: () => void; onClose?: () => void }) {
  return (
    <div className={`avn-card cp-card cp-${p.style}`}>
      <div className="cp-ico" aria-hidden="true">{p.emoji || "📣"}</div>
      <h2 className="cp-title">{p.title || "Your title"}</h2>
      {p.body && <p className="cp-body">{p.body}</p>}
      <div className="avn-btns">
        {p.link ? <>
          <button className="primary" autoFocus onClick={onGo}>{p.button || "Go check it out"}</button>
          <button onClick={onClose}>Later</button>
        </> : <button className="primary" autoFocus onClick={onClose}>{p.button || "OK"}</button>}
      </div>
    </div>
  );
}

const EMOJIS = ["📣", "🎉", "⭐", "🌙", "🕌", "📿", "🎁", "💎", "🏆", "🔥", "⚠️", "❤️", "🎨", "📚", "🍕", "🥳"];
type Sent = PopupData & { to: string[]; seen: string[]; waiting: string[] };

/** Admin: write a pop-up, see it live, send it to everyone or chosen members; see who has seen the sent ones. */
export default function PopupsAdmin({ members, onDone, onError }: { members: AdminMember[]; onDone: (s: string) => void; onError: (s: string) => void }) {
  const blank = { emoji: "📣", title: "", body: "", button: "", link: "", style: "sky", confetti: false };
  const [p, setP] = useState(blank);
  const [to, setTo] = useState<string[]>([]);
  const [sent, setSent] = useState<Sent[]>([]);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const load = () => api.popups().then(setSent).catch(() => undefined);
  useEffect(() => { void load(); }, []);
  const err = (e: unknown, s: string) => onError(e instanceof ApiError ? e.message : s);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!p.title.trim() || busy) return;
    const who = to.length ? members.filter((m) => to.includes(m.id)).map((m) => m.name).join(", ") : "everyone";
    if (!confirm(`Send this pop-up to ${who}?`)) return;
    setBusy(true);
    try { await api.sendPopup({ ...p, to }); setP(blank); setTo([]); setOpen(false); await load(); onDone(`📣 Sent to ${who}! They'll see it when they open the app`); }
    catch (x) { err(x, "Could not send it"); } finally { setBusy(false); }
  }

  return (
    <div className="card cp-admin">
      <div className="cp-head">
        <div><h2>📣 Pop-ups</h2><p className="note">Write any message and send it as a pop-up. The button can open a page in the app.</p></div>
        <button className={open ? "" : "primary"} onClick={() => setOpen((x) => !x)}>{open ? "Close" : "＋ New pop-up"}</button>
      </div>
      {open && <form className="cp-form" onSubmit={submit}>
        <div className="cp-emojis" role="group" aria-label="Emoji">
          {EMOJIS.map((x) => <button key={x} type="button" className={p.emoji === x ? "on" : ""} onClick={() => setP({ ...p, emoji: x })}>{x}</button>)}
          <input aria-label="Your own emoji" placeholder="or type" maxLength={8} value={EMOJIS.includes(p.emoji) ? "" : p.emoji} onChange={(e) => setP({ ...p, emoji: e.target.value })} />
        </div>
        <label>Title<input required maxLength={120} value={p.title} placeholder="e.g. Big news!" onChange={(e) => setP({ ...p, title: e.target.value })} /></label>
        <label>Message<textarea rows={3} maxLength={1000} value={p.body} placeholder="What do you want to tell them?" onChange={(e) => setP({ ...p, body: e.target.value })} /></label>
        <div className="cp-row">
          <label>Button opens
            <select value={p.link} onChange={(e) => setP({ ...p, link: e.target.value })}>
              {POPUP_PAGES.map((x) => <option key={x.link} value={x.link}>{x.name}</option>)}
            </select>
          </label>
          <label>Button text<input maxLength={40} value={p.button} placeholder={p.link ? "Go check it out" : "OK"} onChange={(e) => setP({ ...p, button: e.target.value })} /></label>
        </div>
        <div className="cp-styles" role="group" aria-label="Style">
          {POPUP_STYLES.map((s) => <button key={s.key} type="button" className={`cp-sw cp-${s.key}${p.style === s.key ? " on" : ""}`} onClick={() => setP({ ...p, style: s.key })}>{s.name}</button>)}
        </div>
        <label className="sl-check"><input type="checkbox" checked={p.confetti} onChange={(e) => setP({ ...p, confetti: e.target.checked })} /> 🎉 Confetti</label>
        <div className="cp-to" role="group" aria-label="Send to">
          <button type="button" className={!to.length ? "on" : ""} onClick={() => setTo([])}>Everyone</button>
          {members.map((m) => <button key={m.id} type="button" className={to.includes(m.id) ? "on" : ""}
            onClick={() => setTo(to.includes(m.id) ? to.filter((x) => x !== m.id) : [...to, m.id])}>{m.name}</button>)}
        </div>
        <div className="cp-preview" aria-label="Preview"><small>Preview</small><PopupCard p={p} /></div>
        <button className="primary" disabled={busy || !p.title.trim()}>📣 Send pop-up</button>
      </form>}
      {sent.length > 0 && <>
        <h3 className="cp-sent-h">Sent</h3>
        <ul className="cp-sent">
          {sent.map((s) => (
            <li key={s.id}>
              <span aria-hidden="true">{s.emoji}</span>
              <div><b>{s.title}</b><small>{s.to.length ? `To ${s.to.join(", ")}` : "To everyone"} · Seen {s.seen.length}/{s.seen.length + s.waiting.length}{s.waiting.length ? ` · waiting: ${s.waiting.join(", ")}` : " ✓"}</small></div>
              <button className="danger" onClick={async () => { if (!confirm("Delete this pop-up? Anyone who hasn't seen it won't get it.")) return; try { await api.deletePopup(s.id); await load(); } catch (x) { err(x, "Could not delete"); } }}>Delete</button>
            </li>
          ))}
        </ul>
      </>}
    </div>
  );
}
