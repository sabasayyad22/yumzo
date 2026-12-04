import csv
import io

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import require_roles
from ..markets import ensure_markets
from ..models import Coupon, Market, MenuItem, Order, Restaurant, User
from ..serializers import order_out, restaurant_out, user_out
from ..zomato import import_zomato, set_market_ordering

router = APIRouter(prefix="/admin", tags=["admin"], dependencies=[Depends(require_roles("admin"))])


class CouponIn(BaseModel):
    code: str = Field(min_length=3, max_length=30)
    percent: int = Field(ge=1, le=90)
    max_discount_minor: int = Field(default=10000, ge=0)
    min_order_minor: int = Field(default=0, ge=0)
    country_code: int | None = None  # None = valid in every country


class MarketPatch(BaseModel):
    tax_percent: float | None = Field(default=None, ge=0, le=60)
    base_fee_minor: int | None = Field(default=None, ge=0)
    per_km_minor: int | None = Field(default=None, ge=0)
    free_km: float | None = Field(default=None, ge=0, le=50)
    max_km: float | None = Field(default=None, gt=0, le=100)


@router.get("/stats")
def stats(db: Session = Depends(get_db)):
    delivered = Order.status == "DELIVERED"
    by_status = dict(db.execute(select(Order.status, func.count()).group_by(Order.status)).all())
    top = db.execute(
        select(Restaurant.name, Restaurant.currency, func.count(Order.id), func.coalesce(func.sum(Order.total_minor), 0))
        .join(Order, Order.restaurant_id == Restaurant.id)
        .where(delivered)
        .group_by(Restaurant.id)
        .order_by(func.count(Order.id).desc())
        .limit(5)
    ).all()
    revenue = db.execute(
        select(Order.currency, func.coalesce(func.sum(Order.total_minor), 0)).where(delivered).group_by(Order.currency)
    ).all()
    return {
        "orders_total": sum(by_status.values()),
        "orders_by_status": by_status,
        # money in different currencies is never added together
        "revenue": [{"currency": c, "revenue_minor": v} for c, v in revenue],
        "customers": db.scalar(select(func.count()).select_from(User).where(User.role == "customer")),
        "riders": db.scalar(select(func.count()).select_from(User).where(User.role == "rider")),
        "restaurants": db.scalar(select(func.count()).select_from(Restaurant).where(Restaurant.is_approved.is_(True))),
        "pending_restaurants": db.scalar(select(func.count()).select_from(Restaurant).where(Restaurant.is_approved.is_(False))),
        "top_restaurants": [{"name": n, "currency": cur, "orders": c, "revenue_minor": s} for n, cur, c, s in top],
    }


@router.get("/users")
def users(role: str = "", db: Session = Depends(get_db)):
    stmt = select(User).order_by(User.id)
    if role:
        stmt = stmt.where(User.role == role)
    return [user_out(u) for u in db.scalars(stmt).all()]


@router.post("/users/{uid}/active")
def set_active(uid: int, active: bool, db: Session = Depends(get_db)):
    u = db.get(User, uid)
    if not u:
        raise HTTPException(404, "User not found")
    if u.role == "admin":
        raise HTTPException(409, "Admin accounts can't be disabled here")
    u.is_active = active
    db.commit()
    return user_out(u)


@router.get("/restaurants")
def all_restaurants(
    q: str = "",
    pending: bool = False,
    country: int | None = None,
    limit: int = Query(30, ge=1, le=100),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    stmt = select(Restaurant)
    if pending:
        stmt = stmt.where(Restaurant.is_approved.is_(False))
    if country is not None:
        stmt = stmt.where(Restaurant.country_code == country)
    if q.strip():
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(Restaurant.name.ilike(like), Restaurant.city.ilike(like), Restaurant.area.ilike(like)))
    total = db.scalar(select(func.count()).select_from(stmt.subquery()))
    rows = db.scalars(stmt.order_by(Restaurant.is_approved, Restaurant.id).limit(limit).offset(offset)).all()
    return {"total": total, "items": [restaurant_out(r) for r in rows]}


