import random
from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import scoring
from app.db import get_db
from app.deps import Viewer, current_viewer, require_admin
from app.makeup import check_week, remaining, week_start
from app.models import Admin, Announcement, GemTake, PostLike, GobiLaunch, AchievementClaim, DailyClaim, DayLog, Member, Purchase
from app.achievements import BY_KEY as ACHIEVEMENT_BY_KEY, Facts, evaluate as evaluate_achievements
from app.progress import Progress, gems_earned
from app.routers.events import placings, unseen_win
from app.routers.popups import popup_for
from app.routers.sales import active_sales, apply_to_items, base_price, priced, sale_news
from app.services import (zone_for, achievement_gems, active_members, clock_for, chests_opened, load_periods, can_start_quest, gems_claimed, gems_granted, gems_spent, get_settings_row, load_tasks, logs_between,
                          gem_balance, member_start, owned_items, progress_for, tier_of_progress, today_for, week_info)
from app.tiers import (BONUS_GEMS, LEGENDARY_LEVEL, THEME_UNLOCKS, WEEKLY_MAP, PICTURE_UNLOCKS, shown_look, CAP_WITHOUT_LEGENDARY, FRAME_KEYS, GEMS_FOR_FULL_DAY, GEMS_PER_LEVEL, GEMS_PER_TASK, RANK_GEMS, THEME_KEYS,
                       FREE_AVATARS, TIERS, catalogue, item_available, next_tier, price_of, roman, shop_key, tier_dict,
                       tier_for)

router = APIRouter(prefix="/board", tags=["board"])

AVATARS = FREE_AVATARS


class DayUpdate(BaseModel):
    member_id: str
    date: date
    tasks: list[str] = Field(default_factory=list, max_length=40)
    excuse: str = Field(default="", max_length=120)
    task_excuses: dict[str, str] | None = None  # task -> reason; None keeps what is saved


class AvatarIn(BaseModel):
    avatar: str = Field(max_length=16)


class ProfileIn(BaseModel):
    avatar: str | None = Field(default=None, max_length=16)
    frame: str | None = Field(default=None, max_length=16)
    theme: str | None = Field(default=None, max_length=16)


class BuyIn(BaseModel):
    kind: str = Field(pattern="^(frame|theme|avatar)$")
    key: str = Field(max_length=16)


class QuestIn(BaseModel):
    member_id: str


def _score_out(s: scoring.DayScore) -> dict:
    return {"gain": s.gain, "bonus": s.bonus, "cut": s.cut, "delta": s.delta, "done": s.done, "of": s.of,
            "weekend": s.weekend, "excused": s.excused}


def _level_label(p: Progress) -> str:
    """The level in Roman numerals; a + marks a member on the Legendary quest (e.g. +III)."""
    if p.legendary:
        return "L"
    return ("+" if p.quest_start is not None else "") + roman(p.level)


def _status(p: Progress) -> dict:
    t = tier_of_progress(p)
    nx = None if p.legendary else next_tier(t)
    if nx and nx.key == "legendary":
        nx = None  # Legendary is only reached through the quest
    return {
        "level": p.level, "label": _level_label(p), "tier": tier_dict(t), "legendary": p.legendary,
        "pending": p.pending,
        "banned": p.banned, "quest": {"active": p.quest_start is not None,
                                      "start": p.quest_start.isoformat() if p.quest_start else None,
                                      "days": p.quest_days,
                                      "broken_on": p.quest_broken_on.isoformat() if p.quest_broken_on else None},
        "can_start_quest": can_start_quest(p),
        "next": {"emoji": nx.emoji, "name": nx.name, "needed": nx.min - p.level} if nx else None,
    }


def _rank_and_bonus(p: Progress, d: date, today: date) -> tuple[int, bool]:
    """The rank a day's tasks are set for, and whether the bonus counts that day (only on the Legendary quest)."""
    rank = p.day_rank.get(d, p.rank_now)
    bonus = d in p.quest_days_on or (d >= today and p.quest_start is not None)
    return rank, bonus


def _member_or_404(db: Session, member_id: str) -> Member:
    m = db.get(Member, member_id)
    if not m or not m.active:
        raise HTTPException(404, "Member not found")
    return m


