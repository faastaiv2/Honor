import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, ApiError, type AdminMember, type Period, type PeriodIn, type TaskDef } from "../api";
import Avatar from "../lib/Avatar";
import { fmt } from "../lib/dates";
import { notifyChanged, useToast } from "../lib/events";

const msg = (e: unknown) => (e instanceof ApiError ? e.message : "Something went wrong");
const RANKS: [string, string, string][] = [["bronze", "Bronze", "🥉"], ["silver", "Silver", "🥈"], ["gold", "Gold", "🥇"], ["platinum", "Platinum", "💠"],
  ["emerald", "Emerald", "🍀"], ["sapphire", "Sapphire", "🔷"], ["ruby", "Ruby", "♦️"], ["diamond", "Diamond", "💎"], ["obsidian", "Obsidian", "🔮"], ["legendary", "Legendary", "👑"]];
const rankName = (k: string) => RANKS.find((r) => r[0] === k)?.[1] ?? k;

/** step = added for every rank above Bronze; minRank = "" (every rank) or the rank the task starts at. */
interface Draft { links: string[]; notBefore: string; numLast?: boolean; label: string; group: string; hasNum: boolean; num: string; step: string; minRank: string; fitness: boolean; nextDay: boolean;
  perRank: Record<string, string> } // the number at each rank, set one by one

