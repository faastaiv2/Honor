import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Avatar from "./Avatar";
import { confetti } from "./confetti";
import { playSound } from "./sounds";

const STEPS: [number, string][] = [[0, "storm"], [1500, "crack"], [2600, "break"], [3600, "light"], [4700, "back"]];

/**
 * Off the Pillar of Shame — the storm passes: rain on the stone pillar with the ogre chained on top; golden cracks run up
 * the pillar and it breaks apart, blocks tumbling away; the clouds part, sunrays and a rainbow; their own picture floats
 * down into the light.
 */
export default function Comeback({ name, avatar, frame, color, onDone, preview = false }: {
  name: string; avatar: string; frame: string; color: string; onDone: () => void; preview?: boolean;
}) {
  const [step, setStep] = useState("storm");
  useEffect(() => {
    void playSound("comeback");
    const ts = STEPS.map(([at, s]) => window.setTimeout(() => setStep(s), at));
    ts.push(window.setTimeout(() => confetti(["#ffd24a", "#ff9a3a", "#ffffff", "#7ad86a", "#7fd0ff"]), 4900));
    return () => ts.forEach(clearTimeout);
  }, []);
  const at = (s: string) => STEPS.findIndex(([, x]) => x === step) >= STEPS.findIndex(([, x]) => x === s);
  return createPortal(
    <div className={`cb${at("light") ? " bright" : ""}${at("crack") ? " cracked" : ""}${at("break") ? " broken" : ""}${at("back") ? " back" : ""}`} dir="ltr" role="dialog" aria-modal="true" aria-label="You're back">
      <div className="cb-rays" aria-hidden="true" />
      <div className="cb-rainbow" aria-hidden="true" />
      <div className="cb-clouds" aria-hidden="true"><i /><i /><i /><i /></div>
      <div className="cb-rain" aria-hidden="true">{Array.from({ length: 40 }, (_, i) => <i key={i} style={{ left: `${(i * 29) % 100}%`, animationDelay: `${(i * .07) % 1}s` }} />)}</div>
      <div className="cb-birds" aria-hidden="true"><i>🕊️</i><i>🕊️</i></div>
      {preview && <p className="film-preview">Preview only · nothing changes</p>}

      <div className="cb-stage" aria-hidden="true">
        <div className="cb-pillar">
          <div className="cb-ogre"><Avatar avatar="👹" color="#5a1a1a" frame="shame" size={92} /></div>
          {[0, 1, 2, 3, 4].map((i) => <div key={i} className={`cb-block b${i}`} style={{ ["--i" as string]: i }} />)}
          <svg className="cb-cracks" viewBox="0 0 100 260" preserveAspectRatio="none">
            <path d="M50 260 L44 220 L56 190 L46 150 L58 110 L48 70 L54 30" /><path d="M46 150 L28 130 M58 110 L76 92 M44 220 L24 206 M56 190 L74 176" />
          </svg>
        </div>
        <div className="cb-me">
          <i className="cb-halo" />
          <Avatar avatar={avatar} color={color} frame={frame} size={140} />
        </div>
      </div>

      <div className="cb-end">
        <h1>Welcome back, {name}!</h1>
        <p>The storm is over: you climbed off the Pillar of Shame. Your picture and frame are yours again. Keep shining! 🌈</p>
        <button className="cb-btn" onClick={onDone}>Let's go!</button>
      </div>
    </div>,
    document.body,
  );
}
