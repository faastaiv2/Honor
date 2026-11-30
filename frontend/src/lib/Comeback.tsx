import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { confetti } from "./confetti";
import PillarChains, { type ChainState } from "./PillarChains";
import { playSound } from "./sounds";

/**
 * Off the Pillar of Shame: in the storm the ogre sits chained to the pillar. The padlock glows and springs open, the
 * chains fall loose, the ogre turns back into their own picture, the clouds part for a sunrise and a rainbow.
 */
export default function Comeback({ name, avatar, frame, color, onDone, preview = false }: {
  name: string; avatar: string; frame: string; color: string; onDone: () => void; preview?: boolean;
}) {
  const [chains, setChains] = useState<ChainState>("held");
  const [ogre, setOgre] = useState(true);
  const [puff, setPuff] = useState(0);
  const [phase, setPhase] = useState(0); // 1 rain stops, 2 sunrise, 3 back
  useEffect(() => {
    void playSound("comeback");
    const at = (ms: number, f: () => void) => window.setTimeout(f, ms);
    const ts = [
      at(1500, () => { setChains("open"); setPhase(1); }),
      at(2400, () => setChains("loose")),
      at(3300, () => { setPuff(1); setOgre(false); }),
      at(3900, () => setPhase(2)),
      at(4900, () => { setPhase(3); confetti(["#ffd24a", "#ff9a3a", "#ffffff", "#7ad86a", "#7fd0ff"]); }),
    ];
    return () => ts.forEach(clearTimeout);
  }, []);
  return createPortal(
    <div className={`cb${phase >= 1 ? " cracked" : ""}${phase >= 2 ? " bright" : ""}${phase >= 3 ? " back" : ""}`} dir="ltr" role="dialog" aria-modal="true" aria-label="You're back">
      <div className="cb-rays" aria-hidden="true" />
      <div className="cb-rainbow" aria-hidden="true" />
      <div className="cb-clouds" aria-hidden="true"><i /><i /><i /><i /></div>
      <div className="cb-rain" aria-hidden="true">{Array.from({ length: 40 }, (_, i) => <i key={i} style={{ left: `${(i * 29) % 100}%`, animationDelay: `${(i * .07) % 1}s` }} />)}</div>
      <div className="cb-birds" aria-hidden="true"><i>🕊️</i><i>🕊️</i></div>
      {preview && <p className="film-preview">Preview only · nothing changes</p>}

      <div className="cb-stage">
        {phase >= 3 && <i className="cb-halo" aria-hidden="true" />}
        <PillarChains avatar={avatar} frame={frame} color={color} ogre={ogre} puff={puff} chains={chains} />
      </div>

      <div className="cb-end">
        <h1>Welcome back, {name}!</h1>
        <p>The chains are off: you climbed off the Pillar of Shame. Your picture and frame are yours again. Keep shining! 🌈</p>
        <button className="cb-btn" onClick={onDone}>Let's go!</button>
      </div>
    </div>,
    document.body,
  );
}
