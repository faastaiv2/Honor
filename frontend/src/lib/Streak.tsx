import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { StreakInfo } from "../api";
import Gem from "./Gem";
import { confetti } from "./confetti";
import { fmt } from "./dates";
import { playSound } from "./sounds";

/**
 * The streak: days in a row with every task done. Weekends and excused days rest (they don't break it);
 * a streak freeze saves one missed weekday. Milestones at 7, 30, 50 and 100 days each have their own show and a chest.
 */

/** A drawn flame. Lit (orange, flickering) or out (grey). */
export function Flame({ lit = true, size = 28, tone = "fire" }: { lit?: boolean; size?: number; tone?: "fire" | "ice" | "gold" | "violet" | "blue" }) {
  const c = !lit ? ["#c9cfd6", "#9aa3ad", "#e8ecf0"] : tone === "ice" ? ["#7fd0ff", "#2f8fe0", "#e8f8ff"] : tone === "gold" ? ["#ffd84a", "#ff9a1a", "#fff6c8"]
    : tone === "violet" ? ["#c08aff", "#7a3fe0", "#f3e8ff"] : tone === "blue" ? ["#5ab0ff", "#2f6fe0", "#e0f0ff"] : ["#ff9a2a", "#ff4d1a", "#ffe27a"];
  return (
    <svg viewBox="0 0 40 48" width={size} height={size * 1.2} className={`fl${lit ? " lit" : ""}`} aria-hidden="true">
      <path className="fl-outer" d="M20 46 C8 46 3 37 5 28 C7 20 13 17 14 8 C19 12 21 18 20 24 C23 21 25 17 25 12 C32 18 37 26 35 34 C33 42 27 46 20 46 Z" fill={c[0]} />
      <path className="fl-mid" d="M20 45 C12 45 9 38 11 32 C12 27 16 25 17 19 C21 23 22 28 21 32 C24 30 26 27 26 24 C30 29 31 34 29 39 C27 43 24 45 20 45 Z" fill={c[1]} />
      <path className="fl-core" d="M20 44 C16 44 14 40 15 37 C16 34 18 33 19 29 C22 32 24 35 24 38 C24 41 22 44 20 44 Z" fill={c[2]} />
    </svg>
  );
}

const toneFor = (days: number) => (days >= 100 ? "gold" : days >= 50 ? "violet" : days >= 30 ? "blue" : "fire") as "gold" | "violet" | "blue" | "fire";

/** The streak button on the welcome card (top right). */
export function StreakButton({ info, onClick }: { info: StreakInfo; onClick: () => void }) {
  return (
    <button className={`sk-btn${info.current > 0 ? " on" : ""}${info.chests.length ? " ready" : ""}`} onClick={onClick} aria-label={`${info.current} day streak. Open your streak`}>
      <Flame lit={info.current > 0} size={26} tone={toneFor(info.current)} />
      <b>{info.current}</b>
      <small>{info.chests.length ? "Chest ready!" : info.current === 1 ? "day" : "days"}</small>
    </button>
  );
}