const fromTask = (t: TaskDef): Draft => ({
  // The name box holds only the words; the number is set separately and goes before them
  // (or after, if the task was written that way, like "Read pages {n}").
  label: t.label.replace("{n}", "").replace(/\s+/g, " ").trim(), numLast: t.label.trim().endsWith("{n}") && !t.label.trim().startsWith("{n}"),
  group: t.group, hasNum: t.number_today !== null, notBefore: t.not_before ?? "", links: t.links?.length === 7 ? [...t.links] : Array(7).fill(""),
  num: String(t.number_today ?? 10), step: String(t.rank_step ?? 0), minRank: t.min_rank ?? "", fitness: t.fitness, nextDay: t.next_day,
  perRank: Object.fromEntries(RANKS.map(([k]) => [k, String(t.by_rank.find((r) => r.rank === k)?.number ?? t.number_today ?? 10)])),
});
/** The numbers to send: one per rank the task shows at, and the first of them as its base number. */
const rankNumbers = (d: Draft) => {
  const from = Math.max(0, RANKS.findIndex((r) => r[0] === d.minRank));
  const out = Object.fromEntries(RANKS.slice(from).map(([k]) => [k, Math.max(0, Math.round(Number(d.perRank[k]) || 0))]));
  return { rank_numbers: out, number_today: out[RANKS[from][0]] ?? 0, rank_step: 0 };
};
/** "#" in the name marks where the number goes ("# push-ups"); without one the number goes first. */
const words = (d: Draft) => d.label.replace(/\{n\}|#/g, "").replace(/\s+/g, " ").trim();
const labelOut = (d: Draft) => (d.hasNum ? (d.numLast ? `${words(d)} {n}` : `{n} ${words(d)}`) : words(d));
const shownAs = (d: Draft) => (d.hasNum ? (d.numLast ? `${words(d)} ${Number(d.num) || 0}` : `${Number(d.num) || 0} ${words(d)}`) : words(d));
const EMPTY: Draft = { links: Array(7).fill(""), notBefore: "", label: "", group: "Ibadah", hasNum: false, num: "10", step: "2", minRank: "", fitness: false, nextDay: false,
  perRank: Object.fromEntries(RANKS.map(([k], i) => [k, String(10 + 2 * i)])) };

/** A yes/no choice shown as a tappable card. */
function Toggle({ on, set, icon, title, text }: { on: boolean; set: (v: boolean) => void; icon: string; title: string; text: string }) {
  return (
    <button type="button" className={`tk-toggle${on ? " on" : ""}`} aria-pressed={on} onClick={() => set(!on)}>
      <span className="tk-toggle-ico">{icon}</span>
      <span><b>{title}</b><small>{text}</small></span>
      <span className="tk-switch" aria-hidden="true"><i /></span>
    </button>
  );
}

/** The editor used both for a new task and for changing one. */
function Editor({ d, set, groups, onSubmit, submit, children }: { d: Draft; set: (d: Draft) => void; groups: string[]; onSubmit: (e: FormEvent) => void; submit: string; children?: React.ReactNode }) {
  const [fillA, setFillA] = useState("10"), [fillB, setFillB] = useState("2");
  const from = Math.max(0, RANKS.findIndex((r) => r[0] === d.minRank));
  return (
    <form className="tk-editor" onSubmit={onSubmit}>
      <div className="tk-two">
        <label className="field"><span className="field-label">Task name</span>
          <input required autoFocus maxLength={110} value={d.label} onChange={(e) => set({ ...d, label: e.target.value })} placeholder={d.hasNum ? "e.g. push-ups (just the words)" : "e.g. Fajr"} />
          {d.hasNum && <span className="field-hint">Just the words. Set the number below.</span>}
        </label>
        <label className="field"><span className="field-label">Group</span>
          <input list="tk-groups" required maxLength={40} value={d.group} onChange={(e) => set({ ...d, group: e.target.value })} />
          <datalist id="tk-groups">{groups.map((g) => <option key={g} value={g} />)}</datalist>
        </label>
      </div>

      <p className="tk-shown">Members will see: <b>{shownAs(d) || "…"}</b></p>
      <label className="field tk-from"><span className="field-label">🔓 Shows from</span>
        <select value={d.minRank} onChange={(e) => set({ ...d, minRank: e.target.value })} aria-label="Shows from rank">
          <option value="">Every rank (everyone does it)</option>
          {RANKS.slice(1).map(([k, name, ico]) => <option key={k} value={k}>{ico} {name} and up</option>)}
        </select>
        <span className="field-hint">Higher ranks get extra tasks: members below this rank won't see it.</span>
      </label>
      <Toggle on={d.hasNum} set={(v) => set({ ...d, hasNum: v })} icon="🔢" title="It has a number, set for each rank" text="Like 10 push-ups at Bronze, 15 at Silver, 25 at Gold… you choose each one" />
      {d.hasNum && (
        <div className="tk-perrank">
          <p className="field-hint" style={{ margin: 0 }}>Type the number for each rank:</p>
          <div className="tk-perrank-grid">
            {RANKS.map(([k, name, ico], i) => i < from ? null : (
              <label key={k} className={`tk-pr r-${k}`}><small>{ico} {name}</small>
                <input type="number" min={0} inputMode="numeric" aria-label={`Number at ${name}`} value={d.perRank[k] ?? ""}
                  onChange={(e) => set({ ...d, perRank: { ...d.perRank, [k]: e.target.value } })} /></label>
            ))}
          </div>
          <div className="tk-fill">
            <span>Quick fill: start at</span>
            <input type="number" min={0} aria-label="Quick fill: first number" value={fillA} onChange={(e) => setFillA(e.target.value)} />
            <span>and add</span>
            <input type="number" aria-label="Quick fill: added each rank" value={fillB} onChange={(e) => setFillB(e.target.value)} />
            <button type="button" onClick={() => set({ ...d, perRank: { ...d.perRank, ...Object.fromEntries(RANKS.slice(from).map(([k], i) => [k, String(Math.max(0, (Number(fillA) || 0) + (Number(fillB) || 0) * i))])) } })}>Fill</button>
          </div>
        </div>
      )}
      <Toggle on={d.fitness} set={(v) => set({ ...d, fitness: v })} icon="🤒" title="Excused on sick days" text="Skipped when a member writes a reason (like exercise)" />
      <Toggle on={d.nextDay} set={(v) => set({ ...d, nextDay: v })} icon="🌙" title="Done at night, counts for the next day" text="Like Surah Mulk: tonight's reading counts for tomorrow" />
      <div className={`tk-toggle tk-time${d.notBefore ? " on" : ""}`}>
        <span className="tk-toggle-ico">🕛</span>
        <span><b>Not before a time</b><small>Members can't tick it earlier in the day. Trying means swearing the oath again.</small></span>
        <span className="tk-time-in">
          <input type="time" aria-label="Earliest time" value={d.notBefore} onChange={(e) => set({ ...d, notBefore: e.target.value })} />
          {d.notBefore && <button type="button" className="link" onClick={() => set({ ...d, notBefore: "" })}>Clear</button>}
        </span>
      </div>
      <details className={`tk-toggle tk-links${d.links.some(Boolean) ? " on" : ""}`} open={d.links.some(Boolean)}>
        <summary><span className="tk-toggle-ico">▶</span><span><b>Video to watch</b><small>A link for each day of the week (like a recitation to read along with). Members see a ▶ Watch button.</small></span></summary>
        <div className="tk-links-grid">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day, i) => (
            <label key={day}><span>{day}</span><input type="url" inputMode="url" placeholder="https://…" value={d.links[i]}
              onChange={(e) => { const links = [...d.links]; links[i] = e.target.value; set({ ...d, links }); }} /></label>
          ))}
        </div>
        <div className="tk-links-acts">
          <button type="button" className="link" disabled={!d.links[0]} onClick={() => set({ ...d, links: Array(7).fill(d.links[0]) })}>Use Monday's link every day</button>
          {d.links.some(Boolean) && <button type="button" className="link" onClick={() => set({ ...d, links: Array(7).fill("") })}>Clear all</button>}
        </div>
      </details>
      <div className="tk-actions">
        <button className="primary">{submit}</button>
        {children}
      </div>
    </form>
  );
}

