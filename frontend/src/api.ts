// Empty in local testing (Vite proxies /api). In production the same server hosts the site and the API.
const BASE = (import.meta.env.VITE_API_URL ?? "").replace(/\/$/, "");
const TOKEN_KEY = "honor.token";

export interface Viewer { kind: "admin" | "member"; id: string; name: string; is_admin: boolean; theme?: string }
export interface SignInMember { id: string; name: string; avatar: string; frame: string; has_pin: boolean }
export interface Score { gain: number; bonus: number; cut: number; delta: number; done: number; of: number; weekend: boolean; excused: boolean }
export interface Tier { key: string; min: number | null; max: number | null; emoji: string; name: string; color: string; range: string; games: string; benefits: string; gems?: number; daily?: number;
  frame?: { key: string; name: string } | null; theme?: { key: string; name: string } | null;
  achievement?: { name: string; gems: number } | null }
export interface Week { number: number; start: string; days_left: number }
export interface Status {
  level: number; label: string; tier: Tier; legendary: boolean; banned: boolean; pending: number;
  quest: { active: boolean; start: string | null; days: number; broken_on: string | null };
  can_start_quest: boolean;
  next: { emoji: string; name: string; needed: number } | null;
}
export interface TodayInfo {
  today: string; day_number: number; weekend: boolean; week: Week;
  bonus: { count: string; dhikr: string; on?: boolean };
  rules: { cut_misses: number; score_from: string; timezone: string };
  tiers: Tier[]; avatars: string[]; viewer: Viewer; task_count: number;
  gems: { per_task: number; full_day: number; per_level: number; per_rank: Record<string, number> };
}
export interface ReportDay { date: string; state: "done" | "rest" | "freeze" | "missed" | "today" | "future" | "none"; notes: Record<string, string>; excuse: string; excused: Record<string, string> }
export interface ReportMember {
  member: { id: string; name: string; avatar: string; frame: string }; days: ReportDay[]; done: number; missed: number; honor: number;
  level: number; label: string; tier: { key: string; name: string; color: string }; streak: number; best_streak: number;
  gems_in: number; gems_out: number; bought: { item: string; price: number }[];
}
export interface WeeklyReport { week: { start: string; end: string; current: boolean; first: string }; members: ReportMember[] }
export interface ReportItem { id: string; member: { id: string; name: string }; reporter: string; what: string; what_label: string; note: string; day: string; status: "new" | "handled" | "dismissed" | "oath_broken"; created_at: string }
export interface TaskItem { key: string; label: string; done: boolean; fitness?: boolean; late?: boolean; next_day?: boolean; counted_today?: boolean; excused?: string | null; not_before?: string; link?: string; watched?: boolean; ask?: string; ask_alt?: string | null; note?: string; paused?: string; lighter?: { was: string; less: number; why: string } }
export interface DayView {
  member: { id: string; name: string }; date: string; today: string; weekend: boolean;
  pledge: TaskItem | null; groups: { name: string; tasks: TaskItem[] }[];
  bonus: { key: string; count: string; dhikr: string; done: boolean; honor?: boolean; gems?: number } | null;
  excuse: string; task_excuses: Record<string, string>; gems_today: number | null; periods: { name: string; end: string }[];
  score: Score; mode: "open" | "makeup" | "admin" | "locked" | "preview"; starts?: string; editable: boolean; excuse_editable: boolean;
  makeup_left: number; makeup_rule: string; before_scoring: boolean; status: Status; savers?: number; saver_ok?: boolean;
}
export interface BoardRow extends Status {
  rank: number; member: { id: string; name: string; avatar: string; frame: string; name_style?: string }; can_gobi?: boolean; gobi_hit?: boolean;
  today: Score; week_delta: number; is_me: boolean; streak?: number; excused_today?: { task: string; reason: string }[];
}
export type SaleTag = { pct: number; was: number; price: number; ends: string | null };
export interface PopupData { id: string; emoji: string; title: string; body: string; button: string; link: string; style: string; confetti: boolean; created_at?: string }
export interface ShopPrice { target: string; kind: string; key: string; label: string; default: number; price: number; group: string; rarity?: string }
export interface SaleInfo { id: string; target: string; label: string; percent: number; ends_at: string | null; announced: boolean }
export interface ShopItem { sale?: SaleTag; key: string; name: string; available: boolean; price: number; tier: Tier | null; rarity?: "common" | "rare" | "epic" | "legendary"; unlock?: { key: string; name: string; text: string; tier?: string; icon?: string }; special?: "godfather" }
export interface Profile extends Status {
  raid?: { stolen: number; shaytan?: boolean; goblins?: boolean } | null; avatar_nudge?: boolean; new_likes?: { names: string[]; count: number; likes: number; what: string } | null; shaytan?: ShaytanShow | null; charity?: { id: string; ask: number } | null; pigeon?: { id: string; sender: string; gems: number; message: string } | null;
  bully?: { id: string; price: number; tell_price?: number; elder?: string } | null; quiz?: QuizShow | null; kitten?: { id: string } | null; resolved?: { id: string; kind: "feature" | "bug"; text: string; reply: string; link?: string }[]; achievements_new?: { key: string; name: string; icon: string; tier: string; gems: number }[]; godfather?: { is: boolean; seen: boolean }; taken_today?: { name: string; gems: number }[]; gobi_today?: string[]; gobi_splat?: string[];
  member: { id: string; name: string; avatar: string; frame: string; theme: string; shamed?: boolean; own_avatar?: string; own_frame?: string };
  week_delta: number; streak: number;
  gems: { balance: number; earned: number; spent: number; claimed: number; today: number; from_tasks: number; from_levels: number };
  next_level_reward: { level: string; gems: number } | null;
  frames: ShopItem[]; themes: ShopItem[]; avatars: ShopItem[];
  celebrate: { tier: string; reward: number } | null; // a rank-up show not watched yet
  daily: { gems: number; claimed_today: boolean; available: boolean; step: number; resets: string; map: { day: number; gems: number; done: boolean; on: string | null }[] }; // the weekly treasure map
  streak_info: StreakInfo;
  name_style?: string; name_styles?: { key: string; name: string; price: number; owned: boolean; rank?: string | null; sale?: SaleTag }[];
  savers?: number; saver_price?: number; saver_was?: number; sale_news?: SaleInfo | null; popup?: PopupData | null;
  comeback?: boolean; perfect_week?: string | null; gifts?: { freeze?: number; saver?: number } | null;
  celebration?: { id: string; kind: "eid_fitr" | "eid_adha" | "ramadan"; message: string; gems: number } | null;
  art_results?: { id: string; title: string; day: string; places: { place: number; entry_id: string; art: string; gems: number; member_id: string; name: string; avatar: string; frame: string }[] } | null;
  goals?: { rarity: string; key: string | null; name?: string; price?: number; owned?: boolean; remaining?: number }[]; goal_pick?: boolean;
  goal?: { target: string; kind: "avatar" | "frame" | "theme" | "name"; key: string; name: string; price: number; remaining: number; rarity?: string } | null; sales_on?: number; saver_max?: number; saver_days?: number;
  friend_intro?: import("./lib/FriendIntro").FriendIntroData | null;
  event_news?: { id: string; title: string; prompt: string; utensil: string; open_day: string; opens: string; banner: string } | null;
  achievements_ready: number; event_win: { id: string; place: number; gems: number; day: string; title: string } | null; oath: boolean; oath_note: string; toured: boolean;
  week_days: { date: string; state: "done" | "open" | "missed" | "rest" | "excused" | "future" | "pre"; today: boolean }[];
}
export interface StreakInfo {
  current: number; best: number; start: string | null; alive_today: boolean;
  days: { date: string; state: "done" | "rest" | "freeze" | "missed" | "today" | "none" }[];
  next: { days: number; gems: number; left: number } | null;
  milestones: { days: number; gems: number; reached: boolean }[];
  freezes: number; freezes_used: number; freeze_price: number; freeze_was?: number; freeze_max: number;
  chests: { id: string; days: number; gems: number }[];
}
export interface Board { week: Week; rows: BoardRow[]; weekly: { member_id: string; week_delta: number }[] }
export interface History {
  dates: { date: string; weekend: boolean }[];
  rows: { member: { id: string; name: string }; cells: { state: string; delta?: number; done?: number; of?: number }[] }[];
}
export interface AdminMember { id: string; name: string; code: string; base_honor: number; has_pin: boolean; sort_order: number; active: boolean; avatar: string; early_ticks: number; godfather: boolean; avatar_nudge?: boolean; timezone?: string; goals?: { rarity: string; key: string; name: string; price: number; owned: boolean }[] }
export interface Adjustment { id: string; member_id: string; delta: number; note: string; created_at: string; created_by: string }
export interface TaskDef { key: string; label: string; group: string; fitness: boolean; next_day: boolean; not_before: string | null; links?: string[]; number_today: number | null; step: number; every: number; shown_today: string; shown_tomorrow: string;
  rank_step: number; min_rank: string; quest_number: number | null; on_quest: string; by_rank: { rank: string; label: string; number: number | null; set: boolean }[] }
