import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { confetti } from "./confetti";
import Gem from "./Gem";
import { playSound } from "./sounds";

export type Celebration = { id: string; kind: "eid_fitr" | "eid_adha" | "ramadan"; message: string; gems: number };
const WORDS: Record<Celebration["kind"], { kicker: string; ar: string; en: string; line: string }> = {
  eid_fitr: { kicker: "Eid ul-Fitr", ar: "عِيد مُبَارَك", en: "Eid Mubarak!", line: "May Allah accept your fasts, your prayers and your good deeds." },
  eid_adha: { kicker: "Eid ul-Adha", ar: "عِيد مُبَارَك", en: "Eid Mubarak!", line: "May Allah accept your sacrifice and bless your family." },
  ramadan: { kicker: "The blessed month", ar: "رَمَضَان كَرِيم", en: "Ramadan Mubarak!", line: "May this month bring you closer to Allah. Make every day count!" },
};
const STEPS: [number, string][] = [[0, "night"], [700, "moon"], [2000, "lanterns"], [3700, "title"], [5600, "gift"]];

/** Mosque skyline: domes and minarets, in deep night blue. */
function Skyline() {
  return (
    <svg className="eid-sky" viewBox="0 0 400 120" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      <g fill="#0a0f2e">
        <rect x="40" y="30" width="12" height="90" /><path d="M40 30 L46 14 L52 30Z" /><circle cx="46" cy="12" r="2.6" />
        <rect x="348" y="30" width="12" height="90" /><path d="M348 30 L354 14 L360 30Z" /><circle cx="354" cy="12" r="2.6" />
        <path d="M120 120 V78 Q120 40 200 34 Q280 40 280 78 V120Z" />
        <path d="M196 34 v-14 M196 20 q4 -4 0 -8 q8 2 0 8" stroke="#0a0f2e" strokeWidth="3" fill="none" />
        <path d="M70 120 V90 Q70 66 98 64 Q126 66 126 90 V120Z" /><path d="M274 120 V90 Q274 66 302 64 Q330 66 330 90 V120Z" />
        <rect x="0" y="104" width="400" height="16" />
      </g>
      <g fill="#ffd96a" opacity=".85">
        {[[150, 88], [176, 88], [224, 88], [250, 88], [92, 98], [308, 98], [200, 76]].map(([x, y], i) => <rect key={i} className="eid-win" style={{ animationDelay: `${2.4 + i * .18}s` }} x={x - 5} y={y} width="10" height="14" rx="5" />)}
      </g>
    </svg>
  );
}

function Lantern({ i }: { i: number }) {
  return (
    <span className="eid-lantern" style={{ ["--i" as string]: i, left: `${8 + i * 21}%` }} aria-hidden="true">
      <i className="eid-string" />
      <svg viewBox="0 0 40 70">
        <path d="M14 6 h12 l-2 -4 h-8z" fill="#c8961e" />
        <path d="M10 10 h20 l4 10 v30 l-4 10 h-20 l-4 -10 v-30z" fill="#7a3a12" stroke="#ffd24a" strokeWidth="1.6" />
        <path className="eid-glass" d="M12 20 h16 v30 h-16z" fill="#ffcf5a" />
        <path d="M20 20 v30 M12 35 h16" stroke="#7a3a12" strokeWidth="1.2" />
        <path d="M12 60 h16 l-4 6 h-8z" fill="#c8961e" />
      </svg>
    </span>
  );
}

/** The Eid / Ramadan night: stars, the crescent rising over a mosque, lanterns lighting up, the greeting, a gift. */
export default function EidShow({ c, name, preview = false, onCollect, onDone }: {
  c: Celebration; name: string; preview?: boolean; onCollect: () => Promise<number> | number; onDone: () => void;
}) {
  const w = WORDS[c.kind];
  const [step, setStep] = useState("night");
  const [opened, setOpened] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void playSound("eid-music");
    const ts = STEPS.map(([at, s]) => window.setTimeout(() => setStep(s), at));
    if (c.kind !== "ramadan") [3800, 4400, 5000].forEach((t) => ts.push(window.setTimeout(() => confetti(["#ffd24a", "#fff3b0", "#7fd0ff", "#ff9ad0", "#ffffff"]), t)));
    return () => ts.forEach(clearTimeout);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const after = (s: string) => STEPS.findIndex(([, x]) => x === step) >= STEPS.findIndex(([, x]) => x === s);

  async function open() {
    if (busy || opened) return;
    setBusy(true);
    try { await onCollect(); setOpened(true); confetti(["#ffd24a", "#7fd0ff", "#ffffff"]); } finally { setBusy(false); }
  }

  return createPortal(
    <div className={`eid eid-${c.kind}`} role="dialog" aria-modal="true" aria-label={w.en}>
      <div className={`eid-stars${after("night") ? " on" : ""}`} aria-hidden="true">{Array.from({ length: 46 }, (_, i) => (
        <i key={i} style={{ left: `${(i * 37) % 100}%`, top: `${(i * 53 + 7) % 62}%`, animationDelay: `${(i * .23) % 3}s`, ["--s" as string]: `${1 + (i % 3)}px` }} />))}</div>
      <div className={`eid-moon${after("moon") ? " up" : ""}`} aria-hidden="true">
        <svg viewBox="-50 -50 100 100"><defs><mask id="eid-cres"><rect x="-50" y="-50" width="100" height="100" fill="#fff" /><circle cx="16" cy="-10" r="34" fill="#000" /></mask></defs>
          <circle r="38" fill="#fff4c8" mask="url(#eid-cres)" /><path d="M30 -30 l2 5 5 2 -5 2 -2 5 -2 -5 -5 -2 5 -2z" fill="#fff4c8" /></svg>
      </div>
      {after("lanterns") && <div className="eid-lanterns">{[0, 1, 2, 3, 4].map((i) => <Lantern key={i} i={i} />)}</div>}
      <Skyline />
      {preview && <p className="film-preview">Preview only · nothing changes</p>}

      <div className={`eid-words${after("title") ? " on" : ""}`}>
        <p className="eid-kicker">{w.kicker}</p>
        <p className="eid-arabic" lang="ar" dir="rtl">{w.ar}</p>
        <h1>{w.en}</h1>
        <p className="eid-line">{c.message || w.line}</p>
      </div>

      <div className={`eid-gift${after("gift") ? " on" : ""}`}>
        {c.gems > 0 ? (opened ? <>
            <p className="eid-got">+{c.gems} <Gem /></p>
            <p className="eid-from">A gift for you, {name}! 🎁</p>
            <button className="eid-btn" onClick={onDone}>JazākAllāhu khayran! 💛</button>
          </> : <>
            <button className="eid-box" onClick={() => void open()} disabled={busy} aria-label="Open your gift">
              <svg viewBox="0 0 80 80" aria-hidden="true"><rect x="10" y="34" width="60" height="40" rx="5" fill="#2a8a5a" /><rect x="6" y="24" width="68" height="14" rx="4" fill="#3aaa6e" />
                <rect x="35" y="24" width="10" height="50" fill="#ffd24a" /><path d="M40 24 C28 8 14 14 22 22 C26 26 34 24 40 24 C46 24 54 26 58 22 C66 14 52 8 40 24Z" fill="#ffd24a" /></svg>
            </button>
            <p className="eid-from">Tap your gift!</p>
          </>) : <button className="eid-btn" onClick={onDone}>Ameen 🤲</button>}
      </div>
    </div>,
    document.body,
  );
}