/** The streak page: the flame, the last six weeks, the milestones with their chests, and streak freezes. */
export function StreakPanel({ info, balance, onBuyFreeze, onOpenChest, onClose }: {
  info: StreakInfo; balance: number; onBuyFreeze: () => Promise<void>; onOpenChest: (c: StreakInfo["chests"][number]) => void; onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const next = info.next;
  const prevMs = [0, ...info.milestones.map((m) => m.days)].filter((d) => d <= info.current).pop() ?? 0;
  const pct = next ? Math.round(((info.current - prevMs) / (next.days - prevMs)) * 100) : 100;
  // Rows are weeks (Sunday to Saturday): start on the Sunday on or before the first day shown.
  const lead = info.days.length ? new Date(`${info.days[0].date}T12:00:00`).getDay() : 0;
  const cells: (StreakInfo["days"][number] | null)[] = [...Array(lead).fill(null), ...info.days];
  const weeks: (StreakInfo["days"][number] | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  const buy = async () => {
    setBusy(true); setErr("");
    try { await onBuyFreeze(); } catch (e) { setErr(e instanceof Error ? e.message : "Could not buy it"); } finally { setBusy(false); }
  };
  return createPortal(
    <div className="sk-overlay" role="dialog" aria-modal="true" aria-labelledby="sk-h" onClick={onClose}>
      <div className="sk-card" onClick={(e) => e.stopPropagation()}>
        <button className="sk-x" onClick={onClose} aria-label="Close">✕</button>
        <div className={`sk-hero t-${toneFor(info.current)}`}>
          <span className="sk-hero-flame"><Flame lit={info.current > 0} size={78} tone={toneFor(info.current)} /></span>
          <div>
            <h2 id="sk-h"><b>{info.current}</b> day streak</h2>
            <p>{info.current === 0 ? "Finish every task today to light your flame!" : info.alive_today ? "Today is done ✓ Keep it going tomorrow!"
              : "Finish every task today to keep it alive."}</p>
            <small>Best: {info.best} days{info.start ? ` · since ${fmt(info.start, { day: "numeric", month: "short" })}` : ""}</small>
          </div>
        </div>

        {info.chests.length > 0 && (
          <div className="sk-chests">
            {info.chests.map((c) => (
              <button key={c.id} className="sk-chest-btn" onClick={() => onOpenChest(c)}>🎁 Open your {c.days}-day chest <span>+{c.gems} <Gem /></span></button>
            ))}
          </div>
        )}

        {next && (
          <div className="sk-next">
            <div className="sk-next-top"><span>Next: <b>{next.days}-day streak</b></span><span>{next.left} to go · chest +{next.gems} <Gem /></span></div>
            <div className="sk-bar"><i style={{ width: `${Math.max(4, pct)}%` }} /></div>
          </div>
        )}

        <div className="sk-cal" aria-label="The last six weeks">
          <div className="sk-cal-head">{["S", "M", "T", "W", "T", "F", "S"].map((d, i) => <span key={i}>{d}</span>)}</div>
          {weeks.map((w, i) => (
            <div key={i} className="sk-cal-row">
              {w.map((d, j) => !d ? <span key={`e${j}`} className="sk-day empty" /> : (
                <span key={d.date} className={`sk-day ${d.state}`} title={`${fmt(d.date, { weekday: "short", day: "numeric", month: "short" })}: ${{ done: "done", rest: "rest day", freeze: "saved by a freeze", missed: "missed", today: "today", none: "" }[d.state] ?? ""}`}>
                  {d.state === "done" ? <Flame size={14} /> : d.state === "freeze" ? "❄️" : d.state === "missed" ? "·" : d.state === "rest" ? "–" : new Date(`${d.date}T12:00:00`).getDate()}
                </span>
              ))}
            </div>
          ))}
          <p className="sk-legend"><span><Flame size={12} /> done</span><span>– rest (weekend / excused)</span><span>❄️ freeze</span><span>· missed</span></p>
        </div>

        <div className="sk-ms">
          {info.milestones.map((m) => (
            <div key={m.days} className={`sk-ms-item${m.reached ? " got" : ""}${next?.days === m.days ? " next" : ""}`}>
              <span className="sk-ms-flame"><Flame lit={m.reached} size={26} tone={toneFor(m.days)} /></span>
              <b>{m.days}</b><small>days</small>
              <em>🎁 +{m.gems}</em>
            </div>
          ))}
        </div>

        <div className="sk-freeze">
          <span className="sk-freeze-ico" aria-hidden="true">❄️</span>
          <div>
            <b>Streak freeze · you have {info.freezes}/{info.freeze_max}</b>
            <small>Saves your streak once, on a weekday when you couldn't finish everything.</small>
          </div>
          <button disabled={busy || info.freezes >= info.freeze_max || balance < info.freeze_price} onClick={() => void buy()}>
            {info.freezes >= info.freeze_max ? "Full" : <>Buy · {info.freeze_price} <Gem /></>}
          </button>
        </div>
        {err && <p className="err">{err}</p>}
      </div>
    </div>,
    document.body,
  );
}

/** The milestone show: 7, 30, 50, 100 days in a row. The flame grows, the number counts up, fire rings, then the chest. */
export function StreakMilestone({ days, name, onDone }: { days: number; name: string; onDone: () => void }) {
  const [n, setN] = useState(0);
  const [stage, setStage] = useState<"grow" | "count" | "done">("grow");
  const tone = toneFor(days);
  useEffect(() => {
    void playSound(`streak-${days}` as never);
    const t1 = window.setTimeout(() => setStage("count"), 1400);
    return () => clearTimeout(t1);
  }, [days]);
  useEffect(() => {
    if (stage !== "count") return;
    const start = performance.now(), len = Math.min(2200, 600 + days * 18);
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / len);
      setN(Math.round(days * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(step);
      else {
        setStage("done");
        const col = { fire: ["#ff9a2a", "#ffd84a", "#ff4d1a"], blue: ["#5ab0ff", "#ffffff", "#2f6fe0"], violet: ["#c08aff", "#ffd84a", "#7a3fe0"], gold: ["#ffd84a", "#fff6c8", "#ff9a1a", "#ffffff"] }[tone];
        confetti(col); window.setTimeout(() => confetti(col), 500);
      }
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [stage, days, tone]);
  return createPortal(
    <div className={`skm t-${tone} st-${stage}`} role="dialog" aria-modal="true" aria-label={`${days} day streak`}>
      <div className="skm-rays" aria-hidden="true" />
      <div className="skm-embers" aria-hidden="true">{Array.from({ length: 26 }, (_, i) => <i key={i} style={{ ["--i" as string]: i }} />)}</div>
      <div className="skm-rings" aria-hidden="true">{[0, 1, 2].map((i) => <i key={i} style={{ ["--i" as string]: i }} />)}</div>
      <div className="skm-flame"><Flame size={150} tone={tone} /></div>
      <div className="skm-num">{n}</div>
      <p className="skm-kicker">{stage === "done" ? `${days} DAY STREAK!` : " "}</p>
      <p className="skm-sub">{stage === "done" ? `${name}, ${days} days in a row with every task done. MashaAllah! 🔥` : " "}</p>
      <button className={`skm-go${stage === "done" ? " on" : ""}`} disabled={stage !== "done"} onClick={onDone}>🎁 Open your chest</button>
    </div>,
    document.body,
  );
}
