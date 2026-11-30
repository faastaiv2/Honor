import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { api } from "../api";
import Avatar from "./Avatar";
import { confetti } from "./confetti";
import Gem from "./Gem";
import { playSound } from "./sounds";

export type ArtShow = { id: string; title: string; day: string; places: { place: number; entry_id: string; art: string; gems: number; member_id: string; name: string; avatar: string; frame: string }[] };

function ArtPic({ id }: { id: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => { let live = true; if (id) api.artUrl(id).then((u) => live && setSrc(u)).catch(() => undefined); return () => { live = false; }; }, [id]);
  return src ? <img src={src} alt="" /> : <span className="atr-art-wait" aria-hidden="true">🎨</span>;
}

const MEDAL: Record<number, { m: string; t: string }> = { 1: { m: "🥇", t: "1st place" }, 2: { m: "🥈", t: "2nd place" }, 3: { m: "🥉", t: "3rd place" } };

/**
 * The tournament results show (everyone watches it once): a dark stage and a drumroll, then the podium reveals
 * 3rd, then 2nd, then 1st — each winner's art and picture rise from their step — with a flash and confetti for 1st.
 */
export default function ArtResults({ show, preview = false, onDone }: { show: ArtShow; preview?: boolean; onDone: () => void }) {
  const has = (n: number) => show.places.some((p) => p.place === n);
  const order = [3, 2, 1].filter(has);
  const [step, setStep] = useState(0); // 0 drumroll, then one step per place revealed, then done
  const shown = order.slice(0, Math.max(0, step));
  const now = order[step - 1];
  const done = step > order.length;
  useEffect(() => {
    void playSound("results-drum");
    const ts: number[] = [];
    let t = 2600;
    order.forEach((place, i) => {
      ts.push(window.setTimeout(() => { setStep(i + 1); void playSound(place === 1 ? "results-first" : "results-reveal");
        if (place === 1) { confetti(["#ffd24a", "#fff3b0", "#ff7aa8", "#7fd0ff", "#ffffff"]); window.setTimeout(() => confetti(["#ffd24a", "#ffffff"]), 500); } }, t));
      t += place === 1 ? 2600 : 2300;
    });
    ts.push(window.setTimeout(() => setStep(order.length + 1), t));
    return () => ts.forEach(clearTimeout);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const say = step === 0 ? "And the winners are…" : done ? "Congratulations!" : now === 3 ? "In 3rd place…" : now === 2 ? "In 2nd place…" : "And in 1st place…";
  return createPortal(
    <div dir="ltr" className={`atr atr-st-${done ? "done" : step === 0 ? "roll" : `p${now}`}`} role="dialog" aria-modal="true" aria-label={`${show.title} results`}>
      <div className="atr-lights" aria-hidden="true"><i /><i /><i /></div>
      {preview && <p className="film-preview">Preview only · nothing changes</p>}
      <p className="atr-kicker">🎨 {show.title}</p>
      <h1 className="atr-say" key={say}>{say}</h1>
      <div className="atr-podium">
        {[2, 1, 3].map((place) => { const p = show.places.find((x) => x.place === place); const out = shown.includes(place); return (
          <div key={place} className={`atr-col atr-c${place}${out ? " out" : ""}${now === place && !done ? " now" : ""}`}>
            {p && <div className="atr-card">
              <span className="atr-art"><ArtPic id={preview ? "" : p.entry_id} /></span>
              <span className="atr-who"><Avatar avatar={p.avatar} color="#ffd24a" frame={p.frame} size={34} /><b>{p.name}</b></span>
              <span className="atr-prize">{MEDAL[place].m} +{p.gems} <Gem /></span>
            </div>}
            <div className="atr-step"><b>{place}</b></div>
          </div>); })}
      </div>
      <div className="atr-end">
        <Link className="primary atr-btn" to="/events" onClick={onDone}>See all the art</Link>
        <button className="atr-btn ghost" onClick={onDone}>Close</button>
      </div>
    </div>,
    document.body,
  );
}
