import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { confetti } from "./confetti";
import { playSound } from "./sounds";

/**
 * The show after buying a Task Saver (~3.7 s, then a card) — "turn back time":
 *  - the screen goes deep indigo; a big clock spins its hands backwards ("Rewinding…") inside swirling time rings;
 *  - the clock shrinks away and a greyed-out calendar page for the missed day drops in;
 *  - a gold SAVED stamp slams down on it (the screen shakes), the page lights up in colour, gold sparks fly;
 *  - a spinning gold Saver coin flips in and drops into your slots, which fill to the new count.
 */
const STEPS: [number, string][] = [[0, "rewind"], [1500, "task"], [2050, "stamp"], [2900, "coin"], [3700, "done"]];

function Coin({ size }: { size: number }) {
  return (
    <svg viewBox="-50 -50 100 100" width={size} height={size} aria-hidden="true">
      <defs>
        <radialGradient id="svb-coin" cx=".35" cy=".3" r=".8"><stop offset="0" stopColor="#fff6c4" /><stop offset=".45" stopColor="#ffd24a" /><stop offset="1" stopColor="#b87800" /></radialGradient>
      </defs>
      <circle r="46" fill="#8a5a00" />
      <circle r="43" fill="url(#svb-coin)" />
      <circle r="34" fill="none" stroke="#a86a00" strokeWidth="2" strokeDasharray="3 4" />
      {/* a little clock with an arrow turning back */}
      <circle r="20" fill="#fff8dc" stroke="#a86a00" strokeWidth="3" />
      <path d="M0 0 V-12 M0 0 L8 5" stroke="#6a4200" strokeWidth="3" strokeLinecap="round" />
      <path d="M-26 -8 A27 27 0 0 1 14 -23" fill="none" stroke="#6a4200" strokeWidth="3.5" strokeLinecap="round" />
      <path d="M-30 -16 L-26 -5 L-16 -10" fill="none" stroke="#6a4200" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function SaverBuy({ have, max, onDone }: { have: number; max: number; onDone: () => void }) {
  const [step, setStep] = useState("rewind");
  const [day] = useState(() => new Date(Date.now() - 864e5));  // the missed day (yesterday)
  useEffect(() => {
    void playSound("saver-buy");
    const ts = STEPS.map(([at, s]) => window.setTimeout(() => setStep(s), at));
    ts.push(window.setTimeout(() => confetti(["#ffd24a", "#fff3b0", "#e8a317", "#7ad86a", "#ffffff"]), 2150));
    return () => ts.forEach(clearTimeout);
  }, []);

  return createPortal(
    <div className={`svb svb-st-${step}`} role="dialog" aria-modal="true" aria-label="Task Saver bought">
      <div className="svb-stars" aria-hidden="true">{Array.from({ length: 26 }, (_, i) => <i key={i} style={{ ["--i" as string]: i, left: `${(i * 37) % 100}%`, top: `${(i * 53 + 7) % 100}%` }} />)}</div>

      <div className="svb-stage" aria-hidden="true">
        <div className="svb-rings"><i /><i /><i /></div>
        <div className="svb-clock">
          <svg viewBox="-60 -60 120 120">
            <circle r="56" fill="#1d1a4a" stroke="#ffd24a" strokeWidth="4" />
            <circle r="49" fill="#fffaf0" />
            {Array.from({ length: 12 }, (_, i) => <path key={i} d="M0 -44 V-38" stroke="#3a2f6a" strokeWidth={i % 3 ? 2 : 4} strokeLinecap="round" transform={`rotate(${i * 30})`} />)}
            <g className="svb-hand-h"><path d="M0 4 V-24" stroke="#3a2f6a" strokeWidth="5" strokeLinecap="round" /></g>
            <g className="svb-hand-m"><path d="M0 6 V-38" stroke="#e8433a" strokeWidth="3" strokeLinecap="round" /></g>
            <circle r="4.5" fill="#ffd24a" stroke="#3a2f6a" strokeWidth="1.5" />
          </svg>
          <b className="svb-rewind">⏪ Rewinding…</b>
        </div>

        <div className="svb-task">
          <span className="svb-cal"><i className="svb-cal-top"><em /><em /></i><b>{day.getDate()}</b><small>{day.toLocaleDateString(undefined, { weekday: "long" })}</small></span>
          <span className="svb-missed">Missed</span>
          <span className="svb-stamp">SAVED</span>
          <div className="svb-sparks">{Array.from({ length: 14 }, (_, i) => <i key={i} style={{ ["--i" as string]: i }} />)}</div>
        </div>

        <div className="svb-coin"><Coin size={110} /></div>
      </div>

      <div className="svb-slots" aria-label={`You have ${have} of ${max}`}>
        {Array.from({ length: max }, (_, i) => (
          <span key={i} className={`svb-slot${i < have ? " on" : ""}${i === have - 1 ? " new" : ""}`}><Coin size={40} /></span>
        ))}
      </div>

      <div className="svb-end">
        <b>Task Saver ready!</b>
        <p>You have <strong>{have}/{max}</strong>. Missed a task? Open that day and tap <strong>⋯</strong> next to it to turn back time.</p>
        <button className="primary" onClick={onDone}>Got it</button>
      </div>
    </div>,
    document.body,
  );
}