export interface Achievement { key: string; secret?: boolean; name: string; text: string; group: string; icon: string; tier: string; gems: number; goal: number; progress: number; unlocked: boolean; claimed: boolean; picture?: { key: string; name: string }; theme?: { key: string; name: string } }
export interface Achievements { member: { id: string; name: string }; items: Achievement[]; unlocked: number; total: number }
export interface EventEntry { id: string; member: { id: string; name: string; avatar: string }; title: string; place: number | null; gems: number; day: string; effort?: boolean; anon?: boolean; mine?: boolean }
export interface ArtEvent {
  id: string; day: string; open_day: string; title: string; prompt: string; utensil?: string; opens: string; closes: string; prizes: Record<string, number>;
  fee: number; banner: string; banner_image: boolean; state: "upcoming" | "open" | "closed"; announced?: boolean;
}
export interface ArtEventIn {
  day: string; open_day: string; title: string; prompt: string; utensil: string; opens: string; closes: string; prize1: number; prize2: number; prize3: number;
  fee: number; banner: string; banner_image?: string | null;
}
export interface EventsInfo {
  today: string; clock: string; timezone: string; open: boolean; banners: string[]; event: ArtEvent | null; next: ArtEvent | null; upcoming: ArtEvent[];
  suggested_day: string; current: EventEntry[]; mine: EventEntry | null; past: (ArtEvent & { judged: boolean; entries: EventEntry[]; finalists?: string[]; vote_open?: boolean; votes?: number; my_vote?: string | null; tally?: Record<string, number> })[];
}
export interface PeriodIn { name: string; start: string; end: string | null; off: string[]; numbers: Record<string, number>; labels?: Record<string, string>; members: string[] }
export interface Period extends PeriodIn { id: string }
export interface News {
  id: string; kind: "post" | "picture" | "win" | "shaytan" | "achievement" | "kitten" | "streak" | "rankup" | "rankdown" | "choice"; title: string; body: string; emoji: string; pinned: boolean; author: string; created_at: string; new: boolean;
  data: { days?: number; rank?: string; avatar?: string; picture?: string; entry_id?: string; art?: string; event?: string; gems?: number; items?: { key: string; name: string; icon: string; tier: string; tier_name: string; gems: number }[] };
  member: { id: string; name: string; avatar: string; frame: string } | null;
  likes: number; liked: boolean; likers: string[];
  liker_looks?: { name: string; avatar: string; frame: string; parent: boolean }[];
  reactions?: Record<string, number>; my_reaction?: string;
}
export interface NewsIn { title: string; body: string; emoji: string; pinned: boolean }
export interface ShaytanTest { id: string; member: { id: string; name: string; avatar: string }; offer: number; answer: "" | "yes" | "no";
  answered_at: string | null; auto_cut: number; refusals: number; final_offer: number; ladder: number[]; cut: number; reward: number; posted: boolean; created_at: string }
