import { Link } from "react-router-dom";
import type { Profile } from "../api";
import Gem from "./Gem";
import { RARITY_NAME, type Rarity } from "./GoalPicker";
import RarityBadge from "./RarityBadge";

/** The four goals (Common → Legendary): each picture with a progress bar and how many gems are left. */
export default function GoalLadder({ goals, balance, link = false, compact = false, onChange, onBuy }: { goals: NonNullable<Profile["goals"]>; balance: number; link?: boolean; compact?: boolean; onChange?: () => void; onBuy?: (key: string) => void }) {
  if (!goals.some((g) => g.key)) return null;
  const body = (
    <div className="gld-grid">
      {goals.map((g) => { const r = g.rarity as Rarity; if (!g.key) return (
        <div key={r} className={`gld-goal gld-r-${r} empty`}><span className="gld-pic"><i>?</i></span><small>{RARITY_NAME[r]}</small><em>No goal</em></div>);
        const pct = g.owned ? 100 : Math.max(4, Math.min(100, Math.round((balance / (g.price ?? 1)) * 100)));
        return (
          <div key={r} className={`gld-goal gld-r-${r}${g.owned ? " owned" : g.remaining === 0 ? " ready" : ""}`}>
            <span className="gld-pic"><RarityBadge pic={g.key} rarity={r} size={50} /></span>
            <small>{RARITY_NAME[r]}</small>
            <b>{g.name}</b>
            <span className="gld-bar"><i style={{ width: `${pct}%` }} /></span>
            <em>{g.owned ? "Yours ✓" : g.remaining === 0 ? "Ready to buy! 🎉" : <>{(g.remaining ?? 0).toLocaleString()} <Gem /> to go</>}</em>
            {onBuy && !g.owned && <button className="gld-buy" disabled={g.remaining !== 0} onClick={() => onBuy(g.key!)}>Buy · {(g.price ?? 0).toLocaleString()} <Gem /></button>}
          </div>);
      })}
    </div>
  );
  return (
    <section className={`gld${compact ? " compact" : ""}`} aria-label="My goals">
      <div className="gld-head"><b><span aria-hidden="true">🎯</span> My goals</b>
        {onChange ? <button onClick={onChange}>Change</button> : link ? <Link to="/profile" className="gld-more">Shop ›</Link> : null}</div>
      {link ? <Link to="/profile" className="gld-link">{body}</Link> : body}
    </section>
  );
}
