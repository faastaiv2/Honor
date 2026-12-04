import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import RankIcon from "../lib/RankIcon";
import Gem from "../lib/Gem";
import Brazier from "../lib/Brazier";
import { Link } from "react-router-dom";
import { api, ApiError, type DayView, type SignInMember, type TaskItem, type TodayInfo } from "../api";
import { useAuth } from "../auth";
import { addDays, fmt } from "../lib/dates";
import { confetti } from "../lib/confetti";
import { notifyChanged, useToast } from "../lib/events";

function doneKeys(v: DayView): string[] {
  const keys = v.groups.flatMap((g) => g.tasks.filter((t) => t.done).map((t) => t.key));
  if (v.pledge?.done) keys.push("gate");
  if (v.bonus?.done) keys.push("bonus");
  return keys;
}

function withToggled(v: DayView, key: string, on: boolean): DayView {
  const flip = (t: TaskItem) => (t.key === key ? { ...t, done: on } : t);
  return {
    ...v,
    pledge: v.pledge ? flip(v.pledge) : null,
    groups: v.groups.map((g) => ({ ...g, tasks: g.tasks.map(flip) })),
    bonus: key === "bonus" && v.bonus ? { ...v.bonus, done: on } : v.bonus,
  };
}

function Perks({ view, canAct }: { view: DayView; canAct: boolean }) {
  const st = view.status;
  return (
    <div className="perks" style={{ ["--tc" as string]: st.tier.color }}>
      <div className="perks-top">
        <span className="perks-medal"><RankIcon rank={st.tier.key} size={52} /></span>
        <div>
          <b>{st.tier.name} · {st.label}</b>
          <div className="note" style={{ margin: 0 }}>
            {st.next ? <>{st.next.needed} more to <RankIcon rank={st.next.name} /> {st.next.name}</> : st.legendary ? "The highest honor" : st.tier.key === "obsidian" ? "XCIX is the top without the Legendary quest" : ""}
          </div>
        </div>
      </div>
      <p><span aria-hidden="true">🎮</span> {st.tier.games}</p>
      <p><span aria-hidden="true">🎁</span> {st.tier.benefits}</p>
      {st.quest.active && <p className="quest"><RankIcon rank="legendary" /> Legendary quest, day {st.quest.days + 1}: finish every task <b>and</b> the bonus every day until C.</p>}
      {st.quest.broken_on && !st.quest.active && st.tier.key !== "bronze" && <p className="note">The last Legendary quest ended on {fmt(st.quest.broken_on, { day: "numeric", month: "short" })}.</p>}
      {st.banned && <p className="note">Legendary Honor was lost and cannot be received again.</p>}
      {(st.can_start_quest || st.quest.active) && canAct && (
        <Link to="/ranks?rank=quest" className="quest lq-link"><RankIcon rank="legendary" /> {st.quest.active ? "Your Legendary quest" : <><b>The Legendary quest is open to you.</b> See the rules and start</>} →</Link>
      )}
    </div>
  );
}