function TaskRow({ t, first, last, groups, onSaved, onError }: { t: TaskDef; first: boolean; last: boolean; groups: string[]; onSaved: (s?: string) => void; onError: (s: string) => void }) {
  const [open, setOpen] = useState(false);
  const [d, setD] = useState<Draft>(() => fromTask(t));
  const [sure, setSure] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    try {
      await api.editTask(t.key, d.hasNum
        ? { label: labelOut(d), group: d.group, fitness: d.fitness, next_day: d.nextDay, not_before: d.notBefore, links: d.links, ...rankNumbers(d), min_rank: d.minRank }
        : { label: labelOut(d), group: d.group, fitness: d.fitness, next_day: d.nextDay, not_before: d.notBefore, links: d.links, clear_number: t.number_today !== null, min_rank: d.minRank });
      setOpen(false);
      onSaved("Task saved");
    } catch (err) { onError(msg(err)); }
  }
  const act = async (fn: () => Promise<unknown>, ok?: string) => { try { await fn(); onSaved(ok); } catch (err) { onError(msg(err)); } };

  return (
    <li className={`tk-row${open ? " open" : ""}`}>
      <div className="tk-line">
        <div className="tk-move">
          <button aria-label={`Move ${t.shown_today} up`} disabled={first} onClick={() => act(() => api.editTask(t.key, { move: -1 }))}>▲</button>
          <button aria-label={`Move ${t.shown_today} down`} disabled={last} onClick={() => act(() => api.editTask(t.key, { move: 1 }))}>▼</button>
        </div>
        <button className="tk-main" onClick={() => { setOpen((x) => !x); setSure(false); setD(fromTask(t)); }} aria-expanded={open}>
          <b>{t.shown_today}</b>
          <span className="tk-tags">
            {t.min_rank && <span className="tk-tag rank">🔓 {rankName(t.min_rank)} and up</span>}
            {t.number_today !== null && (new Set(t.by_rank.map((r) => r.number)).size > 1
              ? <span className="tk-tag grow">{t.by_rank.slice(0, 5).map((r) => `${RANKS.find((x) => x[0] === r.rank)?.[2] ?? ""}${r.number}`).join(" · ")}{t.by_rank.length > 5 ? " …" : ""}</span>
              : <span className="tk-tag">Same number at every rank</span>)}
            {t.fitness && <span className="tk-tag sick">🤒 Sick-day excused</span>}
            {t.next_day && <span className="tk-tag night">🌙 Counts next day</span>}
            {t.not_before && <span className="tk-tag">🕛 Not before {t.not_before}</span>}
            {t.links?.some(Boolean) && <span className="tk-tag">▶ Video {t.links.filter(Boolean).length === 7 ? "every day" : `${t.links.filter(Boolean).length} days`}</span>}
          </span>
        </button>
        <button className="tk-edit" onClick={() => { setOpen((x) => !x); setSure(false); setD(fromTask(t)); }}>{open ? "Close" : "Edit"}</button>
      </div>
      {open && (
        <Editor d={d} set={setD} groups={groups} onSubmit={save} submit="Save task">
          <button type="button" onClick={() => setOpen(false)}>Cancel</button>
          <button type="button" className="danger tk-remove" onClick={() => (sure ? act(() => api.deleteTask(t.key), "Task removed") : setSure(true))}>
            {sure ? "Tap again to remove" : "Remove task"}
          </button>
        </Editor>
      )}
    </li>
  );
}

