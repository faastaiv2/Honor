import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import Avatar from "./Avatar";
import Gem from "./Gem";
import { confetti } from "./confetti";
import { playSound } from "./sounds";

type Person = { id: string; name: string; avatar: string };
export interface FriendIntroData { id: string; title: string; dhikr: string; prizes: number[]; me: Person | null; friends: Person[]; everyone: Person[] }

const ITEM = 132; // px per face in the reel
const ROLL_MS = 3400;

/**
 * "New Friends quest started!" Your picture on the left; on the right a slot-machine reel rolls through everyone
 * in the family, slows down, and stops on your friend. Then: "You and X are a team!"
 */
export default function FriendIntro({ data, onDone, preview = false }: { data: FriendIntroData; onDone: (go: boolean) => void; preview?: boolean }) {
  const [stage, setStage] = useState<"title" | "roll" | "match">("title");
  const friend = data.friends[0];
  // The reel: everyone (not you) shuffled and repeated, ending on your friend.
  const strip = useMemo(() => {
    const pool = data.everyone.length ? data.everyone : data.friends;
    const out: Person[] = [];
    for (let r = 0; out.length < 22; r++) for (let i = 0; i < pool.length; i++) out.push(pool[(i * 7 + r * 3) % pool.length]);
    out.push(friend ?? pool[0]);
    return out;
  }, [data, friend]);
  const end = strip.length - 1;

  useEffect(() => {
    void playSound("friends-roll" as never);
    const t1 = window.setTimeout(() => setStage("roll"), 1500);
    const t2 = window.setTimeout(() => {
      setStage("match");
      void playSound("friends-match" as never);
      confetti(["#7c5cff", "#ffd24a", "#4aa8ff", "#ff7aa8"]);
      window.setTimeout(() => confetti(["#7c5cff", "#ffd24a", "#ffffff"]), 450);
    }, 1500 + ROLL_MS + 250);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, []);

  const names = data.friends.map((f) => f.name);
  const together = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0] ?? "your friend";
  return createPortal(
    <div className={`fi fi-st-${stage}`} role="dialog" aria-modal="true" aria-label="New Friends quest started">
      <div className="fi-stars" aria-hidden="true">{Array.from({ length: 22 }, (_, i) => <i key={i} style={{ ["--i" as string]: i }} />)}</div>
      <div className="fi-head">
        <p className="fi-kicker">🤝 New Friends quest started!</p>
        <h2>{data.title}</h2>
        {data.dhikr && <p className="fi-dhikr">📿 Read together: <b>{data.dhikr}</b></p>}
      </div>
      <div className="fi-match">
        <div className="fi-card me">
          <Avatar avatar={data.me?.avatar} color="#7c5cff" size={104} />
          <b>You</b>
        </div>
        <div className="fi-plus" aria-hidden="true">{stage === "match" ? "🤝" : "+"}</div>
        <div className={`fi-card reel${stage === "match" ? " won" : ""}`}>
          <div className="fi-window">
            <div className="fi-strip" style={{ transform: `translateY(${stage === "title" ? 0 : -end * ITEM}px)`, transition: stage === "title" ? "none" : `transform ${ROLL_MS}ms cubic-bezier(.12, .7, .16, 1)` }}>
              {strip.map((p, i) => (
                <div key={i} className="fi-face"><Avatar avatar={p.avatar} color="#7c5cff" size={104} /></div>
              ))}
            </div>
          </div>
          <b>{stage === "match" ? friend?.name ?? "" : "…"}</b>
        </div>
      </div>
      {data.friends.length > 1 && stage === "match" && (
        <div className="fi-extra">{data.friends.slice(1).map((f) => <span key={f.id}><Avatar avatar={f.avatar} color="#7c5cff" size={44} /> {f.name}</span>)}</div>
      )}
      <div className="fi-foot">
        {stage === "match" ? <>
          <p className="fi-team">You and <b>{together}</b> are a team! 🎉</p>
          {data.prizes.length > 0 && <p className="fi-prize">Win up to <b>+{data.prizes[0]}</b> <Gem /> each. Read together and seal your count!</p>}
          <div className="fi-btns">
            <button className="fi-go" autoFocus onClick={() => onDone(true)}>Let's go! 🤝</button>
            <button className="fi-later" onClick={() => onDone(false)}>{preview ? "Close" : "Later"}</button>
          </div>
        </> : <p className="fi-rolling">{stage === "roll" ? "Who is your friend…?" : " "}</p>}
      </div>
    </div>,
    document.body,
  );
}
