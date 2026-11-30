import GiftShow from "../lib/GiftShow";
import { useEffect, useRef, useState } from "react";
import { StreakMilestone } from "../lib/Streak";
import FriendIntro from "../lib/FriendIntro";
import { api, ApiError, type MusicInfo, type SoundKey, type Tier, type TodayInfo } from "../api";
import GemReward from "../lib/GemReward";
import GoblinRaid from "../lib/GoblinRaid";
import GodfatherReveal from "../lib/GodfatherReveal";
import ShaytanScene, { ShaytanCheer } from "../lib/Shaytan";
import CharityScene from "../lib/Charity";
import PigeonScene from "../lib/Pigeon";
import PurchaseShow, { type Rarity } from "../lib/PurchaseShow";
import RarityBadge from "../lib/RarityBadge";
import BullyScene from "../lib/Bully";
import QuizScene from "../lib/Quiz";
import KittenScene from "../lib/Kitten";
import GobiSplat from "../lib/GobiSplat";
import RankIcon from "../lib/RankIcon";
import SaverBuy from "../lib/SaverBuy";
import ArtResults from "../lib/ArtResults";
import EidShow from "../lib/EidShow";
import PerfectWeek from "../lib/PerfectWeek";
import Comeback from "../lib/Comeback";
import FreezeBuy from "../lib/FreezeBuy";
import { playMusic, playSound, resetSounds, seedSound, stopMusic, warmSounds } from "../lib/sounds";
import { useToast } from "../lib/events";
import QuestFilm from "./QuestFilm";
import RankUp from "./RankUp";

/**
 * Animations (parents only): watch every celebration in the app and give each one its own sound.
 * Sounds are uploaded here and kept privately in the family's database.
 */

const msg = (e: unknown) => (e instanceof ApiError ? e.message : "Something went wrong");
const isMusicKey = (k: SoundKey) => k === "quest-music" || k === "goblins" || k.startsWith("rankup-music");
const mmss = (s: number) => { const r = Math.round(s * 10) / 10, sec = r % 60; return `${Math.floor(r / 60)}:${sec < 10 ? "0" : ""}${Number.isInteger(sec) ? sec : sec.toFixed(1)}`; };
/** "1:20", "80" or "0:01.5" → seconds (to a tenth); "" → 0. NaN if it can't be read. */
const toSec = (t: string) => {
  const v = t.trim();
  if (!v) return 0;
  const m = v.match(/^(?:(\d+):)?(\d+(?:\.\d+)?)$/);
  return m ? Math.round((Number(m[1] ?? 0) * 60 + Number(m[2])) * 10) / 10 : NaN; // tenths of a second
};

/** When each sound normally plays: seconds into the film (films), or the moment it follows (everything else). */
const TIMELINE: Partial<Record<SoundKey, number>> = { goblins: 0, "quest-music": 0, "quest-thunder": 9.2, "quest-crack": 13, "rankup-music": 0 };
const timelineOf = (k: SoundKey) => (k.startsWith("rankup-music") ? 0 : TIMELINE[k]);
const MOMENT: Partial<Record<SoundKey, string>> = {
  chest: "the chest is tapped", gems: "the gems start falling", "gems-crack": "the floor cracks", collect: "Collect is tapped",
  achievement: "the reward appears", "event-win": "the prize chest appears",
};

type Preview = { kind: "goblins" } | { kind: "quest" } | { kind: "rank"; tier: Tier } | { kind: "chest" } | { kind: "gems" } | { kind: "achievement" } | { kind: "win" } | { kind: "godfather" } | { kind: "shaytan" } | { kind: "splat" } | { kind: "cheer" } | { kind: "charity" } | { kind: "pigeon" } | { kind: "bully" } | { kind: "quiz" } | { kind: "kitten" } | { kind: "buy"; rarity: Rarity } | { kind: "streak"; days: number } | { kind: "friends" } | { kind: "saver" } | { kind: "freeze" } | { kind: "results" } | { kind: "eid" } | { kind: "perfect" } | { kind: "comeback" } | { kind: "gift"; g: "freeze" | "saver" };