type Mode = "normal" | "off" | "less";

/** Set up a special period: name, dates, and what happens to each task. */
function PeriodEditor({ tasks: allTasks, people, ranks, initial, onSave, onCancel, onDelete }: { tasks: TaskDef[]; people: AdminMember[]; ranks: Record<string, { rank: string; quest: boolean }>; initial?: Period; onSave: (p: PeriodIn) => Promise<void>; onCancel: () => void; onDelete?: () => void }) {
  const today = new Date().toISOString().slice(0, 10);
  const [name, setName] = useState(initial?.name ?? "");
  const [start, setStart] = useState(initial?.start ?? today);
  const [end, setEnd] = useState(initial?.end ?? today);
  const [open, setOpen] = useState(initial ? initial.end === null : false); // until the admin ends it
  const [modes, setModes] = useState<Record<string, Mode>>(() => Object.fromEntries(allTasks.map((t) => [t.key,
    initial?.off.includes(t.key) ? "off" : initial && t.key in initial.numbers ? "less" : "normal"])));
  const [nums, setNums] = useState<Record<string, string>>(() => Object.fromEntries(allTasks.map((t) => [t.key,
    String(initial?.numbers[t.key] ?? Math.max(1, Math.round((t.number_today ?? 2) / 2)))])));
  const [names, setNames] = useState<Record<string, string>>(() => ({ ...(initial?.labels ?? {}) })); // renamed for the period
  const [renaming, setRenaming] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const [who, setWho] = useState<string[]>(initial?.members ?? []); // empty = everyone
  const everyone = who.length === 0;
  const toggle = (id: string) => setWho((w) => {
    const next = w.includes(id) ? w.filter((x) => x !== id) : [...w, id];
    return next.length === people.length ? [] : next; // all picked = everyone
  });
  // Only the tasks the chosen members actually have now (a rank's new tasks, the quest's tasks), plus any already set.
  const RANKS = ["bronze", "silver", "gold", "platinum", "emerald", "sapphire", "ruby", "diamond", "obsidian", "legendary"];
  const pick = who.length ? who : people.map((m) => m.id);
  const has = (t: TaskDef) => {
    if (initial && (initial.off.includes(t.key) || t.key in initial.numbers || t.key in (initial.labels ?? {}))) return true;
    if (!t.min_rank) return true;
    return pick.some((id) => { const r = ranks[id]; if (!r) return true;
      if (t.min_rank === "legendary") return r.quest || r.rank === "legendary";
      return Math.max(0, RANKS.indexOf(r.rank)) >= RANKS.indexOf(t.min_rank); });
  };
  const tasks = allTasks.filter(has);
  const hidden = allTasks.length - tasks.length;
  const groups = [...new Set(tasks.map((t) => t.group))];
  const setAll = (keys: string[], m: Mode) => setModes((x) => ({ ...x, ...Object.fromEntries(keys.map((k) => [k, m])) }));
  const off = tasks.filter((t) => modes[t.key] === "off").length, less = tasks.filter((t) => modes[t.key] === "less").length;
  const days = open ? Infinity : Math.max(0, Math.round((Date.parse(end ?? today) - Date.parse(start)) / 86400000) + 1);

  async function submit(e: FormEvent) {
    e.preventDefault();
    await onSave({ name: name.trim(), start, end: open ? null : end, off: tasks.filter((t) => modes[t.key] === "off").map((t) => t.key),
      numbers: Object.fromEntries(tasks.filter((t) => modes[t.key] === "less").map((t) => [t.key, Number(nums[t.key]) || 0])), members: who,
      labels: Object.fromEntries(tasks.filter((t) => modes[t.key] !== "off" && (names[t.key] ?? "").trim()).map((t) => [t.key, names[t.key].trim()])) });
  }

  return (
    <form className="tk-editor pd-editor" onSubmit={submit}>
      <div className="pd-top">
        <label className="field"><span className="field-label">Name (members see it on paused tasks)</span><input required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Ramadan, Exams week, Travel" /></label>
        <label className="field"><span className="field-label">From</span><input type="date" required value={start} onChange={(e) => setStart(e.target.value)} /></label>
        <label className="field"><span className="field-label">To</span>{open ? <input disabled value="Until I end it" /> : <input type="date" required min={start} value={end ?? today} onChange={(e) => setEnd(e.target.value)} />}</label>
        <label className="pd-open"><input type="checkbox" checked={open} onChange={(e) => setOpen(e.target.checked)} /> Until I end it</label>
      </div>
      <div className="pd-who">
        <span className="field-label">Who is it for?</span>
        <div className="pd-who-list" role="group" aria-label="Who the period applies to">
          <button type="button" className={`pd-chip${everyone ? " on" : ""}`} aria-pressed={everyone} onClick={() => setWho([])}>👨‍👩‍👧‍👦 Everyone</button>
          {people.map((m) => (
            <button type="button" key={m.id} className={`pd-chip${who.includes(m.id) ? " on" : ""}`} aria-pressed={who.includes(m.id)} onClick={() => toggle(m.id)}>
              <Avatar avatar={m.avatar} color="#8a5a2b" size={22} /> {m.name}
            </button>
          ))}
        </div>
        <span className="field-hint">{everyone ? "Applies to all members" : `Only for ${people.filter((m) => who.includes(m.id)).map((m) => m.name).join(", ")}`}</span>
      </div>
      <p className="note" style={{ margin: 0 }}>{open ? "Until you end it" : `${days} day${days === 1 ? "" : "s"}`} · {off} paused · {less} lighter · {tasks.filter((t) => modes[t.key] !== "off" && names[t.key]?.trim()).length} renamed. {open ? "Press “End it now” on the period when you're done." : "Everything is back to normal the day after."}</p>
      {hidden > 0 && <p className="note" style={{ margin: 0 }}>Showing the {tasks.length} tasks {everyone ? "the family has" : "they have"} right now. {hidden} more only start at a higher rank or on the Legendary quest.</p>}
      <div className="pd-quick">
        <span>Quick:</span>
        <button type="button" onClick={() => setAll(tasks.filter((t) => t.fitness).map((t) => t.key), "off")}>Pause all fitness</button>
        <button type="button" onClick={() => setAll(tasks.filter((t) => t.number_today !== null).map((t) => t.key), "less")}>Halve all numbers</button>
        <button type="button" onClick={() => { setAll(tasks.map((t) => t.key), "normal"); setNames({}); }}>Reset</button>
      </div>
      {groups.map((g) => (
        <div key={g} className="pd-group">
          <h4>{g}</h4>
          {tasks.filter((t) => t.group === g).map((t) => (
            <div key={t.key} className={`pd-row ${modes[t.key]}`}>
              <span className="pd-name">
                {names[t.key]?.trim() && modes[t.key] !== "off" ? <><b className="pd-renamed">{names[t.key].replace("{n}", modes[t.key] === "less" ? nums[t.key] : String(t.number_today ?? "")).trim()}</b><small className="pd-was">was: {t.shown_today}</small></> : t.shown_today}
                {modes[t.key] !== "off" && <button type="button" className="pd-rename" onClick={() => setRenaming(renaming === t.key ? null : t.key)} aria-expanded={renaming === t.key}>✏️ {names[t.key]?.trim() ? "Edit name" : "Rename"}</button>}
              </span>
              <div className="pd-seg" role="radiogroup" aria-label={`During ${name || "the period"}: ${t.shown_today}`}>
                <button type="button" role="radio" aria-checked={modes[t.key] === "normal"} className={modes[t.key] === "normal" ? "on" : ""} onClick={() => setAll([t.key], "normal")}>Normal</button>
                {t.number_today !== null && <button type="button" role="radio" aria-checked={modes[t.key] === "less"} className={modes[t.key] === "less" ? "on" : ""} onClick={() => setAll([t.key], "less")}>Lighter</button>}
                <button type="button" role="radio" aria-checked={modes[t.key] === "off"} className={modes[t.key] === "off" ? "on" : ""} onClick={() => setAll([t.key], "off")}>Off</button>
              </div>
              {renaming === t.key && modes[t.key] !== "off" && (
                <label className="pd-rename-box">
                  <span>Name during {name.trim() || "the period"}{t.number_today !== null ? " (write {n} where the number goes)" : ""}</span>
                  <input autoFocus maxLength={80} value={names[t.key] ?? ""} placeholder={t.label} onChange={(e) => setNames({ ...names, [t.key]: e.target.value })} />
                  {names[t.key]?.trim() && <button type="button" onClick={() => { setNames({ ...names, [t.key]: "" }); setRenaming(null); }}>Use the normal name</button>}
                </label>
              )}
              {modes[t.key] === "less" && (
                <label className="pd-num">only <input type="number" min={0} value={nums[t.key]} onChange={(e) => setNums({ ...nums, [t.key]: e.target.value })} aria-label={`Number for ${t.shown_today}`} /></label>
              )}
            </div>
          ))}
        </div>
      ))}
      <div className="tk-actions">
        <button className="primary">{initial ? "Save period" : "Add period"}</button>
        <button type="button" onClick={onCancel}>Cancel</button>
        {onDelete && <button type="button" className="danger tk-remove" onClick={() => (sure ? onDelete() : setSure(true))}>{sure ? "Tap again to delete" : "Delete period"}</button>}
      </div>
    </form>
  );
}

