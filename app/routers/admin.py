import re
from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from zoneinfo import available_timezones

from app.db import get_db
from app.deps import Viewer, require_admin
from app.models import Adjustment, DayLog, GemGrant, Member, Period, TaskDef
from app.scoring import DEFAULT_SPECS, RANK_ORDER, TaskSpec
from app.security import hash_secret
from app.services import gem_balance, get_settings_row, today_for
from app.tiers import tier_for
from app.sheet_import import parse_sheet

router = APIRouter(prefix="/admin", tags=["admin"])

PIN = Field(default=None, pattern=r"^\d{4,8}$")


class MemberIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    code: str | None = Field(default=None, min_length=1, max_length=3, pattern=r"^[A-Za-z]+$")  # made from the name
    base_honor: int = Field(default=1, ge=-1000, le=1000)
    pin: str | None = PIN


class MemberPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    code: str | None = Field(default=None, min_length=1, max_length=3, pattern=r"^[A-Za-z]+$")
    base_honor: int | None = Field(default=None, ge=-1000, le=1000)
    pin: str | None = PIN
    sort_order: int | None = None
    active: bool | None = None
    avatar: str | None = Field(default=None, max_length=16)
    godfather: bool | None = None
    timezone: str | None = Field(default=None, max_length=64)  # "" = the family's time zone


class AdjustmentIn(BaseModel):
    member_id: str
    delta: int = Field(ge=-100, le=100)
    note: str = Field(default="", max_length=200)

    @field_validator("delta")
    @classmethod
    def _nonzero(cls, v: int) -> int:
        if v == 0:
            raise ValueError("Change must not be zero")
        return v


class SettingsIn(BaseModel):
    score_from: date | None = None
    cut_misses: int | None = Field(default=None, ge=1, le=17)
    timezone: str | None = None
    legendary_gems: int | None = Field(default=None, ge=0, le=100_000)
    quest_day_gems: int | None = Field(default=None, ge=0, le=10_000)


class ImportIn(BaseModel):
    text: str = Field(max_length=2_000_000)
    start: date
    end: date
    # Which member each letter in the sheet means, e.g. {"S": "<member id>"}. Letters left out are skipped.
    mapping: dict[str, str] = Field(default_factory=dict)


class PreviewIn(BaseModel):
    text: str = Field(max_length=2_000_000)


