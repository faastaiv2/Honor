"""Reports: a member tells the admin that someone broke the oath (games, YouTube, TV, phone…). Only the admin sees
reports, and who sent them. The admin can break that member's oath for the day, or dismiss the report."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import Viewer, current_viewer, require_admin
from app.models import DayLog, Member, Report
from app.services import get_settings_row, today_for

router = APIRouter(tags=["reports"])
WHAT = {"game": "🎮 Playing a game", "youtube": "▶️ Watching YouTube", "tv": "📺 Watching TV", "phone": "📱 On a phone or tablet",
        "other": "✋ Something else"}
PER_DAY = 5  # reports one member can send in a day


class ReportIn(BaseModel):
    member_id: str
    what: str = Field(pattern="^(game|youtube|tv|phone|other)$")
    note: str = Field(default="", max_length=300)


@router.post("/board/report", status_code=201)
def send_report(body: ReportIn, v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    if v.kind != "member":
        raise HTTPException(403, "Only members send reports")
    if body.member_id == v.id:
        raise HTTPException(400, "You can't report yourself")
    target = db.get(Member, body.member_id)
    if not target or not target.active:
        raise HTTPException(404, "Member not found")
    if body.what == "other" and len(body.note.strip()) < 3:
        raise HTTPException(400, "Say what they were doing")
    me = db.get(Member, v.id)
    today = today_for(get_settings_row(db), me)
    sent = db.scalar(select(func.count()).select_from(Report).where(Report.reporter_id == v.id, Report.day == today)) or 0
    if sent >= PER_DAY:
        raise HTTPException(429, "That's enough reports for today")
    db.add(Report(reporter_id=v.id, member_id=target.id, what=body.what, note=body.note.strip(), day=today_for(get_settings_row(db), target)))
    db.commit()
    return {"ok": True}


def _out(r: Report, names: dict[str, str]) -> dict:
    return {"id": r.id, "member": {"id": r.member_id, "name": names.get(r.member_id, "?")},
            "reporter": names.get(r.reporter_id or "", "Someone"), "what": r.what, "what_label": WHAT.get(r.what, r.what),
            "note": r.note, "day": r.day.isoformat(), "status": r.status, "created_at": r.created_at.isoformat()}


@router.get("/admin/reports")
def list_reports(_: Viewer = Depends(require_admin), db: Session = Depends(get_db)) -> list[dict]:
    names = {m.id: m.name for m in db.scalars(select(Member))}
    rows = db.scalars(select(Report).order_by(Report.created_at.desc()).limit(100))
    return [_out(r, names) for r in rows]


class ReportAct(BaseModel):
    action: str = Field(pattern="^(break_oath|handled|dismiss)$")


@router.post("/admin/reports/{rid}")
def act_on_report(rid: str, body: ReportAct, _: Viewer = Depends(require_admin), db: Session = Depends(get_db)) -> dict:
    r = db.get(Report, rid)
    if not r:
        raise HTTPException(404, "Report not found")
    if body.action == "break_oath":  # their oath for that day is unticked: no Honor for the day
        log = db.scalar(select(DayLog).where(DayLog.member_id == r.member_id, DayLog.day == r.day))
        if log and "gate" in (log.tasks or []):
            log.tasks = [k for k in log.tasks if k != "gate"]
            log.completed_at = None
        r.status = "oath_broken"
    else:
        r.status = "handled" if body.action == "handled" else "dismissed"
    db.commit()
    names = {m.id: m.name for m in db.scalars(select(Member))}
    return _out(r, names)


def new_reports(db: Session) -> int:
    return db.scalar(select(func.count()).select_from(Report).where(Report.status == "new")) or 0