@router.get("/markets")
def list_markets(db: Session = Depends(get_db)):
    ensure_markets(db)
    return [
        {"country_code": m.country_code, "name": m.name, "currency": m.currency, "tax_percent": m.tax_percent,
         "base_fee_minor": m.base_fee_minor, "per_km_minor": m.per_km_minor, "free_km": m.free_km, "max_km": m.max_km}
        for m in db.scalars(select(Market).order_by(Market.name)).all()
    ]


@router.patch("/markets/{code}")
def edit_market(code: int, body: MarketPatch, db: Session = Depends(get_db)):
    m = db.get(Market, code)
    if not m:
        raise HTTPException(404, "Market not found")
    for k, v in body.model_dump(exclude_none=True).items():
        setattr(m, k, v)
    db.commit()
    return {"ok": True}


@router.post("/markets/{code}/ordering")
def market_ordering(code: int, enabled: bool, db: Session = Depends(get_db)):
    """Turn ordering on/off for every imported, unclaimed restaurant in a country (demo switch)."""
    if not db.get(Market, code):
        raise HTTPException(404, "Market not found")
    return set_market_ordering(db, code, enabled)


@router.post("/import/zomato")
def import_zomato_csv(file: UploadFile = File(...), db: Session = Depends(get_db)):
    """Upload the Zomato restaurants CSV. Safe to repeat: rows are matched on the dataset's Restaurant ID."""
    try:
        return import_zomato(db, file.file.read())
    except ValueError as e:
        raise HTTPException(422, str(e)) from e


@router.post("/restaurants/{rid}/approve")
def approve(rid: int, approved: bool = True, db: Session = Depends(get_db)):
    r = db.get(Restaurant, rid)
    if not r:
        raise HTTPException(404, "Restaurant not found")
    r.is_approved = approved
    db.commit()
    return restaurant_out(r)


@router.get("/orders")
def all_orders(status: str = "", db: Session = Depends(get_db)):
    stmt = select(Order).order_by(Order.id.desc()).limit(200)
    if status:
        stmt = stmt.where(Order.status == status)
    return [order_out(o, "admin") for o in db.scalars(stmt).all()]


@router.get("/coupons")
def list_coupons(db: Session = Depends(get_db)):
    return [
        {"id": c.id, "code": c.code, "percent": c.percent, "max_discount_minor": c.max_discount_minor,
         "min_order_minor": c.min_order_minor, "active": c.active, "country_code": c.country_code}
        for c in db.scalars(select(Coupon).order_by(Coupon.id)).all()
    ]


@router.post("/coupons")
def create_coupon(body: CouponIn, db: Session = Depends(get_db)):
    code = body.code.strip().upper()
    if db.scalar(select(Coupon).where(Coupon.code == code)):
        raise HTTPException(409, "That coupon code already exists")
    if body.country_code is not None and not db.get(Market, body.country_code):
        raise HTTPException(422, "Unknown country")
    c = Coupon(code=code, percent=body.percent, max_discount_minor=body.max_discount_minor,
               min_order_minor=body.min_order_minor, country_code=body.country_code)
    db.add(c)
    db.commit()
    return {"id": c.id, "code": c.code}


@router.post("/coupons/{cid}/toggle")
def toggle_coupon(cid: int, db: Session = Depends(get_db)):
    c = db.get(Coupon, cid)
    if not c:
        raise HTTPException(404, "Coupon not found")
    c.active = not c.active
    db.commit()
    return {"id": c.id, "active": c.active}


def _rows(upload: UploadFile) -> list[dict]:
    text = upload.file.read().decode("utf-8-sig")
    return [{(k or "").strip().lower(): (v or "").strip() for k, v in row.items()} for row in csv.DictReader(io.StringIO(text))]


