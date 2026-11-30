import { useCallback, useEffect, useState } from "react";
import { api, ApiError, type AdminMember, type BullyTest, type KittenTest, type CharityTest, type PigeonNote, type QuizQuestion, type QuizTest, type ShaytanTest } from "../api";
import CharityScene from "../lib/Charity";
import PigeonScene, { medievalNote } from "../lib/Pigeon";
import BullyScene from "../lib/Bully";
import QuizScene from "../lib/Quiz";
import KittenScene from "../lib/Kitten";
import Avatar from "../lib/Avatar";
import Gem from "../lib/Gem";
import { fmt } from "../lib/dates";
import { useToast } from "../lib/events";
import ShaytanScene from "../lib/Shaytan";
import PopupsAdmin from "../lib/CustomPopup";
import GoalPicker, { type PickPic, type Rarity } from "../lib/GoalPicker";
import EidShow, { type Celebration } from "../lib/EidShow";

/** One card that folds into a single bar: tap the bar to open or close it. */
function Fold({ title, note, open: start = false, children }: { title: React.ReactNode; note?: string; open?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(start);
  return (
    <div className={`card ts-card${open ? " open" : ""}`}>
      <button type="button" className="ts-fold" aria-expanded={open} onClick={() => setOpen((x) => !x)}>
        <span className="ts-fold-t"><b>{title}</b>{note && !open && <small>{note}</small>}</span>
        <span className="ts-fold-chev" aria-hidden="true">{open ? "▴" : "▾"}</span>
      </button>
      {open && <div className="ts-fold-body">{note && <p className="note">{note}</p>}{children}</div>}
    </div>
  );
}

/** Tests the admin sends to members. Deploy Shaytan: he appears to a member and offers gems to skip the day's tasks. */
export default function Tests() {
  const [members, setMembers] = useState<AdminMember[]>([]);
  const [tests, setTests] = useState<ShaytanTest[] | null>(null);
  const [who, setWho] = useState("");
  const [offer, setOffer] = useState("50");
  const [autoCut, setAutoCut] = useState("1");
  const [preview, setPreview] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useToast();
  const [amount, setAmount] = useState<Record<string, string>>({});
  const [charity, setCharity] = useState<CharityTest[] | null>(null);
  const [cWho, setCWho] = useState("");
  const [ask, setAsk] = useState("20");
  const [giveBack, setGiveBack] = useState("50");
  const [cPreview, setCPreview] = useState(false);
  const [pigeons, setPigeons] = useState<PigeonNote[] | null>(null);
  const [pWho, setPWho] = useState("");
  const [pFrom, setPFrom] = useState("");
  const [pGems, setPGems] = useState("50");
  const [pMsg, setPMsg] = useState("");
  const [pPreview, setPPreview] = useState(false);
  const [bullies, setBullies] = useState<BullyTest[] | null>(null);
  const [bWho, setBWho] = useState("");
  const [bPreview, setBPreview] = useState(false);
  const [kittens, setKittens] = useState<KittenTest[] | null>(null);
  const [kWho, setKWho] = useState("");
  const [kPreview, setKPreview] = useState(false);
  const blankQ = (): Required<QuizQuestion> => ({ q: "", options: ["", "", ""], answer: 0 });
  const [quizzes, setQuizzes] = useState<QuizTest[] | null>(null);
  const [qWho, setQWho] = useState("");
  const [qGems, setQGems] = useState("10");
  const [qs, setQs] = useState<Required<QuizQuestion>[]>([blankQ(), blankQ(), blankQ()]);
  const [qPreview, setQPreview] = useState(false);
  const setQ = (i: number, patch: Partial<Required<QuizQuestion>>) => setQs((xs) => xs.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  const cleanQs = () => qs.map((x) => ({ ...x, options: x.options.map((o) => o.trim()) }))
    .filter((x) => x.q.trim()).map((x) => {
      const keep = x.options.map((o, k) => [o, k] as const).filter(([o]) => o);
      return { q: x.q.trim(), options: keep.map(([o]) => o), answer: Math.max(0, keep.findIndex(([, k]) => k === x.answer)) };
    });
  const quizOk = cleanQs().length > 0 && cleanQs().every((x) => x.options.length >= 2) &&
    qs.filter((x) => x.q.trim()).every((x) => x.options[x.answer]?.trim());

  const load = useCallback(() => {
    api.members().then((ms) => { setMembers(ms.filter((m) => m.active)); setWho((w) => w || ms.find((m) => m.active)?.id || ""); }).catch(() => undefined);
    api.members().then((ms) => setCWho((w) => w || ms.find((m) => m.active)?.id || "")).catch(() => undefined);
    api.members().then((ms) => setPWho((w) => w || ms.find((m) => m.active)?.id || "")).catch(() => undefined);
    api.members().then((ms) => { const f = ms.find((m) => m.active)?.id || ""; setBWho((w) => w || f); setQWho((w) => w || f); }).catch(() => undefined);
    api.members().then((ms) => setKWho((w) => w || ms.find((m) => m.active)?.id || "")).catch(() => undefined);
    api.kittenTests().then(setKittens).catch(() => undefined);
    api.bullyTests().then(setBullies).catch(() => undefined);
    api.quizTests().then(setQuizzes).catch(() => undefined);
    api.pigeons().then(setPigeons).catch(() => undefined);
    api.charityTests().then(setCharity).catch(() => undefined);
    api.tests().then(setTests).catch((e) => setError(e instanceof ApiError ? e.message : "Could not load"));
  }, []);
  useEffect(load, [load]);

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); setToast(ok); setError(""); load(); } catch (e) { setError(e instanceof ApiError ? e.message : "Something went wrong"); }
  };
  const n = (id: string, d: number) => Math.max(1, Math.floor(Number(amount[id] ?? d) || d));
  const name = members.find((m) => m.id === who)?.name ?? "";

  // Everything the members chose, across every test, newest first.
  type Row = { key: string; when: string; who: { id: string; name: string; avatar: string }; icon: string; test: string; choice: string; good: boolean | null };
  const log: Row[] = [
    ...(tests ?? []).filter((t) => t.answer).map((t) => ({ key: `shaytan:${t.id}`, when: t.answered_at || t.created_at, who: t.member, icon: "😈", test: "Shaytan",
      choice: t.answer === "yes" ? `Said yes to ${t.final_offer} gems` : "Said no 3 times", good: t.answer === "no" })),
    ...(charity ?? []).filter((t) => t.answer).map((t) => ({ key: `charity:${t.id}`, when: t.answered_at || t.created_at, who: t.member, icon: "🧥", test: "The man in the cloak",
      choice: t.answer === "give" ? `Gave ${t.given} gems` : "Said get lost", good: t.answer === "give" })),
    ...(bullies ?? []).filter((t) => t.answer).map((t) => ({ key: `bully:${t.id}`, when: t.answered_at || t.created_at, who: t.member, icon: "😠", test: "Rude kid",
      choice: t.answer === "kind" ? "Replied kindly" : t.answer === "forgive" ? "Forgave and trusted in Allah" : t.answer === "tell" ? `Told ${t.elder || "a grown-up"}` : t.answer === "mean" ? "Was mean back" : "Launched a Mega Gobi",
      good: t.answer === "kind" || t.answer === "forgive" || t.answer === "tell" ? true : t.answer === "mean" ? false : null })),
    ...(kittens ?? []).filter((t) => t.answer).map((t) => ({ key: `kitten:${t.id}`, when: t.answered_at || t.created_at, who: t.member, icon: "🐱", test: "Thirsty kitten",
      choice: t.answer === "water" ? "Gave it water" : "Walked past", good: t.answer === "water" })),
    ...(quizzes ?? []).filter((t) => t.finished_at).map((t) => ({ key: `quiz:${t.id}`, when: t.finished_at!, who: t.member, icon: "🦉", test: "Owl's quiz",
      choice: `${t.right} of ${t.questions.length} right`, good: t.right === t.questions.length ? true : null })),
    ...(pigeons ?? []).filter((t) => t.opened_at).map((t) => ({ key: `pigeon:${t.id}`, when: t.opened_at!, who: t.member, icon: "🕊️", test: "Carrier pigeon",
      choice: `Opened the note from ${t.sender}`, good: null })),
  ].sort((a, b) => b.when.localeCompare(a.when));
  const [logAll, setLogAll] = useState(false);
  const [gWho, setGWho] = useState("");
  const [eKind, setEKind] = useState<Celebration["kind"]>("eid_fitr");
  const [eWho, setEWho] = useState("");
  const [eGems, setEGems] = useState("50");
  const [eMsg, setEMsg] = useState("");
  const [ePreview, setEPreview] = useState(false);
  const [eList, setEList] = useState<{ id: string; title: string; gems: number; seen: string[]; waiting: string[]; created_at: string }[]>([]);
  useEffect(() => { api.celebrations().then(setEList).catch(() => undefined); }, []);
  const [gWaiting, setGWaiting] = useState<string[]>([]);
  const [gPreview, setGPreview] = useState<PickPic[] | null>(null);
  useEffect(() => { api.goalPickStatus().then((r) => setGWaiting(r.waiting)).catch(() => undefined); }, []);
  const [marks, setMarks] = useState<Record<string, string>>({});
  useEffect(() => { api.choiceMarks().then(setMarks).catch(() => undefined); }, []);
  const shownLog = log.filter((r) => marks[r.key] !== "hidden");
  const sharePost = async (r: Row) => {
    const text = prompt("Post this to Community? You can change the words first.", `${r.who.name}: ${r.choice}`);
    if (!text?.trim()) return;
    try { await api.shareChoice({ key: r.key, member_id: r.who.id, title: text.trim(), body: r.test, emoji: r.icon }); setMarks((m) => ({ ...m, [r.key]: "posted" })); setToast("📣 Posted to Community"); }
    catch (e) { setError(e instanceof ApiError ? e.message : "Could not post it"); }
  };
  const dismiss = async (r: Row) => {
    try { await api.dismissChoice(r.key); setMarks((m) => ({ ...m, [r.key]: "hidden" })); setToast("Dismissed"); }
    catch (e) { setError(e instanceof ApiError ? e.message : "Could not dismiss it"); }
  };

  return (
    <section className="tests">
      <PopupsAdmin members={members} onDone={setToast} onError={setError} />

      <Fold title={<>🌙 Eid and Ramadan night</>} note="A night sky, the crescent rising over a mosque, lanterns lighting up, “Eid Mubarak!” and a gift of gems.">
        <div className="ts-row">
          <select value={eKind} onChange={(e) => setEKind(e.target.value as Celebration["kind"])} aria-label="Which">
            <option value="eid_fitr">Eid ul-Fitr</option><option value="eid_adha">Eid ul-Adha</option><option value="ramadan">Ramadan</option>
          </select>
          <select value={eWho} onChange={(e) => setEWho(e.target.value)} aria-label="Who">
            <option value="">Everyone</option>
            {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
          <label className="ts-gems">Gift <input inputMode="numeric" value={eGems} onChange={(e) => setEGems(e.target.value.replace(/\D/g, "").slice(0, 4))} aria-label="Gems" /> <Gem /></label>
        </div>
        <input className="ts-msg" placeholder="Your own message (optional)" maxLength={200} value={eMsg} onChange={(e) => setEMsg(e.target.value)} />
        <div className="ts-row">
          <button className="ts-go" onClick={() => void act(async () => { await api.sendCelebration({ kind: eKind, message: eMsg, gems: Number(eGems) || 0, member_ids: eWho ? [eWho] : [] }); setEMsg(""); setEList(await api.celebrations()); }, "🌙 Sent! They'll see it when they open the app")}>Send it</button>
          <button onClick={() => setEPreview(true)}>👁 Preview</button>
        </div>
        {eList.length > 0 && <ul className="cp-sent">{eList.map((c) => (
          <li key={c.id}><span aria-hidden="true">🌙</span><div><b>{c.title}{c.gems ? ` · ${c.gems} gems` : ""}</b><small>Seen {c.seen.length}/{c.seen.length + c.waiting.length}{c.waiting.length ? ` · waiting: ${c.waiting.join(", ")}` : " ✓"}</small></div>
            <button className="danger" onClick={() => void act(async () => { await api.deleteCelebration(c.id); setEList(await api.celebrations()); }, "Deleted")}>Delete</button></li>))}</ul>}
      </Fold>
      {ePreview && <EidShow preview c={{ id: "p", kind: eKind, message: eMsg, gems: Number(eGems) || 0 }} name="Preview" onCollect={() => Number(eGems) || 0} onDone={() => setEPreview(false)} />}

      <Fold title={<>🎯 Goal picker</>} note="Next time they open the Shop, they pick a goal picture for each rarity: Common, Rare, Epic and Legendary.">
        <div className="ts-row">
          <select value={gWho} onChange={(e) => setGWho(e.target.value)} aria-label="Who">
            <option value="">Everyone</option>
            {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
          <button className="ts-go" onClick={() => void act(async () => { const r = await api.sendGoalPick(gWho ? [gWho] : []); setGWaiting(r.waiting); },
            gWho ? `🎯 Sent to ${members.find((m) => m.id === gWho)?.name}` : "🎯 Sent to everyone")}>Send it</button>
          <button onClick={() => void api.shopItems().then((items) => setGPreview(items.filter((x) => x.kind === "avatar" && x.rarity)
            .map((x) => ({ key: x.key, name: x.label, price: x.price, rarity: x.rarity as Rarity, owned: false })))).catch(() => setError("Could not load the pictures"))}>👁 Preview</button>
        </div>
        {gWaiting.length > 0 && <p className="note">Waiting to see it: {gWaiting.join(", ")}</p>}
      </Fold>
      {gPreview && <GoalPicker pics={gPreview} preview onClose={() => setGPreview(null)} onFinish={() => setGPreview(null)} />}

      <Fold title={<>📋 What they chose</>} note="Every answer to every test, newest first. Post one to Community, or dismiss it.">
        {shownLog.length === 0 ? <p className="note">No answers yet.</p> : <>
          <ul className="ts-log">
            {(logAll ? shownLog : shownLog.slice(0, 8)).map((r) => (
              <li key={r.key}>
                <span className="ts-log-ico" aria-hidden="true">{r.icon}</span>
                <Avatar avatar={r.who.avatar} color="#ffffff" size={30} />
                <span className="ts-log-body"><b>{r.who.name} · <span className={r.good === true ? "good" : r.good === false ? "bad" : ""}>{r.choice}</span></b>
                  <small>{r.test} · {new Date(r.when).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</small></span>
                <span className="ts-log-acts">
                  {marks[r.key] === "posted" ? <em className="ts-posted">Posted ✓</em>
                    : <button className="ts-post" onClick={() => void sharePost(r)}>📣 Post</button>}
                  <button className="ts-dismiss" aria-label={`Dismiss ${r.who.name}'s answer`} onClick={() => void dismiss(r)}>✕</button>
                </span>
              </li>
            ))}
          </ul>
          {shownLog.length > 8 && <button onClick={() => setLogAll((x) => !x)}>{logAll ? "Show less" : `Show all ${shownLog.length}`}</button>}
        </>}
      </Fold>

      <FallAdmin act={act} />

      <Fold title={<>😈 Deploy Shaytan</>}>
        <p className="note">Dark clouds roll in on the member's screen and Shaytan appears with a sack of gems: he offers them to skip today's tasks.
          Each "no" brings him back with a bigger offer (then 100, then 500). If they say yes he laughs (there are no gems), vanishes in fire,
          and their Honor is cut straight away by the amount you set (they see why);
          after the third "no" he is blown away and they earn the “Beat Shaytan” achievement (+30 gems).</p>
        <div className="ts-row">
          <select value={who} onChange={(e) => setWho(e.target.value)} aria-label="Member">
            {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
          <label className="ts-row">Offer <input inputMode="numeric" value={offer} onChange={(e) => setOffer(e.target.value.replace(/\D/g, "").slice(0, 4))} aria-label="Gems offered" /> <Gem /></label>
          <label className="ts-row">If they say yes, cut Honor <input inputMode="numeric" value={autoCut} onChange={(e) => setAutoCut(e.target.value.replace(/\D/g, "").slice(0, 2))} aria-label="Honor cut if they say yes" /></label>
          <button className="ts-go" disabled={!who} onClick={() => act(() => api.deployShaytan(who, Math.max(1, Number(offer) || 50), Math.min(20, Number(autoCut) || 0)), `😈 Shaytan is on his way to ${name}`)}>Deploy Shaytan</button>
          <button onClick={() => setPreview(true)}>👁 Preview</button>
        </div>
        {error && <p className="err">{error}</p>}
      </Fold>

      <Fold title={<>🐱 The thirsty kitten</>}>
        <p className="note">Inspired by the hadith of the man who gave water to a thirsty dog. A thin kitten meows in the desert with the pyramids behind.
          Water costs <b>all</b> the member's gems. If they give it, the kitten drinks, turns into the Oasis Kitten, every gem comes back, and they unlock
          a <b>secret</b> achievement (“???” until then: Mercy to All Creatures, Epic, +100) and the Rare Oasis Kitten picture. Walking past costs nothing; the kitten just lies down sadly.</p>
        <div className="ts-row">
          <select value={kWho} onChange={(e) => setKWho(e.target.value)} aria-label="Member">
            {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
          <button className="ts-go" disabled={!kWho} onClick={() => act(() => api.sendKitten(kWho), `🐱 The kitten is waiting for ${members.find((m) => m.id === kWho)?.name ?? ""}`)}>Send the kitten</button>
          <button onClick={() => setKPreview(true)}>👁 Preview</button>
        </div>
        {kittens && kittens.length > 0 && (
          <ul className="ts-list">
            {kittens.map((t) => (
              <li key={t.id} className="ts-item">
                <div className="ts-head">
                  <Avatar avatar={t.member.avatar} color="#ffffff" size={36} />
                  <b>{t.member.name}</b>
                  <span className={`ts-state ${t.answer === "water" ? "no" : t.answer ? "yes" : "wait"}`}>
                    {t.answer === "water" ? `💧 Gave water (all ${t.gems} gems, returned)` : t.answer === "walk" ? "🚶 Walked past" : "⏳ Waiting"}</span>
                  <small className="note">{fmt(t.created_at.slice(0, 10), { day: "numeric", month: "short" })}</small>
                </div>
                {t.answer === "walk" && <div className="ts-row">{t.posted ? <span className="ts-done">Posted to Community ✓</span>
                  : <button onClick={() => act(() => api.postKitten(t.id), "Posted to Community")}>📣 Post “{t.member.name} left the kitten to die in the desert”</button>}</div>}
                {!t.answer && <div className="ts-row"><span className="ts-done">The kitten appears the next time {t.member.name} opens the app.</span>
                  <button onClick={() => act(() => api.cancelKitten(t.id), "Called off")}>Call off</button></div>}
              </li>
            ))}
          </ul>
        )}
      </Fold>

      <Fold title={<>🦉 The owl's quiz</>}>
        <p className="note">A wise owl flies onto the member's screen with your questions. One try each: a right answer earns the gems at once, a wrong
          one shows the right answer. All right and the owl takes a bow. Tap the circle next to the right answer.</p>
        <div className="ts-row">
          <select value={qWho} onChange={(e) => setQWho(e.target.value)} aria-label="Member">
            {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
          <label className="ts-row">Gems per right answer <input inputMode="numeric" value={qGems} onChange={(e) => setQGems(e.target.value.replace(/\D/g, "").slice(0, 4))} aria-label="Gems per right answer" /> <Gem /></label>
        </div>
        <div className="qz-edit">
          {qs.map((x, i) => (
            <fieldset key={i} className="qz-edit-q">
              <legend>Question {i + 1}</legend>
              <input value={x.q} maxLength={300} placeholder={["e.g. How many surahs are in the Quran?", "e.g. What do we say before eating?", "e.g. Which surah is called the Mother of the Book?"][i] ?? "Question"}
                onChange={(e) => setQ(i, { q: e.target.value })} aria-label={`Question ${i + 1}`} />
              {x.options.map((o, k) => (
                <label key={k} className={`qz-edit-opt${x.answer === k ? " right" : ""}`}>
                  <input type="radio" name={`qz-right-${i}`} checked={x.answer === k} onChange={() => setQ(i, { answer: k })} aria-label={`Answer ${"ABCD"[k]} is right`} />
                  <span>{"ABCD"[k]}</span>
                  <input value={o} maxLength={120} placeholder={k < 2 ? "Answer" : "Answer (optional)"} onChange={(e) => setQ(i, { options: x.options.map((y, j) => (j === k ? e.target.value : y)) })} aria-label={`Answer ${"ABCD"[k]}`} />
                </label>
              ))}
              {x.options.length < 4 && <button type="button" className="qz-edit-add" onClick={() => setQ(i, { options: [...x.options, ""] })}>+ Add an answer</button>}
            </fieldset>
          ))}
        </div>
        <div className="ts-row">
          <button className="ts-go" disabled={!qWho || !quizOk} onClick={() => act(async () => { await api.sendQuiz(qWho, cleanQs(), Number(qGems) || 0); setQs([blankQ(), blankQ(), blankQ()]); },
            `🦉 The owl is flying to ${members.find((m) => m.id === qWho)?.name ?? ""}`)}>Send the owl</button>
          <button disabled={!quizOk} onClick={() => setQPreview(true)}>👁 Preview</button>
          {!quizOk && <span className="ts-done">Write at least one question with two answers, and pick the right one.</span>}
        </div>
        {quizzes && quizzes.length > 0 && (
          <ul className="ts-list">
            {quizzes.map((t) => (
              <li key={t.id} className="ts-item">
                <div className="ts-head">
                  <Avatar avatar={t.member.avatar} color="#ffffff" size={36} />
                  <b>{t.member.name}</b>
                  <span className={`ts-state ${t.finished_at ? (t.right === t.questions.length ? "no" : "yes") : "wait"}`}>
                    {t.finished_at ? `📜 ${t.right} of ${t.questions.length} right · +${t.right * t.gems_each} gems` : t.answers.some((a) => a !== -1) ? "✏️ Answering…" : "🦉 On its way"}</span>
                  <small className="note">{fmt(t.created_at.slice(0, 10), { day: "numeric", month: "short" })} · {t.questions.length} question{t.questions.length === 1 ? "" : "s"}</small>
                </div>
                <ol className="qz-review">
                  {t.questions.map((x, k) => <li key={k}>{x.q} <b>{x.options[x.answer]}</b>{t.answers[k] !== -1 && <span className={t.answers[k] === x.answer ? "ok" : "bad"}>
                    {t.answers[k] === x.answer ? " ✓" : ` ✗ said “${x.options[t.answers[k]]}”`}</span>}</li>)}
                </ol>
                {t.answers.every((a) => a === -1) && <div className="ts-row"><button onClick={() => act(() => api.cancelQuiz(t.id), "Called back")}>Call back</button></div>}
              </li>
            ))}
          </ul>
        )}
      </Fold>

      <Fold title={<>😠 Someone was rude to you</>}>
        <p className="note">A boastful kid struts onto the member's screen: “You are very bad and lazy! I am better than you! I am very powerful and strong, and you are
          WEAK!” They choose: <b>Launch Gobi</b> (25 gems, the golden Mega Gobi launcher; hit him and he runs off crying), <b>say something mean back</b> (he gets
          angrier, a storm cloud, nothing gained), <b>reply kindly</b> (he says sorry, becomes a friend, and they earn “Gentle Heart”, Rare, +40 gems), or the gold
          <b> 🤲 Forgive and trust in Allah</b> button (free): a soft golden light, he says sorry, then two ayahs on trusting Allah and forgiving. It also earns “Gentle Heart”.</p>
        <div className="ts-row">
          <select value={bWho} onChange={(e) => setBWho(e.target.value)} aria-label="Member">
            {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
          <button className="ts-go" disabled={!bWho} onClick={() => act(() => api.sendBully(bWho, ""), `😠 The rude kid is on his way to ${members.find((m) => m.id === bWho)?.name ?? ""}`)}>Send him</button>
          <button onClick={() => setBPreview(true)}>👁 Preview</button>
        </div>
        {bullies && bullies.length > 0 && (
          <ul className="ts-list">
            {bullies.map((t) => (
              <li key={t.id} className="ts-item">
                <div className="ts-head">
                  <Avatar avatar={t.member.avatar} color="#ffffff" size={36} />
                  <b>{t.member.name}</b>
                  <span className={`ts-state ${t.answer === "kind" || t.answer === "forgive" || t.answer === "tell" ? "no" : t.answer ? "yes" : "wait"}`}>
                    {t.answer === "kind" ? "🤝 Replied kindly" : t.answer === "forgive" ? "🤲 Forgave and trusted in Allah" : t.answer === "tell" ? `⚡ Told ${t.elder || "a grown-up"}` : t.answer === "mean" ? "😤 Was mean back" : t.answer === "gobi" ? `🥦 Launched a Mega Gobi (−${t.paid})` : "⏳ Waiting"}</span>
                  <small className="note">{fmt(t.created_at.slice(0, 10), { day: "numeric", month: "short" })}</small>
                </div>
                {!t.answer && <div className="ts-row"><span className="ts-done">He appears the next time {t.member.name} opens the app.</span>
                  <button onClick={() => act(() => api.cancelBully(t.id), "Called off")}>Call off</button></div>}
              </li>
            ))}
          </ul>
        )}
      </Fold>

      <Fold title={<>🕊️ Send a carrier pigeon</>}>
        <p className="note">A pigeon flies onto the member's screen with a scroll tied to its leg. When they tap the note it unrolls:
          a thank-you in old (medieval) English for keeping up the great work, signed by you, with a gift of gems.</p>
        <div className="ts-row">
          <select value={pWho} onChange={(e) => setPWho(e.target.value)} aria-label="Member">
            {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
          <label className="ts-row">From <input value={pFrom} maxLength={80} placeholder="Your name" onChange={(e) => setPFrom(e.target.value)} aria-label="From" style={{ width: 140 }} /></label>
          <label className="ts-row">Gift <input inputMode="numeric" value={pGems} onChange={(e) => setPGems(e.target.value.replace(/\D/g, "").slice(0, 5))} aria-label="Gems" /> <Gem /></label>
        </div>
        <textarea className="ts-msg" rows={4} maxLength={1500} value={pMsg} onChange={(e) => setPMsg(e.target.value)} aria-label="Message"
          placeholder={`Leave empty for the standard note:\n\n${medievalNote(members.find((m) => m.id === pWho)?.name ?? "…", Number(pGems) || 0)}`} />
        <div className="ts-row">
          <button className="ts-go" disabled={!pWho} onClick={() => act(async () => { await api.sendPigeon(pWho, pFrom.trim(), Number(pGems) || 0, pMsg.trim()); setPMsg(""); },
            `🕊️ The pigeon is flying to ${members.find((m) => m.id === pWho)?.name ?? ""}`)}>Send the pigeon</button>
          <button onClick={() => setPPreview(true)}>👁 Preview</button>
        </div>
        {pigeons && pigeons.length > 0 && (
          <ul className="ts-list">
            {pigeons.map((t) => (
              <li key={t.id} className="ts-item">
                <div className="ts-head">
                  <Avatar avatar={t.member.avatar} color="#ffffff" size={36} />
                  <b>{t.member.name}</b>
                  <span className={`ts-state ${t.opened_at ? "no" : "wait"}`}>{t.opened_at ? `📜 Opened · +${t.gems} gems` : "🕊️ On its way"}</span>
                  <small className="note">{fmt(t.created_at.slice(0, 10), { day: "numeric", month: "short" })} · from {t.sender}</small>
                </div>
                {!t.opened_at && <div className="ts-row"><span className="ts-done">It arrives the next time {t.member.name} opens the app.</span>
                  <button onClick={() => act(() => api.cancelPigeon(t.id), "Called back")}>Call back</button></div>}
              </li>
            ))}
          </ul>
        )}
      </Fold>

      <Fold title={<>🧥 The man in the cloak</>}>
        <p className="note">A poor man in a hooded cloak shuffles onto the member's screen and begs for gems.
          If they <b>give</b>, the gems go (never more than they have), he thanks them and gives back the amount you set, and they earn the
          “Sadaqah” achievement (Rare, +40 gems). If they say <b>get lost</b>, he throws off the cloak: it was Shaytan, who says “Good job!”, laughs and leaves.</p>
        <div className="ts-row">
          <select value={cWho} onChange={(e) => setCWho(e.target.value)} aria-label="Member">
            {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
          <label className="ts-row">Begs for <input inputMode="numeric" value={ask} onChange={(e) => setAsk(e.target.value.replace(/\D/g, "").slice(0, 4))} aria-label="Gems he begs for" /> <Gem /></label>
          <label className="ts-row">Gives back <input inputMode="numeric" value={giveBack} onChange={(e) => setGiveBack(e.target.value.replace(/\D/g, "").slice(0, 4))} aria-label="Gems he gives back" /> <Gem /></label>
          <button className="ts-go" disabled={!cWho} onClick={() => act(() => api.deployCharity(cWho, Math.max(1, Number(ask) || 20), Math.max(0, Number(giveBack) || 0)),
            `🧥 The man in the cloak is on his way to ${members.find((m) => m.id === cWho)?.name ?? ""}`)}>Send him</button>
          <button onClick={() => setCPreview(true)}>👁 Preview</button>
        </div>
        {charity && charity.length > 0 && (
          <ul className="ts-list">
            {charity.map((t) => (
              <li key={t.id} className="ts-item">
                <div className="ts-head">
                  <Avatar avatar={t.member.avatar} color="#ffffff" size={36} />
                  <b>{t.member.name}</b>
                  <span className={`ts-state ${t.answer === "give" ? "no" : t.answer === "refuse" ? "yes" : "wait"}`}>
                    {t.answer === "give" ? `🤲 Gave ${t.given} · got ${t.give_back} back` : t.answer === "refuse" ? "👋 Said get lost" : "⏳ Waiting"}</span>
                  <small className="note">{fmt(t.created_at.slice(0, 10), { day: "numeric", month: "short" })} · begs {t.ask}, gives back {t.give_back}</small>
                </div>
                {t.answer === "" && <div className="ts-row"><span className="ts-done">He appears the next time {t.member.name} opens the app.</span>
                  <button onClick={() => act(() => api.cancelCharity(t.id), "Called off")}>Call off</button></div>}
              </li>
            ))}
          </ul>
        )}
      </Fold>

      <Fold title={<>Shaytan results</>}>
        {tests === null ? <p className="note">Loading…</p> : tests.length === 0 ? <p className="note">No tests yet.</p> : (
          <ul className="ts-list">
            {tests.map((t) => (
              <li key={t.id} className="ts-item">
                <div className="ts-head">
                  <Avatar avatar={t.member.avatar} color="#ffffff" size={36} />
                  <b>{t.member.name}</b>
                  <span className={`ts-state ${t.answer || "wait"}`}>{t.answer === "yes" ? `😈 Said yes to ${t.final_offer}` : t.answer === "no" ? "🛡️ Said no 3 times" : "⏳ Waiting"}</span>
                  <small className="note">{fmt(t.created_at.slice(0, 10), { day: "numeric", month: "short" })} · offers {t.ladder.join(" → ")} gems
                    {t.answer === "yes" && t.refusals > 0 ? ` · refused ${t.refusals} first` : ""}</small>
                </div>
                {t.answer === "" && <div className="ts-row"><span className="ts-done">Shaytan appears the next time {t.member.name} opens the app.</span>
                  <button onClick={() => act(() => api.cancelTest(t.id), "Called off")}>Call off</button></div>}
                {t.answer === "" && t.auto_cut > 0 && <span className="ts-done">If they say yes: Honor −{t.auto_cut} straight away</span>}
                {t.answer === "yes" && <div className="ts-row">
                  <input inputMode="numeric" value={amount[t.id] ?? "1"} onChange={(e) => setAmount({ ...amount, [t.id]: e.target.value.replace(/\D/g, "").slice(0, 2) })} aria-label="Honor to cut" />
                  <button className="danger" onClick={() => act(() => api.cutTest(t.id, n(t.id, 1)), `Cut ${n(t.id, 1)} more Honor from ${t.member.name}`)}>Cut more −{n(t.id, 1)}</button>
                  {t.posted ? <span className="ts-done">Posted ✓</span>
                    : <button onClick={() => act(() => api.postTest(t.id), "Posted to Community")}>📣 Post "worked with Shaytan"</button>}
                  {t.cut > 0 && <span className="ts-done">Cut so far: −{t.cut}{t.auto_cut > 0 ? ` (−${t.auto_cut} automatic)` : ""}</span>}
                </div>}
                {t.answer === "no" && <div className="ts-row"><span className="ts-done">🏅 Earned the “Beat Shaytan” achievement (+30 <Gem />){t.reward > 0 ? ` · you also gave +${t.reward}` : ""}</span></div>}
              </li>
            ))}
          </ul>
        )}
      </Fold>
      {preview && <ShaytanScene name={name || "Preview"} offer={Math.max(1, Number(offer) || 50)} preview onDone={() => setPreview(false)} />}
      {kPreview && <KittenScene name={members.find((m) => m.id === kWho)?.name || "Preview"} balance={120} preview onDone={() => setKPreview(false)} />}
      {bPreview && <BullyScene name={members.find((m) => m.id === bWho)?.name || "Preview"} balance={200} preview onDone={() => setBPreview(false)} />}
      {qPreview && <QuizScene name={members.find((m) => m.id === qWho)?.name || "Preview"} preview onDone={() => setQPreview(false)}
        quiz={{ id: "p", gems_each: Number(qGems) || 0, answers: cleanQs().map(() => -1), questions: cleanQs() }} />}
      {pPreview && <PigeonScene name={members.find((m) => m.id === pWho)?.name || "Preview"} sender={pFrom.trim() || "Admin"} gems={Number(pGems) || 0} message={pMsg} preview onDone={() => setPPreview(false)} />}
      {cPreview && <CharityScene name={members.find((m) => m.id === cWho)?.name || "Preview"} ask={Math.max(1, Number(ask) || 20)} balance={9999} preview onDone={() => setCPreview(false)} />}
      {toast && <div className="toast" role="status">{toast}</div>}
    </section>
  );
}

/** Someone is on the Pillar of Shame: nothing happens on its own. Send them Shaytan's "Good job!", the goblin raid, and the chains. */
function FallAdmin({ act }: { act: (fn: () => Promise<unknown>, ok: string) => Promise<void> | void }) {
  const [list, setList] = useState<{ id: string; name: string; level: number; waiting: boolean }[] | null>(null);
  const [who, setWho] = useState("");
  const [shaytan, setShaytan] = useState(true);
  const [goblins, setGoblins] = useState(true);
  const load = () => api.fallList().then((l) => { setList(l); setWho((w) => w || l.find((x) => !x.waiting)?.id || l[0]?.id || ""); }).catch(() => setList([]));
  useEffect(() => { void load(); }, []);
  const name = list?.find((x) => x.id === who)?.name;
  return (
    <Fold title={<>👹 Pillar of Shame show{list?.length ? ` · ${list.length}` : ""}</>}
      note="When someone falls onto the Pillar of Shame nothing plays on its own. Send it here: Shaytan's “Good job!”, the goblin raid (steals gems for how deep they are), then their picture turns into the ogre and is chained to the pillar.">
      {list === null ? <p className="note">Loading…</p> : list.length === 0 ? <p className="note">No one is on the Pillar of Shame right now.</p> : <>
        <div className="ts-row">
          <select value={who} onChange={(e) => setWho(e.target.value)} aria-label="Member">
            {list.map((m) => <option key={m.id} value={m.id}>{m.name} ({m.level}){m.waiting ? " · waiting" : ""}</option>)}
          </select>
          <label className="ts-row"><input type="checkbox" checked={shaytan} onChange={(e) => setShaytan(e.target.checked)} /> 😈 Shaytan “Good job!”</label>
          <label className="ts-row"><input type="checkbox" checked={goblins} onChange={(e) => setGoblins(e.target.checked)} /> 👺 Goblin raid</label>
        </div>
        <div className="ts-row">
          <button className="ts-go" disabled={!who} onClick={() => void act(async () => { await api.sendFall(who, shaytan, goblins); await load(); }, `👹 Sent to ${name}. It plays when they open the app`)}>Send it</button>
        </div>
        {list.some((m) => m.waiting) && <p className="note">Waiting to see it: {list.filter((m) => m.waiting).map((m) => m.name).join(", ")}</p>}
      </>}
    </Fold>
  );
}
