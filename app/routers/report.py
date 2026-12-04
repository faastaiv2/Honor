"""The admin's weekly report (one card per member, Sunday to Saturday) and a backup download."""
from __future__ import annotations

import base64
import json
from datetime import date, datetime, time, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import JSONResponse
from sqlalchemy import Integer, LargeBinary, func, select, text
from sqlalchemy.orm import Session

from app.db import Base, get_db
from app.deps import Viewer, require_admin
from app.models import AchievementClaim, DailyClaim, DayLog, GemGrant, Member, Purchase
from app.progress import gems_earned
from app.makeup import week_start
from app.services import active_members, get_settings_row, progress_for, tier_of_progress, today_for
from app.tiers import roman

router = APIRouter(prefix="/admin", tags=["admin"])


def _utc_bounds(a: date, b: date) -> tuple[datetime, datetime]:
    return datetime.combine(a, time.min, timezone.utc), datetime.combine(b + timedelta(days=1), time.min, timezone.utc)


@router.get("/report")
def weekly_report(week: date | None = Query(default=None), _: Viewer = Depends(require_admin),
                  db: Session = Depends(get_db)) -> dict:
    """A week (Sunday to Saturday) for every member: days done, Honor, streak, gems in and out, and their answers."""
    cfg = get_settings_row(db)
    today = today_for(cfg)
    start = week_start(week or today)
    end = start + timedelta(days=6)
    upto = min(end, today)
    members = active_members(db)
    now = progress_for(db, cfg, members, upto)
    before = progress_for(db, cfg, members, start - timedelta(days=1)) if start > cfg.score_from else {}
    lo, hi = _utc_bounds(start, end)
    logs = {(l.member_id, l.day): l for l in db.scalars(select(DayLog).where(DayLog.day >= start, DayLog.day <= end))}
    out = []
    for m in members:
        p = now[m.id]
        days = []
        for i in range(7):
            d = start + timedelta(days=i)
            state = "future" if d > today else p.streak_days.get(d, "none")
            log = logs.get((m.id, d))
            notes = dict(log.task_notes or {}) if log else {}
            excused = dict(log.task_excuses or {}) if log else {}
            days.append({"date": d.isoformat(), "state": state, "notes": notes, "excuse": log.excuse if log else "",
                         "excused": excused})
        honor = sum(v for d, v in p.history.items() if start <= d <= end)
        from_play = gems_earned(p) - (gems_earned(before[m.id]) if m.id in before else 0)
        chests = sum(c.gems for c in db.scalars(select(DailyClaim).where(DailyClaim.member_id == m.id,
                                                                           DailyClaim.day >= start, DailyClaim.day <= end)))
        achs = sum(a.gems for a in db.scalars(select(AchievementClaim).where(AchievementClaim.member_id == m.id,
                                                                            AchievementClaim.created_at >= lo, AchievementClaim.created_at < hi)))
        grants = sum(g.delta for g in db.scalars(select(GemGrant).where(GemGrant.member_id == m.id,
                                                                        GemGrant.created_at >= lo, GemGrant.created_at < hi)))
        bought = list(db.scalars(select(Purchase).where(Purchase.member_id == m.id, Purchase.created_at >= lo,
                                                         Purchase.created_at < hi, Purchase.price > 0)))
        t = tier_of_progress(p)
        out.append({
            "member": {"id": m.id, "name": m.name, "avatar": m.avatar, "frame": m.frame},
            "days": days,
            "done": sum(1 for x in days if x["state"] == "done"),
            "missed": sum(1 for x in days if x["state"] == "missed"),
            "honor": honor,
            "level": p.level, "label": roman(p.level), "tier": {"key": t.key, "name": t.name, "color": t.color},
            "streak": p.streak, "best_streak": p.best_streak,
            "gems_in": max(0, from_play) + chests + achs + max(0, grants),
            "gems_out": sum(b.price for b in bought) + max(0, -grants),
            "bought": [{"item": b.item, "price": b.price} for b in bought],
        })
    return {"week": {"start": start.isoformat(), "end": end.isoformat(), "current": start <= today <= end,
                     "first": week_start(cfg.score_from).isoformat()}, "members": out}


