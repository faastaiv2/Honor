import { useEffect, useState } from "react";
import { api, type ReportMember, type WeeklyReport } from "../api";
import Avatar from "../lib/Avatar";
import RankIcon from "../lib/RankIcon";
import Gem from "../lib/Gem";

const DAY = ["S", "M", "T", "W", "T", "F", "S"];
const STATE: Record<string, { ico: string; label: string }> = {
  done: { ico: "✓", label: "All done" }, rest: { ico: "–", label: "Rest / excused" }, freeze: { ico: "❄", label: "Saved by a Streak Freeze" },
  missed: { ico: "✗", label: "Missed" }, today: { ico: "…", label: "Today, not finished yet" }, future: { ico: "", label: "Not yet" }, none: { ico: "", label: "Before they started" },
};
const shift = (iso: string, days: number) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
const nice = (iso: string) => new Date(iso + "T12:00:00Z").toLocaleDateString(undefined, { day: "numeric", month: "short", timeZone: "UTC" });
const TASK_NAME: Record<string, string> = { assist: "🤝 Assistance", zikr: "📿 Zikr" };

/** The admin's weekly report: every member's week (Sunday to Saturday) on one page. */
export default function Report() {
  const [week, setWeek] = useState<string | undefined>(undefined);
  const [r, setR] = useState<WeeklyReport | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => { setR(null); api.report(week).then(setR).catch((e) => setError(e instanceof Error ? e.message : "Could not load the report")); }, [week]);

  async function backup() {
    setSaving(true);
    try {
      const { url, name } = await api.downloadBackup();
      const a = document.createElement("a"); a.href = url; a.download = name; a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not make the backup"); } finally { setSaving(false); }
  }

  return (
    <section className="rp">
      <div className="rp-head card">
        <div>
          <h2>📊 Weekly report</h2>
          {r && <p className="note">{nice(r.week.start)} – {nice(r.week.end)}{r.week.current ? " · this week, so far" : ""}</p>}
        </div>
        <div className="rp-nav">
          <button disabled={!r || r.week.start <= r.week.first} onClick={() => r && setWeek(shift(r.week.start, -7))} aria-label="Previous week">‹ Last week</button>
          <button disabled={!r || r.week.current} onClick={() => r && setWeek(shift(r.week.start, 7))} aria-label="Next week">Next ›</button>
        </div>
      </div>
      {error && <p className="err">{error}</p>}
      {!r ? <p className="note">Loading…</p> : r.members.map((m) => <MemberWeek key={m.member.id} m={m} />)}
      <div className="card rp-backup">
        <div><b>💾 Backup</b><p className="note">Download everything (members, days, gems, purchases, posts…) as one file to keep safe. A full backup, sounds and pictures included, is also made automatically every week.</p></div>
        <button className="primary" disabled={saving} onClick={backup}>{saving ? "Making it…" : "Download backup"}</button>
      </div>
    </section>
  );
}

function MemberWeek({ m }: { m: ReportMember }) {
  const answers = m.days.flatMap((d) => Object.entries(d.notes).map(([k, v]) => ({ d: d.date, k, v })));
  const excuses = m.days.flatMap((d) => [...(d.excuse ? [{ d: d.date, v: `Whole day: ${d.excuse}` }] : []),
    ...Object.entries(d.excused).map(([k, v]) => ({ d: d.date, v: `${k}: ${v}` }))]);
  return (
    <article className="card rp-m">
      <header className="rp-m-top">
        <Avatar avatar={m.member.avatar} frame={m.member.frame} color={m.tier.color} size={52} />
        <div className="rp-m-name"><b>{m.member.name}</b><small><RankIcon rank={m.tier.key} size={16} /> {m.tier.name} · {m.label}</small></div>
        <div className={`rp-honor${m.honor > 0 ? " up" : m.honor < 0 ? " down" : ""}`}><b>{m.honor > 0 ? "+" : ""}{m.honor}</b><small>Honor</small></div>
      </header>
      <ol className="rp-days" aria-label="The week">
        {m.days.map((d, i) => (
          <li key={d.date} className={`rp-d s-${d.state}`} title={`${nice(d.date)}: ${STATE[d.state]?.label ?? d.state}`}>
            <span className="rp-dot">{STATE[d.state]?.ico}</span><small>{DAY[i]}</small>
          </li>
        ))}
      </ol>
      <div className="rp-stats">
        <span>✅ <b>{m.done}</b>/7 days done</span>
        {m.missed > 0 && <span className="bad">✗ <b>{m.missed}</b> missed</span>}
        <span>🔥 <b>{m.streak}</b> day streak <small>(best {m.best_streak})</small></span>
        <span><Gem size={14} /> <b>+{m.gems_in}</b> earned</span>
        {m.gems_out > 0 && <span><Gem size={14} /> <b>−{m.gems_out}</b> spent</span>}
      </div>
      {m.bought.length > 0 && <p className="rp-line">🛍️ Bought: {m.bought.map((b) => `${b.item.split(":").pop()} (${b.price})`).join(", ")}</p>}
      {answers.length > 0 && (
        <div className="rp-list"><b>What they said</b>
          <ul>{answers.map((a, i) => <li key={i}><small>{nice(a.d)} · {TASK_NAME[a.k] ?? a.k}</small> {a.v}</li>)}</ul>
        </div>
      )}
      {excuses.length > 0 && (
        <div className="rp-list"><b>Excuses</b>
          <ul>{excuses.map((a, i) => <li key={i}><small>{nice(a.d)}</small> {a.v}</li>)}</ul>
        </div>
      )}
    </article>
  );
}
