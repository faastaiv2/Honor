import { Link } from "react-router-dom";
import { Fragment, useEffect, useMemo, useState } from "react";
import RankIcon from "../lib/RankIcon";
import Gem from "../lib/Gem";
import { api, ApiError, type Profile, type ShopItem, type TodayInfo } from "../api";
import Avatar from "../lib/Avatar";
import Medal from "../lib/Medal";
import Brazier from "../lib/Brazier";
import RarityBadge from "../lib/RarityBadge";
import ThemePreview from "../lib/ThemePreview";
import PurchaseShow, { rarityOf } from "../lib/PurchaseShow";
import SaverBuy from "../lib/SaverBuy";
import FreezeBuy from "../lib/FreezeBuy";
import SaverIcon from "../lib/SaverIcon";
import NameStudio from "../lib/NameStudio";
import GoalLadder from "../lib/GoalLadder";
import GoalPicker, { type PickPic, type Rarity } from "../lib/GoalPicker";
import { notifyChanged, useToast } from "../lib/events";
import { markSeen, newItems, type ShopKind } from "../lib/shopNew";

/**
 * Avatar: the dressing room and shop. Your character stands on a glowing stage; tap anything to try it on
 * (themes colour the whole app for a moment). The bar at the bottom says what to do: wear it, buy it, earn it,
 * or which rank unlocks it. Red dots mark what's new: just added, just unlocked, or just affordable.
 */
type Kind = Exclude<ShopKind, "name">;
const TABS: { kind: Kind; label: string; icon: string }[] = [
  { kind: "avatar", label: "Pictures", icon: "🖼️" }, { kind: "frame", label: "Frames", icon: "🏵️" }, { kind: "theme", label: "Themes", icon: "🎨" },
];
const RARITY = [
  { key: "common", name: "Common", icon: "⚪" },
  { key: "rare", name: "Rare", icon: "🔷" },
  { key: "epic", name: "Epic", icon: "🟣" },
  { key: "legendary", name: "Legendary", icon: "🌟" },
];

