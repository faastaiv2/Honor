"""Custom pop-ups: the admin writes a pop-up (emoji, title, message, a colour style, a button to a page, confetti)
and sends it to everyone or to chosen members. Each member sees it once."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import Viewer, current_viewer, require_admin
from app.models import CustomPopup, Member

router = APIRouter(prefix="/popups", tags=["popups"])

STYLES = {"sky", "party", "gold", "night", "mint", "alert"}
PAGES = {"", "/", "/leaderboard", "/achievements", "/news", "/events", "/events?tab=friends", "/friends", "/profile", "/ranks", "/ranks?rank=legendary", "/ranks?rank=quest"}


def _out(p: CustomPopup) -> dict:
    return {"id": p.id, "emoji": p.emoji, "title": p.title, "body": p.body, "button": p.button, "link": p.link,
            "style": p.style, "confetti": bool(p.confetti), "created_at": p.created_at.isoformat()}


def popup_for(db: Session, member_id: str) -> dict | None:
    """The oldest pop-up this member hasn't seen yet."""
    for p in db.scalars(select(CustomPopup).order_by(CustomPopup.created_at)):
        if (not p.to or member_id in p.to) and member_id not in (p.seen or []):
            return _out(p)
    return None


class PopupIn(BaseModel):
    emoji: str = Field(default="📣", max_length=16)
    title: str = Field(min_length=1, max_length=120)
    body: str = Field(default="", max_length=1000)
    button: str = Field(default="", max_length=40)
    link: str = Field(default="", max_length=80)
    style: str = Field(default="sky", max_length=16)
    confetti: bool = False
    to: list[str] = Field(default_factory=list, max_length=100)


@router.get("")
def list_popups(_: Viewer = Depends(require_admin), db: Session = Depends(get_db)) -> list[dict]:
    names = {m.id: m.name for m in db.scalars(select(Member))}
    out = []
    for p in db.scalars(select(CustomPopup).order_by(CustomPopup.created_at.desc()).limit(30)):
        to = [i for i in (p.to or []) if i in names] or list(names)
        out.append({**_out(p), "to": [names[i] for i in (p.to or []) if i in names],
                    "seen": [names[i] for i in to if i in (p.seen or [])], "waiting": [names[i] for i in to if i not in (p.seen or [])]})
    return out


@router.post("", status_code=201)
def send_popup(body: PopupIn, _: Viewer = Depends(require_admin), db: Session = Depends(get_db)) -> dict:
    if body.style not in STYLES:
        raise HTTPException(400, "Pick a style")
    if body.link not in PAGES:
        raise HTTPException(400, "Pick a page")
    ids = {m.id for m in db.scalars(select(Member))}
    p = CustomPopup(emoji=body.emoji.strip() or "📣", title=body.title.strip(), body=body.body.strip(), button=body.button.strip(),
                    link=body.link, style=body.style, confetti=body.confetti, to=[i for i in body.to if i in ids], seen=[])
    db.add(p)
    db.commit()
    return _out(p)


@router.delete("/{popup_id}", status_code=204)
def delete_popup(popup_id: str, _: Viewer = Depends(require_admin), db: Session = Depends(get_db)) -> None:
    p = db.get(CustomPopup, popup_id)
    if p:
        db.delete(p)
        db.commit()


@router.post("/{popup_id}/seen")
def seen(popup_id: str, v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    p = db.get(CustomPopup, popup_id)
    if p and v.kind == "member" and v.id not in (p.seen or []):
        p.seen = [*(p.seen or []), v.id]
        db.commit()
    return {"ok": True}
