"""Shop sales: the admin puts a percent off one item, a whole category or the whole shop, until a set time.
Prices shown in the shop and charged at checkout use the best sale that matches. The admin can send a
"Check out the sale!" pop-up to everyone."""
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import Viewer, current_viewer, require_admin
from app.models import ShopSale

router = APIRouter(prefix="/sales", tags=["sales"])

CATEGORIES = {"all": "Everything in the shop", "avatar": "All pictures", "frame": "All frames", "theme": "All themes",
              "name": "All name styles", "freeze": "Streak Freeze", "saver": "Task Saver"}


def _aware(d: datetime | None) -> datetime | None:
    return d if d is None or d.tzinfo else d.replace(tzinfo=timezone.utc)


def active_sales(db: Session) -> list[ShopSale]:
    now = datetime.now(timezone.utc)
    return [s for s in db.scalars(select(ShopSale).order_by(ShopSale.created_at.desc())) if s.ends_at is None or _aware(s.ends_at) > now]


def best_sale(sales: list[ShopSale], kind: str, key: str = "") -> ShopSale | None:
    match = [s for s in sales if s.target in ("all", kind) or (key and s.target == f"{kind}:{key}")]
    return max(match, key=lambda s: s.percent, default=None)


def sale_price(price: int, pct: int) -> int:
    return max(1, round(price * (100 - pct) / 100)) if price > 0 and pct > 0 else price


def priced(sales: list[ShopSale], kind: str, key: str, price: int) -> tuple[int, dict | None]:
    """(the price to pay now, sale info for the shop or None)."""
    s = best_sale(sales, kind, key) if price and price > 0 else None
    if not s:
        return price, None
    now = sale_price(price, s.percent)
    return now, {"pct": s.percent, "was": price, "price": now, "ends": _aware(s.ends_at).isoformat() if s.ends_at else None}


def apply_to_items(sales: list[ShopSale], kind: str, items: list[dict]) -> None:
    """Mark shop items on sale and lower their price (items already owned/free are left alone)."""
    for it in items:
        if it.get("price", 0) > 0:
            it["price"], info = priced(sales, kind, it["key"], it["price"])
            if info:
                it["sale"] = info


def sale_news(db: Session, member_id: str) -> dict | None:
    for s in active_sales(db):
        if s.announced and member_id not in (s.announce_seen or []):
            return _out(s)
    return None


def _out(s: ShopSale) -> dict:
    return {"id": s.id, "target": s.target, "label": s.label or CATEGORIES.get(s.target, s.target), "percent": s.percent,
            "ends_at": _aware(s.ends_at).isoformat() if s.ends_at else None, "announced": bool(s.announced)}


def _targets() -> list[dict]:
    from app.routers.board import NAME_STYLES, RANK_NAME_STYLES
    from app.tiers import FRAMES, PICTURE_UNLOCKS, SHOP_PICTURES, THEME_UNLOCKS, THEMES
    out = [{"target": k, "label": n, "group": "Whole groups"} for k, n in CATEGORIES.items()]
    out += [{"target": f"avatar:{k}", "label": n, "price": c, "group": "Pictures"} for k, n, c, _ in SHOP_PICTURES if c > 0 and k not in PICTURE_UNLOCKS]
    out += [{"target": f"frame:{k}", "label": n, "price": c, "group": "Frames"} for k, n, need, c in FRAMES if need is None and c > 0]
    out += [{"target": f"theme:{k}", "label": n, "price": c, "group": "Themes"} for k, n, need, c in THEMES if need is None and c > 0 and k not in THEME_UNLOCKS]
    out += [{"target": f"name:{k}", "label": n, "price": c, "group": "Name styles"} for k, (n, c) in NAME_STYLES.items() if k not in RANK_NAME_STYLES and c > 0]
    return out


@router.get("")
def list_sales(_: Viewer = Depends(require_admin), db: Session = Depends(get_db)) -> dict:
    return {"sales": [_out(s) for s in active_sales(db)], "targets": _targets()}


class SaleIn(BaseModel):
    target: str = Field(max_length=60)
    percent: int = Field(ge=5, le=90)
    ends_at: datetime | None = None


@router.post("", status_code=201)
def create_sale(body: SaleIn, _: Viewer = Depends(require_admin), db: Session = Depends(get_db)) -> dict:
    t = next((x for x in _targets() if x["target"] == body.target), None)
    if not t:
        raise HTTPException(400, "Pick something in the shop to put on sale")
    ends = _aware(body.ends_at)
    if ends and ends <= datetime.now(timezone.utc):
        raise HTTPException(400, "The end time has already passed")
    s = ShopSale(target=body.target, label=t["label"], percent=body.percent, ends_at=ends)
    db.add(s)
    db.commit()
    return _out(s)


@router.delete("/{sale_id}", status_code=204)
def end_sale(sale_id: str, _: Viewer = Depends(require_admin), db: Session = Depends(get_db)) -> None:
    s = db.get(ShopSale, sale_id)
    if s:
        db.delete(s)
        db.commit()


@router.post("/{sale_id}/announce")
def announce(sale_id: str, _: Viewer = Depends(require_admin), db: Session = Depends(get_db)) -> dict:
    s = db.get(ShopSale, sale_id)
    if not s:
        raise HTTPException(404, "No such sale")
    s.announced, s.announce_seen = True, []
    db.commit()
    return _out(s)


@router.post("/{sale_id}/seen")
def seen(sale_id: str, v: Viewer = Depends(current_viewer), db: Session = Depends(get_db)) -> dict:
    s = db.get(ShopSale, sale_id)
    if s and v.kind == "member" and v.id not in (s.announce_seen or []):
        s.announce_seen = [*(s.announce_seen or []), v.id]
        db.commit()
    return {"ok": True}
