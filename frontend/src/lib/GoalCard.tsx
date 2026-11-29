import { Link } from "react-router-dom";
import type { Profile } from "../api";
import Avatar from "./Avatar";
import Gem from "./Gem";
import RarityBadge from "./RarityBadge";
import ThemePreview from "./ThemePreview";

export type Goal = NonNullable<Profile["goal"]>;

function GoalArt({ g, name }: { g: Goal; name: string }) {
  if (g.kind === "avatar") return <RarityBadge pic={g.key} rarity={g.rarity ?? "common"} size={54} />;
  if (g.kind === "frame") return <Avatar color="#d9c7a0" frame={g.key} size={40} />;
  if (g.kind === "theme") return <span className="gl-theme"><ThemePreview k={g.key} /></span>;
  return <span className={`ns ns-${g.key} gl-name`}>{name.slice(0, 2)}</span>;
}

/** The gem goal: the item they're saving for, a progress bar, and how many gems are left. */
export default function GoalCard({ g, balance, name, onClear, link = true }: { g: Goal; balance: number; name: string; onClear?: () => void; link?: boolean }) {
  const pct = Math.max(3, Math.min(100, Math.round((balance / g.price) * 100)));
  const ready = g.remaining <= 0;
  const body = (
    <>
      <span className="gl-art"><GoalArt g={g} name={name} /></span>
      <span className="gl-txt">
        <small>🎯 My goal</small>
        <b>{g.name}</b>
        <span className="gl-bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${pct}%` }} /></span>
        <em>{ready ? <>You can buy it now! 🎉</> : <><b>{g.remaining.toLocaleString()}</b> <Gem /> to go · {Math.min(balance, g.price).toLocaleString()}/{g.price.toLocaleString()}</>}</em>
      </span>
    </>
  );
  return (
    <div className={`gl${ready ? " ready" : ""}`}>
      {link ? <Link to="/profile" className="gl-main">{body}</Link> : <div className="gl-main">{body}</div>}
      {onClear && <button className="gl-x" aria-label="Remove my goal" onClick={onClear}>×</button>}
    </div>
  );
}