def _truthy(v: str) -> bool:
    return v.strip().lower() in ("1", "true", "yes", "y", "veg")


@router.post("/import/restaurants")
def import_restaurants(file: UploadFile = File(...), db: Session = Depends(get_db)):
    """CSV columns: name, country_code, city, area, address, lat, lng, cuisines, veg_only, phone, fssai, prep_minutes, description, emoji"""
    created = updated = 0
    errors: list[str] = []
    for n, row in enumerate(_rows(file), start=2):
        try:
            name = row["name"]
            lat, lng = float(row["lat"]), float(row["lng"])
            country = int(row["country_code"])
            city = row["city"]
            if not name or not row.get("area") or not city:
                raise ValueError("name, city and area are required")
            market = db.get(Market, country)
            if not market:
                raise ValueError(f"unknown country_code {country}")
        except (KeyError, ValueError) as e:
            errors.append(f"Row {n}: {e}")
            continue
        r = db.scalar(
            select(Restaurant).where(
                func.lower(Restaurant.name) == name.lower(), Restaurant.city == city, Restaurant.area == row["area"]
            )
        )
        data = dict(
            country_code=country, city=city, currency=market.currency,
            address=row.get("address", ""), lat=lat, lng=lng, cuisines=row.get("cuisines", ""),
            veg_only=_truthy(row.get("veg_only", "")), phone=row.get("phone", ""), fssai=row.get("fssai", ""),
            description=row.get("description", ""), prep_minutes=int(row.get("prep_minutes") or 20),
            emoji=row.get("emoji") or "🍽️",
        )
        if r:
            for k, v in data.items():
                setattr(r, k, v)
            updated += 1
        else:
            db.add(Restaurant(name=name, area=row["area"], is_approved=True, **data))
            created += 1
    db.commit()
    return {"created": created, "updated": updated, "errors": errors}


@router.post("/import/menu")
def import_menu(file: UploadFile = File(...), db: Session = Depends(get_db)):
    """CSV columns: restaurant_name, [city], category, item_name, description, price (major units, e.g. 12.50), veg.
    `city` is required when the same restaurant name exists in more than one city. Importing a real menu replaces
    an illustrative sample menu for that restaurant."""
    created = updated = 0
    errors: list[str] = []
    cleared: set[int] = set()
    for n, row in enumerate(_rows(file), start=2):
        try:
            stmt = select(Restaurant).where(func.lower(Restaurant.name) == row["restaurant_name"].lower())
            if row.get("city"):
                stmt = stmt.where(func.lower(Restaurant.city) == row["city"].lower())
            matches = db.scalars(stmt.limit(2)).all()
            if not matches:
                raise ValueError(f"unknown restaurant '{row['restaurant_name']}'")
            if len(matches) > 1:
                raise ValueError(f"'{row['restaurant_name']}' exists in several cities: add a city column")
            rest = matches[0]
            minor = round(float(row["price"]) * 100)
            if minor <= 0:
                raise ValueError("price must be positive")
            name = row["item_name"]
        except (KeyError, ValueError) as e:
            errors.append(f"Row {n}: {e}")
            continue
        if rest.menu_is_sample and rest.id not in cleared:
            # the first real row replaces the illustrative menu
            for old in list(rest.items):
                db.delete(old)
            rest.menu_is_sample = False
            cleared.add(rest.id)
            db.flush()
        m = db.scalar(select(MenuItem).where(MenuItem.restaurant_id == rest.id, func.lower(MenuItem.name) == name.lower()))
        fields = dict(category=row.get("category") or "Menu", description=row.get("description", ""),
                      price_minor=minor, is_veg=_truthy(row.get("veg", "yes")))
        if m:
            for k, v in fields.items():
                setattr(m, k, v)
            updated += 1
        else:
            db.add(MenuItem(restaurant_id=rest.id, name=name, **fields))
            created += 1
    db.commit()
    return {"created": created, "updated": updated, "errors": errors}