function Periods({ tasks, onError, onSaved }: { tasks: TaskDef[]; onError: (s: string) => void; onSaved: (s: string) => void }) {
  const [list, setList] = useState<Period[] | null>(null);
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [people, setPeople] = useState<AdminMember[]>([]);
  const [ranks, setRanks] = useState<Record<string, { rank: string; quest: boolean }>>({});
  useEffect(() => { api.members().then((ms) => setPeople(ms.filter((m) => m.active))).catch(() => undefined); }, []);
  useEffect(() => { api.leaderboard().then((b) => setRanks(Object.fromEntries(b.rows.map((r) => [r.member.id, { rank: r.tier.key, quest: !!r.quest?.active }])))).catch(() => undefined); }, []);
  const reload = useCallback(() => { api.periods().then(setList).catch((e) => onError(msg(e))); }, [onError]);
  useEffect(reload, [reload]);
  const today = new Date().toISOString().slice(0, 10);
  const label = (k: string) => tasks.find((t) => t.key === k)?.label.replace("{n}", "").trim() ?? k;
  const run = async (fn: () => Promise<unknown>, ok: string) => { try { await fn(); setEditing(null); reload(); onSaved(ok); } catch (e) { onError(msg(e)); } };

  return (
    <section className="tk-group pd">
      <div className="pd-head">
        <div><h3>Special periods</h3><p className="note">Pause tasks or make them lighter for a while, like in Ramadan or on a trip.</p></div>
        {editing === null && <button onClick={() => setEditing("new")}>＋ Add period</button>}
      </div>
      {editing === "new" && <PeriodEditor tasks={tasks} people={people} ranks={ranks} onCancel={() => setEditing(null)} onSave={(b) => run(() => api.addPeriod(b), `${b.name} added`)} />}
      {list?.length === 0 && editing !== "new" && <p className="note">No special periods. Every task runs as normal.</p>}
      <ul className="pd-list">
        {list?.map((p) => {
          const state = today < p.start ? "coming" : p.end !== null && today > p.end ? "over" : "now";
          return editing === p.id ? (
            <li key={p.id}><PeriodEditor tasks={tasks} people={people} ranks={ranks} initial={p} onCancel={() => setEditing(null)}
              onSave={(b) => run(() => api.editPeriod(p.id, b), "Period saved")} onDelete={() => run(() => api.deletePeriod(p.id), "Period deleted")} /></li>
          ) : (
            <li key={p.id} className={`pd-item ${state}`}>
              <div>
                <b>{p.name}</b> <span className={`pd-state ${state}`}>{state === "now" ? "On now" : state === "coming" ? "Coming" : "Over"}</span>
                <p className="note" style={{ margin: "2px 0 0" }}>{fmt(p.start, { day: "numeric", month: "short" })} – {p.end === null ? "until you end it" : fmt(p.end, { day: "numeric", month: "short", year: "numeric" })}</p>
                <div className="tk-tags" style={{ marginTop: 6 }}>
                  <span className="tk-tag who">{p.members.length ? `👤 ${people.filter((m) => p.members.includes(m.id)).map((m) => m.name).join(", ") || "Chosen members"}` : "👨‍👩‍👧‍👦 Everyone"}</span>
                  {p.off.map((k) => <span key={k} className="tk-tag sick">Off · {label(k)}</span>)}
                  {Object.entries(p.numbers).map(([k, n]) => <span key={k} className="tk-tag grow">{label(k)} → {n}</span>)}
                  {Object.entries(p.labels ?? {}).map(([k, n]) => <span key={k} className="tk-tag">✏️ {label(k)} → “{n}”</span>)}
                </div>
              </div>
              <div className="pd-btns">
                <button className="tk-edit" onClick={() => setEditing(p.id)}>Edit</button>
                {state === "now" && (p.end === null || p.end > today) && <button className="tk-edit" onClick={() => { if (confirm(`End “${p.name}”? Tasks go back to normal from tomorrow.`)) void run(() => api.endPeriod(p.id), `${p.name} ends today`); }}>End it now</button>}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export default function Tasks() {
  const [tasks, setTasks] = useState<TaskDef[] | null>(null);
  const [error, setError] = useState("");
  const [toast, setToast] = useToast();
  const [adding, setAdding] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [nt, setNt] = useState<Draft>(EMPTY);

  const reload = useCallback(() => { api.tasks().then(setTasks).catch((e) => setError(msg(e))); }, []);
  useEffect(reload, [reload]);
  const saved = (s?: string) => { setError(""); if (s) setToast(s); reload(); notifyChanged(); };
  const groups = [...new Set((tasks ?? []).map((t) => t.group))];

  async function add(e: FormEvent) {
    e.preventDefault();
    try {
      await api.addTask({ label: labelOut(nt), group: nt.group, fitness: nt.fitness, next_day: nt.nextDay, not_before: nt.notBefore || null, links: nt.links,
        ...(nt.hasNum ? rankNumbers(nt) : { number_today: null, rank_step: 0 }), min_rank: nt.minRank });
      setNt({ ...EMPTY, group: nt.group });
      setAdding(false);
      saved("Task added");
    } catch (err) { setError(msg(err)); }
  }

  const growing = (tasks ?? []).filter((t) => t.number_today !== null && new Set(t.by_rank.map((r) => r.number)).size > 1).length;
  const extra = (tasks ?? []).filter((t) => t.min_rank).length;

  return (
    <div className="tk">
      <header className="tk-head">
        <div>
          <h2>Daily tasks</h2>
          <p className="note">{tasks ? `${tasks.length} tasks · ${growing} get harder with each rank · ${extra} only for higher ranks` : "Loading…"}</p>
        </div>
        {!adding && <button className="primary" onClick={() => { setAdding(true); setNt({ ...EMPTY, group: groups[0] ?? "Ibadah" }); }}>＋ Add task</button>}
      </header>
      {error && <p className="err banner" role="alert">{error}</p>}

      {adding && (
        <section className="tk-group tk-new">
          <h3>New task</h3>
          <Editor d={nt} set={setNt} groups={groups} onSubmit={add} submit="Add task">
            <button type="button" onClick={() => setAdding(false)}>Cancel</button>
          </Editor>
        </section>
      )}

      {tasks && <Periods tasks={tasks} onError={setError} onSaved={(m) => saved(m)} />}

      <div className="tk-groups">
        {tasks && groups.map((g) => {
          const inGroup = tasks.filter((t) => t.group === g);
          return (
            <section key={g} className="tk-group">
              <h3>{g} <span className="tk-count">{inGroup.length}</span></h3>
              <ul>
                {inGroup.map((t) => {
                  const i = tasks.indexOf(t);
                  return <TaskRow key={`${t.key}${t.label}${t.number_today}${t.by_rank.map((r) => r.number).join(",")}${t.min_rank}${t.group}${t.fitness}${t.next_day}${t.not_before}`} t={t}
                    first={i === 0} last={i === tasks.length - 1} groups={groups} onSaved={saved} onError={setError} />;
                })}
              </ul>
            </section>
          );
        })}
      </div>
      <section className="tk-reset">
        {!resetting ? (
          <button onClick={() => setResetting(true)}>↺ Reset tasks to the original list</button>
        ) : (
          <div className="tk-reset-ask" role="alertdialog" aria-label="Reset tasks">
            <p><b>Put every task back as it was in the original sheet?</b> Names, groups, order and numbers go back to the start
              (numbers continue where they'd be today). Tasks you added are removed. Members' past ticks are kept.</p>
            <div className="tk-actions">
              <button className="danger" onClick={async () => {
                try { setTasks(await api.resetTasks()); setResetting(false); saved("Tasks reset to the original list"); }
                catch (e) { setError(msg(e)); }
              }}>Yes, reset all tasks</button>
              <button onClick={() => setResetting(false)}>Cancel</button>
            </div>
          </div>
        )}
      </section>
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}