export type ShaytanShow = { id: string; show: "offer"; offer: number; ladder: number[] } | { id: string; show: "cut"; levels: number } | { id: string; show: "reward"; gems: number };
export interface Settings { score_from: string; cut_misses: number; timezone: string; legendary_gems: number; quest_day_gems: number }
export interface PollItem { id: string; question: string; options: string[]; multi: boolean; anonymous: boolean; show_results: boolean;
  closed: boolean; created_at: string; mine: number[] | null; voters: number; counts: number[] | null; who?: string[][] }
export interface FriendPerson { id: string; name: string; avatar: string }
export interface FriendQuest { id: string; title: string; dhikr: string; prizes: number[]; closed: boolean; open: boolean; closes_at: string | null;
  launched: boolean; opens_at: string | null;
  created_at: string; entered: number; teams_total: number;
  teams: { id: string; members: FriendPerson[]; count: number | null; entered: boolean; place: number | null; gems: number; mine: boolean }[];
  mine?: { id: string; count: number | null; members: FriendPerson[]; place: number | null; gems: number; entered_by: string; seen: boolean } }
export interface Polls { items: PollItem[]; waiting: number }
export interface QuestInfo { prize: number; day_gems: number; goal: number;
  tasks: { key: string; label: string; group: string; quest_only: boolean }[];
  people: { id: string; name: string; avatar: string; state: "legendary" | "quest" | "ready"; days: number; level: number; since: string | null }[];
  me: { status: Status; level: number; goal: number } | null }

export interface CharityTest { id: string; member: { id: string; name: string; avatar: string }; ask: number; give_back: number;
  answer: "" | "give" | "refuse"; given: number; answered_at: string | null; created_at: string }
export interface PigeonNote { id: string; member: { id: string; name: string; avatar: string }; sender: string; gems: number; message: string;
  opened_at: string | null; created_at: string }
export interface QuizQuestion { q: string; options: string[]; answer?: number }
export interface QuizShow { id: string; gems_each: number; answers: number[]; questions: QuizQuestion[] }
export interface BullyTest { id: string; member: { id: string; name: string; avatar: string }; answer: "" | "gobi" | "mean" | "kind" | "forgive" | "tell"; paid: number; elder: string; answered_at: string | null; created_at: string }
export interface QuizTest { id: string; member: { id: string; name: string; avatar: string }; questions: Required<QuizQuestion>[]; gems_each: number; answers: number[];
  right: number; finished_at: string | null; created_at: string }
export interface KittenTest { id: string; member: { id: string; name: string; avatar: string }; answer: "" | "water" | "walk"; gems: number; posted: boolean; answered_at: string | null; created_at: string }
export interface FeedbackItem { id: string; kind: "feature" | "bug"; text: string; page: string; name: string; read: boolean; done: boolean; reply: string; link: string; created_at: string }

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export type RankSoundKey = `rankup-music-${"bronze" | "silver" | "gold" | "platinum" | "emerald" | "sapphire" | "ruby" | "diamond" | "obsidian" | "legendary"}`;
export type SoundKey = RankSoundKey | "quest-music" | "quest-thunder" | "quest-crack" | "rankup-music" | "chest" | "gems" | "gems-crack" | "collect" | "achievement" | "event-win" | "goblins" | "godfather"
  | "shaytan-arrive" | "shaytan-offer1" | "shaytan-offer2" | "shaytan-offer3" | "shaytan-grumble" | "shaytan-laugh" | "shaytan-goodjob" | "shaytan-flee" | "shaytan-cut" | "gobi-splat" | "charity-ask" | "charity-thanks" | "charity-reveal" | "pigeon-coo" | "pigeon-scroll" | "bully-taunt" | "bully-sorry" | "bully-cry" | "owl-hoot" | "quiz-right" | "quiz-wrong" | "kitten-meow" | "kitten-drink" | "kitten-pharaoh" | "tell-thunder" | "tell-zap" | "buy-common" | "buy-rare" | "buy-epic" | "buy-legendary" | "streak-7" | "streak-30" | "streak-50" | "streak-100" | "friends-roll" | "friends-match" | "saver-buy" | "cheer-laugh" | "charity-laugh" | "freeze-buy" | "goal-pick" | "results-drum" | "results-reveal" | "results-first" | "eid-music" | "perfect-week" | "comeback" | "gift";