export default function ProfilePage({ info }: { info: TodayInfo | null }) {
  const [p, setP] = useState<Profile | null>(null);
  const [tab, setTab] = useState<Kind>("avatar");
  const [nameTab, setNameTab] = useState(false);
  const [powerTab, setPowerTab] = useState(false); // the Power-ups shelf (Streak Freeze, Task Saver)
  const [error, setError] = useState("");
  const [toast, setToast] = useToast();
  const [sel, setSel] = useState<{ kind: Kind; item: ShopItem } | null>(null);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [picking, setPicking] = useState(false);
  const [freezeShow, setFreezeShow] = useState<{ have: number; max: number } | null>(null);
  const [saverShow, setSaverShow] = useState<{ have: number; max: number } | null>(null);
  const [bought, setBought] = useState<{ kind: Kind; item: ShopItem } | null>(null);
  // Opened from the "set your avatar" reminder: point at the pictures until one is on.
  const [guide, setGuide] = useState(() => new URLSearchParams(window.location.search).has("pick"));
  useEffect(() => {
    if (!guide || !p) return;
    const t = window.setTimeout(() => document.querySelector(".av-tabs")?.scrollIntoView({ behavior: "smooth", block: "start" }), 300);
    return () => clearTimeout(t);
  }, [guide, !!p]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { api.profile().then(setP).catch((e) => setError(e instanceof ApiError ? e.message : "Could not load your avatar")); }, []);
  // Which items are new; the open tab's dots clear after a moment (you've seen them).
  useEffect(() => { if (p) setFresh(newItems(p)); }, [p]);
  // No goals yet: the goal picker opens by itself when they come into the Shop (once per visit to the app).
  useEffect(() => {
    if (!p || p.goal_pick || p.goals?.some((g) => g.key)) return;
    try { if (sessionStorage.getItem("honor.goalAsk")) return; sessionStorage.setItem("honor.goalAsk", "1"); } catch { /* private mode */ }
    setPicking(true);
  }, [!!p]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!p) return;
    const t = window.setTimeout(() => markSeen(p, nameTab ? "name" : tab), 2500);
    return () => clearTimeout(t);
  }, [p, tab, nameTab]);

  // Trying on a theme colours the whole app until you stop or leave.
  const tryTheme = sel?.kind === "theme" ? sel.item.key : null;
  useEffect(() => {
    if (!tryTheme) return;
    const before = document.documentElement.dataset.skin;
    document.documentElement.dataset.skin = tryTheme;
    return () => { document.documentElement.dataset.skin = before; };
  }, [tryTheme]);

  async function use(kind: Kind, key: string, name: string) {
    try { setSel(null); if (kind === "avatar" && key) setGuide(false); setP(await api.saveProfile({ [kind]: key })); setError(""); setToast(`${name} is on ✨`); notifyChanged(); }
    catch (e) { setError(e instanceof ApiError ? e.message : "Could not save"); }
  }
  async function buy(kind: Kind, item: ShopItem) {
    try { setSel(null); setP(await api.buy(kind, item.key)); setError(""); setBought({ kind, item }); notifyChanged(); }
    catch (e) { setError(e instanceof ApiError ? e.message : "Could not buy"); }
  }

  const sorted = useMemo(() => {
    if (!p) return { avatar: [], frame: [], theme: [] } as Record<Kind, ShopItem[]>;
    const rank = (it: ShopItem) => (it.rarity ? RARITY.findIndex((r) => r.key === it.rarity) : 0);
    const group = (it: ShopItem) => (it.unlock ? 2 : it.price > 0 ? 1 : 0);
    const looks = (list: ShopItem[]) => [...list.filter((x) => x.price === 0), ...list.filter((x) => x.price > 0).sort((a, b) => a.price - b.price)];
    return {
      avatar: [...p.avatars].sort((a, b) => rank(a) - rank(b) || group(a) - group(b) || a.price - b.price),
      frame: looks(p.frames), theme: looks(p.themes),
    };
  }, [p]);

  if (!p) return <section className="card"><p className={error ? "err" : "note"}>{error || "Loading…"}</p></section>;

  const t = p.tier;
  const shamed = !!p.member.shamed;
  const mine = { avatar: (p.member.own_avatar ?? p.member.avatar) || "", frame: (p.member.own_frame ?? p.member.frame) || "plain", theme: p.member.theme || "white" };
  const look = {
    avatar: sel?.kind === "avatar" ? sel.item.key : p.member.avatar,
    frame: sel?.kind === "frame" ? sel.item.key : p.member.frame,
  };
  const newIn = (kind: ShopKind) => [...fresh].filter((k) => k.startsWith(`${kind}:`)).length;
  const items = sorted[tab];
  const nextMin = info?.tiers.find((x) => x.name === p.next?.name)?.min ?? null;
  const pct = p.legendary || !p.next || nextMin === null || t.min === null ? 100 : Math.max(6, Math.min(100, ((p.level - t.min) / (nextMin - t.min)) * 100));
  const owned = (kind: Kind) => sorted[kind].filter((x) => x.available).length;

  const pickPics: PickPic[] = (p?.avatars ?? []).filter((x) => x.price > 0 && !x.unlock && x.rarity).map((x) => ({ key: x.key, name: x.name, price: x.price, rarity: x.rarity as Rarity, owned: x.available }));
  const goalMap: Partial<Record<Rarity, string>> = Object.fromEntries((p?.goals ?? []).filter((g) => g.key).map((g) => [g.rarity, g.key!]));


  /** What the selected item lets you do. */
  const action = (kind: Kind, it: ShopItem) => {
    const lockedLook = shamed && kind !== "theme";
    if (mine[kind] === it.key) return <span className="av-act on">✓ Wearing</span>;
    if (it.available) return lockedLook ? <span className="av-act off">🔒 Locked on the Pillar</span>
      : <button className="av-act wear" onClick={() => use(kind, it.key, it.name)}>Wear it</button>;
    if (it.unlock) return <Link className={`shop-ach t-${it.unlock.tier ?? "bronze"}`} to={`/achievements?a=${encodeURIComponent(it.unlock.key)}`}>
      <Medal icon={it.unlock.icon ?? "star"} tier={it.unlock.tier ?? "bronze"} size={22} /><span><small>Earn</small><b className={it.unlock.name === "???" ? "ax-secret" : undefined}>{it.unlock.name}</b></span><i aria-hidden="true">›</i></Link>;
    if (it.price > 0) return p.gems.balance >= it.price
      ? <button className="av-act buy" onClick={() => buy(kind, it)}>Buy · <Gem /> {it.price}</button>
      : <span className="av-act off"><Gem /> {it.price} · {it.price - p.gems.balance} more to go</span>;
    return <span className="av-act off">🔒 Unlocks at <RankIcon rank={it.tier?.key} /> {it.tier?.name}</span>;
  };

  return (
    <div className="av">
      {/* the dressing room */}
      <section className="av-stage page-hero" style={{ ["--tc" as string]: t.color }}>
        <div className="av-stage-light" aria-hidden="true" />
        <div className="av-hero">
          <div className="av-figure">
            <div className="av-glow" aria-hidden="true" />
            <Avatar avatar={look.avatar} color={t.color} frame={look.frame} size={96} />
            <div className="av-pedestal" aria-hidden="true" />
          </div>
          <div className="av-who">
            <h1>{p.member.name}</h1>
            <p className="av-rank"><RankIcon rank={t.key} /> {t.key === "member" ? "Member" : t.key === "low" ? "On the Pillar of Shame" : `${t.name} · ${p.label}`}</p>
            <div className="av-bar"><i style={{ width: `${pct}%` }} /></div>
            <p className="av-next">{p.next ? <>{p.next.needed} more to <RankIcon rank={p.next.name} /> {p.next.name}</> : p.legendary ? "You hold Legendary 👑" : "Top of the climb"}</p>
            <div className="av-chips">
              <span className="av-wallet"><Gem size={20} /> <b>{p.gems.balance}</b></span>
              <span><Brazier lit={p.streak > 0} size={18} /> {p.streak} day streak</span>
            </div>
          </div>
        </div>
        {sel && <p className="av-trying">Trying on: <b>{sel.item.name}</b></p>}
      </section>

      {shamed && (
        <div className="shame-lock" role="status">
          <span aria-hidden="true">👹</span>
          <div><b>Locked on the Pillar of Shame</b><p>Your picture and frame are locked until you finish all your tasks and climb back to Member. You can still change your theme and buy things.</p></div>
        </div>
      )}

      {(picking || p.goal_pick) && <GoalPicker pics={pickPics} start={goalMap}
        onClose={() => { setPicking(false); if (p.goal_pick) void api.setGoals({}, true).then(setP).catch(() => undefined); }}
        onFinish={async (g) => { try { setP(await api.setGoals(g as Record<string, string>, true)); setPicking(false); setToast("🎯 Your goals are set!"); } catch (e) { setError(e instanceof Error ? e.message : "Could not save your goals"); } }} />}
      {(p.sales_on ?? 0) > 0 && (
        <div className="sale-banner" role="status"><span aria-hidden="true">🏷️</span><b>Sale on now!</b><small>Look for the red tags</small></div>
      )}
      {/* the shop */}
      <div className="av-tabs" role="tablist" aria-label="Shop">
        {TABS.map((x) => (
          <button key={x.kind} role="tab" aria-selected={!nameTab && !powerTab && tab === x.kind} className={`av-tab${!nameTab && !powerTab && tab === x.kind ? " on" : ""}`} onClick={() => { setTab(x.kind); setNameTab(false); setPowerTab(false); setSel(null); }}>
            <span className="av-tab-ico" aria-hidden="true">{x.icon}</span>
            <b>{x.label}</b>
            <small>{owned(x.kind)}/{sorted[x.kind].length}</small>
            {newIn(x.kind) > 0 && <i className="red-dot" aria-label={`${newIn(x.kind)} new`} />}
          </button>
        ))}
        {p.name_styles && (
          <button role="tab" aria-selected={nameTab && !powerTab} className={`av-tab${nameTab && !powerTab ? " on" : ""}`} onClick={() => { setNameTab(true); setPowerTab(false); setSel(null); }}>
            <span className="av-tab-ico" aria-hidden="true">✨</span>
            <b>Name style</b>
            <small>{p.name_styles.filter((x) => x.owned).length}/{p.name_styles.length}</small>
            {newIn("name") > 0 && <i className="red-dot" aria-label={`${newIn("name")} new`} />}
          </button>
        )}
        {(p.streak_info || p.saver_price !== undefined) && (
          <button role="tab" aria-selected={powerTab} className={`av-tab pu-tab${powerTab ? " on" : ""}`} onClick={() => { setPowerTab(true); setSel(null); }}>
            <span className="av-tab-ico" aria-hidden="true">⚡</span>
            <b>Power-ups</b>
            <small>{(p.streak_info?.freezes ?? 0) + (p.savers ?? 0)} owned</small>
          </button>
        )}
      </div>
      {powerTab && <>
      {(p.streak_info || p.saver_price !== undefined) && (
        <section className="pu" aria-label="Power-ups">
          <p className="pu-intro">Power-ups protect your streak and your tasks. Buy them now, they wait until you need them.</p>
          <div className="pu-grid">
            {p.streak_info && (() => { const si = p.streak_info, full = si.freezes >= si.freeze_max; return (
              <div className="pu-card pu-freeze">
                {si.freeze_was && si.freeze_was > si.freeze_price && <span className="sale-tag">−{Math.round(100 - si.freeze_price * 100 / si.freeze_was)}%</span>}
                <span className="pu-ico" aria-hidden="true">❄️</span>
                <b className="pu-name">Streak Freeze</b>
                <p className="pu-say">Keeps your streak alive on a weekday you couldn't finish.</p>
                <span className="pu-pips" aria-label={`You have ${si.freezes} of ${si.freeze_max}`}>
                  {Array.from({ length: si.freeze_max }, (_, i) => <i key={i} className={i < si.freezes ? "on" : ""} />)}
                  <small>{si.freezes}/{si.freeze_max}</small>
                </span>
                <button className="pu-buy" disabled={full || p.gems.balance < si.freeze_price}
                  onClick={async () => { try { const np = await api.buyFreeze(); setP(np); setFreezeShow({ have: np.streak_info?.freezes ?? 1, max: np.streak_info?.freeze_max ?? 2 }); notifyChanged(); } catch (e) { setError(e instanceof Error ? e.message : "Could not buy it"); } }}>
                  {full ? "Full" : <>{si.freeze_was && si.freeze_was > si.freeze_price && <s className="sale-was">{si.freeze_was}</s>}{si.freeze_price} <Gem /></>}</button>
              </div>); })()}
            {p.saver_price !== undefined && (() => { const have = p.savers ?? 0, max = p.saver_max ?? 3, full = have >= max; return (
              <div className="pu-card pu-saver">
                {p.saver_was && p.saver_was > (p.saver_price ?? 0) && <span className="sale-tag">−{Math.round(100 - (p.saver_price ?? 0) * 100 / p.saver_was)}%</span>}
                <span className="pu-ico" aria-hidden="true"><SaverIcon size={40} /></span>
                <b className="pu-name">Task Saver</b>
                <p className="pu-say">Counts a missed task as done, up to {p.saver_days} days back. Tap ⋯ next to it.</p>
                <span className="pu-pips" aria-label={`You have ${have} of ${max}`}>
                  {Array.from({ length: max }, (_, i) => <i key={i} className={i < have ? "on" : ""} />)}
                  <small>{have}/{max}</small>
                </span>
                <button className="pu-buy" disabled={full || p.gems.balance < (p.saver_price ?? 0)}
                  onClick={async () => { try { const np = await api.buySaver(); setP(np); setSaverShow({ have: np.savers ?? 1, max: np.saver_max ?? 3 }); notifyChanged(); } catch (e) { setError(e instanceof Error ? e.message : "Could not buy it"); } }}>
                  {full ? "Full" : <>{p.saver_was && p.saver_was > (p.saver_price ?? 0) && <s className="sale-was">{p.saver_was}</s>}{p.saver_price} <Gem /></>}</button>
              </div>); })()}
          </div>
        </section>
      )}
      </>}
      {!powerTab && !nameTab && tab === "avatar" && <>
      {p.goals?.some((g) => g.key) ? <GoalLadder compact goals={p.goals} balance={p.gems.balance} onChange={() => setPicking(true)} onBuy={(key) => { const it = p.avatars.find((x) => x.key === key); if (it) void buy("avatar", it); }} />
        : <button className="gl-hint" onClick={() => setPicking(true)}>🎯 <b>Pick your goals</b>: a picture to save for in each rarity</button>}
      </>}

      {guide && tab === "avatar" && !nameTab && !powerTab && (
        <div className="av-guide" role="status">
          <span className="av-guide-hand" aria-hidden="true">👇</span>
          <p>{sel?.kind === "avatar" && sel.item.available ? <>Nice pick! Now press <b>Wear it</b> ✨</>
            : <>Tap a picture with <b>Yours</b> on it to try it on, then press <b>Wear it</b>. Others you can buy with gems.</>}</p>
          <button aria-label="Close" onClick={() => setGuide(false)}>✕</button>
        </div>
      )}
      {!powerTab && nameTab && p.name_styles && <NameStudio p={p} setP={setP} setToast={setToast} setError={setError} fresh={fresh} />}
      {!nameTab && !powerTab && <section className={`av-shelf ${tab}${guide && tab === "avatar" ? " guiding" : ""}`}>
        {tab === "avatar" && (
          <button className={`av-item plain${!mine.avatar ? " on" : ""}`} disabled={shamed} onClick={() => use("avatar", "", "Plain picture")}>
            <span className="av-face">👤</span><span className="av-name">Plain</span>
            <span className="av-state">{!mine.avatar ? "✓ Wearing" : "Free"}</span>
          </button>
        )}
        {items.map((it, idx) => {
          const kind = tab;
          const head = kind === "avatar" && (idx === 0 || items[idx - 1].rarity !== it.rarity) ? RARITY.find((r) => r.key === it.rarity) : null;
          const inGroup = head ? items.filter((x) => x.rarity === it.rarity) : [];
          const isNew = fresh.has(`${kind}:${it.key}`);
          const wearing = mine[kind] === it.key;
          const chosen = sel?.kind === kind && sel.item.key === it.key;
          const state = wearing ? "✓ Wearing" : it.available ? "Yours" : it.unlock ? "🏅 Achievement" : it.price > 0 ? null : `🔒 ${it.tier?.name ?? ""}`;
          return (
            <Fragment key={it.key}>
              {head && (
                <div className={`av-rarity r-${head.key}`}>
                  <span aria-hidden="true">{head.icon}</span><b>{head.name}</b>
                  <small>{inGroup.filter((x) => x.available).length}/{inGroup.length} yours</small>
                </div>
              )}
              <button type="button" className={`av-item${wearing ? " on" : ""}${chosen ? " sel" : ""}${it.available ? " mine" : ""}${it.rarity ? ` r-${it.rarity}` : ""}${it.special ? " gf" : ""}`}
                onClick={() => setSel(chosen ? null : { kind, item: it })} aria-pressed={chosen} aria-label={it.name}>
                {isNew && <i className="red-dot" aria-label="New" />}
                {it.special === "godfather" && <span className="shop-tag gf">Godfather only</span>}
                {it.sale && !it.available && <span className="sale-tag">−{it.sale.pct}%</span>}
                <span className="av-face">
                  {kind === "frame" ? <Avatar avatar={mine.avatar} color={t.color} frame={it.key} size={60} />
                    : kind === "theme" ? <ThemePreview k={it.key} />
                    : <RarityBadge pic={it.key} rarity={it.rarity} locked={!it.available} size={84} />}
                </span>
                <span className="av-name">{it.name}</span>
                {state ? <span className={`av-state${wearing ? " on" : ""}`}>{state}</span>
                  : <span className={`av-price${p.gems.balance >= it.price ? " can" : ""}`}>{it.sale && <s className="sale-was">{it.sale.was}</s>}<Gem /> {it.price}</span>}
              </button>
            </Fragment>
          );
        })}
      </section>}

      {/* tap an item: it opens up big, with what you can do with it */}
      {sel && <>
        {sel.kind !== "theme" && <div className="avz-dim" onClick={() => setSel(null)} aria-hidden="true" />}
        <div className={`av-try av-zoom k-${sel.kind}${sel.item.rarity ? ` r-${sel.item.rarity}` : ""}`} role="dialog" aria-label={sel.item.name}>
          <button className="av-try-x" aria-label="Close" onClick={() => setSel(null)}>×</button>
          <div className="avz-art">
            {sel.kind === "theme" ? <ThemePreview k={sel.item.key} />
              : sel.kind === "frame" ? <Avatar avatar={mine.avatar} color={t.color} frame={sel.item.key} size={120} />
              : <RarityBadge pic={sel.item.key} rarity={sel.item.rarity} size={150} />}
          </div>
          <div className="avz-info">
            <b>{sel.item.name}</b>
            <small>{sel.kind === "avatar" ? `${sel.item.rarity ?? "picture"} picture` : sel.kind === "frame" ? "Frame" : "Theme · the app is wearing it now"}</small>
          </div>
          <div className="avz-acts">
            {action(sel.kind, sel.item)}
            {sel.kind === "avatar" && sel.item.rarity && !sel.item.available && !sel.item.unlock && sel.item.price > 0 && (goalMap[sel.item.rarity as Rarity] === sel.item.key
              ? <span className="av-goal on">🎯 Goal</span>
              : <button className="av-goal" onClick={async () => { try { setP(await api.setGoals({ [sel.item.rarity!]: sel.item.key })); setToast(`🎯 ${sel.item.name} is your ${sel.item.rarity} goal`); } catch (e) { setError(e instanceof Error ? e.message : "Could not set the goal"); } }}>🎯 Make it my goal</button>)}
          </div>
        </div>
      </>}
      {error && <p className="err" role="alert">{error}</p>}
      {bought && (() => {
        const { kind, item } = bought;
        const art = kind === "theme" ? <ThemePreview k={item.key} /> : kind === "frame" ? <Avatar avatar={mine.avatar} color={t.color} frame={item.key} size={84} />
          : <RarityBadge pic={item.key} rarity={item.rarity} size={96} />;
        const lockedLook = shamed && kind !== "theme";
        return <PurchaseShow rarity={rarityOf(item.rarity, item.price)} name={item.name} art={art}
          onWear={lockedLook ? undefined : () => { setBought(null); void use(kind, item.key, item.name); }}
          onClose={() => { setBought(null); setToast(`${item.name} is yours! −${item.price} gems`); }} />;
      })()}
      {freezeShow && <FreezeBuy have={freezeShow.have} max={freezeShow.max} streak={p.streak_info?.current ?? p.streak ?? 0} onDone={() => { setFreezeShow(null); setToast("❄️ Streak Freeze ready"); }} />}
      {saverShow && <SaverBuy have={saverShow.have} max={saverShow.max} onDone={() => { setSaverShow(null); setToast("⏰ Task Saver ready"); }} />}
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}
