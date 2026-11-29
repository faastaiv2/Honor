import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { confetti } from "./confetti";
import { playSound } from "./sounds";

/**
 * The show after buying a Task Saver (~2.8 s, then a card):
 *  - a missed task sits on the screen with a red ✗, the water gently rocking underneath;
 *  - a red-and-white life ring drops from the top, spinning, and lands around the ✗ with a splash;
 *  - the ✗ flips to a green ✓ ("Saved!");
 *  - the ring lifts off and flies into the saver slots, which fill up to the new count.
 */
const STEPS: [number, string][] = [[0, "in"], [350, "fall"], [1150, "save"], [1900, "fly"], [2700, "done"]];

function Ring({ size = 120 }: { size?: number }) {
  return (
    <svg viewBox="-60 -60 120 120" width={size} height={size} aria-hidden="true">
      <circle r="40" fill="none" stroke="#0002" strokeWidth="20" transform="translate(2 4)" />
      <circle r="40" fill="none" stroke="#fff" strokeWidth="18" />
      <circle r="40" fill="none" stroke="#e8433a" strokeWidth="18" strokeDasharray="31.4 31.4" transform="rotate(-22)" />
      <circle r="40" fill="none" stroke="#fff6" strokeWidth="4" transform="translate(-2 -3)" strokeDasharray="20 230" />
      <circle r="49" fill="none" stroke="#0001" strokeWidth="1.5" />
      <circle r="31" fill="none" stroke="#0001" strokeWidth="1.5" />
      {[45, 135, 225, 315].map((a) => (
        <path key={a} d="M 0 -50 Q 6 -40 0 -30" fill="none" stroke="#f3d9a0" strokeWidth="3.2" strokeLinecap="round" transform={`rotate(${a})`} />
      ))}
    </svg>
  );
}

export default function SaverBuy({ have, max, onDone }: { have: number; max: number; onDone: () => void }) {
  const [step, setStep] = useState("in");
  useEffect(() => {
    void playSound("saver-buy");
    const ts = STEPS.map(([at, s]) => window.setTimeout(() => setStep(s), at));
    ts.push(window.setTimeout(() => confetti(["#e8433a", "#ffffff", "#3ccf7a", "#8ad8ff"]), 1200));
    return () => ts.forEach(clearTimeout);
  }, []);

  return createPortal(
    <div className={`sv sv-st-${step}`} role="dialog" aria-modal="true" aria-label="Task Saver bought" onClick={() => step === "done" && onDone()}>
      <div className="sv-waves" aria-hidden="true"><i /><i /><i /></div>

      <div className="sv-card" aria-hidden="true">
        <span className="sv-box">
          <b className="sv-x">✗</b>
          <b className="sv-tick">✓</b>
        </span>
        <span className="sv-line"><i /><i /></span>
        <em className="sv-saved">Saved!</em>
        <div className="sv-ring"><Ring /></div>
        <div className="sv-splash">{Array.from({ length: 10 }, (_, i) => <i key={i} style={{ ["--i" as string]: i }} />)}</div>
      </div>

      <div className="sv-slots" aria-label={`You have ${have} of ${max}`}>
        {Array.from({ length: max }, (_, i) => (
          <span key={i} className={`sv-slot${i < have ? " on" : ""}${i === have - 1 ? " new" : ""}`}><Ring size={44} /></span>
        ))}
      </div>

      <div className="sv-end">
        <b>🛟 Task Saver ready!</b>
        <p>You have <strong>{have}/{max}</strong>. Missed a task? Open that day and tap <strong>⋯</strong> next to it.</p>
        <button className="primary" onClick={onDone}>Got it</button>
      </div>
    </div>,
    document.body,
  );
}
