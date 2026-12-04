import { createPortal } from "react-dom";
import Items from "./pages/Items";
import FirstRun from "./pages/FirstRun";
import HelpButton, { HelpDialog } from "./lib/Help";
import Avatar from "./lib/Avatar";
import ReportDialog from "./lib/ReportDialog";
import { lazy, Suspense, useEffect, useRef, useState, type ComponentType } from "react";
import { NavLink, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { api, type Profile, type TodayInfo } from "./api";
import { newItems, SHOP_NEW_EVENT } from "./lib/shopNew";
import { useAuth } from "./auth";
import { fmt } from "./lib/dates";
import { useChangeCounter } from "./lib/events";
import { warmSounds } from "./lib/sounds";
import Leaderboard from "./pages/Leaderboard";
import Guard from "./lib/Guard";
import { lastSeen, OnlineContext, startPresence, useOnline } from "./lib/presence";
import SignIn from "./pages/SignIn";
import Welcome from "./pages/Welcome";
import Today from "./pages/Today";
/** Load a page when first opened; if its file is gone (a new version was published), reload to the new version. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Page = { default: ComponentType<any> };
function lazyPage(load: () => Promise<Page>) {
  return lazy((): Promise<Page> => load().catch((err) => {
    const reload = (window as unknown as { __honorReload?: () => boolean }).__honorReload;
    if (reload?.()) return new Promise<Page>(() => undefined); // the page is reloading
    throw err;
  }));
}

// Pages a member doesn't need straight away load when first opened (a smaller first download).
const Events = lazyPage(() => import("./pages/Events"));
const FriendsPage = lazyPage(() => import("./pages/Friends"));
const AdminHome = lazyPage(() => import("./pages/AdminHome"));
const Achievements = lazyPage(() => import("./pages/Achievements"));
const Admin = lazyPage(() => import("./pages/Admin"));
const Inbox = lazyPage(() => import("./pages/Inbox"));
const Animations = lazyPage(() => import("./pages/Animations"));
const ProfilePage = lazyPage(() => import("./pages/Profile"));
const Benefits = lazyPage(() => import("./pages/Benefits"));
const Tasks = lazyPage(() => import("./pages/Tasks"));
const Report = lazyPage(() => import("./pages/Report"));
const NewsPage = lazyPage(() => import("./pages/News"));
const TestsPage = lazyPage(() => import("./pages/Tests"));


const PAGE_NAMES: Record<string, string> = { "/": "Today", "/leaderboard": "Leaderboard", "/achievements": "Achievements", "/news": "Community",
  "/events": "Events", "/friends": "Quests", "/report": "Weekly report", "/profile": "Shop", "/ranks": "Ranks" };

export default function App() {
  const { viewer, loading, signOut } = useAuth();
  const [info, setInfo] = useState<TodayInfo | null>(null);
  const changes = useChangeCounter();
  const { pathname } = useLocation();

  const [unread, setUnread] = useState(0);
  const [inbox, setInbox] = useState(0); // admin: unread Help messages
  useEffect(() => {
    if (!viewer?.is_admin) { setInbox(0); return; }
    if (pathname === "/inbox") { setInbox(0); return; }
    api.feedbackUnread().then((r) => setInbox(r.unread)).catch(() => undefined);
  }, [viewer, changes, pathname]);
  // A "New" label on Shop when the shop has something new (just added, unlocked or affordable).
  const [shopNew, setShopNew] = useState(0);
  const [achReady, setAchReady] = useState(0); // achievements unlocked and waiting to be collected
  const [look, setLook] = useState<{ avatar: string; frame: string; color: string } | null>(null); // member: their picture in the top corner
  const [more, setMore] = useState(false); // member: the "More" sheet over the bottom tab bar
  const [help, setHelp] = useState(false);
  const [meOpen, setMeOpen] = useState(false);
  const [reporting, setReporting] = useState(false); // member: the 🚩 Report form
  const [mePos, setMePos] = useState<{ top: number; right: number }>({ top: 72, right: 12 }); // member: the menu under their picture (Help, Sign out)
  useEffect(() => { setMore(false); setMeOpen(false); }, [pathname]);
  useEffect(() => {
    if (!viewer || viewer.is_admin) { setShopNew(0); setAchReady(0); return; }
    let prof: Profile | null = null;
    const count = () => { if (prof) setShopNew(newItems(prof).size); };
    api.profile().then((x) => { prof = x; count(); setAchReady(x.achievements_ready ?? 0); setLook({ avatar: x.member.avatar, frame: x.member.frame, color: x.tier.color }); }).catch(() => undefined);
    window.addEventListener(SHOP_NEW_EVENT, count);
    return () => window.removeEventListener(SHOP_NEW_EVENT, count);
  }, [viewer, changes]);
  // The online dot: members ping while really using the app; the admin sees who is online.
  const pathRef = useRef(pathname);
  pathRef.current = pathname;
  useEffect(() => {
    if (!viewer || viewer.is_admin) return;
    return startPresence(() => pathRef.current);
  }, [viewer]);
  const online = useOnline(!!viewer?.is_admin);
  const [showOnline, setShowOnline] = useState(false);
  const [names, setNames] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!viewer?.is_admin) return;
    api.signInList().then((ms) => setNames(Object.fromEntries(ms.map((m) => [m.id, m.name])))).catch(() => undefined);
  }, [viewer]);
  const [friendsNew, setFriendsNew] = useState(0); // member: a Friends quest to enter, or results to see
  useEffect(() => {
    if (!viewer || viewer.is_admin) { setFriendsNew(0); return; }
    api.friends().then((r) => setFriendsNew(r.items.filter((q) => q.mine && ((q.open && q.mine.count === null) || (q.closed && !q.mine.seen))).length)).catch(() => undefined);
  }, [viewer, changes, pathname]);
  useEffect(() => {
    if (!viewer || viewer.is_admin) { setUnread(0); return; }
    if (pathname === "/news") { setUnread(0); return; }
    api.news().then((n) => setUnread(n.unread)).catch(() => undefined);
  }, [viewer, changes, pathname]);

  useEffect(() => {
    // Download and decode the family's sounds in the background, so every animation's sound starts on time.
    if (viewer) { const t = window.setTimeout(() => { void warmSounds(); }, 1500); return () => window.clearTimeout(t); }
  }, [viewer]);

  useEffect(() => {
    if (!viewer) { setInfo(null); return; }
    api.today().then(setInfo).catch(() => undefined);
  }, [viewer, changes]);

  useEffect(() => {
    // White is the base look for everyone (sign-in, admin, new members); members can pick another theme.
    document.documentElement.dataset.skin = viewer ? info?.viewer.theme || "white" : "white";
    // Dark page or light page? The faint background pattern is gold on dark pages and soft green on light ones.
    const tone = () => requestAnimationFrame(() => {
      // The page behind everything is the theme's shading (styles.css .page-bg); only White is a light page.
      document.documentElement.dataset.page = document.documentElement.dataset.skin === "white" ? "light" : "dark";
      const m = getComputedStyle(document.body).backgroundColor.match(/[\d.]+/g);
      const lum = m ? (0.299 * +m[0] + 0.587 * +m[1] + 0.114 * +m[2]) / 255 : 1;
      document.documentElement.dataset.tone = lum < 0.45 ? "dark" : "light";
    });
    tone();
    // A theme being tried on in the Shop (or unlocked in a rank-up) changes the skin: follow it straight away.
    const watch = new MutationObserver(tone);
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ["data-skin"] });
    return () => watch.disconnect();
  }, [viewer, info, pathname]);

  if (loading) return <p className="band note">Loading…</p>;
  if (!viewer) return <SignIn key={pathname.startsWith("/admin") ? "admin" : "member"} admin={pathname.startsWith("/admin")} />;

  return (
    <>
      <header className="hero band">
        <div className="wrap">
          <div className="hgrid">
            <div>
              <h1>Honor <span>🏆</span></h1>
              <p className="sub">
                {info ? `${fmt(info.today, { weekday: "long", day: "numeric", month: "long", year: "numeric" })} · Day ${info.day_number}${info.weekend ? " · Weekend" : ""}` : " "}
              </p>
            </div>
            {!viewer.is_admin && (
              <span className="me-wrap">
                <button className="me-btn" aria-label="Your menu" aria-expanded={meOpen} onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  setMePos({ top: r.bottom + 8, right: Math.max(12, window.innerWidth - r.right) });
                  setMeOpen((x) => !x);
                }}>
                  <Avatar avatar={look?.avatar} frame={look?.frame} color={look?.color ?? "#e0a417"} size={44} />
                </button>
                {meOpen && createPortal(<>
                  <div className="me-dim" onClick={() => setMeOpen(false)} aria-hidden="true" />
                  <div className="me-menu" role="menu" style={mePos}>
                    <b className="me-name">{viewer.name}</b>
                    <NavLink to="/profile" role="menuitem"><i aria-hidden="true">🛍️</i>My picture &amp; Shop</NavLink>
                    <button role="menuitem" onClick={() => { setMeOpen(false); setHelp(true); }}><i aria-hidden="true">❓</i>Help</button>
                    <button role="menuitem" onClick={() => { setMeOpen(false); setReporting(true); }}><i aria-hidden="true">🚩</i>Report someone</button>
                    <button role="menuitem" className="bt-out" onClick={signOut}><i aria-hidden="true">🚪</i>Sign out</button>
                  </div>
                </>, document.body)}
              </span>
            )}
            {info && !viewer.is_admin && info.bonus.on === true && (
              <div className="asma">
                <span className="ar">{info.bonus.dhikr}</span>
                <small>Today's quest bonus · {info.bonus.count} · +1 Honor</small>
              </div>
            )}
          </div>
          {!viewer.is_admin && (
            <nav className="tabs scroll mtop" aria-label="Sections">
              <NavLink to="/" end>☀️ Today</NavLink>
              <NavLink to="/leaderboard">🏅 Leaderboard</NavLink>
              <NavLink to="/news">💬 Community{unread > 0 && <span className="nbadge" aria-label={`${unread} new`}>{unread}</span>}</NavLink>
              <NavLink to="/achievements">🏆 Achievements{achReady > 0 && <span className="nbadge" aria-label={`${achReady} ready to collect`}>{achReady}</span>}</NavLink>
              <NavLink to="/events">🎨 Events</NavLink>
              <NavLink to="/friends">🤝 Quests{friendsNew > 0 && <i className="red-dot" aria-label="Something new" />}</NavLink>
              <NavLink to="/ranks">🪜 Ranks</NavLink>
              <NavLink to="/profile">🛍️ Shop{shopNew > 0 && <i className="red-dot" aria-label="Something new" />}</NavLink>
            </nav>
          )}
          {viewer.is_admin && <nav className="tabs scroll" aria-label="Sections">
            <NavLink to="/" end>Today</NavLink>
            {!viewer.is_admin && <NavLink to="/leaderboard">Leaderboard</NavLink>}
            {!viewer.is_admin && <NavLink to="/achievements">Achievements{achReady > 0 && <i className="red-dot" aria-label={`${achReady} ready to collect`} />}</NavLink>}
            <NavLink to="/news">Community{unread > 0 && <span className="nbadge" aria-label={`${unread} new`}>{unread}</span>}</NavLink>
            <NavLink to="/events">Events</NavLink>
            <NavLink to="/friends">Quests</NavLink>
            {!viewer.is_admin && <NavLink to="/profile">Shop{shopNew > 0 && <i className="red-dot" aria-label="Something new" />}</NavLink>}
            <NavLink to="/ranks">Ranks</NavLink>
            {viewer.is_admin && <NavLink to="/tasks">Tasks</NavLink>}
            {viewer.is_admin && <NavLink to="/report">Report</NavLink>}
            {viewer.is_admin && <NavLink to="/animations">Audio</NavLink>}
            {viewer.is_admin && <NavLink to="/tests">Animations</NavLink>}
            {viewer.is_admin && <NavLink to="/admin" end>Members</NavLink>}
            {viewer.is_admin && <NavLink to="/items">Items</NavLink>}
            <span className="who">{!viewer.is_admin && <span>{viewer.name}</span>}
              {viewer.is_admin && info && <button className="theme-toggle" aria-label={info.viewer.theme === "dark" ? "Switch to the white theme" : "Switch to the dark theme"}
                title={info.viewer.theme === "dark" ? "White theme" : "Dark theme"}
                onClick={async () => {
                  const next = info.viewer.theme === "dark" ? "white" : "dark";
                  setInfo({ ...info, viewer: { ...info.viewer, theme: next } });
                  await api.setAdminTheme(next).catch(() => undefined);
                }}>{info.viewer.theme === "dark" ? "☀️" : "🌙"}</button>}
              {viewer.is_admin && (
                <span className="onl-wrap">
                  <button className="onl-btn" aria-expanded={showOnline} onClick={() => setShowOnline((x) => !x)} title="Who is using the app right now">
                    <i className={`onl-dot${Object.values(online).some((o) => o.online) ? " on" : ""}`} aria-hidden="true" />
                    {Object.values(online).filter((o) => o.online).length}<span className="sr-only"> online</span>
                  </button>
                  {showOnline && (
                    <div className="onl-pop" role="dialog" aria-label="Who is online">
                      <b>Online now</b>
                      <ul>
                        {Object.entries(online).sort((a, b) => Number(b[1].online) - Number(a[1].online) || (b[1].at ?? "").localeCompare(a[1].at ?? "")).map(([id, o]) => (
                          <li key={id}><i className={`onl-dot${o.online ? " on" : ""}`} aria-hidden="true" /><span>{names[id] ?? "…"}</span>
                            <small>{o.online ? `on ${PAGE_NAMES[o.page] ?? "the app"}` : `last seen ${lastSeen(o.at)}`}</small></li>
                        ))}
                      </ul>
                      <p className="note">Green only while they are really using it: the app in view and touched in the last minute.</p>
                    </div>
                  )}
                </span>
              )}
              {viewer.is_admin
                ? <NavLink to="/inbox" className="inbox-btn" aria-label={`Inbox${inbox ? `, ${inbox} new` : ""}`} title="Inbox: Help messages">📬{inbox > 0 && <i className="nbadge">{inbox}</i>}</NavLink>
                : <HelpButton />}
              <button onClick={signOut}>Sign out</button></span>
          </nav>}
        </div>
      </header>
      <div className="page-bg" aria-hidden="true" />
      {!viewer.is_admin && <FirstRun />}
      {!viewer.is_admin && <>
        {more && <div className="bt-dim" onClick={() => setMore(false)} aria-hidden="true" />}
        {more && (
          <div className="bt-sheet" role="dialog" aria-label="More">
            <NavLink to="/achievements"><i aria-hidden="true">🏆</i>Achievements{achReady > 0 && <span className="bt-count">{achReady} ready</span>}</NavLink>
            <NavLink to="/events"><i aria-hidden="true">🎨</i>Events</NavLink>
            <NavLink to="/friends"><i aria-hidden="true">🤝</i>Quests{friendsNew > 0 && <em className="red-dot" aria-label="Something new" />}</NavLink>
            <NavLink to="/ranks"><i aria-hidden="true">🪜</i>Ranks</NavLink>
          </div>
        )}
        <nav className="btabs" aria-label="Sections">
          <NavLink to="/" end><i aria-hidden="true">☀️</i>Today</NavLink>
          <NavLink to="/leaderboard"><i aria-hidden="true">🏅</i>Leaderboard</NavLink>
          <NavLink to="/news"><i aria-hidden="true">💬</i>Community{unread > 0 && <b className="bt-badge" aria-label={`${unread} new`}>{unread}</b>}</NavLink>
          <NavLink to="/profile"><i aria-hidden="true">🛍️</i>Shop{shopNew > 0 && <b className="bt-badge new" aria-label="Something new">New</b>}</NavLink>
          <button className={`${more || ["/ranks", "/achievements", "/events", "/friends"].includes(pathname) ? " active" : ""}`} aria-expanded={more} onClick={() => setMore((x) => !x)}>
            <i aria-hidden="true">☰</i>More{(achReady > 0 || friendsNew > 0) && <b className="bt-badge dot" aria-label="Something new" />}
          </button>
        </nav>
        {help && <HelpDialog onClose={() => setHelp(false)} />}
        {reporting && <ReportDialog meId={viewer.id} onClose={() => setReporting(false)} />}
      </>}
      <main className={`band${viewer.is_admin ? "" : " with-btabs"}`}>
        <div className="wrap">
          <Guard name="This page">
          <Suspense fallback={<p className="note page-loading">Loading…</p>}>
          <OnlineContext.Provider value={online}>
          <Routes>
            <Route path="/" element={viewer.is_admin
              ? <div className="main"><AdminHome info={info} /><Leaderboard info={info} /></div>
              : <div className="home"><Welcome info={info} /><Today info={info} /></div>} />
            <Route path="/leaderboard" element={<Leaderboard info={info} full />} />
            <Route path="/history" element={<Navigate to={viewer.is_admin ? "/report" : "/profile"} replace />} />
            <Route path="/profile" element={viewer.is_admin ? <Navigate to="/admin" /> : <ProfilePage info={info} />} />
            <Route path="/animations" element={viewer.is_admin ? <Animations info={info} /> : <Navigate to="/" />} />
            <Route path="/ranks" element={<Benefits info={info} />} />
            <Route path="/benefits" element={<Navigate to="/ranks" />} />
            <Route path="/events" element={<Events />} />
            <Route path="/friends" element={<FriendsPage />} />
            <Route path="/polls" element={<Navigate to="/news" />} />
            <Route path="/legendary" element={<Navigate to="/ranks?rank=quest" />} />
            <Route path="/news" element={<NewsPage admin={viewer.is_admin} />} />
            <Route path="/achievements" element={viewer.is_admin ? <Navigate to="/" /> : <Achievements />} />
            <Route path="/rules" element={<Navigate to="/ranks" />} />
            <Route path="/admin" element={viewer.is_admin ? <Admin info={info} /> : <Navigate to="/" />} />
            <Route path="/items" element={viewer.is_admin ? <Items /> : <Navigate to="/" />} />
            <Route path="/inbox" element={viewer.is_admin ? <Inbox /> : <Navigate to="/" />} />
            <Route path="/tests" element={viewer.is_admin ? <TestsPage /> : <Navigate to="/" />} />
            <Route path="/tasks" element={viewer.is_admin ? <Tasks /> : <Navigate to="/" />} />
            <Route path="/report" element={viewer.is_admin ? <Report /> : <Navigate to="/" />} />
            <Route path="*" element={<Navigate to="/" />} />
          </Routes>
          </OnlineContext.Provider>
          </Suspense>
          </Guard>
        </div>
      </main>
    </>
  );
}
