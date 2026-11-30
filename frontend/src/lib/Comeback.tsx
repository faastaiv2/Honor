import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Avatar from "./Avatar";
import { confetti } from "./confetti";
import { playSound } from "./sounds";

const STEPS: [number, string][] = [[0, "chained"], [1400, "snap"], [2200, "fall"], [3000, "sunrise"], [4300, "back"]];

/** Off the Pillar of Shame: the chains snap, the ogre picture falls away, the sun rises and their own picture comes back. */
export default function Comeback({ name, avatar, frame, color, onDone, preview = false }: {
  name: string; avatar: string; frame: string; color: string; onDone: () => void; preview?: boolean;
}) {
  const [step, setStep] = useState("chained");
  useEffect(() => {
    void playSound("comeback");
    const ts = STEPS.map(([at, s]) => window.setTimeout(() => setStep(s), at));
    ts.push(window.setTimeout(() => confetti(["#ffd24a", "#ff9a3a", "#ffffff", "#7ad86a"]), 4400));
    return () => ts.forEach(clearTimeout);
  }, []);
  const at = (s: string) => STEPS.findIndex(([, x]) => x === step) >= STEPS.findIndex(([, x]) => x === s);
  return createPortal(
    <div className={`cb cb-st-${step}`} dir="ltr" role="dialog" aria-modal="true" aria-label="You're back">
      <div className="cb-sun" aria-hidden="true"><i /></div>
      {preview && <p className="film-preview">Preview only · nothing changes</p>}
      <div className="cb-stage" aria-hidden="true">
        <div className="cb-ogre">
          <Avatar avatar="👹" color="#5a1a1a" frame="shame" size={140} />
          <svg className="cb-chains" viewBox="0 0 160 160">
            {[[-30, 0], [30, 1]].map(([rot, k]) => (
              <g key={k} className={`cb-chain c${k}`} transform={`rotate(${rot} 80 80)`}>
                {Array.from({ length: 9 }, (_, i) => <ellipse key={i} cx={8 + i * 18} cy="80" rx="9" ry="5" fill="none" stroke="#8a8a92" strokeWidth="3.4" />)}
              </g>
            ))}
          </svg>
          <div className="cb-bits">{Array.from({ length: 10 }, (_, i) => <i key={i} style={{ ["--a" as string]: `${i * 36}deg` }} />)}</div>
        </div>
        <div className="cb-me"><Avatar avatar={avatar} color={color} frame={frame} size={150} /></div>
      </div>
      <div className={`cb-end${at("back") ? " on" : ""}`}>
        <h1>You're back, {name}!</h1>
        <p>You climbed off the Pillar of Shame. Your picture and frame are yours again. Keep going! 💪</p>
        <button className="cb-btn" onClick={onDone}>Let's go!</button>
      </div>
    </div>,
    document.body,
  );
}