def _make_code(name: str, taken: set[str]) -> str:
    """A short internal tag for a member (never shown); unique, letters only."""
    letters = "".join(ch for ch in name if ch.isascii() and ch.isalpha()) or "M"
    for n in (1, 2, 3):
        c = letters[:n].capitalize()
        if c.lower() not in taken:
            return c
    i = 0
    while True:
        c = (letters[0].upper() + "ABCDEFGHIJKLMNOPQRSTUVWXYZ"[i % 26] + "ABCDEFGHIJKLMNOPQRSTUVWXYZ"[i // 26 % 26])
        if c.lower() not in taken:
            return c
        i += 1


def _member_out(m: Member) -> dict:
    return {"id": m.id, "name": m.name, "code": m.code, "base_honor": m.base_honor, "has_pin": bool(m.pin_hash),
            "sort_order": m.sort_order, "active": m.active, "avatar": m.avatar, "early_ticks": m.early_ticks or 0,
            "godfather": bool(m.godfather), "avatar_nudge": bool(m.avatar_nudge), "timezone": m.timezone or ""}




@router.get("/members")
def list_members(_: Viewer = Depends(require_admin), db: Session = Depends(get_db)) -> list[dict]:
    from app.routers.sales import base_price
    from app.services import owned_items
    from app.tiers import _PICTURE_NAMES, price_of
    out = []
    for m in db.scalars(select(Member).order_by(Member.sort_order, Member.name)):
        row = _member_out(m)
        owned = owned_items(db, m.id) if m.goals else set()
        row["goals"] = [{"rarity": r, "key": k, "name": _PICTURE_NAMES.get(k, k), "price": base_price(db, "avatar", k, price_of("avatar", k) or 0),
                         "owned": f"avatar:{k}" in owned} for r, k in (m.goals or {}).items() if k]
        out.append(row)
    return out


@router.post("/members", status_code=201)
def add_member(body: MemberIn, _: Viewer = Depends(require_admin), db: Session = Depends(get_db)) -> dict:
    last = db.scalar(select(func.max(Member.sort_order))) or 0
    taken = {c.lower() for c in db.scalars(select(Member.code))}
    code = body.code.strip() if body.code else _make_code(body.name.strip(), taken)
    m = Member(name=body.name.strip(), code=code, base_honor=body.base_honor, sort_order=last + 1,
               pin_hash=hash_secret(body.pin) if body.pin else None,
               seen_rank=tier_for(body.base_honor, False).key,  # climbs from here on get their rank-up show
               raid_depth=min(0, max(body.base_honor, -3)))  # starting on the Pillar of Shame isn't a fall: no raid
    db.add(m)
    db.commit()
    return _member_out(m)


@router.patch("/members/{member_id}")
def edit_member(member_id: str, body: MemberPatch, _: Viewer = Depends(require_admin),
                db: Session = Depends(get_db)) -> dict:
    m = db.get(Member, member_id)
    if not m:
        raise HTTPException(404, "Member not found")
    data = body.model_dump(exclude_unset=True)
    if "timezone" in data:
        tz = (data.pop("timezone") or "").strip()
        if tz and tz not in available_timezones():
            raise HTTPException(400, "Unknown time zone. Use a name like Asia/Karachi or America/New_York")
        m.timezone = tz
    if "pin" in data:
        pin = data.pop("pin")
        m.pin_hash = hash_secret(pin) if pin else None
    for k, val in data.items():
        if val is not None:
            setattr(m, k, val.strip() if isinstance(val, str) else val)
    if not m.godfather and m.frame == "godfather":
        m.frame = ""  # no longer a Godfather: the frame comes off
    if "godfather" in data and data["godfather"]:
        m.godfather_seen = False  # show them the Godfather reveal next time they open the app
    db.commit()
    return _member_out(m)


@router.post("/members/{member_id}/avatar-nudge")
def avatar_nudge(member_id: str, _: Viewer = Depends(require_admin), db: Session = Depends(get_db)) -> dict:
    """Send "Don't forget to set your avatar!": the member sees it the next time they open the app."""
    m = db.get(Member, member_id)
    if not m:
        raise HTTPException(404, "Member not found")
    if m.avatar:
        raise HTTPException(400, f"{m.name} already has a picture")
    m.avatar_nudge = True
    db.commit()
    return _member_out(m)


class GemsIn(BaseModel):
    delta: int | None = Field(default=None, ge=-100000, le=100000)  # give (+) or take (−)
    balance: int | None = Field(default=None, ge=0, le=1000000)  # or set the balance to exactly this
    note: str = Field(default="", max_length=200)


class ThemeIn(BaseModel):
    theme: str = Field(pattern=r"^(white|dark)$")


@router.put("/theme")
def set_theme(body: ThemeIn, v: Viewer = Depends(require_admin), db: Session = Depends(get_db)) -> dict:
    """The parent's own look: white or dark (members pick theirs in the shop)."""
    from app.models import Admin
    a = db.get(Admin, v.id)
    if not a:
        raise HTTPException(404, "Admin not found")
    a.theme = body.theme
    db.commit()
    return {"theme": a.theme}


@router.get("/gems")
def gem_balances(_: Viewer = Depends(require_admin), db: Session = Depends(get_db)) -> dict:
    """Every member's gem balance."""
    cfg = get_settings_row(db)
    return {m.id: gem_balance(db, cfg, m) for m in db.scalars(select(Member))}


@router.post("/members/{member_id}/gems")
def change_gems(member_id: str, body: GemsIn, v: Viewer = Depends(require_admin), db: Session = Depends(get_db)) -> dict:
    """Give or take gems, or set a member's balance. Taking never goes below 0."""
    m = db.get(Member, member_id)
    if not m:
        raise HTTPException(404, "Member not found")
    cfg = get_settings_row(db)
    now = gem_balance(db, cfg, m)
    if body.balance is not None:
        delta = body.balance - now
    elif body.delta is not None:
        delta = max(body.delta, -now)
    else:
        raise HTTPException(422, "Say how many gems")
    if delta:
        db.add(GemGrant(member_id=m.id, delta=delta, note=body.note.strip(), created_by=v.name))
        db.commit()
    return {"balance": now + delta, "delta": delta}


class PowerUpIn(BaseModel):
    kind: str = Field(pattern="^(freeze|saver)$")
    delta: int = Field(ge=-10, le=10)


def _powerups(db: Session, m: Member) -> dict:
    from app.routers.board import savers_left
    from app.services import progress_for, today_for
    cfg = get_settings_row(db)
    p = progress_for(db, cfg, [m], today_for(cfg))[m.id]
    return {"freezes": p.freezes_left, "savers": savers_left(db, m.id)}


@router.get("/members/{member_id}/powerups")
def get_powerups(member_id: str, _: Viewer = Depends(require_admin), db: Session = Depends(get_db)) -> dict:
    m = db.get(Member, member_id)
    if not m:
        raise HTTPException(404, "Member not found")
    return _powerups(db, m)


@router.post("/members/{member_id}/powerups")
def change_powerups(member_id: str, body: PowerUpIn, _: Viewer = Depends(require_admin), db: Session = Depends(get_db)) -> dict:
    """Give (+) or take (−) Streak Freezes or Task Savers. Free; taking never goes below 0."""
    import secrets
    from app.models import Purchase
    m = db.get(Member, member_id)
    if not m:
        raise HTTPException(404, "Member not found")
    have = _powerups(db, m)["freezes" if body.kind == "freeze" else "savers"]
    n = body.delta if body.delta > 0 else -min(-body.delta, have)
    for _ in range(abs(n)):
        db.add(Purchase(member_id=m.id, item=f"{body.kind}:{'gift' if n > 0 else 'take'}-{secrets.token_hex(6)}", price=0))
    g = dict(m.gifts or {})  # a gift box shows on their next visit (taking one away is silent)
    g[body.kind] = max(0, g.get(body.kind, 0) + n)
    m.gifts = {k: v for k, v in g.items() if v > 0}
    db.commit()
    return _powerups(db, m)


@router.delete("/members/{member_id}", status_code=204)
def delete_member(member_id: str, _: Viewer = Depends(require_admin), db: Session = Depends(get_db)) -> None:
    m = db.get(Member, member_id)
    if m:
        for model in (DayLog, Adjustment):
            for row in db.scalars(select(model).where(model.member_id == member_id)):
                db.delete(row)
        db.delete(m)
        db.commit()


@router.get("/adjustments")
def list_adjustments(_: Viewer = Depends(require_admin), db: Session = Depends(get_db)) -> list[dict]:
    rows = db.scalars(select(Adjustment).order_by(Adjustment.created_at.desc()).limit(100))
    return [{"id": a.id, "member_id": a.member_id, "delta": a.delta, "note": a.note,
             "created_at": a.created_at.isoformat(), "created_by": a.created_by} for a in rows]


@router.post("/adjustments", status_code=201)
def add_adjustment(body: AdjustmentIn, v: Viewer = Depends(require_admin), db: Session = Depends(get_db)) -> dict:
    if not db.get(Member, body.member_id):
        raise HTTPException(404, "Member not found")
    a = Adjustment(member_id=body.member_id, delta=body.delta, note=body.note.strip(), created_by=v.name)
    db.add(a)
    db.commit()
    return {"id": a.id}


@router.delete("/adjustments/{adj_id}", status_code=204)
def delete_adjustment(adj_id: str, _: Viewer = Depends(require_admin), db: Session = Depends(get_db)) -> None:
    a = db.get(Adjustment, adj_id)
    if a:
        db.delete(a)
        db.commit()


def _settings_out(s) -> dict:
    return {"score_from": s.score_from.isoformat(), "cut_misses": s.cut_misses, "timezone": s.timezone,
            "legendary_gems": s.legendary_gems if s.legendary_gems is not None else 1000,
            "quest_day_gems": s.quest_day_gems or 0}


@router.get("/settings")
def read_settings(_: Viewer = Depends(require_admin), db: Session = Depends(get_db)) -> dict:
    s = get_settings_row(db)
    return _settings_out(s)


@router.put("/settings")
def write_settings(body: SettingsIn, _: Viewer = Depends(require_admin), db: Session = Depends(get_db)) -> dict:
    s = get_settings_row(db)
    if body.timezone is not None:
        if body.timezone not in available_timezones():
            raise HTTPException(400, "Unknown time zone. Use a name like Asia/Riyadh or Europe/London")
        s.timezone = body.timezone
    if body.score_from is not None:
        s.score_from = body.score_from
    if body.cut_misses is not None:
        s.cut_misses = body.cut_misses
    if body.legendary_gems is not None:
        s.legendary_gems = body.legendary_gems
    if body.quest_day_gems is not None:
        s.quest_day_gems = body.quest_day_gems
    db.commit()
    return _settings_out(s)


@router.post("/import")
def import_sheet(body: ImportIn, v: Viewer = Depends(require_admin), db: Session = Depends(get_db)) -> dict:
    """Copy ticks from the pasted sheet into the app for days between start and end (inclusive)."""
    if body.end < body.start:
        raise HTTPException(400, "The end date is before the start date")
    members = {m.id: m for m in db.scalars(select(Member))}
    if body.mapping:
        by_code = {k.strip().lower(): members[v] for k, v in body.mapping.items() if v in members}
    else:
        by_code = {m.code.strip().lower(): m for m in members.values()}
    unknown: set[str] = set()
    written = 0
    days = [p for p in parse_sheet(body.text) if body.start <= p.day <= body.end]
    for p in days:
        for who in set(p.ticks) | p.excused:
            m = by_code.get(who.lower())
            if not m:
                unknown.add(who)
                continue
            log = db.scalar(select(DayLog).where(DayLog.member_id == m.id, DayLog.day == p.day))
            if log is None:
                log = DayLog(member_id=m.id, day=p.day)
                db.add(log)
            log.tasks = sorted(p.ticks.get(who, set()))
            log.excuse = "Excused (from sheet)" if who in p.excused else ""
            log.updated_by = f"import:{v.name}"
            written += 1
    db.commit()
    return {"days": len(days), "entries": written, "unknown_initials": sorted(unknown)}


@router.post("/import/preview")
def preview_sheet(body: PreviewIn, _: Viewer = Depends(require_admin)) -> dict:
    """The letters used in the pasted sheet and its date range, so the admin can say who is who."""
    days = parse_sheet(body.text)
    letters = sorted({w for d in days for w in (*d.ticks, *d.excused)}, key=lambda x: (x.lower(), x))
    return {"days": len(days), "first": min((d.day for d in days), default=None),
            "last": max((d.day for d in days), default=None), "letters": letters}


# ------------------------------------------------------------------ daily tasks
RANK_PATTERN = r"^(|bronze|silver|gold|platinum|emerald|sapphire|ruby|diamond|obsidian|legendary)$"


class TaskIn(BaseModel):
    label: str = Field(min_length=1, max_length=120)
    group: str = Field(default="Tasks", min_length=1, max_length=40)
    fitness: bool = False
    number_today: int | None = Field(default=None, ge=0, le=1_000_000)  # the number at Bronze
    step: int = Field(default=0, ge=-1000, le=1000)  # (old: daily growth; no longer used)
    every: int = Field(default=1, ge=1, le=365)
    rank_step: int = Field(default=0, ge=-1000, le=10_000)  # added for every rank above Bronze
    min_rank: str = Field(default="", pattern=RANK_PATTERN)  # "" = every rank
    next_day: bool = False
    not_before: str | None = Field(default=None, pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    links: list[str] | None = Field(default=None, max_length=7)  # Monday … Sunday video links ("" = none)
    rank_numbers: dict[str, int] | None = None  # the number at each rank, set one by one

    @field_validator("links")
    @classmethod
    def _links_ok(cls, v: list[str] | None) -> list[str] | None:
        if v is None:
            return v
        v = [x.strip() for x in v] + [""] * (7 - len(v))
        if any(x and not re.match(r"^https?://\S+$", x) for x in v) or any(len(x) > 300 for x in v):
            raise ValueError("Links must start with https://")
        return v


class TaskPatch(BaseModel):
    label: str | None = Field(default=None, min_length=1, max_length=120)
    group: str | None = Field(default=None, min_length=1, max_length=40)
    fitness: bool | None = None
    number_today: int | None = Field(default=None, ge=0, le=1_000_000)
    clear_number: bool = False
    step: int | None = Field(default=None, ge=-1000, le=1000)
    every: int | None = Field(default=None, ge=1, le=365)
    rank_step: int | None = Field(default=None, ge=-1000, le=10_000)
    min_rank: str | None = Field(default=None, pattern=RANK_PATTERN)
    quest_number: int | None = Field(default=None, ge=-1, le=100_000)  # -1 clears it (back to the Legendary rank's number)
    rank_numbers: dict[str, int] | None = None  # the number at each rank, set one by one
    move: int | None = Field(default=None, ge=-1, le=1)  # -1 up, +1 down
    next_day: bool | None = None
    not_before: str | None = Field(default=None, pattern=r"^(([01]\d|2[0-3]):[0-5]\d)?$")  # "" clears it
    links: list[str] | None = Field(default=None, max_length=7)  # Monday … Sunday video links ("" = none)

    @field_validator("links")
    @classmethod
    def _links_ok(cls, v: list[str] | None) -> list[str] | None:
        if v is None:
            return v
        v = [x.strip() for x in v] + [""] * (7 - len(v))
        if any(x and not re.match(r"^https?://\S+$", x) for x in v) or any(len(x) > 300 for x in v):
            raise ValueError("Links must start with https://")
        return v


def _spec(t: TaskDef) -> TaskSpec:
    return TaskSpec(t.key, t.label, t.group, t.fitness, t.number, t.step, t.every, t.start_day, rank_step=t.rank_step or 0,
                    min_rank=t.min_rank or "", quest_number=t.quest_number,
                    rank_numbers=tuple(sorted((t.rank_numbers or {}).items())))


def _task_out(t: TaskDef, today: date) -> dict:
    from dataclasses import replace as _with
    from app.scoring import RANK_ORDER
    spec = _spec(t)
    start = RANK_ORDER.index(t.min_rank) if t.min_rank in RANK_ORDER else 1
    by_rank = [{"rank": r, "label": _with(spec, at_rank=i).label_on(today), "number": _with(spec, at_rank=i).number_on(today),
                "set": r in (t.rank_numbers or {})} for i, r in enumerate(RANK_ORDER) if i >= max(1, start)]
    return {"key": t.key, "label": t.label, "group": t.group, "fitness": t.fitness, "next_day": bool(t.next_day),
            "not_before": t.not_before or None, "links": list(t.links) if t.links and len(t.links) == 7 else [""] * 7,
            "number_today": spec.number_on(today),
            "step": t.step, "every": t.every, "rank_step": t.rank_step or 0, "min_rank": t.min_rank or "",
            "quest_number": t.quest_number,
            "on_quest": _with(spec, at_rank=RANK_ORDER.index("legendary"), on_quest=True).label_on(today),
            "by_rank": by_rank, "shown_today": spec.label_on(today),
            "shown_tomorrow": spec.label_on(today + timedelta(days=1))}


def _ensure_tasks(db: Session) -> list[TaskDef]:
    rows = list(db.scalars(select(TaskDef).order_by(TaskDef.sort_order, TaskDef.key)))
    if not rows:  # a board made before tasks were editable: store the sheet's tasks first
        for i, t in enumerate(DEFAULT_SPECS):
            db.add(TaskDef(key=t.key, label=t.label, group=t.group, fitness=t.fitness, number=t.number, step=t.step,
                           every=t.every, start_day=t.start_day, next_day=t.next_day, not_before=t.not_before, links=list(t.links),
                           rank_step=t.rank_step, min_rank=t.min_rank, sort_order=i))
        db.commit()
        rows = list(db.scalars(select(TaskDef).order_by(TaskDef.sort_order, TaskDef.key)))
    return rows


def _label_with_number(label: str, has_number: bool) -> str:
    label = label.strip()
    if has_number and "{n}" not in label:
        label = "{n} " + label
    return label


@router.get("/tasks")
def list_tasks(_: Viewer = Depends(require_admin), db: Session = Depends(get_db)) -> list[dict]:
    today = today_for(get_settings_row(db))
    return [_task_out(t, today) for t in _ensure_tasks(db)]


@router.post("/tasks", status_code=201)
def add_task(body: TaskIn, _: Viewer = Depends(require_admin), db: Session = Depends(get_db)) -> dict:
    rows = _ensure_tasks(db)
    today = today_for(get_settings_row(db))
    base = re.sub(r"[^a-z0-9]+", "", body.label.replace("{n}", "").lower())[:16] or "task"
    key, i = base, 2
    taken = {r.key for r in rows} | {"gate", "bonus"}
    while key in taken:
        key, i = f"{base[:14]}{i}", i + 1
    t = TaskDef(key=key, label=_label_with_number(body.label, body.number_today is not None), group=body.group.strip(),
                fitness=body.fitness, number=body.number_today, step=0, every=1, start_day=today,
                rank_step=body.rank_step if body.number_today is not None else 0, min_rank=body.min_rank,
                next_day=body.next_day, not_before=body.not_before, links=body.links or [],
                rank_numbers={k: max(0, int(v)) for k, v in (body.rank_numbers or {}).items() if k in RANK_ORDER[1:]} or None,
                sort_order=max((r.sort_order for r in rows), default=0) + 1)
    db.add(t)
    db.commit()
    return _task_out(t, today)


@router.patch("/tasks/{key}")
def edit_task(key: str, body: TaskPatch, _: Viewer = Depends(require_admin), db: Session = Depends(get_db)) -> dict:
    rows = _ensure_tasks(db)
    t = next((r for r in rows if r.key == key), None)
    if not t:
        raise HTTPException(404, "Task not found")
    today = today_for(get_settings_row(db))
    if body.move:
        i = rows.index(t)
        j = i + body.move
        if 0 <= j < len(rows):
            rows[i], rows[j] = rows[j], rows[i]
            for n, r in enumerate(rows):
                r.sort_order = n
    if body.clear_number:
        t.number, t.step = None, 0
        t.label = t.label.replace("{n}", "").strip()
    if body.number_today is not None or body.step is not None or body.every is not None:
        # The Bronze number. Numbers no longer grow by the day (they grow by rank), so any old daily step is dropped.
        spec = TaskSpec(t.key, t.label, t.group, t.fitness, t.number, t.step, t.every, t.start_day)
        current = spec.number_on(today)
        t.number = body.number_today if body.number_today is not None else (current if current is not None else 0)
        t.start_day, t.step, t.every = today, 0, 1
    if body.label is not None:
        t.label = body.label.strip()
    if t.number is not None:
        t.label = _label_with_number(t.label, True)
    if body.group is not None:
        t.group = body.group.strip()
    if body.fitness is not None:
        t.fitness = body.fitness
    if body.next_day is not None:
        t.next_day = body.next_day
    if body.not_before is not None:
        t.not_before = body.not_before or None
    if body.links is not None:
        t.links = body.links if any(body.links) else []
    if body.rank_step is not None:
        t.rank_step = body.rank_step
    if body.min_rank is not None:
        t.min_rank = body.min_rank
    if body.quest_number is not None:
        t.quest_number = None if body.quest_number < 0 else body.quest_number
    if body.rank_numbers is not None:
        bad = [k for k in body.rank_numbers if k not in RANK_ORDER[1:]]
        if bad or any(not 0 <= v <= 100_000 for v in body.rank_numbers.values()):
            raise HTTPException(400, "Give a number from 0 for each rank")
        t.rank_numbers = dict(body.rank_numbers)
    db.commit()
    return _task_out(t, today)


@router.delete("/tasks/{key}", status_code=204)
def delete_task(key: str, _: Viewer = Depends(require_admin), db: Session = Depends(get_db)) -> None:
    rows = _ensure_tasks(db)
    t = next((r for r in rows if r.key == key), None)
    if t:
        if len(rows) <= 1:
            raise HTTPException(400, "Keep at least one task")
        db.delete(t)
        db.commit()


@router.post("/tasks/reset")
def reset_tasks(_: Viewer = Depends(require_admin), db: Session = Depends(get_db)) -> list[dict]:
    """Put the tasks back as in the original sheet (names, groups, order, numbers that grow with rank).
    Tasks added later are removed; members' past ticks are kept."""
    for r in db.scalars(select(TaskDef)):
        db.delete(r)
    db.flush()
    for i, t in enumerate(DEFAULT_SPECS):
        db.add(TaskDef(key=t.key, label=t.label, group=t.group, fitness=t.fitness, number=t.number, step=t.step,
                       every=t.every, start_day=t.start_day, next_day=t.next_day, not_before=t.not_before, links=list(t.links),
                       rank_step=t.rank_step, min_rank=t.min_rank, sort_order=i))
    db.commit()
    today = today_for(get_settings_row(db))
    return [_task_out(r, today) for r in db.scalars(select(TaskDef).order_by(TaskDef.sort_order))]


# ---------------------------------------------------------------- special periods (like Ramadan)
OPEN_END = date(2999, 12, 31)  # a period that runs until the admin ends it


class PeriodIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    start: date
    end: date | None = None  # None = until the admin ends it
    off: list[str] = Field(default_factory=list, max_length=60)  # tasks paused during the period
    numbers: dict[str, int] = Field(default_factory=dict)  # task -> smaller fixed number during the period
    labels: dict[str, str] = Field(default_factory=dict)  # task -> its name during the period ({n} for the number)
    members: list[str] = Field(default_factory=list, max_length=60)  # who it applies to; empty = everyone

    @field_validator("numbers")
    @classmethod
    def _numbers_ok(cls, v: dict[str, int]) -> dict[str, int]:
        if any(n < 0 or n > 1_000_000 for n in v.values()):
            raise ValueError("Numbers must be between 0 and 1,000,000")
        return v

    @field_validator("labels")
    @classmethod
    def _labels_ok(cls, v: dict[str, str]) -> dict[str, str]:
        v = {k: " ".join(t.split()) for k, t in v.items() if t and t.strip()}
        if any(len(t) > 80 for t in v.values()):
            raise ValueError("A task name can be at most 80 characters")
        return v


def _period_out(p: Period) -> dict:
    return {"id": p.id, "name": p.name, "start": p.start.isoformat(), "end": None if p.end >= OPEN_END else p.end.isoformat(),
            "off": list(p.off or []), "numbers": dict(p.numbers or {}), "labels": dict(p.labels or {}),
            "members": list(p.members or [])}


def _check_period(body: PeriodIn, db: Session) -> None:
    if body.end is None:
        body.end = OPEN_END  # runs until the admin ends it
    if body.end < body.start:
        raise HTTPException(400, "The last day must be on or after the first day")
    if body.end != OPEN_END and (body.end - body.start).days > 366:
        raise HTTPException(400, "A period with an end date can be at most a year (or choose “Until I end it”)")
    keys = {r.key for r in _ensure_tasks(db)}
    unknown = (set(body.off) | set(body.numbers) | set(body.labels)) - keys
    if unknown:
        raise HTTPException(400, f"Unknown task: {', '.join(sorted(unknown))}")
    ids = set(db.scalars(select(Member.id)))
    if set(body.members) - ids:
        raise HTTPException(400, "Unknown member")
    if not body.off and not body.numbers and not body.labels:
        raise HTTPException(400, "Pause, lighten or rename at least one task")


@router.get("/periods")
def list_periods(_: Viewer = Depends(require_admin), db: Session = Depends(get_db)) -> list[dict]:
    return [_period_out(p) for p in db.scalars(select(Period).order_by(Period.start))]


@router.post("/periods", status_code=201)
def add_period(body: PeriodIn, _: Viewer = Depends(require_admin), db: Session = Depends(get_db)) -> dict:
    _check_period(body, db)
    p = Period(name=body.name.strip(), start=body.start, end=body.end, off=sorted(set(body.off) - set(body.numbers)),
               numbers=body.numbers, labels={k: t for k, t in body.labels.items() if k not in body.off},
               members=sorted(set(body.members)))
    db.add(p)
    db.commit()
    return _period_out(p)


@router.put("/periods/{period_id}")
def edit_period(period_id: str, body: PeriodIn, _: Viewer = Depends(require_admin), db: Session = Depends(get_db)) -> dict:
    p = db.get(Period, period_id)
    if not p:
        raise HTTPException(404, "Period not found")
    _check_period(body, db)
    p.name, p.start, p.end = body.name.strip(), body.start, body.end
    p.off, p.numbers = sorted(set(body.off) - set(body.numbers)), body.numbers
    p.labels = {k: t for k, t in body.labels.items() if k not in body.off}
    p.members = sorted(set(body.members))
    db.commit()
    return _period_out(p)


@router.post("/periods/{period_id}/end")
def end_period(period_id: str, _: Viewer = Depends(require_admin), db: Session = Depends(get_db)) -> dict:
    """End a period: today is its last day (everything is back to normal tomorrow)."""
    p = db.get(Period, period_id)
    if not p:
        raise HTTPException(404, "Period not found")
    today = today_for(get_settings_row(db))
    p.end = max(p.start, min(p.end, today))
    db.commit()
    return _period_out(p)


@router.delete("/periods/{period_id}", status_code=204)
def delete_period(period_id: str, _: Viewer = Depends(require_admin), db: Session = Depends(get_db)) -> None:
    p = db.get(Period, period_id)
    if p:
        db.delete(p)
        db.commit()
