import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { confetti } from "./confetti";
import Gem from "./Gem";
import RarityBadge from "./RarityBadge";
import { playSound } from "./sounds";

export type Rarity = "common" | "rare" | "epic" | "legendary";
export const RARITIES: Rarity[] = ["common", "rare", "epic", "legendary"];
export const RARITY_NAME: Record<Rarity, string> = { common: "Common", rare: "Rare", epic: "Epic", legendary: "Legendary" };
export type PickPic = { key: string; name: string; price: number; rarity: Rarity; owned: boolean };

/** The four goal slots along the bottom (and in the finale). */
function Slots({ goals, pics, at, big }: { goals: Partial<Record<Rarity, string>>; pics: PickPic[]; at?: number; big?: boolean }) {
  return (
    <div className={`gp-slots${big ? " big" : ""}`}>
      {RARITIES.map((r, i) => { const k = goals[r]; const p = pics.find((x) => x.key === k); return (
        <div key={r} className={`gp-slot gp-r-${r}${k ? " full" : ""}${at === i ? " now" : ""}`}>
          <span className="gp-slot-pic">{k ? <RarityBadge pic={k} rarity={r} size={big ? 62 : 44} /> : <i>?</i>}</span>
          <small>{RARITY_NAME[r]}</small>
          {big && p && <b>{p.price.toLocaleString()} <Gem /></b>}
        </div>); })}
    </div>
  );
}

/**
 * The goal picker: an intro, then four rounds — Common, Rare, Epic, Legendary — each on its own themed stage.
 * Tap a picture, lock it in, and it drops into its slot; the finale shows all four goals and the gems they cost.
 */
export default function GoalPicker({ pics, start = {}, preview = false, onFinish, onClose }: {
  pics: PickPic[]; start?: Partial<Record<Rarity, string>>; preview?: boolean;
  onFinish: (goals: Partial<Record<Rarity, string>>) => Promise<void> | void; onClose: () => void;
}) {
  const [step, setStep] = useState(-1); // -1 intro, 0..3 rarities, 4 finale
  const [goals, setGoals] = useState<Partial<Record<Rarity, string>>>(start);
  const [pick, setPick] = useState<string | null>(null);
  const [locking, setLocking] = useState(false);
  const [busy, setBusy] = useState(false);
  const r = RARITIES[step] as Rarity | undefined;
  const list = useMemo(() => (r ? pics.filter((x) => x.rarity === r).sort((a, b) => a.price - b.price || a.name.localeCompare(b.name)) : []), [pics, r]);
  const open = list.filter((x) => !x.owned);
  useEffect(() => { if (r) setPick(goals[r] && open.some((x) => x.key === goals[r]) ? goals[r]! : null); }, [step]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void playSound("goal-pick"); }, []);
  useEffect(() => {
    if (step !== 4) return;
    confetti(["#ffd24a", "#7fd0ff", "#c070ff", "#7ad86a", "#ffffff"]);
    const t = window.setTimeout(() => confetti(["#ffd24a", "#fff3b0", "#ffffff"]), 600);
    return () => clearTimeout(t);
  }, [step]);

  function lock() {
    if (!r || !pick || locking) return;
    setLocking(true);
    setGoals((g) => ({ ...g, [r]: pick }));
    window.setTimeout(() => { setLocking(false); setStep((s) => s + 1); }, 750);
  }
  async function finish() {
    setBusy(true);
    try { await onFinish(goals); } finally { setBusy(false); }
  }
  const total = RARITIES.reduce((n, x) => n + (pics.find((p) => p.key === goals[x])?.price ?? 0), 0);

  return createPortal(
    <div className={`gp gp-step-${step}${r ? ` gp-r-${r}` : ""}`} role="dialog" aria-modal="true" aria-label="Pick your goals">
      <div className="gp-bg" aria-hidden="true">{Array.from({ length: 22 }, (_, i) => <i key={i} style={{ left: `${(i * 37) % 100}%`, top: `${(i * 53 + 11) % 100}%`, animationDelay: `${(i * 0.29) % 3}s` }} />)}</div>
      {preview && <p className="film-preview">Preview only · nothing changes</p>}
      <button className="gp-x" aria-label="Close" onClick={onClose}>×</button>

      {step === -1 && (
        <div className="gp-intro" key="intro">
          <div className="gp-target" aria-hidden="true">
            <svg viewBox="-50 -50 100 100"><circle r="44" fill="#e8433a" /><circle r="34" fill="#fff" /><circle r="24" fill="#e8433a" /><circle r="14" fill="#fff" /><circle r="6" fill="#e8433a" />
              <g className="gp-dart"><path d="M0 0 L34 -34" stroke="#2a2a3a" strokeWidth="4" strokeLinecap="round" /><path d="M34 -34 l10 -2 -4 6 6 -4 -2 10z" fill="#ffd24a" stroke="#b07800" strokeWidth="1" /></g></svg>
          </div>
          <h1>Pick your goals!</h1>
          <p>Choose a picture to save your gems for in each rarity: <b>Common</b>, <b>Rare</b>, <b>Epic</b> and <b>Legendary</b>.</p>
          <Slots goals={{}} pics={pics} />
          <button className="gp-go" onClick={() => setStep(0)}>Let's go! 🎯</button>
        </div>
      )}

      {r && (
        <div className="gp-round" key={r}>
          <p className="gp-kicker">Goal {step + 1} of 4</p>
          <h2>Your <span>{RARITY_NAME[r]}</span> goal</h2>
          {open.length === 0 ? <p className="gp-all">You own every {RARITY_NAME[r]} picture! 🎉</p> : (
            <ul className="gp-grid">
              {list.map((x) => (
                <li key={x.key}>
                  <button className={`gp-pic${pick === x.key ? " sel" : ""}${x.owned ? " owned" : ""}${locking && pick === x.key ? " flying" : ""}`} disabled={x.owned || locking} onClick={() => setPick(x.key)}>
                    <RarityBadge pic={x.key} rarity={x.rarity} size={70} />
                    <b>{x.name}</b>
                    <small>{x.owned ? "Yours ✓" : <>{x.price.toLocaleString()} <Gem /></>}</small>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="gp-foot">
            <Slots goals={goals} pics={pics} at={step} />
            <div className="gp-btns">
              <button className="gp-skip" onClick={() => setStep((s) => s + 1)} disabled={locking}>{open.length ? "Skip" : "Next"}</button>
              {open.length > 0 && <button className="gp-go" disabled={!pick || locking} onClick={lock}>{locking ? "Locked in! ✨" : "Lock it in 🔒"}</button>}
            </div>
          </div>
        </div>
      )}

      {step === 4 && (
        <div className="gp-finale" key="finale">
          <p className="gp-kicker">All set</p>
          <h1>Your goals!</h1>
          <Slots goals={goals} pics={pics} big />
          <p className="gp-total">Save <b>{total.toLocaleString()} <Gem /></b> to get them all. Finish your tasks to earn gems!</p>
          <div className="gp-btns">
            <button className="gp-skip" onClick={() => setStep(0)}>Change</button>
            <button className="gp-go" disabled={busy} onClick={finish}>Start saving 💎</button>
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}
