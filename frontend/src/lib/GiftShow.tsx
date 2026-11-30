import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { confetti } from "./confetti";
import SaverIcon from "./SaverIcon";
import { playSoundOr } from "./sounds";

/**
 * A gift from the admin: a wrapped box drops in and wobbles, the lid and ribbon pop off in a burst of light,
 * and the present rises out (a frosty snowflake for a Streak Freeze, the gold clock for a Task Saver).
 */
export default function GiftShow({ freeze = 0, saver = 0, have, preview = false, onDone }: {
  freeze?: number; saver?: number; have?: { freeze?: string; saver?: string }; preview?: boolean; onDone: () => void;
}) {
  const [step, setStep] = useState(0); // 0 drop · 1 wobble · 2 open · 3 present
  const kind = freeze > 0 && saver === 0 ? "freeze" : saver > 0 && freeze === 0 ? "saver" : "both";
  useEffect(() => {
    void playSoundOr("gift", "chest");
    const ts = [
      window.setTimeout(() => setStep(1), 900),
      window.setTimeout(() => setStep(2), 2400),
      window.setTimeout(() => { setStep(3); confetti(kind === "saver" ? ["#ffd24a", "#fff3b0", "#e0a417"] : kind === "freeze" ? ["#bfe8ff", "#ffffff", "#7fc8ff"] : ["#ffd24a", "#bfe8ff", "#fff"]); }, 2800),
    ];
    return () => ts.forEach(clearTimeout);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const line = [freeze > 0 && `+${freeze} Streak Freeze${freeze > 1 ? "s" : ""}`, saver > 0 && `+${saver} Task Saver${saver > 1 ? "s" : ""}`].filter(Boolean).join(" and ");
  return createPortal(
    <div className={`gft gft-${kind} s${step}`} dir="ltr" role="dialog" aria-modal="true" aria-label="A gift">
      <div className="gft-rays" aria-hidden="true" />
      {kind !== "saver" && <div className="gft-snow" aria-hidden="true">{Array.from({ length: 30 }, (_, i) => <i key={i} style={{ left: `${(i * 37) % 100}%`, animationDelay: `${(i * .13) % 3}s` }}>❄</i>)}</div>}
      {preview && <p className="film-preview">Preview only · nothing changes</p>}
      <p className="gft-kicker">🎁 A gift for you!</p>
      <div className="gft-stage" aria-hidden="true">
        <div className="gft-present">
          {kind !== "saver" && <span className="gft-flake">❄️</span>}
          {kind !== "freeze" && <span className="gft-clock"><SaverIcon size={96} /></span>}
        </div>
        <div className="gft-box">
          <div className="gft-lid"><i className="gft-bow l" /><i className="gft-bow r" /></div>
          <div className="gft-body"><i className="gft-ribbon" /></div>
        </div>
        <i className="gft-burst" />
      </div>
      <div className="gft-end">
        <h1>{line}</h1>
        <p>From your parents, with love 💛{have?.freeze ? ` · Streak Freezes: ${have.freeze}` : ""}{have?.saver ? ` · Task Savers: ${have.saver}` : ""}</p>
        <button className="gft-btn" onClick={onDone}>Alhamdulillah!</button>
      </div>
    </div>,
    document.body,
  );
}
