import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { confetti } from "./confetti";
import { playSound } from "./sounds";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
// where the seven stars sit (a gentle arc, like a constellation)
const PTS: [number, number][] = [[14, 62], [26, 40], [40, 52], [52, 28], [64, 46], [76, 30], [88, 50]];

/** A perfect week: seven stars light up one by one (Sunday → Saturday), then join into a constellation. */
export default function PerfectWeek({ name, onDone, preview = false }: { name: string; onDone: () => void; preview?: boolean }) {
  const [lit, setLit] = useState(0);
  const [joined, setJoined] = useState(false);
  useEffect(() => {
    void playSound("perfect-week");
    const ts = Array.from({ length: 7 }, (_, i) => window.setTimeout(() => setLit(i + 1), 700 + i * 520));
    ts.push(window.setTimeout(() => { setJoined(true); confetti(["#fff6c8", "#ffd24a", "#bfe0ff", "#ffffff"]); }, 700 + 7 * 520 + 300));
    return () => ts.forEach(clearTimeout);
  }, []);
  const path = PTS.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join(" ");
  return createPortal(
    <div className={`pw${joined ? " joined" : ""}`} dir="ltr" role="dialog" aria-modal="true" aria-label="A perfect week">
      <div className="pw-dust" aria-hidden="true">{Array.from({ length: 50 }, (_, i) => <i key={i} style={{ left: `${(i * 37) % 100}%`, top: `${(i * 53 + 3) % 100}%`, animationDelay: `${(i * .21) % 3}s` }} />)}</div>
      {preview && <p className="film-preview">Preview only · nothing changes</p>}
      <p className="pw-kicker">Every task, every day</p>
      <svg className="pw-sky" viewBox="0 0 100 80" aria-hidden="true">
        <path className="pw-line" d={path} />
        {PTS.map(([x, y], i) => (
          <g key={i} className={`pw-star${lit > i ? " on" : ""}`} transform={`translate(${x} ${y})`}>
            <circle r="5" className="pw-halo" />
            <path d="M0 -3.6 L1 -1 L3.6 0 L1 1 L0 3.6 L-1 1 L-3.6 0 L-1 -1Z" />
            <text y="9.5" textAnchor="middle">{DAYS[i]}</text>
          </g>
        ))}
      </svg>
      <div className="pw-end">
        <h1>Perfect week!</h1>
        <p>All seven days done, {name}. MashaAllah! Your week shines like the stars ✨</p>
        <button className="pw-btn" onClick={onDone}>Alhamdulillah!</button>
      </div>
    </div>,
    document.body,
  );
}