@router.get("/backup")
def backup(_: Viewer = Depends(require_admin), db: Session = Depends(get_db)) -> JSONResponse:
    """Everything in the database as one JSON file (uploaded sounds and pictures are left out to keep it small:
    the weekly automatic backup keeps those too)."""
    data: dict[str, list] = {}
    for table in Base.metadata.sorted_tables:
        cols = [c for c in table.columns if not isinstance(c.type, LargeBinary)]
        rows = []
        for r in db.execute(select(*cols)).mappings():
            row = {}
            for k, val in r.items():
                if isinstance(val, (datetime, date)):
                    val = val.isoformat()
                elif isinstance(val, bytes):
                    val = base64.b64encode(val).decode()
                row[k] = val
            rows.append(row)
        data[table.name] = rows
    stamp = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    return JSONResponse({"app": "honor", "made": datetime.now(timezone.utc).isoformat(), "tables": data},
                        headers={"Content-Disposition": f'attachment; filename="honor-backup-{stamp}.json"'})


SKIP_ON_RESTORE = {"admins", "alembic_version", "media"}  # keep the signed-in admin; sounds aren't in the file


def _value(col, v):
    """A value from the backup file back into its column's type."""
    from sqlalchemy import Date as SDate, DateTime as SDateTime
    if v is None:
        return None
    if isinstance(col.type, SDateTime) and isinstance(v, str):
        d = datetime.fromisoformat(v)
        return d
    if isinstance(col.type, SDate) and isinstance(v, str):
        return date.fromisoformat(v[:10])
    if isinstance(col.type, LargeBinary) and isinstance(v, str):
        return base64.b64decode(v)
    return v


@router.post("/restore")
async def restore(request: Request, force: bool = False, _: Viewer = Depends(require_admin),
                  db: Session = Depends(get_db)) -> dict:
    """Put a backup file back: every table is replaced by the file's rows (the admin account and uploaded sounds
    are kept as they are). Only into a fresh app (no days ticked yet) unless force=true."""
    try:
        data = json.loads(await request.body())
        tables = data["tables"]
        assert data.get("app") == "honor" and isinstance(tables, dict)
    except Exception:  # noqa: BLE001
        raise HTTPException(400, "That isn't an Honor backup file")
    if not force and db.scalar(select(func.count()).select_from(DayLog)):
        raise HTTPException(409, "This app already has days in it. Restoring would replace everything.")
    order = [t for t in Base.metadata.sorted_tables if t.name not in SKIP_ON_RESTORE]
    counts: dict[str, int] = {}
    try:
        for t in reversed(order):
            db.execute(t.delete())
        for t in order:
            rows = tables.get(t.name) or []
            cols = {c.name: c for c in t.columns}
            clean = []
            for r in rows:
                row = {k: _value(cols[k], v) for k, v in r.items() if k in cols}
                missing = [c for c in t.columns if c.name not in row and not c.nullable and c.default is None
                           and c.server_default is None and not c.primary_key]
                if missing:
                    continue  # a row the file can't fill (e.g. a picture left out of the backup)
                clean.append(row)
            if clean:
                db.execute(t.insert(), clean)
            counts[t.name] = len(clean)
        if db.bind.dialect.name == "postgresql":  # numbered ids carry on after the restored rows
            for t in order:
                for c in t.columns:
                    if c.primary_key and isinstance(c.type, Integer) and counts.get(t.name):
                        db.execute(text(f"SELECT setval(pg_get_serial_sequence('{t.name}', '{c.name}'), "
                                        f"COALESCE((SELECT MAX({c.name}) FROM {t.name}), 1))"))
        db.commit()
    except Exception as e:  # noqa: BLE001
        db.rollback()
        raise HTTPException(400, f"Could not restore it ({type(e).__name__}). Nothing was changed.")
    return {"restored": counts, "made": data.get("made")}