/** One sound slot: upload, test, start point, volume, remove. */
function SoundSlot({ k, label, when, info, onChange, onError, onDone }: {
  k: SoundKey; label: string; when: string; info?: MusicInfo;
  onChange: (i: MusicInfo) => void; onError: (s: string) => void; onDone: (s: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [open, setOpen] = useState(false);
  const [start, setStart] = useState(mmss(info?.start ?? 0));
  const [end, setEnd] = useState(info?.end ? mmss(info.end) : "");
  const [vol, setVol] = useState(info?.volume ?? 80);
  const base = timelineOf(k);
  const whenOf = (i?: MusicInfo) => (base !== undefined ? base + (i?.offset_ms ?? 0) / 1000 : (i?.offset_ms ?? 0) / 1000);
  const [atSec, setAtSec] = useState(String(whenOf(info)));
  const file = useRef<HTMLInputElement>(null);
  const isMusic = isMusicKey(k);
  useEffect(() => { setStart(mmss(info?.start ?? 0)); setEnd(info?.end ? mmss(info.end) : ""); setVol(info?.volume ?? 80); setAtSec(String(whenOf(info))); }, [info]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => stopMusic(k, 0), [k]);

  async function upload(f?: File) {
    if (!f) return;
    if (f.size > 4_300_000) { onError(`That file is ${(f.size / 1_000_000).toFixed(1)} MB. The most is 4.3 MB`); return; }
    setBusy(true);
    try { stopMusic(k, 0); setPlaying(false); onChange(await api.uploadMusic(f, k)); seedSound(k, f); onDone(`${label}: sound uploaded`); }
    catch (e) { onError(msg(e)); } finally { setBusy(false); }
  }
  async function save() {
    const a = toSec(start), b = toSec(end);
    if (Number.isNaN(a) || Number.isNaN(b)) { onError("Write times like 1:20 or 80"); return; }
    if (b && b <= a) { onError("The end must be after the start"); return; }
    const w = Number(atSec.replace(",", "."));
    if (!Number.isFinite(w) || w < 0) { onError("Write the time in seconds, like 4.5"); return; }
    const offset = Math.round((base !== undefined ? w - base : w) * 1000);
    try { onChange(await api.musicSettings(a, vol, k, b, offset)); resetSounds(k); onDone("Saved"); setOpen(false); }
    catch (e) { onError(msg(e)); }
  }
  async function test() {
    if (isMusic) {
      if (playing) { stopMusic(k, 500); setPlaying(false); return; }
      setPlaying(await playMusic(k, false, 0, true)); // a test plays at once, from the start of the chosen section
    } else await playSound(k, false, true);
  }
  async function remove() {
    stopMusic(k, 0); setPlaying(false);
    try { onChange(await api.removeMusic(k)); resetSounds(k, true); onDone("Sound removed"); } catch (e) { onError(msg(e)); }
  }

  return (
    <div className={`an-slot${info?.has ? " has" : ""}`}>
      <span className="an-slot-ico" aria-hidden="true">{isMusic ? "🎵" : "🔔"}</span>
      <div className="an-slot-txt">
        <b>{label}</b>
        <small>{when}</small>
        <small className="an-slot-state">{info?.has ? `✓ Set · ${base !== undefined ? `starts at ${whenOf(info)} s` : info.offset_ms ? `${info.offset_ms / 1000} s after` : "right away"} · plays ${mmss(info.start)} → ${info.end ? mmss(info.end) : "end"} · ${info.volume}%` : "No sound"}</small>
      </div>
      <div className="an-slot-btns">
        {info?.has && <button onClick={test} aria-label={`Test ${label}`}>{isMusic && playing ? "■" : "▶"}</button>}
        <button className={info?.has ? "" : "primary"} disabled={busy} onClick={() => file.current?.click()}>{busy ? "…" : info?.has ? "Replace" : "Upload"}</button>
        {info?.has && <button onClick={() => setOpen((x) => !x)} aria-expanded={open} aria-label="Sound settings">⚙</button>}
      </div>
      {open && info?.has && (
        <div className="an-slot-set">
          <label className="field an-when"><span className="field-label">{base !== undefined ? "Starts at (seconds into the film)" : `Delay after ${MOMENT[k] ?? "the moment"} (seconds)`}</span>
            <input inputMode="decimal" value={atSec} onChange={(e) => setAtSec(e.target.value)} />
            <span className="field-hint">{base !== undefined
              ? (k === "quest-thunder" ? `Normally 9.2 s (and again 2.3 s later). Now: ${atSec || 0} s and ${(Number(atSec) + 2.3).toFixed(1)} s`
                : `Normally ${base} s.${k === "quest-crack" ? " The crest breaks at 13 s." : ""}`)
              : "0 = right on the moment"}</span>
          </label>
          <div className="an-range">
            <label className="field"><span className="field-label">Play from</span>
              <input inputMode="decimal" placeholder="0:00.0" value={start} onChange={(e) => setStart(e.target.value)} /></label>
            <span aria-hidden="true">→</span>
            <label className="field"><span className="field-label">to</span>
              <input inputMode="decimal" placeholder="the end" value={end} onChange={(e) => setEnd(e.target.value)} /></label>
          </div>
          <p className="field-hint" style={{ margin: "-4px 0 6px" }}>Tenths work too: 1.5 or 0:01.5 starts one and a half seconds in.</p>
          <label className="field"><span className="field-label">Volume · {vol}%</span>
            <input type="range" min={10} max={100} step={5} value={vol} onChange={(e) => setVol(Number(e.target.value))} /></label>
          <div className="ad-actions"><button className="primary" onClick={save}>Save</button><button className="danger" onClick={remove}>Remove sound</button></div>
        </div>
      )}
      <input ref={file} type="file" accept="audio/*" hidden onChange={(e) => { upload(e.target.files?.[0]); e.currentTarget.value = ""; }} />
    </div>
  );
}

export default function Animations({ info }: { info: TodayInfo | null }) {
  const [sounds, setSounds] = useState<Partial<Record<SoundKey, MusicInfo>>>({});
  const [error, setError] = useState("");
  const [toast, setToast] = useToast();
  const [preview, setPreview] = useState<Preview | null>(null);
  useEffect(() => { void warmSounds(); }, []); // every sound ready before a preview starts
  const [rank, setRank] = useState("gold");
  useEffect(() => { api.soundsInfo().then(setSounds).catch((e) => setError(msg(e))); }, []);

  const tiers = (info?.tiers ?? []).filter((t) => t.key !== "low" && t.key !== "member");
  const slot = (k: SoundKey, label: string, when: string) => (
    <SoundSlot key={k} k={k} label={label} when={when} info={sounds[k]}
      onChange={(i) => setSounds((s) => ({ ...s, [k]: i }))} onError={setError} onDone={(m) => { setError(""); setToast(m); }} />
  );
  const card = (icon: React.ReactNode, title: string, text: string, play: () => void, slots: React.ReactNode, extra?: React.ReactNode) => (
    <section className="card an-card">
      <div className="an-head">
        <span className="an-ico" aria-hidden="true">{icon}</span>
        <div><h2>{title}</h2><p className="note">{text}</p></div>
        <button className="an-play" onClick={play}>▶ Watch</button>
      </div>
      {extra}
      <details className="an-fold">
        <summary><span>🔊 Sounds</span><small>Upload, test or change</small><i aria-hidden="true">▾</i></summary>
        <div className="an-slots">{slots}</div>
      </details>
    </section>
  );

  return (
    <div className="an">
      <section className="an-intro">
        <h1>Animations</h1>
        <p>Watch every celebration in Honor and give each one its own sound. Files (MP3, M4A, OGG or WAV, up to 4.3 MB) are kept privately in your database and only play for your family.</p>
      </section>
      {error && <p className="err banner" role="alert">{error}</p>}

      {card(<RankIcon rank="legendary" size={44} />, "Legendary quest film",
        "35 seconds: giving up Obsidian, the shatter, the road to L, then the To Be a Legend award.",
        () => setPreview({ kind: "quest" }),
        <>{slot("quest-music", "Music", "Plays through the whole film, fading in and out")}
          {slot("quest-thunder", "Thunder", "Plays with the lightning: at 9 seconds and again at 11.5 seconds")}
          {slot("quest-crack", "Crest shatters", "Plays once, 13 seconds in, when Obsidian breaks")}</>)}

      {card(<RankIcon rank={rank} size={44} />, "Rank-up film",
        "When a member reaches a new rank: the crest, the name, then their new frame, theme and gems.",
        () => { const t = tiers.find((x) => x.key === rank); if (t) setPreview({ kind: "rank", tier: t }); },
        <>{slot(`rankup-music-${rank}` as SoundKey, `${tiers.find((t) => t.key === rank)?.name ?? ""} music`,
            `Only for reaching ${tiers.find((t) => t.key === rank)?.name ?? "this rank"}. Pick another rank above to set its music`)}
          {slot("rankup-music", "All ranks music", "Plays for any rank that has no music of its own")}</>,
        <div className="an-ranks" role="radiogroup" aria-label="Rank to preview">
          {tiers.map((t) => (
            <button key={t.key} role="radio" aria-checked={rank === t.key} className={`an-rank${rank === t.key ? " on" : ""}`}
              style={{ ["--tc" as string]: t.color }} onClick={() => setRank(t.key)} title={t.name}>
              <RankIcon rank={t.key} size={28} /><small>{t.name}</small>
              {sounds[`rankup-music-${t.key}` as SoundKey]?.has && <i className="an-rank-note" title="Has its own music">♪</i>}
            </button>
          ))}
        </div>)}

      {card("👺", "Goblin raid", "Sent from the Animations tab when someone is on the Pillar of Shame: goblins swarm for 15 seconds and steal gems (15–35 at −I, 35–75 at −II, 75–99 at −III), then their picture turns into the ogre and is chained to the pillar.",
        () => setPreview({ kind: "goblins" }),
        slot("goblins", "Raid music", "Plays through the raid, fading in and out"))}

      {card("😈", "Deploy Shaytan", "Sent from the Animations tab: storm clouds, then Shaytan rises with a sack of gems and offers them to skip the day's tasks (50, then 100, then 500). Upload his voice for each line.",
        () => setPreview({ kind: "shaytan" }),
        <>{slot("shaytan-arrive", "Clouds and thunder", "As the storm rolls in")}
          {slot("shaytan-offer1", "Offer 1 (voice)", "“Psst… skip your tasks today, and I'll give you 50 gems. Deal?”")}
          {slot("shaytan-offer2", "Offer 2 (voice)", "“Hmm… you're tough. Fine! 100 gems…”")}
          {slot("shaytan-offer3", "Final offer (voice)", "“Okay, okay! My FINAL offer… 500 gems!”")}
          {slot("shaytan-grumble", "Grumble (voice)", "“Grrr… we'll see about that!” as he sinks back after a no")}
          {slot("shaytan-laugh", "Evil laugh (voice)", "Only for this scene: they said yes, “HA HA HA! There are no gems!” in the fire")}
          {slot("shaytan-flee", "Blown away", "The third no: he spins away in smoke")}
          {slot("shaytan-cut", "Honor cut", "The Honor-cut screen after a deal")}</>)}

      {card("😈", "Shaytan cheers a fall", "When a member falls into Low Honor: Shaytan rises out of his storm, claps and says “Good job!”, then laughs in the fire. The goblin raid comes after.",
        () => setPreview({ kind: "cheer" }),
        <>{slot("shaytan-goodjob", "Good job (voice)", "“Good job! You fell into Low Honor… just where I want you!”")}
          {slot("cheer-laugh", "His laugh (voice)", "Plays after “Good job!”. Until you upload one, the Deploy Shaytan evil laugh is used")}
          <p className="note">His laugh uses the “Evil laugh” sound from Deploy Shaytan.</p></>)}

      {card("🛍️", "Buying in the shop", "Every purchase in the Shop gets a show for its rarity: Common pops out of a wooden crate, Rare breaks out of ice, Epic bursts from a golden chest, Legendary is a 6-second golden show: a jewelled chest rumbles, light leaks out, the lid blasts off and the prize rises under a crown.",
        () => setPreview({ kind: "buy", rarity: "legendary" }),
        <><div className="an-ranks" role="group" aria-label="Preview a rarity">
            {(["common", "rare", "epic", "legendary"] as Rarity[]).map((r) => <button key={r} type="button" onClick={() => setPreview({ kind: "buy", rarity: r })}>{r[0].toUpperCase() + r.slice(1)}</button>)}
          </div>
          {slot("buy-common", "Common", "The crate pops open")}
          {slot("buy-rare", "Rare", "Ice cracking and shattering")}
          {slot("buy-epic", "Epic", "A chest bursting open, coins")}
          {slot("buy-legendary", "Legendary", "Plays as the golden chest rises; the lid blasts off 5.4 seconds in")}</>)}

      {card("🐱", "The thirsty kitten", "Sent from the Animations tab: a thin kitten meows in the desert by the pyramids. Water costs every gem; give it and the kitten becomes the Oasis Kitten, all the gems come back, and a secret achievement unlocks.",
        () => setPreview({ kind: "kitten" }),
        <>{slot("kitten-meow", "Weak meow", "As the kitten appears")}
          {slot("kitten-drink", "Drinking and purring", "Lapping water, then a happy purr")}
          {slot("kitten-pharaoh", "Oasis reveal", "The golden reveal, maybe a little fanfare")}</>)}

      {card("😠", "The rude kid", "Sent from the Animations tab: a boastful kid calls the member lazy and weak. They can pay 25 gems for the Mega Gobi, say something mean back, reply kindly (he says sorry, and they earn Gentle Heart), or forgive and trust in Allah (a soft light, he says sorry, then two ayahs).",
        () => setPreview({ kind: "bully" }),
        <>{slot("bully-taunt", "His boasting (voice)", "“You are very bad and lazy! I am better than you! I am very powerful and strong… and you are WEAK!”")}
          {slot("bully-sorry", "Sorry (voice)", "“…I'm sorry. I was just being mean. You're actually really nice. Friends?”")}
          {slot("bully-cry", "Crying", "After the Mega Gobi: “WAAAAH!”")}</>)}

      {card("🦉", "The owl's quiz", "Sent from the Animations tab: an owl sage flies in with your questions. A right answer earns gems; all right and the owl bows.",
        () => setPreview({ kind: "quiz" }),
        <>{slot("owl-hoot", "Owl arrives", "A hoot as he lands")}
          {slot("quiz-right", "Right answer", "A happy chime")}
          {slot("quiz-wrong", "Wrong answer", "A soft “oops”")}</>)}

      {card("🕊️", "Carrier pigeon", "Sent from the Animations tab: a pigeon flies in with a scroll on its leg. Tap the note and it unrolls: a thank-you in old English from whoever sent it, with a gift of gems.",
        () => setPreview({ kind: "pigeon" }),
        <>{slot("pigeon-coo", "Flutter and coo", "As the pigeon flies in and lands")}
          {slot("pigeon-scroll", "Scroll unrolls", "Paper unrolling, maybe a little fanfare")}</>)}

      {card("🧥", "The man in the cloak", "Sent from the Animations tab: a poor man in a cloak begs for gems. Give, and he gives back more. Get lost, and he throws off the cloak: it was Shaytan, who says “Good job!” and laughs.",
        () => setPreview({ kind: "charity" }),
        <>{slot("charity-ask", "Begging (voice)", "“Please… could you spare me some gems? I haven't eaten all day…”")}
          {slot("charity-thanks", "Thank you (voice)", "“JazākAllāhu khayran! Sadaqah never makes you poorer. Here, take some back!”")}
          {slot("charity-reveal", "Reveal (voice)", "Cloak off: “Good job! Turning away someone in need… just what I wanted!” ")}
          {slot("charity-laugh", "His laugh (voice)", "Plays after the reveal. Until you upload one, the Deploy Shaytan evil laugh is used")}</>)}

      {card("🥦", "Gobi splat", "When someone hits a member on the Pillar of Shame with a cauliflower: it splats across their screen for 10 seconds.",
        () => setPreview({ kind: "splat" }),
        slot("gobi-splat", "Splat", "Plays as the cauliflower hits the screen"))}

      {card("🎩", "Godfather", "When you make a member a Godfather: their picture gets the Godfather frame in gold, with the 113-gem achievement.",
        () => setPreview({ kind: "godfather" }),
        slot("godfather", "Godfather", "Plays as the screen goes dark and the gold ring draws itself"))}

      {card("💎", "Gem rewards", "Every gem reward: a chest (daily streak, ranks, wins) waits for a tap and opens; the gems fall onto a dark floor and pile up, the floor cracks under the weight, two gems tumble off the sides, “+N gems” counts up, and Collect sends them to the wallet. Achievements skip the chest.",
        () => setPreview({ kind: "chest" }),
        <>{slot("chest", "Chest opens", "Plays when the chest is tapped open")}
          {slot("gems", "Gems fall", "Plays as the gems start falling")}
          {slot("gems-crack", "Floor cracks", "Plays when the floor cracks under the heap")}
          {slot("collect", "Collect", "Plays when gems fly into the wallet")}</>)}

      {card("🔥", "Streak milestones", "Every task done, days in a row: at 7, 30, 50 and 100 days the flame grows, the number counts up, fire rings burst, then a chest opens. It's also posted in Community.",
        () => setPreview({ kind: "streak", days: 7 }),
        <><div className="an-ranks" role="group" aria-label="Preview a milestone">
            {[7, 30, 50, 100].map((d) => <button key={d} type="button" onClick={() => setPreview({ kind: "streak", days: d })}>{d} days</button>)}
          </div>
          {slot("streak-7", "7 days", "Plays as the 7-day show starts")}
          {slot("streak-30", "30 days", "Plays as the 30-day show starts")}
          {slot("streak-50", "50 days", "Plays as the 50-day show starts")}
          {slot("streak-100", "100 days", "Plays as the 100-day show starts")}</>)}

      {card("🤝", "New Friends quest", "When a Friends quest starts: “New Friends quest started!”, your picture on one side, and a reel rolls through everyone in the family until it stops on your friend.",
        () => setPreview({ kind: "friends" }),
        <>{slot("friends-roll", "The roll", "Plays as the show starts and the faces roll")}
          {slot("friends-match", "It's your friend!", "Plays when the reel stops on your friend")}</>)}

      {card("⏰", "Task Saver bought", "Buying a Task Saver in the shop: a clock spins backwards (“Rewinding…”), the missed day’s calendar page drops in greyed out, a gold SAVED stamp slams onto it and it lights up in colour, then a gold Saver coin flips in and drops into your slots.",
        () => setPreview({ kind: "saver" }),
        slot("saver-buy", "Saver bought", "Plays as the show starts"))}

      {card("❄️", "Streak Freeze bought", "Buying a Streak Freeze in the shop: snow falls, your streak flame flickers with its day count, frost creeps in from every side and a block of ice freezes around the flame to keep it safe, then a snowflake burst and your freeze slots fill.",
        () => setPreview({ kind: "freeze" }),
        slot("freeze-buy", "Freeze bought", "Plays as the show starts"))}

      {card("✨", "Perfect week", "Every task done on all seven days (Sunday to Saturday): seven stars light up one by one, then join into a constellation. Shown once per week.",
        () => setPreview({ kind: "perfect" }), slot("perfect-week", "Stars", "Plays as the stars light up"))}

      {card("🌅", "Comeback", "Climbing off the Pillar of Shame: the chains snap, the ogre picture falls away, the sun rises and their own picture comes back.",
        () => setPreview({ kind: "comeback" }), slot("comeback", "Comeback", "Plays as the chains strain and snap"))}
      {card("🎁", "Gift from you", "When you give someone a Streak Freeze or Task Saver on the Members page: a gift box drops in, bursts open and the present rises out. Plays the next time they open the app.",
        () => setPreview({ kind: "gift", g: "freeze" }), slot("gift", "Gift box", "Plays as the box drops and opens"))}
      <div className="row" style={{ gap: 8, margin: "-6px 0 12px" }}>
        <button onClick={() => setPreview({ kind: "gift", g: "freeze" })}>❄️ Watch: Streak Freeze gift</button>
        <button onClick={() => setPreview({ kind: "gift", g: "saver" })}>⏰ Watch: Task Saver gift</button>
      </div>

      {card("🌙", "Eid and Ramadan night", "Sent from the Animations tab: stars, the crescent rising over a mosque, lanterns lighting up one by one, the greeting in Arabic and English, fireworks for Eid, and a gift box of gems.",
        () => setPreview({ kind: "eid" }),
        slot("eid-music", "Music", "Plays through the show (nasheed or a soft tune)"))}

      {card("🏆", "Art tournament results", "Results day (the Monday after a tournament): everyone watches the podium. A drumroll, then 3rd place rises, then 2nd, then 1st with a flash and confetti — each winner's art, picture and prize.",
        () => setPreview({ kind: "results" }),
        <>{slot("results-drum", "Drumroll", "Plays as the show starts")}
          {slot("results-reveal", "3rd and 2nd", "Plays as 3rd, then 2nd place rise")}
          {slot("results-first", "1st place", "Plays when 1st place is revealed")}</>)}

      {card("🏅", "Achievement collected", "Collecting an achievement's gems in the Achievements tab.", () => setPreview({ kind: "achievement" }),
        slot("achievement", "New achievement", "Plays only when a new achievement pops up, not when its gems are collected"))}

      {card("🎨", "Art tournament win", "A 1st, 2nd or 3rd place: a golden chest with the prize.", () => setPreview({ kind: "win" }),
        slot("event-win", "Win", "Plays when the prize chest appears"))}

      {preview?.kind === "buy" && <PurchaseShow rarity={preview.rarity} name={{ common: "Otter", rare: "Red Panda", epic: "Moon Rabbit", legendary: "Golden Pegasus" }[preview.rarity]}
        art={<RarityBadge pic={{ common: "otter", rare: "redpanda", epic: "moonrabbit", legendary: "pegasus" }[preview.rarity]} rarity={preview.rarity} size={96} />}
        onClose={() => setPreview(null)} />}
      {preview?.kind === "perfect" && <PerfectWeek preview name="Preview" onDone={() => setPreview(null)} />}
      {preview?.kind === "gift" && <GiftShow preview freeze={preview.g === "freeze" ? 1 : 0} saver={preview.g === "saver" ? 1 : 0} onDone={() => setPreview(null)} />}
      {preview?.kind === "comeback" && <Comeback preview name="Preview" avatar="lion" frame="gold" color="#e0a417" onDone={() => setPreview(null)} />}
      {preview?.kind === "eid" && <EidShow preview c={{ id: "p", kind: "eid_fitr", message: "", gems: 50 }} name="Preview" onCollect={() => 50} onDone={() => setPreview(null)} />}
      {preview?.kind === "results" && <ArtResults preview onDone={() => setPreview(null)} show={{ id: "p", title: "Art Tournament", day: "", places: [
        { place: 1, entry_id: "", art: "", gems: 100, member_id: "a", name: "Aisha", avatar: "unicorn", frame: "gold" },
        { place: 2, entry_id: "", art: "", gems: 50, member_id: "b", name: "Bilal", avatar: "lion", frame: "silver" },
        { place: 3, entry_id: "", art: "", gems: 25, member_id: "c", name: "Sara", avatar: "bunny", frame: "bronze" }] }} />}
      {preview?.kind === "freeze" && <FreezeBuy have={1} max={2} streak={12} onDone={() => setPreview(null)} />}
      {preview?.kind === "saver" && <SaverBuy have={2} max={3} onDone={() => setPreview(null)} />}
      {preview?.kind === "kitten" && <KittenScene name="Preview" balance={120} preview onDone={() => setPreview(null)} />}
      {preview?.kind === "bully" && <BullyScene name="Preview" balance={100} preview onDone={() => setPreview(null)} />}
      {preview?.kind === "quiz" && <QuizScene name="Preview" preview onDone={() => setPreview(null)} quiz={{ id: "p", gems_each: 10, answers: [-1, -1, -1], questions: [
        { q: "How many surahs are in the Quran?", options: ["99", "114", "120"], answer: 1 },
        { q: "Which surah is called the Mother of the Book?", options: ["Al-Fatihah", "Al-Ikhlas", "Yasin"], answer: 0 },
        { q: "What do we say before eating?", options: ["Alhamdulillah", "SubhanAllah", "Bismillah"], answer: 2 }] }} />}
      {preview?.kind === "pigeon" && <PigeonScene name="Preview" sender={info?.viewer.name || "Admin"} gems={50} preview onDone={() => setPreview(null)} />}
      {preview?.kind === "charity" && <CharityScene name="Preview" ask={20} balance={100} preview onDone={() => setPreview(null)} />}
      {preview?.kind === "cheer" && <ShaytanCheer name="Preview" preview onDone={() => setPreview(null)} />}
      {preview?.kind === "splat" && <GobiSplat by={["Preview"]} onDone={() => setPreview(null)} />}
      {preview?.kind === "shaytan" && <ShaytanScene name="Preview" offer={50} preview onDone={() => setPreview(null)} />}
      {preview?.kind === "godfather" && <GodfatherReveal name="Preview" preview onDone={() => setPreview(null)} />}
      {preview?.kind === "goblins" && <GoblinRaid stolen={7} from={120} preview me={{ avatar: "lion", frame: "gold", color: "#e0a417" }} onDone={() => setPreview(null)} />}
      {preview?.kind === "quest" && <QuestFilm name="Preview" preview onClose={() => setPreview(null)} />}
      {preview?.kind === "rank" && <RankUp tier={preview.tier} name="Preview" profile={null}
        reward={(info?.gems.per_rank[preview.tier.key] ?? 0) + (preview.tier.key === "legendary" ? 0 : info?.gems.per_level ?? 10)} onClose={() => setPreview(null)} />}
      {preview?.kind === "friends" && <FriendIntro preview onDone={() => setPreview(null)} data={{ id: "p", title: "Darood together", dhikr: "Darood Sharif", prizes: [100, 60, 30],
        me: { id: "me", name: "You", avatar: "lion" }, friends: [{ id: "f", name: "Your friend", avatar: "fox" }],
        everyone: ["tiger", "cat", "fox", "panda", "bunny", "owl"].map((a, i) => ({ id: String(i), name: a, avatar: a })) }} />}
      {preview?.kind === "streak" && <StreakMilestone days={preview.days} name="Preview" onDone={() => setPreview(null)} />}
      {preview?.kind === "chest" && <GemReward amount={45} chest jewel="#e3214a" title="Daily streak chest · preview" onDone={() => setPreview(null)} />}
      {preview?.kind === "gems" && <GemReward amount={20} title="Day complete! · preview" onDone={() => setPreview(null)} />}
      {preview?.kind === "achievement" && <GemReward amount={100} title="Achievement · preview" onDone={() => setPreview(null)} />}
      {preview?.kind === "win" && <GemReward amount={100} chest jewel="#ffd24a" title="🥇 1st place · preview" sound="event-win" onDone={() => setPreview(null)} />}
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}