export default function Today({ info, member }: { info: TodayInfo | null; member?: string }) {
  const perTask = info?.gems.per_task ?? 0;
  const { viewer } = useAuth();
  const [members, setMembers] = useState<SignInMember[]>([]);
  const [memberId, setMemberId] = useState<string | null>(member ?? (viewer?.is_admin ? null : viewer?.id ?? null));
  const embedded = !!member; // shown inside the admin's member list
  const [date, setDate] = useState<string | undefined>(undefined);
  const [view, setView] = useState<DayView | null>(null);
  const [excuse, setExcuse] = useState("");
  const [error, setError] = useState("");
  const [toast, setToast] = useToast();
  const [pops, setPops] = useState<Record<string, number>>({});
  const saving = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    if (!viewer?.is_admin || embedded) return;
    api.signInList().then((ms) => { setMembers(ms); setMemberId((cur) => cur ?? ms[0]?.id ?? null); }).catch(() => undefined);
  }, [viewer, embedded]);

  const load = useCallback(() => {
    if (!memberId) return;
    api.day(memberId, date).then((v) => { setView(v); setExcuse(v.excuse); setError(""); })
      .catch((e) => setError(e instanceof ApiError ? e.message : "Could not load the day"));
  }, [memberId, date]);
  useEffect(load, [load]);

  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [excusing, setExcusing] = useState<{ key: string; reason: string } | null>(null);
  const [asking, setAsking] = useState<{ key: string; text: string } | null>(null); // a task that asks what you did (Assistance)

  function save(next: DayView, nextExcuse: string, taskExcuses?: Record<string, string>): Promise<DayView | undefined> {
    // One save at a time, in order, so quick taps never overwrite each other.
    const p = saving.current.then(() =>
      api.saveDay(next.member.id, next.date, doneKeys(next), nextExcuse, taskExcuses)
        .then((saved) => { setView(saved); notifyChanged(); return saved; })
        .catch((e) => {
          if (e instanceof ApiError && e.message.startsWith("too_early")) { setError(""); load(); notifyChanged(); return undefined; } // the oath screen takes over
          setError(e instanceof ApiError ? e.message : "Could not save. Check your connection."); load(); return undefined;
        }));
    saving.current = p;
    return p;
  }

  function toggle(key: string, on: boolean) {
    if (!view) return;
    const isMeNow = viewer?.kind === "member" && viewer.id === view.member.id;
    setError("");
    const next = withToggled(view, key, on);
    setView(next);
    if (on && key !== "gate") {
      const id = Date.now();
      setPops((p) => ({ ...p, [key]: id }));
      setTimeout(() => setPops((p) => (p[key] === id ? Object.fromEntries(Object.entries(p).filter(([k]) => k !== key)) : p)), 900);
    }
    save(next, excuse).then((saved) => {
      const s = saved?.score;
      if (on && s && s.done === s.of && s.gain) {
        setToast("All tasks done! Your Honor arrives at midnight 🌙");
        confetti();
        if (isMeNow) window.dispatchEvent(new Event("honor:open-map"));  // the day is done: show the streak
      }
      else if (on && saved?.mode === "makeup") setToast("Made up ✔");
    });
  }

  function setTaskExcuse(key: string, reason: string | null) {
    if (!view) return;
    const all = { ...view.task_excuses };
    if (reason) all[key] = reason; else delete all[key];
    const next = reason ? withToggled(view, key, false) : view;
    setMenuFor(null);
    setExcusing(null);
    save(next, excuse, all).then((saved) => saved && setToast(reason ? "Task excused" : "Excuse removed"));
  }

  if (!memberId) return <section className="card"><h2>Daily tasks</h2><p className="note">Add members in Admin to start.</p></section>;
  if (!view) return <section className="card"><h2>Daily tasks</h2><p className={error ? "err" : "note"}>{error || "Loading…"}</p></section>;

  const today = view.today;
  const s = view.score;
  const isToday = view.date === today;
  const makeup = view.mode === "makeup";
  const isMe = viewer?.kind === "member" && viewer.id === view.member.id;

  // From 30 Nov 2026 the Honor pledge is ticked first; the other tasks open after it.
  const pledgeFirst = !!view.pledge && !view.pledge.done && view.date >= "2026-11-30" && view.mode !== "admin";
  const canTick = (t: TaskItem, isBonus = false) => {
    if (pledgeFirst && t.key !== "gate" && !t.done) return false;
    if (isBonus && !t.done && !s.gain) return false; // the bonus opens once every task is done
    if (view.mode === "open" || view.mode === "admin") return true;
    if (!makeup) return false;
    if (isBonus) return false;
    if (t.done) return !!t.late || t.key === "gate";
    return t.key === "gate" || view.makeup_left > 0;
  };
  const canExcuse = view.mode === "open" || view.mode === "admin";
  const canSave = !!view.saver_ok && (view.savers ?? 0) > 0;
  const useSaver = async (key: string) => {
    setMenuFor(null);
    try { const v = await api.useSaver(view.date, key); setView(v); notifyChanged(); setToast("⏰ Task Saver used: it counts as done"); }
    catch (e) { setError(e instanceof ApiError ? e.message : "Could not use it"); }
  };
  const row = (t: TaskItem, cls = "", label: React.ReactNode = t.label, extra?: React.ReactNode, isBonus = false) => {
    const saverHere = canSave && cls === "" && !t.done && !t.excused;
    const menu = cls === "" && (canExcuse || !!t.excused || saverHere);
    if (t.paused) return (  // paused by a special period: crossed out, can't be ticked
      <div key={t.key} className="task-line">
        <div className="task paused" aria-disabled="true">
          <span className="task-paused-ico" aria-hidden="true">⏸️</span>
          <span><span className="task-paused-label">{label}</span><small>Paused for {t.paused}</small></span>
        </div>
      </div>
    );
    if (t.excused) return (
      <div key={t.key} className="task-line">
        <div className="task excused">
          <span className="task-excused-ico" aria-hidden="true">🛡️</span>
          <span><span className="task-excused-label">{label}</span><small>Excused: {t.excused}</small></span>
        </div>
        {canExcuse && <button className="task-undo" aria-label={`Remove the excuse for ${t.label}`} onClick={() => setTaskExcuse(t.key, null)}>Undo</button>}
      </div>
    );
    const answer = async (note: string) => {
      if (!view) return;
      try {
        await api.taskNote(view.member.id, view.date, t.key, note);
        setView((v) => v && { ...v, groups: v.groups.map((g) => ({ ...g, tasks: g.tasks.map((x) => x.key === t.key ? { ...x, note } : x) })) });
        setAsking(null); toggle(t.key, true);
      } catch (err) { setError(err instanceof ApiError ? err.message : "Could not save it"); }
    };
    const askForm = asking?.key === t.key && t.ask && (
      <form className="task-ask" onSubmit={async (e) => {
        e.preventDefault(); const note = asking.text.trim(); if (note.length < 2 || !view) return;
        await answer(note);
      }}>

        <label htmlFor={`ask-${t.key}`}>{t.key === "zikr" ? "📿" : "🤝"} {t.ask}</label>
        <input id={`ask-${t.key}`} autoFocus maxLength={160} placeholder={t.key === "zikr" ? "e.g. with Mum and Sara" : "e.g. I washed the dishes and tidied my room"} value={asking.text}
          onChange={(e) => setAsking({ key: t.key, text: e.target.value })} />
        <div><button className="primary" disabled={asking.text.trim().length < 2}>Tick it ✓</button><button type="button" onClick={() => setAsking(null)}>Cancel</button></div>
        {t.ask_alt && <button type="button" className="task-ask-alt" onClick={() => void answer(t.ask_alt!)}>🧘 {t.ask_alt}</button>}
      </form>
    );
    const box = taskBox(t, cls, label, extra, isBonus);
    if (!menu) return askForm ? <Fragment key={t.key}>{box}{askForm}</Fragment> : box;
    return (
      <div key={t.key} className="task-line">
        {box}
        <div className="task-menu-wrap">
          <button className="task-more" aria-label={`More for ${t.label}`} aria-expanded={menuFor === t.key} onClick={() => setMenuFor(menuFor === t.key ? null : t.key)}>⋯</button>
          {menuFor === t.key && (
            <div className="task-menu" role="menu">
              {canExcuse && <button role="menuitem" onClick={() => { setMenuFor(null); setExcusing({ key: t.key, reason: "" }); }}>🛡️ Excuse this task…</button>}
              {saverHere && <button role="menuitem" onClick={() => void useSaver(t.key)}>⏰ Use a Task Saver ({view.savers} left)</button>}
              <button role="menuitem" onClick={() => setMenuFor(null)}>Cancel</button>
            </div>
          )}
        </div>
        {askForm}
        {excusing?.key === t.key && (
          <form className="task-excuse" onSubmit={(e) => { e.preventDefault(); if (excusing.reason.trim()) setTaskExcuse(t.key, excusing.reason.trim()); }}>
            <input autoFocus maxLength={80} placeholder="Why? e.g. travelling, sick, at the hospital" value={excusing.reason}
              onChange={(e) => setExcusing({ key: t.key, reason: e.target.value })} aria-label={`Reason to excuse ${t.label}`} />
            <button className="primary" disabled={!excusing.reason.trim()}>Excuse</button>
            <button type="button" onClick={() => setExcusing(null)}>Cancel</button>
            <p className="note">Your parents will see the reason. An excused task doesn't count against today.</p>
          </form>
        )}
      </div>
    );
  };
  const taskBox = (t: TaskItem, cls = "", label: React.ReactNode = t.label, extra?: React.ReactNode, isBonus = false) => (
    <label key={t.key} className={`task ${cls}${t.done ? " done" : ""}${canTick(t, isBonus) ? "" : " off"}`}>
      <input type="checkbox" checked={t.done} disabled={!canTick(t, isBonus)} onChange={(e) => {
        if (e.target.checked && t.ask && !t.note) { setAsking({ key: t.key, text: "" }); return; } // ask what they did first
        toggle(t.key, e.target.checked);
      }} />
      <span className="task-name">{label}{t.lighter && <small className="task-lighter"><s>{t.lighter.was}</s> · −{t.lighter.less} for {t.lighter.why}</small>}{t.note && <small className="task-note">{t.key === "zikr" ? "📿" : "🤝"} {t.note}{viewer?.is_admin && view && <button type="button" className="task-note-x" title="Reset this answer (unticks the task)" aria-label="Reset this answer"
        onClick={async (e) => { e.preventDefault(); e.stopPropagation(); if (!confirm(`Reset "${t.note}"? The task will be unticked so they answer again.`)) return;
          try { await api.clearTaskNote(view.member.id, view.date, t.key); load(); setToast("Answer reset"); } catch { setError("Could not reset it"); } }}>×</button>}</small>}</span>
      {(t.late || t.link || t.next_day || extra) && (
        <span className="task-tags">
          {t.late && <i className="late">made up</i>}
          {t.link && <a className={`watch${t.watched ? " seen" : ""}`} href={t.link} target="_blank" rel="noopener noreferrer"
            title={t.watched ? "Watched ✓" : "Open the video first, then tick it"}
            onClick={(e) => { e.stopPropagation(); if (view && !t.watched) {
              const v = view;
              setView({ ...v, groups: v.groups.map((g) => ({ ...g, tasks: g.tasks.map((x) => x.key === t.key ? { ...x, watched: true } : x) })) });
              api.watched(v.member.id, v.date, t.key).catch(() => undefined);
            } }}>
            {t.watched ? "✓ Watched" : "▶ Watch"}</a>}
          {t.next_day && <i className={`night${t.counted_today ? " ok" : ""}`} title="Read at night: it counts for the next day">
            🌙 for tomorrow · {t.counted_today ? "last night's counted ✓" : "not read last night"}</i>}
          {extra}
        </span>
      )}
      {perTask > 0 && pops[t.key] && <span className="gem-pop" key={pops[t.key]} aria-hidden="true">+{perTask} <Gem /></span>}
    </label>
  );

  return (
    <section className={`${embedded ? "day-embedded" : "card"}${view.editable ? "" : " locked"}`} aria-labelledby={embedded ? undefined : "tasks-h"} aria-label={embedded ? `${view.member.name}'s tasks` : undefined}>
      {!embedded && <div className="row" style={{ justifyContent: "space-between" }}>
        <h2 id="tasks-h" style={{ marginBottom: 0 }}>Daily tasks{viewer?.is_admin ? "" : ` · ${view.member.name}`}</h2>
      </div>}
      {viewer?.is_admin && !embedded && (
        <div className="chips" role="group" aria-label="Member" style={{ marginTop: 12 }}>
          {members.map((m) => (
            <button key={m.id} className={`chip${m.id === memberId ? " on" : ""}`} onClick={() => setMemberId(m.id)}>{m.name}</button>
          ))}
        </div>
      )}
      <div className="daynav" style={{ marginTop: 12 }}>
        <button aria-label="Previous day" onClick={() => setDate(addDays(view.date, -1))}>‹</button>
        <b>{isToday ? "Today · " : view.date === addDays(today, -1) ? "Yesterday · " : ""}{fmt(view.date, { weekday: "short", day: "numeric", month: "short" })}</b>
        <button aria-label="Next day" disabled={view.date >= today} onClick={() => setDate(addDays(view.date, 1))}>›</button>
      </div>
      <div className="score">
        <div className="big">{s.done}/{s.of}</div>
        <div style={{ flex: 1 }}>
          <p>
            {s.delta > 0 ? "+" : ""}{s.delta} Honor {view.mode === "preview" ? "· preview" : isToday ? (s.delta > 0 ? "· arrives at midnight 🌙" : "so far · tick until 11:59 PM") : "this day"}
            {s.excused ? " · excused" : ""}{view.weekend ? " · weekend, optional" : s.cut ? " · Honor cut 👺" : ""}
            {view.before_scoring && view.mode !== "preview" ? " · before scoring started" : ""}
          </p>
          <div className="meter meter-half"><i style={{ width: `${s.of ? (s.done / s.of) * 100 : 0}%` }} /><b className="meter-mark" title="Half: hold your rank" /></div>
          {!view.weekend && !s.excused && s.of > 0 && view.mode !== "preview" && (isToday || view.mode === "makeup") && (
            <p className={`halfrule ${s.done >= s.of ? "up" : s.done * 2 >= s.of ? "hold" : "low"}`}>
              {s.done >= s.of ? "✅ All done: you move on, +1 Honor"
                : s.done * 2 >= s.of ? <>🛡️ Rank held. Finish the last {s.of - s.done} to move on (+1 Honor)</>
                : <>⚠️ {Math.ceil(s.of / 2) - s.done} more to hold your rank. Under half = −1 Honor</>}
            </p>
          )}
        </div>
      </div>
      {view.periods.length > 0 && (
        <p className="period-banner">🌙 <b>{view.periods.map((x) => x.name).join(" · ")}</b>: some tasks are paused or lighter until {fmt(view.periods[0].end, { day: "numeric", month: "short" })}.</p>
      )}
      {isToday && !view.weekend && (
        <div className={`goal${s.gain ? " won" : ""}`}>
          <span className="goal-title">{s.gain ? "Day complete! MashaAllah 🌟" : `Finish all ${s.of} to win:`}</span>
          <span className="goal-chip">🌙 +1 Honor at midnight</span>
          {view.bonus && <span className="goal-chip">⭐ Bonus · +{view.bonus.gems ?? 0} 💎{view.bonus.honor ? " · +1 Honor" : ""}</span>}
          <span className="goal-chip"><Brazier lit={s.gain > 0} /> +1 day streak</span>
        </div>
      )}
      {view.mode === "preview" && (
        <p className="banner preview">👀 <b>Preview.</b> The program starts on {fmt(view.starts ?? view.date, { weekday: "long", day: "numeric", month: "long" })}. You can look at your tasks, but ticking opens on that day.</p>
      )}
      {makeup && (
        <p className="banner">🔁 <b>Make-up:</b> {view.makeup_left > 0 ? `you can still tick ${view.makeup_left} missed task${view.makeup_left === 1 ? "" : "s"} for this day.` : "no make-ups left for this day."} The bonus cannot be made up.</p>
      )}
      {view.weekend && view.pledge && <p className="note" style={{ margin: "0 0 6px" }}>🌴 Weekend: nothing is cut. To earn Honor today, keep the oath and finish your tasks.</p>}
      {view.pledge ? row(view.pledge, "gate") : <p className="note" style={{ margin: "0 0 6px" }}>🎮 Weekend: screen time allowed.</p>}
      {canSave && !view.score.gain && <p className="saver-hint">⏰ You have {view.savers} Task Saver{view.savers === 1 ? "" : "s"}: tap ⋯ next to a missed task to count it as done.</p>}
      {pledgeFirst && (view.mode === "open" || makeup) && <p className="pledge-first">🔒 Tick <b>“Did not betray Honor”</b> first. Then your other tasks open.</p>}
      <div className="task-groups">
      {view.groups.map((g) => (
        <div key={g.name} className="task-group">
          {g.name !== "Learning & home" && <div className="grp">{g.name}{g.name === "Fitness" && s.excused ? " · excused" : ""}</div>}
          {g.tasks.map((t) => row(t))}
        </div>
      ))}
      </div>
      {view.bonus && <>
        <div className="grp">⭐ Bonus{!s.gain && !view.bonus.done ? " · 🔒 finish every task first" : ""}</div>
        {row({ key: "bonus", label: "", done: view.bonus.done }, "bonus",
          <>{view.bonus.count} <span className="ar">{view.bonus.dhikr}</span></>, <em>+{view.bonus.gems ?? 0} gems{view.bonus.honor ? " · +1 Honor" : ""}</em>, true)}
      </>}
      <form className="row" style={{ marginTop: 14 }} onSubmit={(e) => { e.preventDefault(); save(view, excuse.trim()).then((ok) => ok && setToast(excuse.trim() ? "Excuse saved" : "Excuse cleared")); }}>
        <input className="grow" placeholder="Sick today? Reason excuses all fitness tasks" maxLength={120} value={excuse}
          disabled={!view.excuse_editable} onChange={(e) => setExcuse(e.target.value)} aria-label="Reason for being excused" />
        <button disabled={!view.excuse_editable}>Save reason</button>
      </form>
      {view.mode === "locked" && <p className="note">This day is locked. {view.date < today ? "Your rank does not allow making it up now; a parent can still change it." : ""}</p>}
      {error && <p className="err" role="alert">{error}</p>}
      <Perks view={view} canAct={isMe || !!viewer?.is_admin} />
      {toast && <div className="toast" role="status">{toast}</div>}
    </section>
  );
}
