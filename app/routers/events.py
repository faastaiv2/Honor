"""Events: art tournaments. The admin posts one any time: when submissions open and when they close (any days), prizes for 1st, 2nd and
3rd, an entry fee in gems and a banner. While it's open members send a picture of their art; the admin picks
the winners, who get the prizes."""
import base64
import binascii
from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import Viewer, current_viewer, require_admin
from app.models import Announcement, Event, EventEntry, Member
from app.services import clock_for, gem_balance, get_settings_row, today_for

router = APIRouter(prefix="/events", tags=["events"])

SATURDAY = 5  # date.weekday()
MAX_BYTES = 1_500_000
MIMES = {"image/jpeg", "image/png", "image/webp"}
BANNERS = ["sunset", "ocean", "forest", "royal", "night", "rainbow"]
TIME = r"^([01]\d|2[0-3]):[0-5]\d$"


def next_saturday(d: date) -> date:
    return d + timedelta(days=(SATURDAY - d.weekday()) % 7)


def _picture(data_url: str) -> tuple[str, bytes]:
    head, _, data = data_url.partition(",")
    mime = head.removeprefix("data:").removesuffix(";base64")
    if mime not in MIMES or not data:
        raise HTTPException(400, "Send a photo (JPEG, PNG or WebP)")
    try:
        raw = base64.b64decode(data, validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(400, "That picture could not be read")
    if len(raw) > MAX_BYTES:
        raise HTTPException(400, "That picture is too big")
    return mime, raw


def _start(ev: Event) -> tuple[date, str]:
    return (ev.open_day or ev.day, ev.opens)


def _state(ev: Event, today: date, clock: str) -> str:
    now = (today, clock)
    if now < _start(ev):
        return "upcoming"
    if now < (ev.day, ev.closes):
        return "open"
    return "closed"


def _entry_out(e: EventEntry, names: dict[str, str], avatars: dict[str, str], v: Viewer | None = None) -> dict:
    """An entry. Members never see who made which art (fair voting): only their own, and the winners once placed."""
    hide = v is not None and not v.is_admin and e.member_id != v.id and not e.place
    who = {"id": "", "name": "", "avatar": ""} if hide else {"id": e.member_id, "name": names.get(e.member_id, "?"), "avatar": avatars.get(e.member_id, "")}
    return {"id": e.id, "member": who, "anon": hide, "mine": v is not None and e.member_id == v.id,
            "title": e.title, "place": e.place, "gems": e.gems, "day": e.event_day.isoformat(), "effort": e.effort_gems > 0}


def _event_out(ev: Event, today: date, clock: str) -> dict:
    return {"id": ev.id, "day": ev.day.isoformat(), "open_day": (ev.open_day or ev.day).isoformat(), "title": ev.title, "prompt": ev.prompt, "utensil": ev.utensil or "", "opens": ev.opens,
            "closes": ev.closes, "prizes": {"1": ev.prize1, "2": ev.prize2, "3": ev.prize3}, "fee": ev.fee,
            "banner": ev.banner, "banner_image": ev.banner == "custom" and ev.banner_image is not None,
            "state": _state(ev, today, clock), "announced": bool(ev.announced)}


@router.get("")
def events(v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    cfg = get_settings_row(db)
    today, clock = today_for(cfg), clock_for(cfg)
    auto_close(db, today)
    evs = list(db.scalars(select(Event).order_by(Event.day)))
    members = list(db.scalars(select(Member)))
    names = {m.id: m.name for m in members}
    avatars = {m.id: m.avatar for m in members}
    by_day: dict[date, list[dict]] = {}
    for e in db.scalars(select(EventEntry).order_by(EventEntry.created_at)):
        by_day.setdefault(e.event_day, []).append(_entry_out(e, names, avatars, v))
    now = _open_event(evs, today, clock)  # the tournament taking art right now, if any
    upcoming = sorted([e for e in evs if _state(e, today, clock) != "closed"], key=_start)
    waiting = [e for e in upcoming if _state(e, today, clock) == "upcoming"]
    past = [e for e in reversed(evs) if _state(e, today, clock) == "closed"]
    is_open = now is not None
    out = lambda e: _event_out(e, today, clock)  # noqa: E731
    taken = {e.day for e in evs}
    suggested = next_saturday(today)
    while suggested in taken:
        suggested += timedelta(days=7)
    return {
        "today": today.isoformat(), "clock": clock, "timezone": cfg.timezone, "open": is_open, "banners": BANNERS,
        "event": out(now) if now else None,
        "next": out(waiting[0]) if waiting else None,
        "upcoming": [out(e) for e in upcoming],
        "suggested_day": suggested.isoformat(),
        "current": by_day.get(now.day, []) if now else [],
        "mine": next((x for x in by_day.get(now.day, []) if x["mine"]), None) if now else None,
        "past": [{**out(e), "judged": any(x["place"] for x in by_day.get(e.day, [])), "entries": by_day.get(e.day, []),
                  **_vote_out(db, e, v)} for e in past][:8],
    }


EFFORT_GEMS = 15  # the Effort badge: followed the theme and the utensil


def _vote_out(db: Session, ev: Event, v: Viewer) -> dict:
    from app.models import EventVote
    votes = list(db.scalars(select(EventVote).where(EventVote.event_day == ev.day)))
    out = {"finalists": list(ev.finalists or []), "vote_open": bool(ev.vote_open), "votes": len(votes),
           "my_vote": next(((x.ranking or [None])[0] for x in votes if x.voter_id == v.id), None)}
    if v.is_admin:
        out["tally"] = _tally(db, ev, votes)
    return out


def _tally(db: Session, ev: Event, votes: list) -> dict[str, int]:
    """Votes per finalist (each member votes for one painting, never their own)."""
    owner = {e.id: e.member_id for e in db.scalars(select(EventEntry).where(EventEntry.event_day == ev.day))}
    pts = {f: 0 for f in ev.finalists or []}
    for x in votes:
        eid = (x.ranking or [None])[0]
        if eid in pts and owner.get(eid) != x.voter_id:
            pts[eid] += 1
    return pts


def _open_event(evs: list[Event], today: date, clock: str) -> Event | None:
    return next((e for e in sorted(evs, key=_start) if _state(e, today, clock) == "open"), None)


class EventIn(BaseModel):
    day: date  # submissions close this day
    open_day: date | None = None  # submissions open this day (default: the closing day)
    title: str = Field(default="Art Tournament", min_length=1, max_length=80)
    prompt: str = Field(default="", max_length=200)
    utensil: str = Field(default="", max_length=120)
    opens: str = Field(default="00:00", pattern=TIME)
    closes: str = Field(default="23:59", pattern=TIME)
    prize1: int = Field(default=100, ge=0, le=10_000)
    prize2: int = Field(default=50, ge=0, le=10_000)
    prize3: int = Field(default=25, ge=0, le=10_000)
    fee: int = Field(default=0, ge=0, le=5_000)
    banner: str = Field(default="sunset", max_length=16)
    banner_image: str | None = Field(default=None, max_length=2_200_000)  # a data URL when banner is "custom"


def _apply(ev: Event, body: EventIn) -> None:
    open_day = body.open_day or body.day
    if (body.day, body.closes) <= (open_day, body.opens):
        raise HTTPException(400, "It must close after it opens")
    ev.open_day = open_day
    if body.banner not in [*BANNERS, "custom"]:
        raise HTTPException(400, "Choose one of the banners")
    ev.day, ev.title, ev.prompt, ev.utensil = body.day, body.title.strip(), body.prompt.strip(), body.utensil.strip()
    ev.opens, ev.closes, ev.fee = body.opens, body.closes, body.fee
    ev.prize1, ev.prize2, ev.prize3 = body.prize1, body.prize2, body.prize3
    ev.banner = body.banner
    if body.banner == "custom" and body.banner_image:
        ev.banner_mime, ev.banner_image = _picture(body.banner_image)
    if body.banner == "custom" and not ev.banner_image:
        raise HTTPException(400, "Upload a banner picture or choose a ready-made one")


def _not_over(db: Session, body: "EventIn") -> None:
    """A tournament for today must still be open later today (in the family's time zone)."""
    cfg = get_settings_row(db)
    today, clock = today_for(cfg), clock_for(cfg)
    if body.day == today and body.closes <= clock:
        raise HTTPException(400, f"That's already over: it is {clock} now ({cfg.timezone} time). "
                                 "Choose a later closing time or another day, or fix the time zone in Admin → Settings")


@router.post("/create")
def create_event(body: EventIn, v: Viewer = Depends(require_admin), db: Session = Depends(get_db)) -> dict:
    if body.day < today_for(get_settings_row(db)):
        raise HTTPException(400, "Choose today or a day in the future")
    if db.scalar(select(Event).where(Event.day == body.day)):
        raise HTTPException(400, "There is already an event that day")
    _not_over(db, body)
    ev = Event()
    _apply(ev, body)
    db.add(ev)
    db.commit()
    return events(v, db)


@router.put("/{event_id}")
def edit_event(event_id: str, body: EventIn, v: Viewer = Depends(require_admin), db: Session = Depends(get_db)) -> dict:
    ev = db.get(Event, event_id)
    if not ev:
        raise HTTPException(404, "Event not found")
    has_art = db.scalar(select(EventEntry).where(EventEntry.event_day == ev.day)) is not None
    if body.day != ev.day:
        if has_art:
            raise HTTPException(400, "Art has already been sent in, so the day can't change")
        if db.scalar(select(Event).where(Event.day == body.day, Event.id != ev.id)):
            raise HTTPException(400, "There is already an event that day")
    if body.day != ev.day or body.closes != ev.closes:
        _not_over(db, body)
    if has_art and (body.open_day or body.day, body.opens) > _start(ev):
        raise HTTPException(400, "Art has already been sent in, so it can't open later")
    _apply(ev, body)
    # New prizes apply to winners already picked.
    for e in db.scalars(select(EventEntry).where(EventEntry.event_day == ev.day, EventEntry.place.is_not(None))):
        e.gems = {1: ev.prize1, 2: ev.prize2, 3: ev.prize3}[e.place]
    db.commit()
    return events(v, db)


@router.delete("/{event_id}")
def delete_event(event_id: str, v: Viewer = Depends(require_admin), db: Session = Depends(get_db)) -> dict:
    """Delete an event. Its art goes too: entry fees are given back and prizes taken back."""
    ev = db.get(Event, event_id)
    if ev:
        for e in db.scalars(select(EventEntry).where(EventEntry.event_day == ev.day)):
            db.delete(e)
        db.delete(ev)
        db.commit()
    return events(v, db)


@router.get("/banner/{event_id}")
def banner(event_id: str, _: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> Response:
    ev = db.get(Event, event_id)
    if not ev or not ev.banner_image:
        raise HTTPException(404, "No banner")
    return Response(ev.banner_image, media_type=ev.banner_mime, headers={"Cache-Control": "private, max-age=86400"})


class EntryIn(BaseModel):
    title: str = Field(default="", max_length=80)
    image: str = Field(max_length=2_200_000)  # a data URL: data:image/jpeg;base64,...


@router.post("/entry")
def submit(body: EntryIn, v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    if v.kind != "member":
        raise HTTPException(400, "Only members take part")
    cfg = get_settings_row(db)
    today, clock = today_for(cfg), clock_for(cfg)
    ev = _open_event(list(db.scalars(select(Event))), today, clock)
    if not ev:
        raise HTTPException(403, "The tournament isn't open right now")
    mime, raw = _picture(body.image)
    e = db.scalar(select(EventEntry).where(EventEntry.event_day == ev.day, EventEntry.member_id == v.id))
    if e and e.place:
        raise HTTPException(400, "The winners are already chosen")
    if e is None:
        m = db.get(Member, v.id)
        if ev.fee and gem_balance(db, cfg, m) < ev.fee:
            raise HTTPException(400, f"Entering costs {ev.fee} gems. Finish your tasks to earn more!")
        e = EventEntry(event_day=ev.day, member_id=v.id, gems=0, fee_paid=ev.fee)
        db.add(e)
    e.title, e.mime, e.image = body.title.strip(), mime, raw
    db.commit()
    return events(v, db)


@router.delete("/entry/mine")
def withdraw(v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    """Take your art back out (the entry fee comes back) while the tournament is open."""
    cfg = get_settings_row(db)
    today, clock = today_for(cfg), clock_for(cfg)
    ev = _open_event(list(db.scalars(select(Event))), today, clock)
    e = db.scalar(select(EventEntry).where(EventEntry.event_day == ev.day, EventEntry.member_id == v.id)) if ev else None
    if e and not e.place:
        db.delete(e)
        db.commit()
    return events(v, db)


@router.get("/image/{entry_id}")
def image(entry_id: str, _: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> Response:
    e = db.get(EventEntry, entry_id)
    if not e:
        raise HTTPException(404, "No such picture")
    return Response(e.image, media_type=e.mime, headers={"Cache-Control": "private, max-age=86400"})


class JudgeIn(BaseModel):
    day: date
    first: str | None = None
    second: str | None = None
    third: str | None = None


@router.post("/judge")
def judge(body: JudgeIn, v: Viewer = Depends(require_admin), db: Session = Depends(get_db)) -> dict:
    """The admin picks 1st, 2nd and 3rd (once art is in). Picking again moves the prizes."""
    ev = db.scalar(select(Event).where(Event.day == body.day))
    if not ev:
        raise HTTPException(404, "No event that day")
    entries = list(db.scalars(select(EventEntry).where(EventEntry.event_day == body.day)))
    picks = {1: body.first, 2: body.second, 3: body.third}
    chosen = [x for x in picks.values() if x]
    if len(chosen) != len(set(chosen)):
        raise HTTPException(400, "Choose a different picture for each place")
    ids = {e.id for e in entries}
    if any(x not in ids for x in chosen):
        raise HTTPException(400, "Choose pictures from this tournament")
    _award(db, ev, picks)
    return events(v, db)


def _award(db: Session, ev: Event, picks: dict) -> None:
    """Give out the places and prizes, tell the family, and queue the results show for everyone."""
    entries = list(db.scalars(select(EventEntry).where(EventEntry.event_day == ev.day)))
    prizes = {1: ev.prize1, 2: ev.prize2, 3: ev.prize3}
    for e in entries:
        place = next((p for p, x in picks.items() if x == e.id), None)
        if place != e.place:
            e.win_seen = False
        e.place, e.gems = place, prizes[place] if place else 0
    winner = next((e for e in entries if e.place == 1), None)
    ev.results_ready, ev.results_seen = winner is not None, []
    from app.routers.news import system_post
    if winner:  # tell the family (Community); a re-judged tournament keeps only its new winner
        m = db.get(Member, winner.member_id)
        system_post(db, "win", m, f"{m.name} won 1st place! 🥇", {"day": ev.day.isoformat(), "entry_id": winner.id,
                    "art": winner.title, "event": ev.title, "gems": winner.gems}, body=ev.title, emoji="🥇",
                    replace={"day": ev.day.isoformat()})
    else:
        for old in db.scalars(select(Announcement).where(Announcement.kind == "win")):
            if (old.data or {}).get("day") == ev.day.isoformat():
                db.delete(old)
    db.commit()


class EffortIn(BaseModel):
    entry_id: str
    on: bool


@router.post("/effort")
def effort(body: EffortIn, v: Viewer = Depends(require_admin), db: Session = Depends(get_db)) -> dict:
    """The Effort badge: +15 gems for an entry that followed the theme and the utensil (tap again to take it back)."""
    e = db.get(EventEntry, body.entry_id)
    if not e:
        raise HTTPException(404, "No such picture")
    e.effort_gems = EFFORT_GEMS if body.on else 0
    db.commit()
    return events(v, db)


class FinalistsIn(BaseModel):
    day: date
    ids: list[str] = Field(min_length=2, max_length=3)


@router.post("/finalists")
def finalists(body: FinalistsIn, v: Viewer = Depends(require_admin), db: Session = Depends(get_db)) -> dict:
    """The admin picks the top 3; the family then votes on their order."""
    from app.models import EventVote
    ev = db.scalar(select(Event).where(Event.day == body.day))
    if not ev:
        raise HTTPException(404, "No event that day")
    ids = {e.id for e in db.scalars(select(EventEntry).where(EventEntry.event_day == body.day))}
    if len(set(body.ids)) != len(body.ids) or any(x not in ids for x in body.ids):
        raise HTTPException(400, "Choose different pictures from this tournament")
    ev.finalists, ev.vote_open = list(body.ids), True
    for old in db.scalars(select(EventVote).where(EventVote.event_day == body.day)):
        db.delete(old)
    db.add(Announcement(kind="post", title=f"🗳️ Vote for the winners of {ev.title}!", emoji="🗳️", author="Honor",
                        body="The top art is chosen. Open Events and vote for the one you like best (not your own). Most votes wins!"))
    db.commit()
    return events(v, db)


class VoteIn(BaseModel):
    day: date
    entry_id: str


@router.post("/vote")
def vote(body: VoteIn, v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    from app.models import EventVote
    if v.kind != "member":
        raise HTTPException(400, "Voting is for members")
    ev = db.scalar(select(Event).where(Event.day == body.day))
    if not ev or not ev.vote_open:
        raise HTTPException(400, "Voting is closed")
    if body.entry_id not in (ev.finalists or []):
        raise HTTPException(400, "Vote for one of the finalists")
    mine = db.get(EventEntry, body.entry_id)
    if mine and mine.member_id == v.id:
        raise HTTPException(400, "You can't vote for your own art 😄")
    row = db.scalar(select(EventVote).where(EventVote.event_day == body.day, EventVote.voter_id == v.id))
    if row:
        row.ranking = [body.entry_id]
    else:
        db.add(EventVote(event_day=body.day, voter_id=v.id, ranking=[body.entry_id]))
    db.commit()
    return events(v, db)


class DayIn(BaseModel):
    day: date


@router.post("/close-vote")
def close_vote(body: DayIn, v: Viewer = Depends(require_admin), db: Session = Depends(get_db)) -> dict:
    """Count the votes and award the places: most votes 1st, then 2nd, then 3rd (a tie: the earlier entry)."""
    from app.models import EventVote
    ev = db.scalar(select(Event).where(Event.day == body.day))
    if not ev or not ev.finalists:
        raise HTTPException(400, "There is no vote to close")
    _close(db, ev)
    return events(v, db)


def _close(db: Session, ev: Event) -> None:
    """Count the votes: most votes 1st, then 2nd, then 3rd (a tie: the earlier entry)."""
    from app.models import EventVote
    votes = list(db.scalars(select(EventVote).where(EventVote.event_day == ev.day)))
    pts = _tally(db, ev, votes)
    made = {e.id: e.created_at for e in db.scalars(select(EventEntry).where(EventEntry.event_day == ev.day))}
    order = sorted(ev.finalists, key=lambda f: (-pts.get(f, 0), made.get(f)))
    ev.vote_open = False
    _award(db, ev, {1: order[0], 2: order[1] if len(order) > 1 else None, 3: order[2] if len(order) > 2 else None})


def results_day(ev: Event) -> date:
    """Voting runs until the Monday after the tournament; the results come out that Monday."""
    d = ev.day + timedelta(days=1)
    while d.weekday() != 0:
        d += timedelta(days=1)
    return d


def auto_close(db: Session, today: date) -> None:
    """On results day, count the votes of any family vote still open."""
    for ev in list(db.scalars(select(Event).where(Event.vote_open.is_(True)))):
        if today >= results_day(ev):
            _close(db, ev)


def results_for(db: Session, member_id: str) -> dict | None:
    """The newest tournament results this member hasn't watched yet (the 3rd → 2nd → 1st show)."""
    for ev in db.scalars(select(Event).where(Event.results_ready.is_(True)).order_by(Event.day.desc()).limit(3)):
        if member_id in (ev.results_seen or []):
            continue
        top = sorted([e for e in db.scalars(select(EventEntry).where(EventEntry.event_day == ev.day)) if e.place], key=lambda e: e.place)
        if not top:
            continue
        who = {m.id: m for m in db.scalars(select(Member))}
        return {"id": ev.id, "title": ev.title, "day": ev.day.isoformat(),
                "places": [{"place": e.place, "entry_id": e.id, "art": e.title, "gems": e.gems, "member_id": e.member_id,
                            "name": who[e.member_id].name if e.member_id in who else "?",
                            "avatar": who[e.member_id].avatar if e.member_id in who else "",
                            "frame": who[e.member_id].frame if e.member_id in who else ""} for e in top]}
    return None


@router.post("/{event_id}/results-seen")
def results_seen(event_id: str, v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    ev = db.get(Event, event_id)
    if ev and v.kind == "member" and v.id not in (ev.results_seen or []):
        ev.results_seen = [*(ev.results_seen or []), v.id]
        db.commit()
    return {"ok": True}


def unseen_win(db: Session, member_id: str) -> dict | None:
    """A prize the member hasn't celebrated yet."""
    e = db.scalar(select(EventEntry).where(EventEntry.member_id == member_id, EventEntry.place.is_not(None),
                                           EventEntry.win_seen.is_(False)).order_by(EventEntry.event_day.desc()))
    return {"id": e.id, "place": e.place, "gems": e.gems, "day": e.event_day.isoformat(), "title": e.title} if e else None


def placings(db: Session, member_id: str) -> dict[int, int]:
    """How many times the member came 1st, 2nd and 3rd."""
    out = {1: 0, 2: 0, 3: 0}
    for (place,) in db.execute(select(EventEntry.place).where(EventEntry.member_id == member_id, EventEntry.place.is_not(None))):
        out[place] = out.get(place, 0) + 1
    return out


@router.post("/seen/{entry_id}")
def seen(entry_id: str, v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    e = db.get(EventEntry, entry_id)
    if e and e.member_id == v.id:
        e.win_seen = True
        db.commit()
    return {"ok": True}


@router.post("/{event_id}/announce")
def announce(event_id: str, v: Viewer = Depends(require_admin), db: Session = Depends(get_db)) -> dict:
    """Tell everyone: a pop-up for each member ("A new event! Go check it out") and a post in Community."""
    from app.routers.news import system_post  # noqa: F401
    from app.models import Announcement
    ev = db.get(Event, event_id)
    if not ev:
        raise HTTPException(404, "No such event")
    if not ev.announced:
        ev.announced, ev.announce_seen = True, []
        what = f"Make: {ev.prompt}" + (f" · Utensil: {ev.utensil}" if ev.utensil else "") if ev.prompt else ""
        db.add(Announcement(kind="post", title=f"New event: {ev.title}! Go check it out 🎨", body=what, emoji="🎨", author=v.name))
    db.commit()
    return events(v, db)


def news_for(db: Session, member_id: str) -> dict | None:
    """The newest announced event this member hasn't seen the pop-up for (only while it's still coming or open)."""
    cfg = get_settings_row(db)
    today = today_for(cfg)
    for ev in db.scalars(select(Event).where(Event.announced.is_(True), Event.day >= today).order_by(Event.created_at.desc())):
        if member_id not in (ev.announce_seen or []):
            return {"id": ev.id, "title": ev.title, "prompt": ev.prompt, "utensil": ev.utensil or "",
                    "open_day": (ev.open_day or ev.day).isoformat(), "opens": ev.opens, "banner": ev.banner}
    return None


@router.post("/{event_id}/announce-seen")
def announce_seen(event_id: str, v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    ev = db.get(Event, event_id)
    if ev and v.kind == "member" and v.id not in (ev.announce_seen or []):
        ev.announce_seen = [*(ev.announce_seen or []), v.id]
        db.commit()
    return {"ok": True}
