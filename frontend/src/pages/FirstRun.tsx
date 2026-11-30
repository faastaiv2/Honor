import GiftShow from "../lib/GiftShow";
import Comeback from "../lib/Comeback";
import PerfectWeek from "../lib/PerfectWeek";
import EidShow from "../lib/EidShow";
import ArtResults from "../lib/ArtResults";
import { PopupCard } from "../lib/CustomPopup";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import Avatar from "../lib/Avatar";
import { api, type PollItem, type Profile } from "../api";
import RankIcon from "../lib/RankIcon";
import { confetti } from "../lib/confetti";
import { notifyChanged, useChangeCounter } from "../lib/events";
import { Bars, MemberPoll } from "./Polls";
import FriendIntro, { type FriendIntroData } from "../lib/FriendIntro";
import GuidedTour from "../lib/GuidedTour";

/**
 * The first time a member signs in: the Oath of Honor (they type I SWEAR), then a short welcome tour.
 * The server remembers both, so they show once on any device.
 */


function Oath({ name, note, onSworn }: { name: string; note?: string; onSworn: () => void }) {
  const [words, setWords] = useState("");
  const [sealed, setSealed] = useState(false);
  const [error, setError] = useState("");
  const ok = words.trim().toUpperCase().replace(/\s+/g, " ") === "I SWEAR";

  async function swear() {
    if (!ok) return;
    try {
      await api.oath(words);
      setSealed(true);
      confetti(["#ffd24a", "#fff2b8", "#ffffff", "#c99a1e"]);
      window.setTimeout(onSworn, 2600);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save. Try again."); }
  }

  return (
    <div className={`fr fr-oath${sealed ? " sealed" : ""}`} role="dialog" aria-modal="true" aria-labelledby="oath-h">
      <div className="fr-sky" aria-hidden="true" />
      <div className="oath">
        <div className="oath-crest" aria-hidden="true"><RankIcon rank="legendary" className="ru-crest" /></div>
        {note ? (
          <div className="oath-warn" role="alert"><b>⚠️ {note}</b><span>Honor means you do it first, then tick it. Swear again to carry on.</span></div>
        ) : <p className="oath-kicker">Before you begin, {name}</p>}
        <h1 id="oath-h">The Oath of Honor</h1>
        <p className="oath-lead">Honor only means something if it's true.</p>
        <ol className="oath-rules">
          <li><span><b>Do it first, then tick it.</b> Only mark a task <u>after</u> you have completed it.</span></li>
          <li><span><b>Never tick what you didn't do.</b> Not even "I'll do it later".</span></li>
          <li><span><b>Missed one? Say so.</b> Use ⋯ to excuse it with an honest reason.</span></li>
          <li><span><b>Your word is your Honor.</b> Your parents trust what you mark.</span></li>
        </ol>
        <div className="oath-box">
          <p className="oath-words">"I swear on my <b>Honor</b> that I will only mark my tasks after I complete them, and that I will always be honest."</p>
          {!sealed ? (
            <form onSubmit={(e) => { e.preventDefault(); swear(); }}>
              <label className="oath-label" htmlFor="oath-in">Type <b>I SWEAR</b> to take the oath</label>
              <input id="oath-in" className={`oath-input${ok ? " ok" : ""}`} autoComplete="off" autoCapitalize="characters" spellCheck={false}
                maxLength={20} placeholder="Type here" value={words} onChange={(e) => { setWords(e.target.value); setError(""); }} />
              <button className="oath-btn" disabled={!ok}>I swear on my Honor</button>
              {error && <p className="err">{error}</p>}
            </form>
          ) : (
            <div className="oath-seal" role="status">
              <span className="seal" aria-hidden="true"><RankIcon rank="gold" className="ru-crest" /></span>
              <b>Sworn.</b> Your word is your Honor.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function FirstRun() {
  const [p, setP] = useState<Profile | null>(null);
  const changes = useChangeCounter();
  useEffect(() => { api.profile().then(setP).catch(() => undefined); }, [changes]);
  // A new poll waiting for an answer pops up once per visit ("Later" hides it until the app is opened again).
  const [poll, setPoll] = useState<PollItem | null>(null);
  useEffect(() => {
    api.polls().then((r) => {
      const later = (id: string) => { try { return !!sessionStorage.getItem(`honor.poll.${id}`); } catch { return false; } };
      setPoll(r.items.find((x) => !x.closed && x.mine === null && !later(x.id)) ?? null);
    }).catch(() => undefined);
  }, [changes]);
  if (!p) return null;
  if (!p.oath) return <Oath name={p.member.name} note={p.oath_note} onSworn={() => setP({ ...p, oath: true, oath_note: "" })} />;
  if (!p.toured && !p.oath_note) return <GuidedTour onDone={() => { setP({ ...p, toured: true }); api.toured().catch(() => undefined); }} />;
  if (p.resolved?.length) return <ResolvedPop item={p.resolved[0]} onDone={() => { const r = p.resolved![0]; setP({ ...p, resolved: p.resolved!.slice(1) }); api.feedbackSeen(r.id).catch(() => undefined); }} />;
  if (p.new_likes) return <LikesPop likes={p.new_likes} onDone={() => { setP({ ...p, new_likes: null }); api.likesSeen().catch(() => undefined); }} />;
  if (p.friend_intro) { const fi = p.friend_intro; return <FriendIntroPop data={fi} onDone={() => { setP({ ...p, friend_intro: null }); api.friendIntroSeen(fi.id).catch(() => undefined); }} />; }
  if (p.gifts && ((p.gifts.freeze ?? 0) > 0 || (p.gifts.saver ?? 0) > 0)) { const g = p.gifts; return <GiftShow freeze={g.freeze} saver={g.saver}
    have={{ freeze: p.streak_info ? `${p.streak_info.freezes}/${p.streak_info.freeze_max}` : undefined, saver: g.saver ? `${p.savers ?? 0}/${p.saver_max ?? 3}` : undefined }}
    onDone={() => { setP({ ...p, gifts: null }); api.giftsSeen().catch(() => undefined); }} />; }
  if (p.comeback) return <Comeback name={p.member.name} avatar={p.member.avatar} frame={p.member.frame} color={p.tier.color} onDone={() => { setP({ ...p, comeback: false }); api.comebackSeen().catch(() => undefined); }} />;
  if (p.perfect_week) { const wk = p.perfect_week; return <PerfectWeek name={p.member.name} onDone={() => { setP({ ...p, perfect_week: null }); api.perfectWeekSeen(wk).catch(() => undefined); }} />; }
  if (p.celebration) { const cel = p.celebration; return <EidShow c={cel} name={p.member.name} onCollect={async () => { const r = await api.collectCelebration(cel.id); notifyChanged(); return r.gems; }} onDone={() => setP({ ...p, celebration: null })} />; }
  if (p.art_results) { const ar = p.art_results; return <ArtResults show={ar} onDone={() => { setP({ ...p, art_results: null }); api.artResultsSeen(ar.id).catch(() => undefined); }} />; }
  if (p.event_news) { const ev = p.event_news; return <EventPop ev={ev} onDone={() => { setP({ ...p, event_news: null }); api.eventNewsSeen(ev.id).catch(() => undefined); }} />; }
  if (p.popup) { const cp = p.popup; return <CustomPop p={cp} onDone={() => { setP({ ...p, popup: null }); api.popupSeen(cp.id).catch(() => undefined); }} />; }
  if (p.sale_news) { const sl = p.sale_news; return <SalePop sale={sl} onDone={() => { setP({ ...p, sale_news: null }); api.saleSeen(sl.id).catch(() => undefined); }} />; }
  if (poll) return <PollPop poll={poll} onDone={() => { try { sessionStorage.setItem(`honor.poll.${poll.id}`, "1"); } catch { /* private mode */ } setPoll(null); }} />;
  if (p.avatar_nudge && !p.member.shamed) return <AvatarNudge name={p.member.name} onDone={() => { setP({ ...p, avatar_nudge: false }); api.avatarNudgeSeen().catch(() => undefined); }} />;
  return null;
}

/** Waits until nothing else is on screen (a raid, Shaytan, a reward, the volume check…) for a few seconds. */
function useCalm(on: boolean) {
  const [calm, setCalm] = useState(false);
  useEffect(() => {
    if (!on) { setCalm(false); return; }
    let n = 0;
    const t = window.setInterval(() => {
      n = document.querySelector('[aria-modal="true"]') ? 0 : n + 1;
      if (n >= 3) { setCalm(true); clearInterval(t); }
    }, 1000);
    return () => clearInterval(t);
  }, [on]);
  return calm;
}

/** The admin resolved one of this member's Help messages: "added because of you!", then what changed. */
function ResolvedPop({ item, onDone }: { item: NonNullable<Profile["resolved"]>[number]; onDone: () => void }) {
  const nav = useNavigate();
  const calm = useCalm(true);
  const [open, setOpen] = useState(false);
  if (!calm) return null;
  const bug = item.kind === "bug";
  return createPortal(
    <div className="avn" role="dialog" aria-modal="true" aria-labelledby="rs-h">
      <div className={`avn-card rs-card${open ? " open" : ""}`}>
        {!open ? <>
          <div className="rs-gift" aria-hidden="true"><span>🎁</span>{Array.from({ length: 8 }, (_, i) => <i key={i} style={{ ["--i" as string]: i }}>✨</i>)}</div>
          <h2 id="rs-h">{bug ? "Fixed" : "Added"}, because of you! 💛</h2>
          <p className="rs-quote">You {bug ? "reported" : "asked for"}: “{item.text}”</p>
          <div className="avn-btns"><button className="primary" autoFocus onClick={() => { setOpen(true); confetti(["#ffd24a", "#4aa8ff", "#ff7aa8", "#7ad86a"]); }}>👀 See what's {bug ? "fixed" : "added"}!</button></div>
        </> : <>
          <p className="rs-big" aria-hidden="true">{bug ? "🔧" : "🎉"}</p>
          <h2 id="rs-h">{item.reply || (bug ? "It works now. Thanks for telling us!" : "It's in the app now. Go and try it!")}</h2>
          <p>Thank you for helping make Honor better 🌟</p>
          <div className="avn-btns">
            {item.link ? <button className="primary" autoFocus onClick={() => { onDone(); nav(item.link!); }}>👉 Take me there!</button>
              : <button className="primary" autoFocus onClick={onDone}>Awesome!</button>}
            {item.link && <button onClick={onDone}>Later</button>}
          </div>
        </>}
      </div>
    </div>,
    document.body,
  );
}

/** Back in the app and people liked your new picture (or your win): who, how many, and a little confetti. */
function LikesPop({ likes, onDone }: { likes: NonNullable<Profile["new_likes"]>; onDone: () => void }) {
  const calm = useCalm(true);
  useEffect(() => { if (calm) confetti(["#ff4d6d", "#ffd24a", "#ffffff", "#ff8fa3"]); }, [calm]);
  if (!calm) return null;
  const others = likes.count - likes.names.length;
  const who = likes.names.length === 1 ? <b>{likes.names[0]}</b> : <><b>{likes.names[0]}</b>{others > 0 ? ", " : " and "}<b>{likes.names[1]}</b></>;
  return createPortal(
    <div className="avn" role="dialog" aria-modal="true" aria-labelledby="lk-h">
      <div className="avn-card lk-card">
        <div className="lk-hearts" aria-hidden="true">
          <span className="lk-big">❤️</span>
          {Array.from({ length: 8 }, (_, i) => <i key={i} style={{ ["--i" as string]: i }}>{i % 3 ? "❤️" : "💖"}</i>)}
          <b className="lk-num">{likes.count}</b>
        </div>
        <h2 id="lk-h">{who}{others > 0 && <> + {others} other{others === 1 ? "" : "s"}</>} liked {likes.what}!</h2>
        <p>The family loves it 🥰</p>
        <div className="avn-btns"><button className="primary" autoFocus onClick={onDone}>Let's go! 🎉</button></div>
      </div>
    </div>,
    document.body,
  );
}

/**
 * The admin sent "Don't forget to set your avatar!" from the Members page. "Show me where" opens the Avatar
 * shop and points at the pictures; "Maybe later" closes it (the admin can send it again).
 */
function AvatarNudge({ name, onDone }: { name: string; onDone: () => void }) {
  const nav = useNavigate();
  const { pathname } = useLocation();
  const calm = useCalm(!pathname.startsWith("/profile"));
  if (!calm || pathname.startsWith("/profile")) return null;
  const later = onDone;
  return createPortal(
    <div className="avn" role="dialog" aria-modal="true" aria-labelledby="avn-h">
      <div className="avn-card">
        <div className="avn-faces" aria-hidden="true">
          {["lion", "unicorn", "owl", "fox", "dolphin"].map((a, i) => <span key={a} style={{ ["--i" as string]: i }}><Avatar avatar={a} color="#ffffff" size={40} /></span>)}
          <span className="avn-me"><Avatar avatar="" color="#ffffff" size={64} /><i>?</i></span>
        </div>
        <h2 id="avn-h">Don't forget to set your avatar!</h2>
        <p>{name}, you're still the plain picture 👤. Pick one so everyone can see it's you on the Leaderboard and in Community.</p>
        <div className="avn-btns">
          <button className="primary" autoFocus onClick={() => { onDone(); nav("/profile?pick=1"); }}>👉 Show me where</button>
          <button onClick={later}>Maybe later</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}


/** A poll the admin posted that this member hasn't answered yet: answer it right here, or later in Community. */
function PollPop({ poll, onDone }: { poll: PollItem; onDone: () => void }) {
  const calm = useCalm(true);
  const [result, setResult] = useState<PollItem | null>(null);
  if (!calm) return null;
  const vote = async (choices: number[]) => {
    try {
      const r = await api.votePoll(poll.id, choices);
      const mine = r.items.find((x) => x.id === poll.id) ?? null;
      confetti(["#ffd24a", "#4aa8ff", "#7ad86a", "#ff7aa8"]);
      notifyChanged();
      if (mine?.counts) setResult(mine); else onDone();
    } catch { onDone(); }
  };
  return createPortal(
    <div className="avn" role="dialog" aria-modal="true" aria-labelledby="pp-h">
      <div className="avn-card pp-card">
        <div className="pp-ico" aria-hidden="true">📊</div>
        <p className="pp-kicker">{result ? "Thanks for answering!" : "The family wants to know"}</p>
        <h2 id="pp-h">{poll.question}</h2>
        {result ? <><Bars p={result} /><div className="avn-btns"><button className="primary" autoFocus onClick={onDone}>Done</button></div></> : <>
          <MemberPoll p={poll} onVote={vote} />
          <div className="avn-btns"><button onClick={onDone}>Later</button></div>
        </>}
      </div>
    </div>,
    document.body,
  );
}


/** The admin sent everyone the new event: what to make, with what, and when sending opens. */
function CustomPop({ p, onDone }: { p: NonNullable<Profile["popup"]>; onDone: () => void }) {
  const nav = useNavigate();
  const calm = useCalm(true);
  useEffect(() => { if (calm && p.confetti) confetti(["#ff7aa8", "#ffd24a", "#4aa8ff", "#7ad86a", "#ffffff"]); }, [calm, p.confetti]);
  if (!calm) return null;
  return createPortal(
    <div className="avn" role="dialog" aria-modal="true" aria-label={p.title}>
      <PopupCard p={p} onGo={() => { onDone(); nav(p.link); }} onClose={onDone} />
    </div>,
    document.body,
  );
}

function SalePop({ sale, onDone }: { sale: NonNullable<Profile["sale_news"]>; onDone: () => void }) {
  const nav = useNavigate();
  const calm = useCalm(true);
  useEffect(() => { if (calm) confetti(["#ff4a5a", "#ffd24a", "#ffffff", "#ff8a3a"]); }, [calm]);
  if (!calm) return null;
  return createPortal(
    <div className="avn" role="dialog" aria-modal="true" aria-labelledby="slp-h">
      <div className="avn-card evp-card">
        <div className="slp-ico" aria-hidden="true">🏷️</div>
        <p className="pp-kicker">Check out the sale!</p>
        <span className="slp-pct">−{sale.percent}%</span>
        <h2 id="slp-h">{sale.label}</h2>
        <p className="evp-when">{sale.ends_at ? <>Until {new Date(sale.ends_at).toLocaleString(undefined, { weekday: "long", hour: "numeric", minute: "2-digit" })}. Don't miss it!</> : "For a limited time!"}</p>
        <div className="avn-btns">
          <button className="primary" autoFocus onClick={() => { onDone(); nav("/profile"); }}>🛍️ Go to the shop</button>
          <button onClick={onDone}>Later</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function EventPop({ ev, onDone }: { ev: NonNullable<Profile["event_news"]>; onDone: () => void }) {
  const nav = useNavigate();
  const calm = useCalm(true);
  useEffect(() => { if (calm) confetti(["#ff7aa8", "#ffd24a", "#4aa8ff", "#7ad86a"]); }, [calm]);
  if (!calm) return null;
  return createPortal(
    <div className="avn" role="dialog" aria-modal="true" aria-labelledby="evp-h">
      <div className="avn-card evp-card">
        <div className="evp-ico" aria-hidden="true">🎨</div>
        <p className="pp-kicker">A new event started!</p>
        <h2 id="evp-h">{ev.title}</h2>
        {ev.prompt && <p className="evp-line">Make: <b>{ev.prompt}</b></p>}
        {ev.utensil && <p className="evp-line">Utensil: <b>{ev.utensil}</b></p>}
        <p className="evp-when">Start preparing now. Sending opens {new Date(`${ev.open_day}T12:00:00`).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" })}.</p>
        <div className="avn-btns">
          <button className="primary" autoFocus onClick={() => { onDone(); nav("/events"); }}>👉 Go check it out</button>
          <button onClick={onDone}>Later</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}


function FriendIntroPop({ data, onDone }: { data: FriendIntroData; onDone: () => void }) {
  const nav = useNavigate();
  const calm = useCalm(true);
  if (!calm) return null;
  return <FriendIntro data={data} onDone={(go) => { onDone(); if (go) nav("/friends"); }} />;
}