export interface MusicInfo { has: boolean; start: number; end: number; offset_ms: number; volume: number; size: number; updated: string | null }

export const token = {
  get: (): string | null => { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } },
  set: (t: string | null) => { try { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); } catch { /* private mode */ } },
};

export const UNAUTHORIZED_EVENT = "honor:unauthorized";

declare const __BUILD__: string;
/** A tab left open across an update runs the old app against the new server, which can break pages. When the server
 *  says it is a newer version, reload once (at most every few minutes) to pick up the new app. */
function checkBuild(server: string | null) {
  const mine = typeof __BUILD__ === "string" ? __BUILD__ : "";
  if (!server || !mine || server === mine) return;
  try {
    const last = Number(sessionStorage.getItem("honor.reloadedAt") || 0);
    if (Date.now() - last < 5 * 60_000) return;
    sessionStorage.setItem("honor.reloadedAt", String(Date.now()));
  } catch { return; }
  window.location.reload();
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const t = token.get();
  if (t) headers.set("Authorization", `Bearer ${t}`);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const res = await fetch(`${BASE}/api${path}`, { ...init, headers });
  checkBuild(res.headers.get("X-Honor-Build"));
  if (!res.ok) {
    let message = res.statusText || "Something went wrong";
    try {
      const body = (await res.json()) as { detail?: unknown };
      if (typeof body.detail === "string") message = body.detail;
      else if (Array.isArray(body.detail) && body.detail[0]?.msg) message = String(body.detail[0].msg);
    } catch { /* not JSON */ }
    if (res.status === 401 && t) window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    throw new ApiError(res.status, message);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

const send = (method: string, body?: unknown): RequestInit => ({ method, body: body === undefined ? undefined : JSON.stringify(body) });

export const api = {
  soundsInfo: () => request<Record<SoundKey, MusicInfo>>("/media"),
  musicInfo: (key: SoundKey = "quest-music") => request<MusicInfo>(`/media/${key}/info`),
  uploadMusic: (f: File, key: SoundKey = "quest-music") => request<MusicInfo>(`/media/${key}`, { method: "PUT", body: f, headers: { "Content-Type": f.type || "audio/mpeg" } }),
  musicSettings: (start: number, volume: number, key: SoundKey = "quest-music", end = 0, offset_ms = 0) => request<MusicInfo>(`/media/${key}`, send("PATCH", { start, end, volume, offset_ms })),
  removeMusic: (key: SoundKey = "quest-music") => request<MusicInfo>(`/media/${key}`, send("DELETE")),
  musicUrl: async (key: SoundKey = "quest-music", version?: string): Promise<string> => {
    const t = token.get();
    const res = await fetch(`${BASE}/api/media/${key}${version ? `?v=${encodeURIComponent(version)}` : ""}`, { headers: t ? { Authorization: `Bearer ${t}` } : {} });
    if (!res.ok) throw new ApiError(res.status, "No music");
    return URL.createObjectURL(await res.blob());
  },
  report: (week?: string) => request<WeeklyReport>(`/admin/report${week ? `?week=${week}` : ""}`),
  downloadBackup: async (): Promise<{ url: string; name: string }> => {
    const t = token.get();
    const res = await fetch(`${BASE}/api/admin/backup`, { headers: t ? { Authorization: `Bearer ${t}` } : {} });
    if (!res.ok) throw new ApiError(res.status, "Could not make the backup");
    const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "honor-backup.json";
    return { url: URL.createObjectURL(await res.blob()), name };
  },
  restoreBackup: async (file: File): Promise<{ restored: Record<string, number>; made: string }> => {
    const t = token.get();
    const res = await fetch(`${BASE}/api/admin/restore`, { method: "POST", body: await file.text(),
      headers: { "Content-Type": "application/json", ...(t ? { Authorization: `Bearer ${t}` } : {}) } });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError(res.status, j.detail ?? "Could not restore it");
    return j;
  },
  sendReport: (member_id: string, what: string, note: string) => request<{ ok: boolean }>("/board/report", send("POST", { member_id, what, note })),
  reports: () => request<ReportItem[]>("/admin/reports"),
  actOnReport: (id: string, action: "break_oath" | "handled" | "dismiss") => request<ReportItem>(`/admin/reports/${id}`, send("POST", { action })),
  signInList: () => request<SignInMember[]>("/auth/members"),
  memberSetup: (member_id: string, pin: string) => request<{ token: string; viewer: Viewer }>("/auth/member/setup", send("POST", { member_id, pin })),
  memberLogin: (member_id: string, pin: string) => request<{ token: string; viewer: Viewer }>("/auth/member", send("POST", { member_id, pin })),
  adminLogin: (email: string, password: string) => request<{ token: string; viewer: Viewer }>("/auth/admin", send("POST", { email, password })),
  me: () => request<Viewer>("/auth/me"),
  changePassword: (current_password: string, new_password: string) => request("/auth/password", send("POST", { current_password, new_password })),

  today: () => request<TodayInfo>("/board/today"),
  day: (memberId: string, date?: string) => request<DayView>(`/board/day?member_id=${encodeURIComponent(memberId)}${date ? `&date=${date}` : ""}`),
  saveDay: (member_id: string, date: string, tasks: string[], excuse: string, task_excuses?: Record<string, string>) =>
    request<DayView>("/board/day", send("PUT", { member_id, date, tasks, excuse, task_excuses })),
  clearTaskNote: (member_id: string, date: string, task: string) => request<{ ok: boolean }>("/board/task-note/clear", send("POST", { member_id, date, task })),
  taskNote: (member_id: string, date: string, task: string, note: string) => request<{ note: string }>("/board/task-note", send("POST", { member_id, date, task, note })),
  watched: (member_id: string, date: string, task: string) =>
    request<{ watched: string[] }>("/board/watched", send("POST", { member_id, date, task })),
  news: () => request<{ items: News[]; unread: number; family?: { id: string; name: string; avatar: string; frame: string }[] }>("/news"),
  likeAllNews: () => request<{ liked: number }>("/news/like-all", send("POST", {})),
  likeNews: (id: string, reaction = "") => request<{ likes: number; liked: boolean; likers: string[] }>(`/news/${encodeURIComponent(id)}/like`, send("POST", reaction ? { reaction } : {})),
  newsSeen: () => request<{ unread: number }>("/news/seen", send("POST", {})),
  addNews: (body: NewsIn) => request<News>("/news", send("POST", body)),
  editNews: (id: string, body: Partial<NewsIn>) => request<News>(`/news/${encodeURIComponent(id)}`, send("PATCH", body)),
  deleteNews: (id: string) => request<void>(`/news/${encodeURIComponent(id)}`, { method: "DELETE" }),
  leaderboard: () => request<Board>("/board/leaderboard"),
  setAvatar: (avatar: string) => request<{ avatar: string }>("/board/avatar", send("PUT", { avatar })),
  profile: () => request<Profile>("/board/profile"),
  achievements: () => request<Achievements>("/board/achievements"),
  claimAchievement: (key: string) => request<Achievements>(`/board/achievements/${encodeURIComponent(key)}/claim`, send("POST", {})),
  oath: (words: string) => request<Profile>("/board/oath", send("POST", { words })),
  toured: () => request<Profile>("/board/toured", send("POST", {})),
  events: () => request<EventsInfo>("/events"),
  submitArt: (title: string, image: string) => request<EventsInfo>("/events/entry", send("POST", { title, image })),
  withdrawArt: () => request<EventsInfo>("/events/entry/mine", send("DELETE")),
  createEvent: (body: ArtEventIn) => request<EventsInfo>("/events/create", send("POST", body)),
  editEvent: (id: string, body: ArtEventIn) => request<EventsInfo>(`/events/${encodeURIComponent(id)}`, send("PUT", body)),
  deleteEvent: (id: string) => request<EventsInfo>(`/events/${encodeURIComponent(id)}`, send("DELETE")),
  effort: (entry_id: string, on: boolean) => request<EventsInfo>("/events/effort", send("POST", { entry_id, on })),
  finalists: (day: string, ids: string[]) => request<EventsInfo>("/events/finalists", send("POST", { day, ids })),
  voteArt: (day: string, entry_id: string) => request<EventsInfo>("/events/vote", send("POST", { day, entry_id })),
  artResultsSeen: (id: string) => request<{ ok: boolean }>(`/events/${id}/results-seen`, send("POST", {})),
  closeVote: (day: string) => request<EventsInfo>("/events/close-vote", send("POST", { day })),
  judge: (day: string, first?: string, second?: string, third?: string) => request<EventsInfo>("/events/judge", send("POST", { day, first, second, third })),
  winSeen: (id: string) => request<{ ok: boolean }>(`/events/seen/${encodeURIComponent(id)}`, send("POST", {})),
  /** A tournament picture as a blob URL (pictures need the sign-in token, so <img src> can't fetch them directly). */
  bannerUrl: async (id: string): Promise<string> => {
    const t = token.get();
    const res = await fetch(`${BASE}/api/events/banner/${encodeURIComponent(id)}`, { headers: t ? { Authorization: `Bearer ${t}` } : {} });
    if (!res.ok) throw new ApiError(res.status, "Banner not found");
    return URL.createObjectURL(await res.blob());
  },
  artUrl: async (id: string): Promise<string> => {
    const t = token.get();
    const res = await fetch(`${BASE}/api/events/image/${encodeURIComponent(id)}`, { headers: t ? { Authorization: `Bearer ${t}` } : {} });
    if (!res.ok) throw new ApiError(res.status, "Picture not found");
    return URL.createObjectURL(await res.blob());
  },
  claimDaily: () => request<Profile>("/board/claim", send("POST", {})),
  gobiSeen: () => request<{ ok: boolean }>("/board/gobi-seen", send("POST", {})),
  launchGobi: (victimId: string) => request<{ gems: number; at: string; profile: Profile }>(`/board/gobi/${encodeURIComponent(victimId)}`, send("POST", {})),
  takeGems: (victimId: string) => request<{ taken: number; from: string; profile: Profile }>(`/board/take/${encodeURIComponent(victimId)}`, send("POST", {})),
  avatarNudgeSeen: () => request<{ ok: boolean }>("/board/profile/avatar-nudge-seen", send("POST", {})),
  likesSeen: () => request<{ ok: boolean }>("/board/profile/likes-seen", send("POST", {})),
  godfatherSeen: () => request<{ ok: boolean }>("/board/profile/godfather-seen", send("POST", {})),
  setAdminTheme: (theme: "white" | "dark") => request<{ theme: string }>("/admin/theme", send("PUT", { theme })),
  tests: () => request<ShaytanTest[]>("/tests"),
  kittenTests: () => request<KittenTest[]>("/tests/kitten"),
  sendKitten: (member_id: string) => request<KittenTest>("/tests/kitten", send("POST", { member_id })),
  postKitten: (id: string) => request<KittenTest>(`/tests/kitten/${id}/post`, send("POST", {})),
  cancelKitten: (id: string) => request<void>(`/tests/kitten/${id}`, send("DELETE")),
  answerKitten: (id: string, water: boolean) => request<{ answer: string; gems: number }>(`/tests/kitten/${id}/answer`, send("POST", { water })),
  bullyTests: () => request<BullyTest[]>("/tests/bully"),
  sendBully: (member_id: string, elder = "") => request<BullyTest>("/tests/bully", send("POST", { member_id, elder })),
  cancelBully: (id: string) => request<void>(`/tests/bully/${id}`, send("DELETE")),
  answerBully: (id: string, choice: "gobi" | "mean" | "kind" | "forgive") => request<{ answer: string; paid: number }>(`/tests/bully/${id}/answer`, send("POST", { choice })),
  quizTests: () => request<QuizTest[]>("/tests/quiz"),
  sendQuiz: (member_id: string, questions: Required<QuizQuestion>[], gems_each: number) => request<QuizTest>("/tests/quiz", send("POST", { member_id, questions, gems_each })),
  cancelQuiz: (id: string) => request<void>(`/tests/quiz/${id}`, send("DELETE")),
  answerQuiz: (id: string, index: number, choice: number) => request<{ right: boolean; answer: number; gems: number; score: number; done: boolean }>(`/tests/quiz/${id}/answer`, send("POST", { index, choice })),
  pigeons: () => request<PigeonNote[]>("/tests/pigeon"),
  sendPigeon: (member_id: string, sender: string, gems: number, message: string) => request<PigeonNote>("/tests/pigeon", send("POST", { member_id, sender, gems, message })),
  cancelPigeon: (id: string) => request<void>(`/tests/pigeon/${id}`, send("DELETE")),
  openPigeon: (id: string) => request<{ gems: number }>(`/tests/pigeon/${id}/open`, send("POST", {})),
  charityTests: () => request<CharityTest[]>("/tests/charity"),
  deployCharity: (member_id: string, ask: number, give_back: number) => request<CharityTest>("/tests/charity", send("POST", { member_id, ask, give_back })),
  cancelCharity: (id: string) => request<void>(`/tests/charity/${id}`, send("DELETE")),
  answerCharity: (id: string, give: boolean) => request<{ answer: string; given: number; give_back: number }>(`/tests/charity/${id}/answer`, send("POST", { give })),
  fallList: () => request<{ id: string; name: string; level: number; waiting: boolean }[]>("/tests/fall"),
  sendFall: (member_id: string, shaytan: boolean, goblins: boolean) => request<{ stolen: number }>("/tests/fall", send("POST", { member_id, shaytan, goblins })),
  deployShaytan: (member_id: string, offer: number, cut: number) => request<ShaytanTest>("/tests/shaytan", send("POST", { member_id, offer, cut })),
  cancelTest: (id: string) => request<void>(`/tests/${id}`, { method: "DELETE" }),
  cutTest: (id: string, levels: number) => request<ShaytanTest>(`/tests/${id}/cut`, send("POST", { levels })),
  rewardTest: (id: string, gems: number) => request<ShaytanTest>(`/tests/${id}/reward`, send("POST", { gems })),
  postTest: (id: string) => request<ShaytanTest>(`/tests/${id}/post`, send("POST", {})),
  answerShaytan: (id: string, accept: boolean, refusals = 0) => request<{ answer: string }>(`/tests/${id}/answer`, send("POST", { accept, refusals })),
  shaytanSeen: (id: string, what: "cut" | "reward") => request<{ ok: boolean }>(`/tests/${id}/seen`, send("POST", { what })),
  powerups: (id: string) => request<{ freezes: number; savers: number }>(`/admin/members/${id}/powerups`),
  changePowerups: (id: string, kind: "freeze" | "saver", delta: number) => request<{ freezes: number; savers: number }>(`/admin/members/${id}/powerups`, send("POST", { kind, delta })),
  adminGems: () => request<Record<string, number>>("/admin/gems"),
  changeGems: (id: string, body: { delta?: number; balance?: number; note?: string }) =>
    request<{ balance: number; delta: number }>(`/admin/members/${id}/gems`, send("POST", body)),
  raidSeen: () => request<Profile>("/board/profile/raid-seen", send("POST", {})),
  celebrated: () => request<Profile>("/board/profile/celebrated", send("POST", {})),
  saveProfile: (body: { avatar?: string; frame?: string; theme?: string }) => request<Profile>("/board/profile", send("PUT", body)),
  buy: (kind: "frame" | "theme" | "avatar", key: string) => request<Profile>("/board/shop/buy", send("POST", { kind, key })),
  ping: (page: string) => request<void>("/board/ping", send("POST", { page: page.slice(0, 40) })),
  online: () => request<Record<string, { online: boolean; at: string | null; page: string }>>("/board/online"),
  rankTasks: () => request<Record<string, { key: string; label: string; group: string; new: boolean }[]>>("/board/rank-tasks"),
  friends: () => request<{ items: FriendQuest[] }>("/friends"),
  addFriends: (body: { title: string; dhikr: string; prizes: number[]; closes_at: string | null; opens_at: string | null; launch_now: boolean; teams: string[][] | null }) => request<FriendQuest>("/friends", send("POST", body)),
  launchFriends: (id: string, at: string | null) => request<FriendQuest>(`/friends/${id}/launch`, send("POST", { at })),
  friendBid: (id: string, count: number) => request<FriendQuest>(`/friends/${id}/bid`, send("POST", { count })),
  closeFriends: (id: string) => request<FriendQuest>(`/friends/${id}/close`, send("POST", {})),
  friendIntroSeen: (id: string) => request<void>(`/friends/${id}/intro-seen`, send("POST", {})),
  friendsSeen: (id: string) => request<void>(`/friends/${id}/seen`, send("POST", {})),
  deleteFriends: (id: string) => request<{ items: FriendQuest[] }>(`/friends/${id}`, { method: "DELETE" }),
  questInfo: () => request<QuestInfo>("/board/quest-info"),
  polls: () => request<Polls>("/polls"),
  addPoll: (body: { question: string; options: string[]; multi: boolean; anonymous: boolean; show_results: boolean }) => request<Polls>("/polls", send("POST", body)),
  votePoll: (id: string, choices: number[]) => request<Polls>(`/polls/${id}/vote`, send("POST", { choices })),
  closePoll: (id: string, closed: boolean) => request<Polls>(`/polls/${id}`, send("PATCH", { closed })),
  deletePoll: (id: string) => request<Polls>(`/polls/${id}`, { method: "DELETE" }),
  announceEvent: (id: string) => request<EventsInfo>(`/events/${id}/announce`, send("POST", {})),
  eventNewsSeen: (id: string) => request<{ ok: boolean }>(`/events/${id}/announce-seen`, send("POST", {})),
  setNameStyle: (key: string) => request<Profile>("/board/name-style", send("POST", { key })),
  choiceMarks: () => request<Record<string, string>>("/tests/choices/marks"),
  shareChoice: (b: { key: string; member_id: string; title: string; body: string; emoji: string }) => request<{ ok: boolean }>("/tests/choices/share", send("POST", b)),
  dismissChoice: (key: string) => request<{ ok: boolean }>("/tests/choices/dismiss", send("POST", { key })),
  popups: () => request<(PopupData & { to: string[]; seen: string[]; waiting: string[] })[]>("/popups"),
  sendPopup: (b: Omit<PopupData, "id" | "created_at"> & { to: string[] }) => request<PopupData>("/popups", send("POST", b)),
  deletePopup: (id: string) => request<void>(`/popups/${id}`, send("DELETE")),
  popupSeen: (id: string) => request<{ ok: boolean }>(`/popups/${id}/seen`, send("POST", {})),
  shopItems: () => request<ShopPrice[]>("/sales/items"),
  setItemPrice: (target: string, price: number | null) => request<ShopPrice>("/sales/items", send("PUT", { target, price })),
  sales: () => request<{ sales: SaleInfo[]; targets: { target: string; label: string; price?: number; group: string }[] }>("/sales"),
  createSale: (b: { target: string; percent: number; ends_at: string | null }) => request<SaleInfo>("/sales", send("POST", b)),
  endSale: (id: string) => request<void>(`/sales/${id}`, send("DELETE")),
  announceSale: (id: string) => request<SaleInfo>(`/sales/${id}/announce`, send("POST", {})),
  saleSeen: (id: string) => request<{ ok: boolean }>(`/sales/${id}/seen`, send("POST", {})),
  setGoals: (goals: Record<string, string>, done = false) => request<Profile>("/board/goals", send("POST", { goals, done })),
  perfectWeekSeen: (week: string) => request<{ ok: boolean }>("/board/perfect-week-seen", send("POST", { week })),
  giftsSeen: () => request<{ ok: boolean }>("/board/gifts-seen", send("POST", {})),
  comebackSeen: () => request<{ ok: boolean }>("/board/comeback-seen", send("POST", {})),
  sendCelebration: (b: { kind: string; message: string; gems: number; member_ids: string[] }) => request<{ ok: boolean }>("/tests/celebrations", send("POST", b)),
  celebrations: () => request<{ id: string; title: string; gems: number; seen: string[]; waiting: string[]; created_at: string }[]>("/tests/celebrations"),
  deleteCelebration: (id: string) => request<void>(`/tests/celebrations/${id}`, send("DELETE")),
  collectCelebration: (id: string) => request<{ gems: number }>(`/tests/celebrations/${id}/collect`, send("POST", {})),
  sendGoalPick: (member_ids: string[]) => request<{ sent: number; waiting: string[] }>("/tests/goal-pick", send("POST", { member_ids })),
  goalPickStatus: () => request<{ waiting: string[] }>("/tests/goal-pick"),
  setGoal: (target: string) => request<Profile>("/board/goal", send("POST", { target })),
  buySaver: () => request<Profile>("/board/saver/buy", send("POST", {})),
  useSaver: (date: string, task: string) => request<DayView>("/board/saver/use", send("POST", { date, task })),
  buyFreeze: () => request<Profile>("/board/streak/freeze", send("POST", {})),
  openStreakChest: (id: string) => request<Profile>(`/board/streak/chest/${id}`, send("POST", {})),
  startQuest: (member_id: string) => request<Status>("/board/quest", send("POST", { member_id })),
  history: (days = 14) => request<History>(`/board/history?days=${days}`),

  members: () => request<AdminMember[]>("/admin/members"),
  addMember: (body: { name: string; base_honor: number; pin?: string }) => request<AdminMember>("/admin/members", send("POST", body)),
  sendFeedback: (kind: "feature" | "bug", text: string, page: string) => request<{ ok: boolean }>("/feedback", send("POST", { kind, text, page })),
  feedback: () => request<{ items: FeedbackItem[]; unread: number }>("/feedback"),
  feedbackUnread: () => request<{ unread: number }>("/feedback/unread"),
  feedbackRead: () => request<{ ok: boolean }>("/feedback/read", send("POST", {})),
  markFeedback: (id: string, done: boolean, reply?: string, link?: string) => request<FeedbackItem>(`/feedback/${id}`, send("PATCH", reply === undefined ? { done } : { done, reply, ...(link !== undefined ? { link } : {}) })),
  feedbackSeen: (id: string) => request<{ ok: boolean }>(`/feedback/${id}/seen`, send("POST", {})),
  deleteFeedback: (id: string) => request<{ ok: boolean }>(`/feedback/${id}`, send("DELETE")),
  avatarNudge: (id: string) => request<AdminMember>(`/admin/members/${id}/avatar-nudge`, send("POST", {})),
  editMember: (id: string, body: Partial<Omit<AdminMember, "id" | "has_pin">> & { pin?: string | null }) => request<AdminMember>(`/admin/members/${id}`, send("PATCH", body)),
  deleteMember: (id: string) => request<void>(`/admin/members/${id}`, { method: "DELETE" }),
  adjustments: () => request<Adjustment[]>("/admin/adjustments"),
  addAdjustment: (member_id: string, delta: number, note: string) => request("/admin/adjustments", send("POST", { member_id, delta, note })),
  deleteAdjustment: (id: string) => request<void>(`/admin/adjustments/${id}`, { method: "DELETE" }),
  tasks: () => request<TaskDef[]>("/admin/tasks"),
  resetTasks: () => request<TaskDef[]>("/admin/tasks/reset", send("POST", {})),
  periods: () => request<Period[]>("/admin/periods"),
  addPeriod: (body: PeriodIn) => request<Period>("/admin/periods", send("POST", body)),
  editPeriod: (id: string, body: PeriodIn) => request<Period>(`/admin/periods/${encodeURIComponent(id)}`, send("PUT", body)),
  endPeriod: (id: string) => request<Period>(`/admin/periods/${id}/end`, send("POST", {})),
  deletePeriod: (id: string) => request<void>(`/admin/periods/${encodeURIComponent(id)}`, send("DELETE")),
  addTask: (body: { label: string; group: string; fitness: boolean; next_day: boolean; not_before?: string | null; links?: string[]; number_today: number | null; step?: number; every?: number; rank_step?: number; min_rank?: string; rank_numbers?: Record<string, number> }) => request<TaskDef>("/admin/tasks", send("POST", body)),
  editTask: (key: string, body: Partial<{ label: string; group: string; fitness: boolean; next_day: boolean; not_before: string; links: string[]; number_today: number; clear_number: boolean; step: number; every: number; rank_step: number; min_rank: string; quest_number: number; rank_numbers: Record<string, number>; move: number }>) => request<TaskDef>(`/admin/tasks/${encodeURIComponent(key)}`, send("PATCH", body)),
  deleteTask: (key: string) => request<void>(`/admin/tasks/${encodeURIComponent(key)}`, { method: "DELETE" }),
  settings: () => request<Settings>("/admin/settings"),
  saveSettings: (body: Partial<Settings>) => request<Settings>("/admin/settings", send("PUT", body)),
};
