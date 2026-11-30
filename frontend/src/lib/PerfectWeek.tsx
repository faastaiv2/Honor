import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { confetti } from "./confetti";
import { playSound } from "./sounds";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
// the seven stars, spread across the whole night sky (percent of the screen), in the order they light up
const PTS: [number, number][] = [[14, 24], [38, 12], [66, 20], [87, 36], [72, 56], [42, 48], [18, 60]];

/** A perfect week: across the night sky seven stars light up one by one (Sunday → Saturday), then join into a constellation. */
export default function PerfectWeek({ name, onDone, preview = false }: { name: string; onDone: () => void; preview?: boolean }) {
  const [lit, setLit] = useState(0);
  const [joined, setJoined] = useState(false);
  useEffect(() => {
    void playSound("perfect-week");
    const ts = Array.from({ length: 7 }, (_, i) => window.setTimeout(() => setLit(i + 1), 900 + i * 600));
    ts.push(window.setTimeout(() => setJoined(true), 900 + 7 * 600 + 200));
    ts.push(window.setTimeout(() => confetti(["#fff6c8", "#ffd24a", "#bfe0ff", "#ffffff"]), 900 + 7 * 600 + 1500));
    return () => ts.forEach(clearTimeout);
  }, []);
  return createPortal(
    <div className={`pw${joined ? " joined" : ""}`} dir="ltr" role="dialog" aria-modal="true" aria-label="A perfect week">
      <div className="pw-nebula" aria-hidden="true"><i /><i /><i /></div>
      <div className="pw-dust" aria-hidden="true">{Array.from({ length: 70 }, (_, i) => <i key={i} style={{ left: `${(i * 37) % 100}%`, top: `${(i * 53 + 3) % 100}%`, animationDelay: `${(i * .21) % 3}s`, ["--s" as string]: `${1 + (i % 3)}px` }} />)}</div>
      <div className="pw-shoot" aria-hidden="true"><i /><i /></div>
      {preview && <p className="film-preview">Preview only · nothing changes</p>}
      <svg className="pw-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {PTS.slice(1).map(([x, y], i) => { const [px, py] = PTS[i]; return <line key={i} x1={px} y1={py} x2={x} y2={y} style={{ animationDelay: `${i * .22}s` }} />; })}
      </svg>
      {PTS.map(([x, y], i) => (
        <div key={i} className={`pw-star${lit > i ? " on" : ""}`} style={{ left: `${x}%`, top: `${y}%` }} aria-hidden="true">
          <i className="pw-glow" />
          <svg viewBox="-12 -12 24 24"><path d="M0 -11 L2.6 -2.6 L11 0 L2.6 2.6 L0 11 L-2.6 2.6 L-11 0 L-2.6 -2.6Z" /></svg>
          <b>{DAYS[i]}</b>
        </div>
      ))}
      <div className="pw-count" aria-hidden="true">{lit}/7</div>
      <div className="pw-end">
        <p className="pw-kicker">Every task, every day</p>
        <h1>Perfect week!</h1>
        <p>All seven days done, {name}. MashaAllah! Your week shines like the stars ✨</p>
        <button className="pw-btn" onClick={onDone}>Alhamdulillah!</button>
      </div>
    </div>,
    document.body,
  );
}