@router.get("/today")
def today_info(v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    cfg = get_settings_row(db)
    viewer_m = db.get(Member, v.id) if v.kind == "member" else None
    t = today_for(cfg, viewer_m)
    i = scoring.day_index(t, cfg.score_from)
    count, dhikr = scoring.bonus_parts(i)
    bonus_on = True  # parents always see the day's bonus
    if v.kind == "member":
        me = db.get(Member, v.id)
        if me:
            bonus_on = _rank_and_bonus(progress_for(db, cfg, [me], t)[me.id], t, t)[1]
    return {
        "today": t.isoformat(), "day_number": max(1, (t - cfg.score_from).days + 1), "weekend": scoring.is_weekend(t),
        "week": week_info(t, cfg.score_from),
        "bonus": {"count": count, "dhikr": dhikr, "on": bonus_on},
        "rules": {"cut_misses": cfg.cut_misses, "score_from": cfg.score_from.isoformat(), "timezone": cfg.timezone},
        "tiers": [tier_dict(x) for x in TIERS],
        "task_count": len(load_tasks(db)),
        "avatars": AVATARS,
        "viewer": {"kind": v.kind, "id": v.id, "name": v.name, "is_admin": v.is_admin,
                   "theme": _theme_of(db.get(Member, v.id)) if v.kind == "member" else _admin_theme(db, v)},
        "gems": {"per_task": GEMS_PER_TASK, "full_day": GEMS_FOR_FULL_DAY, "per_level": GEMS_PER_LEVEL, "per_rank": RANK_GEMS},
    }


def _week_lates(db: Session, member_id: str, d: date) -> dict[date, dict]:
    start = week_start(d)
    logs = logs_between(db, start, start + timedelta(days=6), member_id)
    return {day: dict(l.late or {}) for (_, day), l in logs.items()}


def _ampm(hhmm: str) -> str:
    h, m = (int(x) for x in hhmm.split(":"))
    return f"{(h % 12) or 12}:{m:02d} {'AM' if h < 12 else 'PM'}"


def _prev_ticks(db: Session, member_id: str, d: date) -> list:
    prev = db.scalar(select(DayLog).where(DayLog.member_id == member_id, DayLog.day == d - timedelta(days=1)))
    return list(prev.tasks) if prev else []


# Tasks that ask what was done when ticked: the question, and (optionally) a one-tap answer that also counts.
ASK_TASKS = {"assist": {"q": "What did you do to help?"},
             "zikr": {"q": "Who did you do zikr with?", "alt": "I did 10 minutes of zikr by myself"}}


def _day_view(db: Session, member: Member, d: date, v: Viewer) -> dict:
    cfg = get_settings_row(db)
    today = today_for(cfg, member)
    p = progress_for(db, cfg, [member], today)[member.id]
    tier = tier_of_progress(p)
    log = db.scalar(select(DayLog).where(DayLog.member_id == member.id, DayLog.day == d))
    done = set(log.tasks if log else [])
    skip = dict(log.task_excuses or {}) if log else {}
    periods = [x for x in scoring.for_member(load_periods(db), member.id) if x.start <= d <= x.end]
    late = dict(log.late or {}) if log else {}
    excuse = log.excuse if log else ""
    i = scoring.day_index(d, cfg.score_from)
    groups: dict[str, list] = {}
    rank_i, bonus_on = _rank_and_bonus(p, d, today)
    specs = scoring.day_plan(load_tasks(db), periods, d, rank_i, quest=bonus_on)
    first = member_start(cfg, member)
    counted = scoring.credited(done, _prev_ticks(db, member.id, d), specs, first_day=d == first)
    normal = {t.key: t for t in scoring.day_plan(load_tasks(db), None, d, rank_i, quest=bonus_on)} if periods else {}
    for t in specs:
        item = {"key": t.key, "label": t.label_on(d), "done": t.key in done, "fitness": t.fitness, "late": t.key in late,
                "excused": skip.get(t.key)}
        n0 = normal.get(t.key)
        if n0 is not None:  # a special period made it lighter: show how much less
            was, now = n0.number_on(d), t.number_on(d)
            if was is not None and now is not None and now < was:
                why = next((x.name for x in periods if t.key in (x.numbers or {})), "a special period")
                item["lighter"] = {"was": n0.label_on(d), "less": was - now, "why": why}
        if t.not_before:
            item["not_before"] = _ampm(t.not_before)
        if t.link_on(d):
            item["link"] = t.link_on(d)
            item["watched"] = t.key in set(log.watched or []) if log else False
        if t.key in ASK_TASKS:  # ticking it asks what they did
            item |= {"ask": ASK_TASKS[t.key]["q"], "ask_alt": ASK_TASKS[t.key].get("alt"),
                     "note": (log.task_notes or {}).get(t.key, "") if log else ""}
        if t.next_day:  # ticked tonight for tomorrow; today got last night's
            item |= {"next_day": True, "counted_today": t.key in counted}
        groups.setdefault(t.group, []).append(item)
    order = {t.key: n for n, t in enumerate(load_tasks(db))}
    # Tasks a special period pauses: shown crossed out (and can't be ticked), with the period's name.
    if periods:
        live = {t.key for t in specs}
        for t in scoring.day_plan(load_tasks(db), None, d, rank_i, quest=bonus_on):
            if t.key in live:
                continue
            why = next((x.name for x in periods if t.key in (x.off or [])), "a special period")
            groups.setdefault(t.group, []).append({"key": t.key, "label": t.label_on(d), "done": False, "fitness": t.fitness,
                                                   "late": False, "excused": None, "paused": why})
    count, dhikr = scoring.bonus_parts(i)
    s = scoring.score_day(d, counted, excuse, today, cfg.cut_misses, specs, skip, bonus_on=bonus_on)
    own = v.is_admin or v.id == member.id
    left = remaining(tier, d, today, _week_lates(db, member.id, d)) if d < today else 0
    if v.is_admin:
        mode = "admin" if d <= today else "locked"
    elif d < cfg.score_from:
        mode = "preview"  # the admin hasn't started the program yet: look, don't tick
    elif not own or d > today:
        mode = "locked"
    elif d == today:
        mode = "open"
    else:
        mode = "makeup" if (left > 0 or late) else "locked"
    return {
        "member": {"id": member.id, "name": member.name},
        "date": d.isoformat(), "today": today.isoformat(), "weekend": scoring.is_weekend(d),
        "pledge": None if scoring.is_weekend(d) and d < scoring.WEEKEND_PLEDGE_FROM else
        {"key": "gate", "label": scoring.task_label("gate", i), "done": "gate" in done, "late": False},
        "groups": [{"name": g, "tasks": sorted(ts, key=lambda x: order.get(x["key"], 999))} for g, ts in groups.items()],
        "bonus": {"key": "bonus", "count": count, "dhikr": dhikr, "done": "bonus" in done, "honor": bonus_on,
                  "gems": BONUS_GEMS.get("legendary" if bonus_on else scoring.RANK_ORDER[rank_i] if rank_i < len(scoring.RANK_ORDER) else "legendary", 0)},
        "rank_tasks": scoring.RANK_ORDER[rank_i],
        "excuse": excuse,
        "task_excuses": skip,
        "gems_today": p.today_tasks_gems if d == today else None,
        "periods": [{"name": x.name, "end": x.end.isoformat()} for x in periods],
        "score": _score_out(s),
        "mode": mode,
        "editable": mode not in ("locked", "preview"),
        "excuse_editable": mode in ("admin", "open"),
        "makeup_left": left,
        "makeup_rule": tier.benefits,
        "before_scoring": d < first,
        "starts": cfg.score_from.isoformat(),
        "status": _status(p),
        # Task Savers: the member's own, on a finished day within reach
        "savers": savers_left(db, member.id) if v.kind == "member" and v.id == member.id else 0,
        "saver_ok": v.kind == "member" and v.id == member.id and today - timedelta(days=SAVER_DAYS) <= d < today and d >= first,
    }


@router.get("/day")
def get_day(member_id: str, day: date | None = Query(default=None, alias="date"),
            v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    m = _member_or_404(db, member_id)
    return _day_view(db, m, day or today_for(get_settings_row(db), m), v)


@router.put("/day")
def save_day(body: DayUpdate, v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    m = _member_or_404(db, body.member_id)
    cfg = get_settings_row(db)
    today = today_for(cfg, m)
    if not v.is_admin and v.id != m.id:
        raise HTTPException(403, "You can only mark your own tasks")
    if body.date > today:
        raise HTTPException(403, "That day has not started yet")
    if not v.is_admin and body.date < cfg.score_from:
        raise HTTPException(403, f"The program starts on {cfg.score_from:%A %-d %B}. Until then the tasks are a preview")
    prog = progress_for(db, cfg, [m], today)[m.id]
    rank_i, bonus_on = _rank_and_bonus(prog, body.date, today)
    specs = scoring.day_plan(load_tasks(db), scoring.for_member(load_periods(db), m.id), body.date, rank_i, quest=bonus_on)
    tasks = {k for k in body.tasks if k in {"gate", "bonus"} | {t.key for t in specs}}  # ⭐ Bonus is open to everyone (gems)
    log = db.scalar(select(DayLog).where(DayLog.member_id == m.id, DayLog.day == body.date))
    before = set(log.tasks if log else [])
    old_skip = dict(log.task_excuses or {}) if log else {}
    if body.task_excuses is None:
        skip = old_skip
    else:
        skip = {k: r.strip()[:80] for k, r in body.task_excuses.items() if k in {t.key for t in specs} and r.strip()}
        if skip != old_skip and not v.is_admin and body.date < today:
            raise HTTPException(403, "A task can only be excused on the day. Ask a parent")
    tasks -= set(skip)  # an excused task is not ticked
    # The pledge comes first: on a day with a pledge, nothing else can be ticked until "Did not betray Honor" is.
    if (not v.is_admin and body.date >= scoring.PLEDGE_FIRST_FROM
            and not (scoring.is_weekend(body.date) and body.date < scoring.WEEKEND_PLEDGE_FROM)
            and "gate" not in tasks and (tasks - before - {"gate"})):
        raise HTTPException(403, "Tick “Did not betray Honor” first, then the other tasks open")
    if not v.is_admin and body.date == today:
        # Some tasks can't be done before a time of day (Asr Sunnat from 12:00). Ticking one early breaks the oath.
        now = clock_for(cfg, m)
        early = [t for t in specs if t.not_before and t.key in tasks - before and now < t.not_before]
        watched = set(log.watched or []) if log else set()
        unwatched = [t for t in specs if WATCH_RULE and t.link_on(body.date) and t.key in tasks - before and t.key not in watched]
        if unwatched and not early:
            t = unwatched[0]
            m.oath_at = None
            m.oath_note = f"You ticked “{t.label_on(today)}” without opening its video first (▶ Watch)."[:160]
            m.early_ticks = (m.early_ticks or 0) + 1
            db.commit()
            raise HTTPException(409, f"too_early: {m.oath_note}")
        if early:
            t = early[0]
            m.oath_at = None
            m.oath_note = f"You tried to tick “{t.label_on(today)}” before {_ampm(t.not_before)}."[:160]
            m.early_ticks = (m.early_ticks or 0) + 1
            db.commit()
            raise HTTPException(409, f"too_early: {m.oath_note}")
    late = dict(log.late or {}) if log else {}
    excuse = body.excuse.strip()

    if not v.is_admin and body.date < today:
        # Making up a finished day: only within the rank's allowance.
        added, removed = tasks - before, before - tasks
        if removed - set(late):
            raise HTTPException(403, "Tasks ticked on the day cannot be changed afterwards")
        if "bonus" in added:
            raise HTTPException(403, "The bonus cannot be made up: it counts only on its own day")
        if excuse != (log.excuse if log else ""):
            raise HTTPException(403, "An excuse can only be written on the day. Ask a parent")
        for k in removed:
            late.pop(k, None)
        for k in added - {"gate"}:
            late[k] = today.isoformat()
        week = _week_lates(db, m.id, body.date)
        week[body.date] = late
        tier = tier_of_progress(prog)
        problem = check_week(tier, week)
        if problem and added - {"gate"}:
            raise HTTPException(403, problem)
    elif v.is_admin:
        late = {k: d for k, d in late.items() if k in tasks}

    counted = scoring.credited(tasks, _prev_ticks(db, m.id, body.date), specs, first_day=body.date == member_start(cfg, m))
    if "bonus" in tasks and not scoring.score_day(body.date, counted, body.excuse, today, cfg.cut_misses, specs, skip, bonus_on=bonus_on).gain:
        tasks.discard("bonus")  # the bonus opens only once every task is done (and unticks if one is unticked)
    if log is None:
        log = DayLog(member_id=m.id, day=body.date)
        db.add(log)
    done_day = scoring.score_day(body.date, scoring.credited(tasks, _prev_ticks(db, m.id, body.date), specs,
                                                             first_day=body.date == member_start(cfg, m)),
                                 excuse, today, cfg.cut_misses, specs, skip).gain
    if not done_day:
        log.completed_at = None
    elif log.completed_at is None:
        log.completed_at = datetime.now(timezone.utc)  # when the whole day got done (a quiet tie-breaker)
    log.tasks = sorted(tasks)
    log.late = late
    log.task_excuses = skip
    log.excuse = excuse
    log.updated_by = f"{v.kind}:{v.name}"
    db.commit()
    return _day_view(db, m, body.date, v)


@router.get("/leaderboard")
def leaderboard(v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    cfg = get_settings_row(db)
    today = today_for(cfg)
    members = active_members(db)
    prog = progress_for(db, cfg, members, today)
    if any([_post_rank_move(db, m, tier_of_progress(prog[m.id]).key) for m in members]):
        db.commit()
    yesterday = today - timedelta(days=1)
    logs = logs_between(db, today - timedelta(days=2), today + timedelta(days=1))  # members in other time zones may be a day apart
    all_tasks, all_periods = load_tasks(db), load_periods(db)
    taken_today = set(db.scalars(select(GemTake.victim_id).where(GemTake.taker_id == v.id, GemTake.day == today))) \
        if v.kind == "member" else set()
    gobi_at = db.scalar(select(GobiLaunch.victim_id).where(GobiLaunch.launcher_id == v.id, GobiLaunch.day == today)) \
        if v.kind == "member" else None
    rows = []
    for m in members:
        p = prog[m.id]
        mt = today_for(cfg, m)  # their own today (time zone)
        rank_i, bonus_on = _rank_and_bonus(p, mt, mt)
        specs = scoring.day_plan(all_tasks, scoring.for_member(all_periods, m.id), mt, rank_i, quest=bonus_on)
        log, prev = logs.get((m.id, mt)), logs.get((m.id, mt - timedelta(days=1)))
        counted = scoring.credited(log.tasks if log else None, prev.tasks if prev else None, specs,
                                   first_day=mt == member_start(cfg, m))
        skip = (log.task_excuses or {}) if log else {}
        s = scoring.score_day(mt, counted, log.excuse if log else None, mt, cfg.cut_misses, specs, skip, bonus_on=bonus_on)
        look = shown_look(m.avatar, m.frame, tier_of_progress(p).key)
        shamed = tier_of_progress(p).key == "low"
        row = {"can_gobi": v.kind == "member" and shamed and m.id != v.id and gobi_at is None,
               "gobi_hit": gobi_at == m.id, "streak": p.streak,
               "member": {"id": m.id, "name": m.name, "avatar": look[0], "frame": look[1], "name_style": name_style_shown(m, tier_of_progress(p).key)},
               **_status(p), "today": _score_out(s), "week_delta": p.week_delta,
               "is_me": v.kind == "member" and v.id == m.id}
        if v.is_admin:  # parents see why a task was excused
            labels = {t.key: t.label_on(today) for t in specs}
            row["excused_today"] = [{"task": labels.get(k, k), "reason": r} for k, r in skip.items()]
        rows.append(row)
    # Same level? Quietly, whoever finished today's tasks earliest is higher; then more done today; then who
    # finished earliest yesterday. Every member gets their own place.
    # Fair across time zones: "earliest" is the time on each member's OWN clock (finishing at 12:00 in their day beats
    # 14:00 in someone else's), and "today" is each member's own today.
    never = 10**9
    by_id = {m.id: m for m in members}

    def done_at(mid: str, days_back: int) -> float:
        m = by_id[mid]
        d = today_for(cfg, m) - timedelta(days=days_back)
        log = logs.get((mid, d))
        t = log.completed_at if log else None
        if not t:
            return never
        local = (t if t.tzinfo else t.replace(tzinfo=timezone.utc)).astimezone(zone_for(cfg, m))
        return (local.date() - d).days * 86400 + local.hour * 3600 + local.minute * 60 + local.second + local.microsecond / 1e6  # seconds into their day

    rows.sort(key=lambda r: (-(10**6 if r["legendary"] else 0) - r["level"], done_at(r["member"]["id"], 0),
                             -r["today"]["done"], done_at(r["member"]["id"], 1), r["member"]["name"].lower()))
    for i, r in enumerate(rows):
        r["rank"] = i + 1
    weekly = sorted(rows, key=lambda r: (-r["week_delta"], -r["level"], r["member"]["name"].lower()))
    return {"week": week_info(today, cfg.score_from), "rows": rows,
            "weekly": [{"member_id": r["member"]["id"], "week_delta": r["week_delta"]} for r in weekly]}


@router.get("/history")
def history(days: int = Query(default=14, ge=1, le=62), v: Viewer = Depends(current_viewer),
            db: Session = Depends(get_db)) -> dict:
    cfg = get_settings_row(db)
    today = today_for(cfg)
    start = today - timedelta(days=days - 1)
    members = active_members(db)
    prog = progress_for(db, cfg, members, today)
    logs = logs_between(db, start - timedelta(days=1), today)
    dates = list(scoring.date_range(start, today))
    specs = load_tasks(db)
    periods = load_periods(db)
    rows = []
    for m in members:
        cells = []
        first = member_start(cfg, m)
        for d in dates:
            if d < first:
                cells.append({"state": "pre"})
                continue
            log, prev = logs.get((m.id, d)), logs.get((m.id, d - timedelta(days=1)))
            rank_i, bonus_on = _rank_and_bonus(prog[m.id], d, today)
            plan = scoring.day_plan(specs, scoring.for_member(periods, m.id), d, rank_i, quest=bonus_on)
            counted = scoring.credited(log.tasks if log else None, prev.tasks if prev else None, plan, first_day=d == first)
            s = scoring.score_day(d, counted, log.excuse if log else None, today, cfg.cut_misses, plan,
                                  (log.task_excuses or {}) if log else None, bonus_on=bonus_on)
            delta = prog[m.id].history.get(d, s.delta)
            state = "open" if d == today else "pos" if delta > 0 else "neg" if delta < 0 else \
                "rest" if s.weekend else "excused" if s.excused else "zero"
            cells.append({"state": state, "delta": delta, "done": s.done, "of": s.of})
        rows.append({"member": {"id": m.id, "name": m.name}, "cells": cells})
    return {"dates": [{"date": d.isoformat(), "weekend": scoring.is_weekend(d)} for d in dates], "rows": rows}


@router.put("/avatar")
def set_avatar(body: AvatarIn, v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    if v.kind != "member":
        raise HTTPException(400, "Parents set avatars in Admin")
    m = db.get(Member, v.id)
    if body.avatar and (price_of("avatar", body.avatar) is None or shop_key("avatar", body.avatar) not in owned_items(db, m.id)):
        raise HTTPException(400, "Choose one of the avatars shown")
    m.avatar = body.avatar
    db.commit()
    return {"avatar": m.avatar}


_RANK_ORDER = [t.key for t in TIERS]


ADMIN_THEMES = ("white", "dark")


def _admin_theme(db: Session, v: Viewer) -> str:
    a = db.get(Admin, v.id)
    return a.theme if a and a.theme in ADMIN_THEMES else "white"


def _theme_of(m: Member) -> str:
    """The member's theme; White until they pick one (or if theirs no longer exists, like the old Classic)."""
    return m.theme if m.theme in THEME_KEYS else "white"


RAID_GEMS = {-1: (15, 35), -2: (35, 75), -3: (75, 99)}  # gems the goblins steal at each level of the Pillar of Shame


def shamed_members(db: Session) -> list[tuple[Member, Progress]]:
    """Members on the Pillar of Shame right now, with their progress."""
    cfg = get_settings_row(db)
    members = active_members(db)
    prog = progress_for(db, cfg, members, today_for(cfg))
    return [(m, prog[m.id]) for m in members if tier_of_progress(prog[m.id]).key == "low"]


def send_fall(db: Session, m: Member, p: Progress, shaytan: bool, goblins: bool) -> int:
    """The admin sends the fall show: Shaytan's "Good job!" (optional), the goblin raid (optional, steals gems for how
    deep they are), then the picture turns into the ogre and is chained to the pillar. Returns the gems stolen."""
    take = 0
    if goblins:
        lo, hi = RAID_GEMS.get(max(p.level, -3), (75, 99))
        balance = gems_earned(p) + gems_claimed(db, m.id) + achievement_gems(db, m.id)[0] - gems_spent(db, m.id) + gems_granted(db, m.id)
        take = max(0, min(balance, random.randint(lo, hi)))
        m.gems_stolen = (m.gems_stolen or 0) + take
    owed = m.raid_owed if m.raid_owed is not None and m.raid_owed >= 0 else 0
    m.raid_owed = owed + take
    m.raid_opts = {"shaytan": shaytan, "goblins": goblins or bool(owed)}
    m.raid_depth = p.level
    db.commit()
    return take


def _goblin_raid(db: Session, m: Member, tier, p) -> None:
    """Falling onto the Pillar of Shame: goblins raid. Each level deeper (−I, −II, −III) brings a new, bigger raid
    (never more gems than the member has). Shown on the member's next visit (raid_owed)."""
    if p.level >= 0 or tier.key != "low":
        changed = False
        if m.raid_depth:  # climbed back off the Pillar: the next fall starts fresh
            m.raid_depth, changed = 0, True
        if m.raid_owed is not None and m.raid_owed >= 0:
            # The fall was undone (a start date or time zone fixed, a parent's correction) before they saw the raid:
            # call the goblins off and give back what they took.
            m.gems_stolen = max(0, (m.gems_stolen or 0) - m.raid_owed)
            m.raid_owed, changed = -1, True
        if changed:
            db.commit()
        return
    # On the Pillar of Shame: nothing happens on its own. The admin sends the Shaytan cheer and the goblin raid
    # from the Animations tab (see tests.send_fall).


def _celebration(db: Session, m: Member, tier, p) -> dict | None:
    """The rank-up show still owed to this member, if any.

    The first time we see a member we just note their rank (no show for where they started). A drop in rank is
    noted silently too, so climbing back up earns the show again."""
    now = _RANK_ORDER.index(tier.key)
    # Climbing back to Member (0) from Low Honor is noted quietly: the shows are for Bronze and up.
    if m.seen_rank not in _RANK_ORDER or now < _RANK_ORDER.index(m.seen_rank) or tier.key == "member":
        m.seen_rank, m.seen_level_gems = tier.key, p.gems_levels
        db.commit()
        return None
    if m.seen_rank == tier.key:
        return None
    return {"tier": tier.key, "reward": max(0, p.gems_levels - m.seen_level_gems)}


def _week_days(db: Session, cfg, m: Member, today: date, p: Progress | None = None) -> list[dict]:
    """This week, Sunday to Saturday: which days were completed."""
    start = week_start(today)
    first = member_start(cfg, m)
    specs = load_tasks(db)
    periods = load_periods(db)
    logs = logs_between(db, start - timedelta(days=1), start + timedelta(days=6), m.id)
    out = []
    for i in range(7):
        d = start + timedelta(days=i)
        log, prev = logs.get((m.id, d)), logs.get((m.id, d - timedelta(days=1)))
        if d > today or d < first:
            state = "future" if d > today else "pre"
        else:
            rank_i, bonus_on = _rank_and_bonus(p, d, today) if p else (None, False)
            plan = scoring.day_plan(specs, scoring.for_member(periods, m.id), d, rank_i, quest=bonus_on)
            counted = scoring.credited(log.tasks if log else None, prev.tasks if prev else None, plan, first_day=d == first)
            sc = scoring.score_day(d, counted, log.excuse if log else None, today, cfg.cut_misses, plan,
                                   (log.task_excuses or {}) if log else None, bonus_on=bonus_on)
            state = "done" if sc.gain else "open" if d == today else "rest" if sc.weekend else "excused" if sc.excused else "missed"
        out.append({"date": d.isoformat(), "state": state, "today": d == today})
    return out


def _weekly_map(db: Session, m: Member, tier, p, today: date) -> dict:
    """The weekly treasure map: the Nth chest opened this week (Sunday to Saturday) holds WEEKLY_MAP[N-1] gems."""
    start = week_start(today)
    opened = sorted(db.scalars(select(DailyClaim.day).where(DailyClaim.member_id == m.id, DailyClaim.day >= start,
                                                             DailyClaim.day <= today)))
    step = len(opened)
    claimed_today = today in opened
    gems = WEEKLY_MAP[step] if step < len(WEEKLY_MAP) else 0
    return {"gems": gems, "claimed_today": claimed_today, "step": step,
            "available": gems > 0 and not claimed_today and p.streak > 0 and tier.key != "low",
            "resets": (start + timedelta(days=7)).isoformat(),
            "map": [{"day": i + 1, "gems": g, "done": i < step, "on": opened[i].isoformat() if i < step else None}
                    for i, g in enumerate(WEEKLY_MAP)]}


def _resolved(db: Session, member_id: str) -> list[dict]:
    from app.routers.feedback import resolved_for
    return resolved_for(db, member_id)


def _test_for(fn: str, db: Session, member_id: str):
    from app.routers import tests
    return getattr(tests, fn)(db, member_id)


def _pigeon_for(db: Session, member_id: str):
    from app.routers.tests import pigeon_for
    return pigeon_for(db, member_id)


def _charity_for(db: Session, member_id: str):
    from app.routers.tests import charity_for
    return charity_for(db, member_id)


def _friend_intro(db: Session, member_id: str):
    from app.routers.friends import intro_for
    return intro_for(db, member_id)


def _event_news(db: Session, member_id: str):
    from app.routers.events import news_for
    return news_for(db, member_id)


def _shaytan_for(db: Session, member_id: str):
    from app.routers.tests import for_member
    return for_member(db, member_id)


def _on_sale(db: Session, sales, kind: str, items: list[dict]) -> list[dict]:
    for it in items:  # the admin's own prices first, then any sale
        it["price"] = base_price(db, kind, it["key"], it.get("price"))
    apply_to_items(sales, kind, items)
    return items


def _goal_of(m: Member, out: dict) -> dict | None:
    """The shop item a member is saving for, with how many gems are still needed (None once it's theirs)."""
    if not m.goal or ":" not in m.goal:
        return None
    kind, key = m.goal.split(":", 1)
    lists = {"avatar": out.get("avatars"), "frame": out.get("frames"), "theme": out.get("themes")}
    if kind == "name":
        it = next((x for x in out.get("name_styles") or [] if x["key"] == key), None)
        if not it or it.get("rank"):
            return None
        owned, name, price, extra = it["owned"], it["name"], it["price"], {}
    else:
        it = next((x for x in lists.get(kind) or [] if x["key"] == key), None)
        if not it:
            return None
        owned, name, price, extra = it["available"], it["name"], it["price"], {"rarity": it.get("rarity")}
    if owned or not price:
        return None
    bal = out["gems"]["balance"]
    return {"target": m.goal, "kind": kind, "key": key, "name": name, "price": price, "remaining": max(0, price - bal), **extra}


def _perfect_week(db: Session, m: Member) -> str | None:
    """A week (Sunday to Saturday) with every task done on all seven days that hasn't been celebrated yet."""
    cfg = get_settings_row(db)
    today = today_for(cfg, m)
    p = progress_for(db, cfg, [m], today_for(cfg))[m.id]
    seen = set(m.perfect_seen or [])
    for ws in (week_start(today) - timedelta(days=7), week_start(today)):
        days = [ws + timedelta(days=i) for i in range(7)]
        if days[-1] <= today and ws.isoformat() not in seen and all(p.streak_days.get(d) == "done" for d in days):
            return ws.isoformat()
    return None


class WeekIn(BaseModel):
    week: str = Field(max_length=10)


@router.post("/perfect-week-seen")
def perfect_week_seen(body: WeekIn, v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    if v.kind == "member":
        m = db.get(Member, v.id)
        if body.week not in (m.perfect_seen or []):
            m.perfect_seen = [*(m.perfect_seen or []), body.week]
            db.commit()
    return {"ok": True}


@router.post("/gifts-seen")
def gifts_seen(v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    if v.kind == "member":
        m = db.get(Member, v.id)
        m.gifts = {}
        db.commit()
    return {"ok": True}


@router.post("/comeback-seen")
def comeback_seen(v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    if v.kind == "member":
        m = db.get(Member, v.id)
        m.comeback = False
        db.commit()
    return {"ok": True}


RARITY_ORDER = ["common", "rare", "epic", "legendary"]


def _goals_of(m: Member, out: dict) -> list[dict]:
    """The four goals (a picture per rarity): each with its price, how many gems are left, and whether it's theirs."""
    pics = {x["key"]: x for x in out.get("avatars") or []}
    bal = out["gems"]["balance"]
    res = []
    for r in RARITY_ORDER:
        key = (m.goals or {}).get(r)
        it = pics.get(key) if key else None
        if not it:
            res.append({"rarity": r, "key": None})
            continue
        res.append({"rarity": r, "key": key, "name": it["name"], "price": it["price"], "owned": bool(it["available"]),
                    "remaining": 0 if it["available"] else max(0, it["price"] - bal)})
    return res


def _profile(db: Session, m: Member) -> dict:
    out = _profile_inner(db, m)
    out["goal"] = _goal_of(m, out)
    out["goals"] = _goals_of(m, out)
    out["goal_pick"] = bool(m.goal_pick)
    from app.routers.events import auto_close, results_for
    auto_close(db, today_for(get_settings_row(db), m))
    out["art_results"] = results_for(db, m.id)
    from app.routers.tests import celebration_for
    out["celebration"] = celebration_for(db, m.id)
    out["comeback"] = bool(m.comeback) and out["tier"]["key"] != "low"
    out["gifts"] = dict(m.gifts or {}) or None
    out["perfect_week"] = _perfect_week(db, m)
    return out


def _profile_inner(db: Session, m: Member) -> dict:
    cfg = get_settings_row(db)
    p = progress_for(db, cfg, [m], today_for(cfg))[m.id]
    tier = tier_of_progress(p)
    _goblin_raid(db, m, tier, p)  # before the rank is noted, so the fall is seen
    celebrate = _celebration(db, m, tier, p)
    _sync_streak_and_rank(db, m, p)
    owned = owned_items(db, m.id)
    spent = gems_spent(db, m.id)
    claimed = gems_claimed(db, m.id)
    from_achievements, _ = achievement_gems(db, m.id)
    today = today_for(cfg, m)
    daily = _weekly_map(db, m, tier, p, today)
    # the next reward: the first level of the next rank not reached yet (levels on their own pay nothing now)
    nt = None if p.legendary else next(((t.min, t.key) for t in TIERS if t.key not in ("low", "member", "legendary")
                                        and t.min > p.best_level and t.key not in p.ranks_reached), None)
    nxt, reward = (nt[0], RANK_GEMS[nt[1]]) if nt else (p.best_level + 1, 0)
    achs = _achievements(db, m, p)
    earned = {a["key"] for a in achs if a["unlocked"]}
    sales = active_sales(db)
    look = shown_look(m.avatar, m.frame, tier.key)
    opts = m.raid_opts or {}
    raid = ({"stolen": m.raid_owed, "shaytan": bool(opts.get("shaytan", True)), "goblins": bool(opts.get("goblins", True))}
            if m.raid_owed is not None and m.raid_owed >= 0 else None)
    takers = db.execute(select(Member.name, GemTake.gems).join(Member, Member.id == GemTake.taker_id)
                        .where(GemTake.victim_id == m.id, GemTake.day == today_for(cfg, m)).order_by(GemTake.created_at)).all()
    gobis = db.scalars(select(Member.name).join(GobiLaunch, Member.id == GobiLaunch.launcher_id)
                       .where(GobiLaunch.victim_id == m.id, GobiLaunch.day == today_for(cfg, m)).order_by(GobiLaunch.created_at)).all()
    splats = db.scalars(select(Member.name).join(GobiLaunch, Member.id == GobiLaunch.launcher_id)
                        .where(GobiLaunch.victim_id == m.id, GobiLaunch.seen.is_(False)).order_by(GobiLaunch.created_at)).all()
    return {"raid": raid, "avatar_nudge": bool(m.avatar_nudge and not m.avatar), "new_likes": _new_likes(db, m), "taken_today": [{"name": n, "gems": g} for n, g in takers], "gobi_today": list(gobis),
            "gobi_splat": list(splats), "member": {"id": m.id, "name": m.name, "avatar": look[0], "frame": look[1], "theme": _theme_of(m),
                       "shamed": tier.key == "low", "own_avatar": m.avatar, "own_frame": m.frame},
            **_status(p), "week_delta": p.week_delta, "streak": p.streak,
            "gems": {"balance": gems_earned(p) + claimed + from_achievements - spent + gems_granted(db, m.id),
                     "earned": gems_earned(p) + claimed + from_achievements, "spent": spent, "claimed": claimed,
                     "achievements": from_achievements,
                     "today": p.today_tasks_gems, "from_tasks": p.gems_tasks, "from_levels": p.gems_levels},
            "next_level_reward": {"level": roman(nxt), "gems": reward} if reward else None,
            "frames": _on_sale(db, sales, "frame", catalogue("frame", tier, owned, godfather=bool(m.godfather))), "themes": _on_sale(db, sales, "theme", catalogue("theme", tier, owned, earned)),
            "avatars": _on_sale(db, sales, "avatar", catalogue("avatar", tier, owned, earned)), "celebrate": celebrate,
            "sale_news": sale_news(db, m.id), "sales_on": len(sales), "popup": popup_for(db, m.id),
            "daily": daily,
            "streak_info": _streak_info(db, m, p, today), **_extras(db, m, tier.key),
            "week_days": _week_days(db, cfg, m, today, p),
            "event_win": unseen_win(db, m.id), "event_news": _event_news(db, m.id), "friend_intro": _friend_intro(db, m.id),
            "godfather": {"is": bool(m.godfather), "seen": bool(m.godfather_seen)},
            "shaytan": _shaytan_for(db, m.id), "charity": _charity_for(db, m.id), "pigeon": _pigeon_for(db, m.id), "bully": _test_for("bully_for", db, m.id), "quiz": _test_for("quiz_for", db, m.id), "kitten": _test_for("kitten_for", db, m.id), "resolved": _resolved(db, m.id),
            "oath": m.oath_at is not None, "oath_note": m.oath_note or "", "toured": bool(m.toured),
            "achievements_ready": sum(1 for a in achs if a["unlocked"] and not a["claimed"]),
            "achievements_new": [{k: a[k] for k in ("key", "name", "icon", "tier", "gems")} for a in achs if a["unlocked"] and not a["claimed"]]}


@router.get("/profile")
def get_profile(v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    if v.kind != "member":
        raise HTTPException(400, "Profiles are for members")
    return _profile(db, db.get(Member, v.id))


TAKE_GEMS = 5  # (older) gems a member could take from someone on the Pillar of Shame
GOBI_GEMS = 10  # hitting someone on the Pillar of Shame with a cauliflower: once a day


@router.post("/gobi-seen")
def gobi_seen(v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    """The person hit has watched the splat."""
    if v.kind == "member":
        for g in db.scalars(select(GobiLaunch).where(GobiLaunch.victim_id == v.id, GobiLaunch.seen.is_(False))):
            g.seen = True
        db.commit()
    return {"ok": True}


@router.post("/gobi/{victim_id}")
def launch_gobi(victim_id: str, v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    """A cauliflower hit someone on the Pillar of Shame: +10 gems for the launcher, once a day."""
    if v.kind != "member":
        raise HTTPException(400, "Only members can launch a gobi")
    if victim_id == v.id:
        raise HTTPException(400, "You can't launch a gobi at yourself")
    victim = db.get(Member, victim_id)
    if not victim or not victim.active:
        raise HTTPException(404, "Member not found")
    cfg = get_settings_row(db)
    today = today_for(cfg)
    if tier_of_progress(progress_for(db, cfg, [victim], today)[victim.id]).key != "low":
        raise HTTPException(400, f"{victim.name} isn't on the Pillar of Shame")
    if db.scalar(select(GobiLaunch.id).where(GobiLaunch.launcher_id == v.id, GobiLaunch.day == today)):
        raise HTTPException(400, "You already launched today's gobi. Try again tomorrow")
    db.add(GobiLaunch(launcher_id=v.id, victim_id=victim.id, day=today, gems=GOBI_GEMS))
    db.commit()
    return {"gems": GOBI_GEMS, "at": victim.name, "profile": _profile(db, db.get(Member, v.id))}


@router.post("/take/{victim_id}")
def take_gems(victim_id: str, v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    """Take 5 gems from someone on the Pillar of Shame (once a day from each person)."""
    if v.kind != "member":
        raise HTTPException(400, "Only members can take gems")
    if victim_id == v.id:
        raise HTTPException(400, "You can't take gems from yourself")
    victim = db.get(Member, victim_id)
    if not victim or not victim.active:
        raise HTTPException(404, "Member not found")
    cfg = get_settings_row(db)
    today = today_for(cfg)
    p = progress_for(db, cfg, [victim], today)[victim.id]
    if tier_of_progress(p).key != "low":
        raise HTTPException(400, f"{victim.name} isn't on the Pillar of Shame")
    if db.scalar(select(GemTake.id).where(GemTake.taker_id == v.id, GemTake.victim_id == victim.id, GemTake.day == today)):
        raise HTTPException(400, f"You already took gems from {victim.name} today. Try again tomorrow")
    balance = gems_earned(p) + gems_claimed(db, victim.id) + achievement_gems(db, victim.id)[0] - gems_spent(db, victim.id) + gems_granted(db, victim.id)
    take = max(0, min(TAKE_GEMS, balance))
    if take == 0:
        raise HTTPException(400, f"{victim.name} has no gems left to take")
    db.add(GemTake(taker_id=v.id, victim_id=victim.id, day=today, gems=take))
    db.commit()
    return {"taken": take, "from": victim.name, "profile": _profile(db, db.get(Member, v.id))}


WATCH_RULE = True  # a task with a video must have ▶ Watch opened before it is ticked


class WatchIn(BaseModel):
    member_id: str
    date: date
    task: str = Field(max_length=24)


@router.post("/watched")
def watched(body: WatchIn, v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    """A member opened a task's video (▶ Watch): now they may tick that task today."""
    if not v.is_admin and v.id != body.member_id:
        raise HTTPException(403, "Only for yourself")
    m = _member_or_404(db, body.member_id)
    log = db.scalar(select(DayLog).where(DayLog.member_id == m.id, DayLog.day == body.date))
    if not log:
        log = DayLog(member_id=m.id, day=body.date, tasks=[], excuse="", late={}, task_excuses={}, watched=[])
        db.add(log)
    if body.task not in (log.watched or []):
        log.watched = [*(log.watched or []), body.task]
    db.commit()
    return {"watched": log.watched}


class NoteIn(BaseModel):
    member_id: str
    date: date
    task: str
    note: str = Field(min_length=2, max_length=160)


@router.post("/task-note")
def task_note(body: NoteIn, v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    """What they did for a task that asks (Assistance): saved with the day, shown under the task."""
    if not v.is_admin and v.id != body.member_id:
        raise HTTPException(403, "Only for yourself")
    if body.task not in ASK_TASKS:
        raise HTTPException(400, "That task doesn't ask")
    m = _member_or_404(db, body.member_id)
    log = db.scalar(select(DayLog).where(DayLog.member_id == m.id, DayLog.day == body.date))
    if not log:
        log = DayLog(member_id=m.id, day=body.date, tasks=[], excuse="", late={}, task_excuses={}, watched=[])
        db.add(log)
    log.task_notes = {**(log.task_notes or {}), body.task: body.note.strip()}
    db.commit()
    return {"note": body.note.strip()}


class NoteClear(BaseModel):
    member_id: str
    date: date
    task: str


@router.post("/task-note/clear")
def task_note_clear(body: NoteClear, _: Viewer = Depends(require_admin), db: Session = Depends(get_db)) -> dict:
    """Admin: reset an answer (a made-up or mistyped one). The task is unticked too, so they answer again."""
    log = db.scalar(select(DayLog).where(DayLog.member_id == body.member_id, DayLog.day == body.date))
    if log:
        log.task_notes = {k: v for k, v in (log.task_notes or {}).items() if k != body.task}
        if body.task in (log.tasks or []):
            log.tasks = [k for k in log.tasks if k != body.task]
            log.completed_at = None
        db.commit()
    return {"ok": True}


@router.post("/profile/raid-seen")
def raid_seen(v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    """The member watched the goblin raid: don't show it again."""
    if v.kind != "member":
        raise HTTPException(400, "Profiles are for members")
    m = db.get(Member, v.id)
    m.raid_owed = -1
    db.commit()
    return _profile(db, m)


@router.post("/profile/celebrated")
def celebrated(v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    """The member watched their rank-up show: don't play it again."""
    if v.kind != "member":
        raise HTTPException(400, "Profiles are for members")
    m = db.get(Member, v.id)
    cfg = get_settings_row(db)
    p = progress_for(db, cfg, [m], today_for(cfg))[m.id]
    m.seen_rank, m.seen_level_gems = tier_of_progress(p).key, p.gems_levels
    db.commit()
    return _profile(db, m)


@router.put("/profile")
def save_profile(body: ProfileIn, v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    """A member picks their picture, frame and theme from what their rank unlocked or they bought."""
    if v.kind != "member":
        raise HTTPException(400, "Profiles are for members")
    m = db.get(Member, v.id)
    cfg = get_settings_row(db)
    tier = tier_of_progress(progress_for(db, cfg, [m], today_for(cfg))[m.id])
    if tier.key == "low" and (body.avatar is not None or body.frame is not None):
        raise HTTPException(403, "🔒 Your picture and frame are locked while you're on the Pillar of Shame. "
                                 "Finish all your tasks to climb back to Member")
    owned = owned_items(db, m.id)
    prog = progress_for(db, cfg, [m], today_for(cfg))[m.id]
    earned = {a["key"] for a in _achievements(db, m, prog) if a["unlocked"]}
    old_avatar = m.avatar
    for kind, value, keys in (("avatar", body.avatar, None), ("frame", body.frame, FRAME_KEYS), ("theme", body.theme, THEME_KEYS)):
        if value is None or value == "":
            if value == "":
                setattr(m, kind, "")
            continue
        if kind == "avatar" and value not in AVATARS and price_of("avatar", value) is None:
            raise HTTPException(400, "Choose one of the pictures shown")
        if keys is not None and value not in keys:
            raise HTTPException(400, f"Choose one of the {kind}s shown")
        if not item_available(kind, value, tier, owned, earned, godfather=bool(m.godfather)):
            raise HTTPException(403, "Unlock it first: climb to its rank or buy it in the shop")
        setattr(m, kind, value)
    if body.avatar and m.avatar != old_avatar:  # tell the family (Community), unless it's a picture they already showed
        from app.models import Announcement
        from app.routers.news import _aware, system_post
        from app.tiers import _PICTURE_NAMES
        last = db.scalar(select(Announcement).where(Announcement.kind == "picture", Announcement.member_id == m.id)
                         .order_by(Announcement.created_at.desc()).limit(1))
        recent = last is not None and _aware(last.created_at) > datetime.now(timezone.utc) - timedelta(minutes=15)
        was = (last.data or {}).get("from") if recent else None
        if recent and was is not None and m.avatar == was:
            db.delete(last)  # tried pictures on and went back to the one they had: no post after all
        elif last is not None and (last.data or {}).get("avatar") == m.avatar:
            pass  # the same picture as their last post: nothing new to tell
        else:
            pic = _PICTURE_NAMES.get(m.avatar, "")
            system_post(db, "picture", m, f"{m.name} has a new picture{f': {pic}' if pic else ''}",
                        {"avatar": m.avatar, "picture": pic, "from": was if recent and was is not None else old_avatar},
                        emoji="🖼️", merge_minutes=15)
    db.commit()
    return _profile(db, m)


@router.post("/shop/buy")
def buy(body: BuyIn, v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    """Spend gems on a frame, theme or picture from the shop."""
    if v.kind != "member":
        raise HTTPException(400, "The shop is for members")
    m = db.get(Member, v.id)
    price = price_of(body.kind, body.key)
    if price is None:
        raise HTTPException(400, "That item is not sold in the shop")
    if (body.kind == "avatar" and body.key in PICTURE_UNLOCKS) or (body.kind == "theme" and body.key in THEME_UNLOCKS):
        raise HTTPException(400, "This picture can't be bought: earn its achievement to unlock it")
    if price == 0:
        raise HTTPException(400, "It's free: just tap Use")
    price, _ = priced(active_sales(db), body.kind, body.key, base_price(db, body.kind, body.key, price))
    if shop_key(body.kind, body.key) in owned_items(db, m.id):
        raise HTTPException(400, "You already have it")
    cfg = get_settings_row(db)
    p = progress_for(db, cfg, [m], today_for(cfg))[m.id]
    balance = gems_earned(p) + gems_claimed(db, m.id) + achievement_gems(db, m.id)[0] - gems_spent(db, m.id) + gems_granted(db, m.id)
    if balance < price:
        raise HTTPException(400, f"You need {price - balance} more gems. Finish tasks to earn more!")
    db.add(Purchase(member_id=m.id, item=shop_key(body.kind, body.key), price=price))
    setattr(m, body.kind, body.key)  # put it on straight away
    db.commit()
    return _profile(db, m)


def _shaytan_beaten(db: Session, member_id: str) -> int:
    from sqlalchemy import func

    from app.models import Temptation
    return int(db.scalar(select(func.count()).select_from(Temptation).where(Temptation.member_id == member_id,
                                                                            Temptation.answer == "no")) or 0)


def _sadaqah_given(db: Session, member_id: str) -> int:
    from sqlalchemy import func

    from app.models import CharityTest
    return int(db.scalar(select(func.count()).select_from(CharityTest).where(CharityTest.member_id == member_id,
                                                                             CharityTest.answer == "give")) or 0)


def _kitten_watered(db: Session, member_id: str) -> int:
    from sqlalchemy import func

    from app.models import KittenTest
    return int(db.scalar(select(func.count()).select_from(KittenTest).where(KittenTest.member_id == member_id,
                                                                            KittenTest.answer == "water")) or 0)


def _kind_replies(db: Session, member_id: str) -> int:
    from sqlalchemy import func

    from app.models import BullyTest
    return int(db.scalar(select(func.count()).select_from(BullyTest).where(BullyTest.member_id == member_id,
                                                                           BullyTest.answer.in_(("kind", "forgive")))) or 0)


def _achievements(db: Session, m: Member, p: Progress) -> list[dict]:
    _, got = achievement_gems(db, m.id)
    owned = owned_items(db, m.id)
    purchases = len([i for i in owned if not i.startswith(("freeze:", "saver:"))])
    from app.tiers import PICTURE_UNLOCKS, SHOP_PICTURES
    mine = [r for k, _, c, r in SHOP_PICTURES
            if f"avatar:{k}" in owned or (c == 0 and k not in PICTURE_UNLOCKS) or (k in PICTURE_UNLOCKS and PICTURE_UNLOCKS[k] in got)]
    facts = Facts(p=p, gems_earned=gems_earned(p) + gems_claimed(db, m.id), purchases=purchases, chests=chests_opened(db, m.id),
                  quests=len(m.quest_starts or []), oath=1 if m.oath_at else 0, godfather=1 if m.godfather else 0,
                  shaytan=_shaytan_beaten(db, m.id), sadaqah=_sadaqah_given(db, m.id), kindness=_kind_replies(db, m.id), mercy=_kitten_watered(db, m.id),
                  pictures=len(mine), rarities=len(set(mine)), name_styles=sum(1 for i in owned if i.startswith("name:")), **dict(zip(("first", "second", "third"), placings(db, m.id).values())))
    return evaluate_achievements(facts, got)


@router.get("/achievements")
def achievements(member_id: str | None = None, v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    """Every achievement with progress; members see their own, parents can look at anyone's."""
    mid = member_id if v.is_admin and member_id else v.id
    if v.kind != "member" and not member_id:
        raise HTTPException(400, "Choose a member")
    m = _member_or_404(db, mid)
    cfg = get_settings_row(db)
    p = progress_for(db, cfg, [m], today_for(cfg))[m.id]
    items = _achievements(db, m, p)
    return {"member": {"id": m.id, "name": m.name}, "items": items,
            "unlocked": sum(1 for a in items if a["unlocked"]), "total": len(items)}


@router.post("/achievements/{key}/claim")
def claim_achievement(key: str, v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    """Collect an unlocked achievement's gems (once)."""
    if v.kind != "member":
        raise HTTPException(400, "Achievements are for members")
    a = ACHIEVEMENT_BY_KEY.get(key)
    if not a:
        raise HTTPException(404, "No such achievement")
    m = db.get(Member, v.id)
    cfg = get_settings_row(db)
    p = progress_for(db, cfg, [m], today_for(cfg))[m.id]
    item = next((x for x in _achievements(db, m, p) if x["key"] == key), None)
    if item is None:
        raise HTTPException(404, "No such achievement")
    if item["claimed"]:
        raise HTTPException(400, "Already collected")
    if not item["unlocked"]:
        raise HTTPException(400, f"Not yet: {item['progress']}/{item['goal']}")
    db.add(AchievementClaim(member_id=m.id, key=key, gems=a.gems))
    if key not in NO_POST_ACHIEVEMENTS:
        _post_achievement(db, m, a)
    db.commit()
    return achievements(None, v, db)


NO_POST_ACHIEVEMENTS = {"oath"}  # everyone swears the oath: not news
_TIER_LABEL = {"bronze": "Common", "silver": "Rare", "gold": "Epic", "legend": "Legendary", "godfather": "Godfather"}


def _post_achievement(db: Session, m: Member, a) -> None:
    """Community post when a member collects an achievement. Several collected within 10 minutes ("Collect all")
    go into one post."""
    from app.routers.news import system_post
    item = {"key": a.key, "name": a.name, "icon": a.icon, "tier": a.tier, "tier_name": _TIER_LABEL.get(a.tier, ""), "gems": a.gems}
    recent = db.scalar(select(Announcement).where(Announcement.kind == "achievement", Announcement.member_id == m.id)
                       .order_by(Announcement.created_at.desc()).limit(1))
    items = [item]
    if recent:
        t = recent.created_at if recent.created_at.tzinfo else recent.created_at.replace(tzinfo=timezone.utc)
        if t > datetime.now(timezone.utc) - timedelta(minutes=10):
            items = [x for x in (recent.data or {}).get("items", []) if x.get("key") != a.key] + [item]
    title = (f"{m.name} earned {a.name}!" if len(items) == 1 else f"{m.name} earned {len(items)} achievements!")
    system_post(db, "achievement", m, title, {"items": items}, emoji="🏅", merge_minutes=10)


class OathIn(BaseModel):
    words: str = Field(max_length=40)


@router.post("/oath")
def swear_oath(body: OathIn, v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    """The Oath of Honor: the member types I SWEAR to mark tasks only after doing them, honestly."""
    if v.kind != "member":
        raise HTTPException(400, "The oath is for members")
    if " ".join(body.words.upper().split()) != "I SWEAR":
        raise HTTPException(400, "Type I SWEAR to take the oath")
    m = db.get(Member, v.id)
    if m.oath_at is None:
        m.oath_at = datetime.now(timezone.utc)
        m.oath_note = ""
        db.commit()
    return _profile(db, m)


def _new_likes(db: Session, m: Member) -> dict | None:
    """Likes on this member's posts (a new picture, a win) since they last looked, not counting their own."""
    if m.likes_seen_at is None:  # first time: start counting from now
        m.likes_seen_at = datetime.now(timezone.utc)
        db.commit()
        return None
    since = m.likes_seen_at if m.likes_seen_at.tzinfo else m.likes_seen_at.replace(tzinfo=timezone.utc)
    rows = db.execute(select(PostLike.name, PostLike.created_at, Announcement.kind, Announcement.data)
                      .join(Announcement, Announcement.id == PostLike.post_id)
                      .where(Announcement.member_id == m.id, PostLike.who != f"member:{m.id}", Announcement.kind != "kitten")
                      .order_by(PostLike.created_at.desc())).all()
    rows = [r for r in rows if (r[1] if r[1].tzinfo else r[1].replace(tzinfo=timezone.utc)) > since]
    if not rows:
        return None
    names = list(dict.fromkeys(r[0] for r in rows))
    kind, data = rows[0][2], rows[0][3] or {}
    what = (f"your new picture{' (' + data['picture'] + ')' if data.get('picture') else ''}" if kind == "picture"
            else "your win" if kind == "win" else "your achievement" if kind == "achievement" else "your post")
    return {"names": names[:2], "count": len(names), "likes": len(rows), "what": what}


@router.post("/profile/likes-seen")
def likes_seen(v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    m = db.get(Member, v.id) if v.kind == "member" else None
    if m:
        m.likes_seen_at = datetime.now(timezone.utc)
        db.commit()
    return {"ok": True}


@router.post("/profile/avatar-nudge-seen")
def avatar_nudge_seen(v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    m = db.get(Member, v.id) if v.kind == "member" else None
    if m:
        m.avatar_nudge = False
        db.commit()
    return {"ok": True}


@router.post("/profile/godfather-seen")
def godfather_seen(v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    """The member has watched their "You are a Godfather" show."""
    m = db.get(Member, v.id) if v.kind == "member" else None
    if m:
        m.godfather_seen = True
        db.commit()
    return {"ok": True}


@router.post("/toured")
def finish_tour(v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    if v.kind != "member":
        raise HTTPException(400, "The tour is for members")
    m = db.get(Member, v.id)
    m.toured = True
    db.commit()
    return _profile(db, m)


@router.post("/claim")
def claim_daily(v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    """The weekly treasure map is gone: streak chests come at the milestones now (7, 30, 50, 100 days)."""
    raise HTTPException(410, "The weekly map has been replaced by streak milestones")
    if v.kind != "member":
        raise HTTPException(400, "The daily chest is for members")
    m = db.get(Member, v.id)
    cfg = get_settings_row(db)
    today = today_for(cfg, m)
    p = progress_for(db, cfg, [m], today)[m.id]
    w = _weekly_map(db, m, tier_of_progress(p), p, today)
    if w["claimed_today"]:
        raise HTTPException(400, "Already opened today. Come back tomorrow!")
    if w["step"] >= len(WEEKLY_MAP):
        raise HTTPException(400, "This week's map is complete! A new one starts on Sunday")
    if not w["available"]:
        raise HTTPException(400, "Finish all of today's tasks to light your streak, then open today's chest")
    db.add(DailyClaim(member_id=m.id, day=today, gems=w["gems"]))
    db.commit()
    return _profile(db, m)


@router.post("/quest")
def start_quest(body: QuestIn, v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    """Give up 🔮 Obsidian and restart at I on the road to 👑 Legendary."""
    m = _member_or_404(db, body.member_id)
    if not v.is_admin and v.id != m.id:
        raise HTTPException(403, "Only you or a parent can start your quest")
    cfg = get_settings_row(db)
    today = today_for(cfg, m)
    p = progress_for(db, cfg, [m], today)[m.id]
    if not can_start_quest(p):
        raise HTTPException(400, "Only an 🔮 Obsidian member can start the Legendary quest")
    m.quest_starts = [*(m.quest_starts or []), f"{today.isoformat()}@{datetime.now(timezone.utc).isoformat()}"]
    db.commit()
    return _status(progress_for(db, cfg, [m], today)[m.id])


@router.get("/quest-info")
def quest_info(v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    """The Legendary quest page: the prize, the tasks as they are on the quest, and who is on it or Legendary now."""
    cfg = get_settings_row(db)
    today = today_for(cfg)
    leg = scoring.RANK_ORDER.index("legendary")
    plan = scoring.day_plan(load_tasks(db), None, today, leg, quest=True)
    members = active_members(db)
    prog = progress_for(db, cfg, members, today)
    people = []
    for m in members:
        p = prog[m.id]
        state = "legendary" if p.legendary else "quest" if p.quest_start is not None else "ready" if can_start_quest(p) else ""
        if state:
            people.append({"id": m.id, "name": m.name, "avatar": m.avatar, "state": state, "days": p.quest_days,
                           "level": p.level, "since": p.legendary_since.isoformat() if p.legendary_since else None})
    me = None
    if v.kind == "member" and v.id in prog:
        p = prog[v.id]
        me = {"status": _status(p), "level": p.level, "goal": LEGENDARY_LEVEL}
    return {"prize": cfg.legendary_gems if cfg.legendary_gems is not None else 1000, "day_gems": cfg.quest_day_gems or 0,
            "goal": LEGENDARY_LEVEL, "bonus": True,
            "tasks": [{"key": t.key, "label": t.label_on(today), "group": t.group, "quest_only": t.min_rank == "legendary"} for t in plan],
            "people": people, "me": me}


ONLINE_SECONDS = 75  # "online" = really used the app within this long (pings come every 20 s while active)


class PingIn(BaseModel):
    page: str = Field(default="", max_length=40)


@router.post("/ping", status_code=204)
def ping(body: PingIn, v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> None:
    """Sent only while the member is actually using the app (the tab is in view and they touched, typed or scrolled
    in the last minute), so an open tab in the background doesn't count as online."""
    if v.kind != "member":
        return
    m = db.get(Member, v.id)
    if m:
        m.active_at, m.active_page = datetime.now(timezone.utc), body.page
        db.commit()


@router.get("/online")
def online(v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    """The admin's view: who is using the app right now, and when each member last was."""
    if not v.is_admin:
        raise HTTPException(403, "For the admin")
    now = datetime.now(timezone.utc)
    out = {}
    for m in active_members(db):
        at = m.active_at
        if at is not None and at.tzinfo is None:
            at = at.replace(tzinfo=timezone.utc)
        out[m.id] = {"online": at is not None and (now - at).total_seconds() <= ONLINE_SECONDS,
                     "at": at.isoformat() if at else None, "page": m.active_page or ""}
    return out


@router.get("/rank-tasks")
def rank_tasks(_: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    """Each rank's daily tasks, as they are set for that rank (for the Ranks page)."""
    cfg = get_settings_row(db)
    today = today_for(cfg)
    specs = load_tasks(db)
    return {r: [{"key": t.key, "label": t.label_on(today), "group": t.group, "new": bool(t.min_rank) and t.min_rank == r}
                for t in scoring.day_plan(specs, None, today, i)]
            for i, r in enumerate(scoring.RANK_ORDER) if i >= 1}



# ---------------------------------------------------------------- the streak: days in a row, milestones, freezes
FREEZE_PRICE = 30  # gems for one streak freeze
FREEZE_MAX = 2  # how many can be held at once


def _post_rank_move(db: Session, m: Member, now: str) -> bool:
    """Post in Community whenever a member's rank changes, up or down. The first time, it's only remembered."""
    from app.routers.news import system_post
    from app.tiers import BY_KEY as TIER_BY_KEY, TIER_ORDER
    before = m.shown_rank or ""
    if now == before:
        return False
    m.shown_rank = now
    if not before or before not in TIER_ORDER or now not in TIER_ORDER:
        return True
    if before == "low" and now != "low":
        m.comeback = True  # off the Pillar of Shame: the comeback show plays on their next visit
    t = TIER_BY_KEY.get(now)
    name = t.name if t else now.title()
    if TIER_ORDER.index(now) > TIER_ORDER.index(before):
        title = f"{m.name} climbed back off the Pillar of Shame!" if before == "low" else f"{m.name} went up to {name}!"
        system_post(db, "rankup", m, title, {"rank": now, "from": before}, emoji=t.emoji if t else "🎖️")
    else:
        title = f"{m.name} fell onto the Pillar of Shame" if now == "low" else f"{m.name} dropped to {name}"
        system_post(db, "rankdown", m, title, {"rank": now, "from": before}, emoji="📉")
    return True


def _sync_streak_and_rank(db: Session, m: Member, p: Progress) -> None:
    """Record new streak milestones (each posts in Community and leaves a chest to open) and post a new rank."""
    from app.models import StreakMilestone
    from app.progress import STREAK_MILESTONES
    from app.routers.news import system_post
    have = {(r.days, r.run_start) for r in db.scalars(select(StreakMilestone).where(StreakMilestone.member_id == m.id))}
    changed = False
    for days, start, reached in p.milestones:
        if start is None or (days, start) in have:
            continue
        db.add(StreakMilestone(member_id=m.id, days=days, run_start=start, reached_on=reached, gems=STREAK_MILESTONES.get(days, 0)))
        system_post(db, "streak", m, f"{m.name} is on a {days}-day streak! 🔥", {"days": days}, emoji="🔥")
        changed = True
    reached = [r for r in scoring.RANK_ORDER[1:] if r in p.ranks_reached]
    if reached and reached[-1] != (m.posted_rank or ""):
        m.posted_rank = reached[-1]  # the highest rank ever reached (kept for the record)
        changed = True
    changed = _post_rank_move(db, m, tier_of_progress(p).key) or changed
    if changed:
        db.commit()


def _streak_info(db: Session, m: Member, p: Progress, today: date) -> dict:
    from app.models import StreakMilestone
    from app.progress import STREAK_MILESTONES
    nxt = next((d for d in sorted(STREAK_MILESTONES) if d > p.streak), None)
    days = [{"date": d.isoformat(), "state": p.streak_days.get(d, "none")} for d in (today - timedelta(days=i) for i in range(41, -1, -1))]
    chests = [{"id": r.id, "days": r.days, "gems": r.gems} for r in db.scalars(
        select(StreakMilestone).where(StreakMilestone.member_id == m.id, StreakMilestone.claimed.is_(False)).order_by(StreakMilestone.days))]
    return {"current": p.streak, "best": p.best_streak, "start": p.streak_start.isoformat() if p.streak_start else None,
            "alive_today": p.streak_days.get(today) == "done", "days": days,
            "next": {"days": nxt, "gems": STREAK_MILESTONES[nxt], "left": nxt - p.streak} if nxt else None,
            "milestones": [{"days": d, "gems": g, "reached": p.best_streak >= d} for d, g in sorted(STREAK_MILESTONES.items())],
            "freezes": p.freezes_left, "freezes_used": p.freezes_used, "freeze_price": priced(active_sales(db), "freeze", "", base_price(db, "freeze", "", FREEZE_PRICE))[0], "freeze_was": base_price(db, "freeze", "", FREEZE_PRICE), "freeze_max": FREEZE_MAX,
            "chests": chests}


@router.post("/streak/freeze")
def buy_freeze(v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    """Buy a streak freeze: it saves the streak once, on a weekday when not every task got done."""
    if v.kind != "member":
        raise HTTPException(400, "Streak freezes are for members")
    m = db.get(Member, v.id)
    cfg = get_settings_row(db)
    p = progress_for(db, cfg, [m], today_for(cfg))[m.id]
    if p.freezes_left >= FREEZE_MAX:
        raise HTTPException(400, f"You can hold {FREEZE_MAX} streak freezes at most")
    cost = priced(active_sales(db), "freeze", "", base_price(db, "freeze", "", FREEZE_PRICE))[0]
    if gem_balance(db, cfg, m) < cost:
        raise HTTPException(400, f"A streak freeze costs {cost} gems")
    import secrets
    db.add(Purchase(member_id=m.id, item=f"freeze:{secrets.token_hex(8)}", price=cost))
    db.commit()
    return _profile(db, m)


@router.post("/streak/chest/{chest_id}")
def open_streak_chest(chest_id: str, v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    from app.models import StreakMilestone
    r = db.get(StreakMilestone, chest_id)
    if not r or v.kind != "member" or r.member_id != v.id:
        raise HTTPException(404, "No such chest")
    if r.claimed:
        raise HTTPException(400, "Already opened")
    r.claimed = True
    db.commit()
    return _profile(db, db.get(Member, v.id))



# ---------------------------------------------------------------- shop extras: name styles and Task Savers
NAME_STYLES = {  # key -> (name, gems)
    "gold": ("Golden", 1500), "royal": ("Royal purple", 2000), "fire": ("Fire", 2500), "ice": ("Ice", 2500),
    "neon": ("Neon glow", 3000), "rainbow": ("Rainbow", 4000), "galaxy": ("Galaxy", 5000),
    "aurora": ("Aurora", 6000), "diamond": ("Diamond", 8000),
    "legendary": ("Legendary", 0),
}
RANK_NAME_STYLES = {"legendary": "legendary"}  # name styles that come with a rank (not sold): key -> rank needed


def name_style_has(m: Member, owned: set[str], key: str, tier_key: str) -> bool:
    need = RANK_NAME_STYLES.get(key)
    if need:
        from app.tiers import TIER_ORDER
        return TIER_ORDER.index(tier_key) >= TIER_ORDER.index(need)
    return f"name:{key}" in owned


def name_style_shown(m: Member, tier_key: str) -> str:
    """The name style to show: a rank's style only while the member holds that rank."""
    k = m.name_style or ""
    need = RANK_NAME_STYLES.get(k)
    if need:
        from app.tiers import TIER_ORDER
        if TIER_ORDER.index(tier_key) < TIER_ORDER.index(need):
            return ""
    return k
SAVER_PRICE, SAVER_MAX, SAVER_DAYS = 100, 3, 7  # a Task Saver: gems, most held at once, how many days back it reaches


def savers_left(db: Session, member_id: str) -> int:
    from sqlalchemy import func
    from app.models import TaskSaverUse
    bought = db.scalar(select(func.count()).select_from(Purchase).where(Purchase.member_id == member_id, Purchase.item.like("saver:%"),
                                                                     Purchase.item.not_like("saver:take-%"))) or 0
    taken = db.scalar(select(func.count()).select_from(Purchase).where(Purchase.member_id == member_id, Purchase.item.like("saver:take-%"))) or 0
    bought -= taken
    used = db.scalar(select(func.count()).select_from(TaskSaverUse).where(TaskSaverUse.member_id == member_id)) or 0
    return max(0, int(bought) - int(used))


def _extras(db: Session, m: Member, tier_key: str) -> dict:
    owned = owned_items(db, m.id)
    sales = active_sales(db)
    styles = [{"key": k, "name": n, "price": base_price(db, "name", k, p), "owned": name_style_has(m, owned, k, tier_key), "rank": RANK_NAME_STYLES.get(k)}
              for k, (n, p) in NAME_STYLES.items()]
    apply_to_items(sales, "name", [x for x in styles if not x["owned"]])
    return {"name_style": name_style_shown(m, tier_key), "name_styles": styles,
            "savers": savers_left(db, m.id), "saver_price": priced(sales, "saver", "", base_price(db, "saver", "", SAVER_PRICE))[0], "saver_was": base_price(db, "saver", "", SAVER_PRICE), "saver_max": SAVER_MAX, "saver_days": SAVER_DAYS}


class NameStyleIn(BaseModel):
    key: str = Field(default="", max_length=16)


@router.post("/name-style")
def set_name_style(body: NameStyleIn, v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    """Wear a name style (buying it first if needed); "" for the plain name."""
    if v.kind != "member":
        raise HTTPException(400, "Name styles are for members")
    m = db.get(Member, v.id)
    if body.key and body.key not in NAME_STYLES:
        raise HTTPException(400, "No such name style")
    if body.key in RANK_NAME_STYLES:
        cfg = get_settings_row(db)
        tk = tier_of_progress(progress_for(db, cfg, [m], today_for(cfg))[m.id]).key
        if not name_style_has(m, set(), body.key, tk):
            raise HTTPException(400, "This name style comes with the Legendary rank")
    elif body.key and f"name:{body.key}" not in owned_items(db, m.id):
        price = priced(active_sales(db), "name", body.key, base_price(db, "name", body.key, NAME_STYLES[body.key][1]))[0]
        if gem_balance(db, get_settings_row(db), m) < price:
            raise HTTPException(400, f"You need {price} gems")
        db.add(Purchase(member_id=m.id, item=f"name:{body.key}", price=price))
    m.name_style = body.key
    db.commit()
    return _profile(db, m)


class GoalIn(BaseModel):
    target: str = Field(default="", max_length=60)  # "avatar:phoenix", "frame:galaxy", "theme:ocean", "name:gold"; "" to clear


@router.post("/goal")
def set_goal(body: GoalIn, v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    if v.kind != "member":
        raise HTTPException(400, "Goals are for members")
    m = db.get(Member, v.id)
    if body.target and body.target.split(":", 1)[0] not in ("avatar", "frame", "theme", "name"):
        raise HTTPException(400, "Pick something from the shop")
    m.goal = body.target
    db.commit()
    out = _profile(db, m)
    if body.target and not out["goal"]:
        m.goal = ""
        db.commit()
        raise HTTPException(400, "That can't be a goal (it's already yours, or it isn't sold)")
    return out


class GoalsIn(BaseModel):
    goals: dict[str, str] = Field(default_factory=dict)  # rarity -> picture key ("" to clear that one)
    done: bool = False  # the goal picker finished


@router.post("/goals")
def set_goals(body: GoalsIn, v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    """Set a goal picture for one or more rarities (each must be a picture of that rarity sold in the shop)."""
    from app.tiers import _PICTURE_RARITY, PICTURE_UNLOCKS, SHOP_PICTURES
    if v.kind != "member":
        raise HTTPException(400, "Goals are for members")
    m = db.get(Member, v.id)
    sold = {k for k, _, c, _ in SHOP_PICTURES if c > 0 and k not in PICTURE_UNLOCKS}
    goals = dict(m.goals or {})
    for r, key in body.goals.items():
        if r not in RARITY_ORDER:
            raise HTTPException(400, "No such rarity")
        if key and (key not in sold or _PICTURE_RARITY.get(key) != r):
            raise HTTPException(400, f"Pick a {r} picture from the shop")
        if key:
            goals[r] = key
        else:
            goals.pop(r, None)
    m.goals = goals
    if body.done:
        m.goal_pick = False
    db.commit()
    return _profile(db, m)


@router.post("/saver/buy")
def buy_saver(v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    if v.kind != "member":
        raise HTTPException(400, "Task Savers are for members")
    m = db.get(Member, v.id)
    if savers_left(db, m.id) >= SAVER_MAX:
        raise HTTPException(400, f"You can hold {SAVER_MAX} Task Savers at most")
    cost = priced(active_sales(db), "saver", "", base_price(db, "saver", "", SAVER_PRICE))[0]
    if gem_balance(db, get_settings_row(db), m) < cost:
        raise HTTPException(400, f"A Task Saver costs {cost} gems")
    import secrets
    db.add(Purchase(member_id=m.id, item=f"saver:{secrets.token_hex(8)}", price=cost))
    db.commit()
    return _profile(db, m)


class SaverIn(BaseModel):
    date: date
    task: str = Field(max_length=40)


@router.post("/saver/use")
def use_saver(body: SaverIn, v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    """Count one missed task on a finished day (up to SAVER_DAYS back) as done."""
    from app.models import TaskSaverUse
    if v.kind != "member":
        raise HTTPException(400, "Task Savers are for members")
    m = db.get(Member, v.id)
    cfg = get_settings_row(db)
    today = today_for(cfg, m)
    if not (today - timedelta(days=SAVER_DAYS) <= body.date < today) or body.date < member_start(cfg, m):
        raise HTTPException(400, f"A Task Saver works on the last {SAVER_DAYS} days (not today)")
    if savers_left(db, m.id) < 1:
        raise HTTPException(400, "You have no Task Saver. Buy one in the shop")
    prog = progress_for(db, cfg, [m], today)[m.id]
    rank_i, bonus_on = _rank_and_bonus(prog, body.date, today)
    plan = scoring.day_plan(load_tasks(db), scoring.for_member(load_periods(db), m.id), body.date, rank_i, quest=bonus_on)
    if body.task not in {t.key for t in plan} | {"gate"}:
        raise HTTPException(400, "That task wasn't on that day")
    log = db.scalar(select(DayLog).where(DayLog.member_id == m.id, DayLog.day == body.date))
    if log is None:
        log = DayLog(member_id=m.id, day=body.date, tasks=[], excuse="", late={})
        db.add(log)
    if body.task in (log.tasks or []):
        raise HTTPException(400, "That task is already done")
    log.tasks = [*(log.tasks or []), body.task]
    db.add(TaskSaverUse(member_id=m.id, day=body.date, task=body.task))
    db.commit()
    return _day_view(db, m, body.date, v)
