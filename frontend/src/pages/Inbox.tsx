import { useEffect, useState } from "react";
import { api, ApiError, type FeedbackItem, type ReportItem } from "../api";
import { notifyChanged } from "../lib/events";

/** Pages a resolved message can take the member to ("See what's added" → there). */
const GO: [string, string][] = [["", "Nowhere, just the note"], ["/", "📋 Today"], ["/profile", "🛍️ Shop"], ["/achievements", "🏅 Achievements"],
  ["/news", "🏘️ Community"], ["/events", "🎨 Events"], ["/leaderboard", "🏆 Leaderboard"], ["/ranks", "🎖️ Ranks"], ["/ranks?rank=quest", "⚔️ Legendary Quest"], ["/friends", "🤝 Friends quest"]];
const PAGES: Record<string, string> = { "/": "Today", "/leaderboard": "Leaderboard", "/achievements": "Achievements", "/news": "Community",
  "/events": "Events", "/profile": "Shop", "/benefits": "Ranks", "/ranks": "Ranks", "/legendary": "Legendary", "/ranks?rank=quest": "Legendary Quest", "/ranks?rank=legendary": "Legendary", "/friends": "Friends quest", "/events?tab=friends": "Friends quest" };

/** The admin's Inbox: feature requests and bug reports from the Help button. */
export default function Inbox() {
  const [items, setItems] = useState<FeedbackItem[] | null>(null);
  const [filter, setFilter] = useState<"open" | "feature" | "bug" | "done">("open");
  const [error, setError] = useState("");
  const load = () => api.feedback().then((r) => {
    setItems(r.items);
    if (r.unread) api.feedbackRead().then(notifyChanged).catch(() => undefined);
  }).catch((e) => setError(e instanceof ApiError ? e.message : "Could not load"));
  useEffect(() => { void load(); }, []);

  const [resolving, setResolving] = useState<string | null>(null);
  const [reply, setReply] = useState("");
  const [link, setLink] = useState("");
  const mark = async (f: FeedbackItem, note?: string, keepDone = false) => {
    await api.markFeedback(f.id, keepDone ? true : !f.done, note, note === undefined ? undefined : link).catch(() => undefined); setResolving(null); setReply(""); setLink(""); void load();
  };
  const remove = async (f: FeedbackItem) => { if (!confirm("Delete this message?")) return; await api.deleteFeedback(f.id).catch(() => undefined); void load(); };
  const shown = (items ?? []).filter((f) => filter === "done" ? f.done : !f.done && (filter === "open" || f.kind === filter));
  const n = (fn: (f: FeedbackItem) => boolean) => (items ?? []).filter(fn).length;

  return (
    <section className="inbox">
      <h2>📬 Inbox</h2>
      <ReportsBox />
      <p className="note">Feature requests and bug reports from the Help button.</p>
      <div className="ax-filters" role="tablist">
        {([["open", "All open", n((f) => !f.done)], ["feature", "💡 Features", n((f) => !f.done && f.kind === "feature")],
          ["bug", "🐞 Bugs", n((f) => !f.done && f.kind === "bug")], ["done", "✓ Done", n((f) => f.done)]] as const).map(([k, l, c]) => (
          <button key={k} role="tab" aria-selected={filter === k} className={filter === k ? "on" : ""} onClick={() => setFilter(k)}>{l} <small>{c}</small></button>
        ))}
      </div>
      {error && <p className="err">{error}</p>}
      {items === null ? <p className="note">Loading…</p> : shown.length === 0 ? (
        <div className="card news-empty"><span>📭</span><p>{filter === "done" ? "Nothing marked done yet." : "No messages. All quiet!"}</p></div>
      ) : (
        <ul className="inbox-list">
          {shown.map((f) => (
            <li key={f.id} className={`inbox-item ${f.kind}${f.done ? " done" : ""}${!f.read ? " new" : ""}`}>
              <span className="inbox-ico" aria-hidden="true">{f.kind === "bug" ? "🐞" : "💡"}</span>
              <div className="inbox-body">
                <div className="inbox-top">
                  <b>{f.name || "Someone"}</b>
                  <span className={`inbox-tag ${f.kind}`}>{f.kind === "bug" ? "Bug" : "Feature"}</span>
                  {!f.read && <span className="news-new">New</span>}
                  <small>{new Date(f.created_at).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}{f.page ? ` · on ${PAGES[f.page] ?? f.page}` : ""}</small>
                </div>
                <p>{f.text}</p>
                {f.done && (f.reply || f.link) && <p className="inbox-reply">✓ {f.reply}{f.link ? ` → ${PAGES[f.link] ?? f.link}` : ""}</p>}
                {resolving === f.id ? (
                  <form className="inbox-resolve" onSubmit={(e) => { e.preventDefault(); void mark(f, reply, f.done); }}>
                    <label>What did you {f.kind === "bug" ? "fix" : "add"}? <small>{f.name} sees this in a “because of you!” pop-up</small>
                      <input autoFocus maxLength={500} value={reply} onChange={(e) => setReply(e.target.value)}
                        placeholder={f.kind === "bug" ? "e.g. The map opens properly now" : "e.g. Added a pet you can look after!"} /></label>
                    <label>Take them to <small>“See what's added” opens this page</small>
                      <select value={link} onChange={(e) => setLink(e.target.value)}>{GO.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
                    <div className="inbox-tools"><button className="primary">{f.done ? `💬 Tell ${f.name || "them"}` : `✓ Done, tell ${f.name || "them"}`}</button><button type="button" onClick={() => setResolving(null)}>Cancel</button></div>
                  </form>
                ) : (
                  <div className="inbox-tools">
                    <button onClick={() => (f.done ? mark(f) : (setResolving(f.id), setReply(""), setLink("")))}>{f.done ? "↩ Reopen" : "✓ Mark done"}</button>
                    {f.done && <button onClick={() => { setResolving(f.id); setReply(f.reply || ""); setLink(f.link || ""); }}>💬 {f.reply ? "Change the note" : "Tell them what's added"}</button>}
                    <button className="danger" onClick={() => remove(f)}>Delete</button>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** 🚩 Reports from members: someone was seen breaking the oath. Only the admin sees them (and who sent them). */
function ReportsBox() {
  const [rs, setRs] = useState<ReportItem[] | null>(null);
  const [showOld, setShowOld] = useState(false);
  const load = () => api.reports().then(setRs).catch(() => setRs([]));
  useEffect(() => { void load(); }, []);
  if (!rs || rs.length === 0) return null;
  const open = rs.filter((r) => r.status === "new"), old = rs.filter((r) => r.status !== "new");
  const act = async (r: ReportItem, a: "break_oath" | "handled" | "dismiss") => {
    if (a === "break_oath" && !confirm(`Break ${r.member.name}'s oath for ${r.day}? Their “Did not betray Honor” tick is removed, so that day earns no Honor.`)) return;
    await api.actOnReport(r.id, a).catch(() => undefined); notifyChanged(); void load();
  };
  const STATUS: Record<string, string> = { handled: "✓ Handled", dismissed: "Dismissed", oath_broken: "⚖️ Oath broken" };
  const card = (r: ReportItem) => (
    <li key={r.id} className={`rpt rpt-${r.status}`}>
      <div className="rpt-top"><b>{r.member.name}</b><span>{r.what_label}</span></div>
      {r.note && <p className="rpt-note">“{r.note}”</p>}
      <small className="rpt-meta">Reported by {r.reporter} · {new Date(r.created_at).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })}</small>
      {r.status === "new" ? (
        <div className="rpt-acts">
          <button className="danger" onClick={() => void act(r, "break_oath")}>⚖️ Break their oath today</button>
          <button onClick={() => void act(r, "handled")}>✓ Talked to them</button>
          <button onClick={() => void act(r, "dismiss")}>Dismiss</button>
        </div>
      ) : <span className="rpt-status">{STATUS[r.status]}</span>}
    </li>
  );
  return (
    <div className="card rpt-box">
      <h3>🚩 Reports {open.length > 0 && <small className="nbadge">{open.length}</small>}</h3>
      {open.length === 0 ? <p className="note">No new reports.</p> : <ul className="rpt-list">{open.map(card)}</ul>}
      {old.length > 0 && <button className="linkish" onClick={() => setShowOld((x) => !x)}>{showOld ? "Hide" : "Show"} earlier reports ({old.length})</button>}
      {showOld && <ul className="rpt-list">{old.map(card)}</ul>}
    </div>
  );
}
