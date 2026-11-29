import { useState } from "react";
import { api, type Profile } from "../api";
import Avatar from "./Avatar";
import { confetti } from "./confetti";
import Gem from "./Gem";
import { notifyChanged } from "./events";

const ABOUT: Record<string, string> = {
  "": "Your name, clean and simple.",
  gold: "Polished gold, catching the light.",
  royal: "A regal purple with a soft glow.",
  fire: "Flames that flicker as you look.",
  ice: "Frozen crystal, cool and bright.",
  neon: "A shop sign glowing pink, then blue.",
  rainbow: "Every colour, flowing through.",
  galaxy: "Stars drifting through your name.",
  aurora: "Northern lights, waving slowly.",
  diamond: "Brilliant and sparkling, like cut gems.",
  legendary: "Molten gold with a white-hot shine. Only for the Legendary.",
};
type Style = NonNullable<Profile["name_styles"]>[number];
const tierOf = (x?: Style) => (!x ? { key: "basic", label: "Basic" } : x.rank ? { key: "rank", label: "Legendary rank" }
  : x.price >= 5000 ? { key: "legend", label: "Legendary" } : x.price >= 2500 ? { key: "epic", label: "Epic" } : { key: "rare", label: "Rare" });

/** The Name style shop: a spotlight stage that previews your name in any style (on the leaderboard and the home
 * page too), and a gallery of styles with their rarity, price and whether you own them. */
export default function NameStudio({ p, setP, setToast, setError, fresh, setGoal }: {
  p: Profile; setP: (p: Profile) => void; setToast: (s: string) => void; setError: (s: string) => void; fresh?: Set<string>; setGoal?: (t: string, name?: string) => void;
}) {
  const styles = p.name_styles ?? [];
  const [pick, setPick] = useState<string>(p.name_style ?? "");
  const [busy, setBusy] = useState(false);
  const [pop, setPop] = useState(0);
  const cur = styles.find((x) => x.key === pick);
  const tier = tierOf(cur);
  const using = (p.name_style ?? "") === pick;
  const first = p.member.name;
  const color = p.tier?.color ?? "#c08a52";

  async function wear() {
    if (busy) return;
    if (cur && !cur.owned && !confirm(`Buy the ${cur.name} name style for ${cur.price} gems?`)) return;
    setBusy(true);
    try {
      const np = await api.setNameStyle(pick);
      setP(np); notifyChanged();
      if (cur && !cur.owned) { confetti(["#ffd24a", "#fff3b0", "#ff7aa8", "#7fd0ff", "#ffffff"]); setPop((n) => n + 1); setToast(`You bought ${cur.name}! ✨`); }
      else setToast(pick ? `${cur?.name} name on ✨` : "Plain name on");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not do that"); } finally { setBusy(false); }
  }

  let action: React.ReactNode;
  if (using) action = <button className="nst-act on" disabled>✓ You're using this</button>;
  else if (!cur) action = <button className="nst-act" onClick={wear} disabled={busy}>Use my plain name</button>;
  else if (cur.owned) action = <button className="nst-act" onClick={wear} disabled={busy}>Use this style</button>;
  else if (cur.rank) action = <button className="nst-act locked" disabled>🔒 Reach Legendary to unlock</button>;
  else if (p.gems.balance >= cur.price) action = <button className="nst-act buy" onClick={wear} disabled={busy}>Buy for {cur.sale && <s>{cur.sale.was}</s>} {cur.price.toLocaleString()} <Gem /></button>;
  else action = <button className="nst-act locked" disabled>{(cur.price - p.gems.balance).toLocaleString()} more <Gem /> needed</button>;

  const ns = pick ? `ns ns-${pick}` : "";
  return (
    <section className="nst" aria-label="Name style">
      <div className={`nst-stage nst-t-${tier.key}`} key={pop}>
        <div className="nst-spot" aria-hidden="true" />
        <div className="nst-dust" aria-hidden="true">{Array.from({ length: 18 }, (_, i) => <i key={i} style={{ ["--i" as string]: i, left: `${(i * 41) % 100}%`, animationDelay: `${(i * 0.37) % 4}s` }} />)}</div>
        <p className="nst-kicker">✨ Name Studio</p>
        <h2 className="nst-name"><span className={ns}>{first}</span></h2>
        <p className="nst-meta"><span className={`nst-pill nst-t-${tier.key}`}>{tier.label}</span><b>{cur?.name ?? "Plain"}</b></p>
        <p className="nst-about">{ABOUT[pick] ?? ""}</p>
        <div className="nst-previews" aria-label="How it looks">
          <div className="nst-lb"><span className="nst-rank">#1</span><Avatar avatar={p.member.avatar} color={color} frame={p.member.frame} size={30} /><span className={`nst-lb-name ${ns}`}>{first}</span>{(p.streak ?? 0) > 0 && <span className="nst-streak">🔥{p.streak}</span>}</div>
          <div className="nst-home">Welcome, <span className={ns}>{first}</span>!</div>
        </div>
        {action}
        {cur && !cur.owned && !cur.rank && setGoal && (p.goal?.target === `name:${cur.key}` ? <p className="nst-goal on">🎯 This is your goal</p>
          : <button className="nst-goal" onClick={() => setGoal(`name:${cur.key}`, cur.name)}>🎯 Make it my goal</button>)}
        <p className="nst-wallet"><Gem /> {p.gems.balance.toLocaleString()} gems</p>
      </div>

      <div className="nst-grid" role="listbox" aria-label="Styles">
        <button role="option" aria-selected={pick === ""} className={`nst-card nst-t-basic${pick === "" ? " sel" : ""}`} onClick={() => setPick("")}>
          <span className="nst-card-name">{first}</span>
          <span className="nst-card-title">Plain</span>
          <span className="nst-card-foot">{!p.name_style ? "✓ Using" : "Free"}</span>
        </button>
        {styles.map((x) => { const t = tierOf(x); return (
          <button key={x.key} role="option" aria-selected={pick === x.key} className={`nst-card nst-t-${t.key}${pick === x.key ? " sel" : ""}${x.owned ? " owned" : ""}`} onClick={() => setPick(x.key)}>
            <span className={`nst-ribbon nst-t-${t.key}`}>{t.label}</span>
            {x.sale && !x.owned && <span className="sale-tag">−{x.sale.pct}%</span>}
            {fresh?.has(`name:${x.key}`) && <i className="red-dot nst-new" aria-label="New" />}
            <span className={`nst-card-name ns ns-${x.key}`}>{first}</span>
            <span className="nst-card-title">{x.name}</span>
            <span className="nst-card-foot">{p.name_style === x.key ? "✓ Using" : x.owned ? "Owned" : x.rank ? "🔒 Legendary" : <>{x.sale && <s>{x.sale.was}</s>}{x.price.toLocaleString()} <Gem /></>}</span>
          </button>); })}
      </div>
    </section>
  );
}
