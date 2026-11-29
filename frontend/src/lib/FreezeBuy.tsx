import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { confetti } from "./confetti";
import { playSound } from "./sounds";
import { Flame } from "./Streak";

/**
 * The show after buying a Streak Freeze (~3.4 s, then a card):
 *  - snow falls on a dark blue night; your streak flame flickers in the middle with its day count;
 *  - frost creeps in from every side toward the flame;
 *  - a block of ice freezes around the flame (a shine sweeps across it): the streak is kept safe;
 *  - a burst of snowflakes, and your freeze slots fill up to the new count.
 */
const STEPS: [number, string][] = [[0, "in"], [900, "frost"], [1800, "lock"], [2800, "done"]];

function IceCube({ size }: { size: number }) {
  return (
    <svg viewBox="0 0 40 40" width={size} height={size} aria-hidden="true">
      <rect x="4" y="4" width="32" height="32" rx="8" fill="#bfe8ff" stroke="#6ac0f0" strokeWidth="2" />
      <path d="M9 12 Q9 9 12 9 H22" stroke="#fff" strokeWidth="3" strokeLinecap="round" fill="none" />
      <path d="M20 14 v12 M14 20 h12 M15.8 15.8 l8.4 8.4 M24.2 15.8 l-8.4 8.4" stroke="#2a8ad8" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export default function FreezeBuy({ have, max, streak, onDone }: { have: number; max: number; streak: number; onDone: () => void }) {
  const [step, setStep] = useState("in");
  useEffect(() => {
    void playSound("freeze-buy");
    const ts = STEPS.map(([at, s]) => window.setTimeout(() => setStep(s), at));
    ts.push(window.setTimeout(() => confetti(["#ffffff", "#bfe8ff", "#7fd0ff", "#4aa8ff"]), 1950));
    return () => ts.forEach(clearTimeout);
  }, []);

  return createPortal(
    <div className={`fzb fzb-st-${step}`} role="dialog" aria-modal="true" aria-label="Streak Freeze bought">
      <div className="fzb-snow" aria-hidden="true">{Array.from({ length: 34 }, (_, i) => (
        <i key={i} style={{ left: `${(i * 29) % 100}%`, animationDelay: `${(i * 0.23) % 3}s`, animationDuration: `${3 + (i % 5) * 0.6}s`, ["--s" as string]: `${2 + (i % 4)}px` }} />))}</div>
      <div className="fzb-frost" aria-hidden="true">{Array.from({ length: 10 }, (_, i) => <i key={i} style={{ left: `${(i * 37 + 5) % 100}%`, top: i % 2 ? "0" : "auto", bottom: i % 2 ? "auto" : "0", ["--r" as string]: `${(i * 53) % 360}deg` }}>❄</i>)}</div>

      <div className="fzb-stage" aria-hidden="true">
        <div className="fzb-flame"><Flame size={110} tone="fire" /><b>{streak}</b></div>
        <div className="fzb-ice"><i className="fzb-shine" /></div>
      </div>

      <div className="fzb-slots" aria-label={`You have ${have} of ${max}`}>
        {Array.from({ length: max }, (_, i) => (
          <span key={i} className={`fzb-slot${i < have ? " on" : ""}${i === have - 1 ? " new" : ""}`}><IceCube size={36} /></span>
        ))}
      </div>

      <div className="fzb-end">
        <b>Streak Freeze ready!</b>
        <p>You have <strong>{have}/{max}</strong>. If you can't finish everything on a weekday, it keeps your <strong>🔥 streak</strong> safe, all by itself.</p>
        <button className="primary" onClick={onDone}>Got it</button>
      </div>
    </div>,
    document.body,
  );
}
