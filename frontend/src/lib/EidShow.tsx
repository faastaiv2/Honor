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

/** Mosque skyline: a big onion dome with a crescent, two smaller domes, two minarets, in deep night blue. */
function Skyline() {
  const minaret = (x: number) => (
    <g>
      <rect x={x - 6} y="34" width="12" height="96" />
      <rect x={x - 9} y="52" width="18" height="5" rx="1.5" />
      <rect x={x - 8} y="80" width="16" height="4" rx="1.5" />
      <path d={`M${x - 6} 34 Q${x - 6} 24 ${x} 12 Q${x + 6} 24 ${x + 6} 34Z`} />
      <path d={`M${x} 12 v-6`} stroke="#0a0f2e" strokeWidth="1.6" />
      <circle cx={x} cy="5" r="1.8" />
    </g>
  );
  const dome = (cx: number, base: number, r: number, h: number) => (
    <g>
      <rect x={cx - r} y={base} width={r * 2} height={130 - base} />
      <path d={`M${cx - r} ${base} C${cx - r} ${base - h * .55} ${cx - r * .35} ${base - h * .75} ${cx} ${base - h} C${cx + r * .35} ${base - h * .75} ${cx + r} ${base - h * .55} ${cx + r} ${base}Z`} />
    </g>
  );
  return (
    <svg className="eid-sky" viewBox="0 0 400 130" preserveAspectRatio="xMidYMax meet" aria-hidden="true">
      <g fill="#0a0f2e">
        {minaret(52)}{minaret(348)}
        {dome(108, 92, 26, 32)}{dome(292, 92, 26, 32)}
        {/* the main hall, its drum and the big onion dome */}
        <rect x="132" y="88" width="136" height="42" />
        <rect x="158" y="70" width="84" height="20" rx="3" />
        <path d="M156 72 C152 40 176 30 200 14 C224 30 248 40 244 72Z" />
        <path d="M200 14 v-8" stroke="#0a0f2e" strokeWidth="2" />
        <path d="M203.5 -1.5 a5 5 0 1 0 0 8 a3.8 3.8 0 1 1 0 -8z" />
        <rect x="0" y="118" width="400" height="12" />
      </g>
      <g fill="#ffd96a" opacity=".9">
        {[[150, 100], [172, 100], [228, 100], [250, 100], [100, 104], [116, 104], [284, 104], [300, 104], [180, 76], [200, 76], [220, 76], [52, 62], [348, 62]].map(([x, y], i) => (
          <rect key={i} className="eid-win" style={{ animationDelay: `${2.4 + i * .14}s` }} x={x - 4} y={y} width="8" height={y < 80 ? 9 : 14} rx="4" />))}
        <path className="eid-win" style={{ animationDelay: "3.4s" }} d="M190 130 V112 Q200 100 210 112 V130Z" />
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
