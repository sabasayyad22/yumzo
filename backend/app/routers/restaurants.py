from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import case, func, or_, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..markets import country_name
from ..models import Coupon, Market, MenuItem, Restaurant
from ..serializers import item_out, restaurant_out

router = APIRouter(tags=["browse"])


@router.get("/markets")
def markets(db: Session = Depends(get_db)):
    """Countries and cities we have restaurants in, with how many can take orders."""
    live = Restaurant.is_approved.is_(True)
    rows = db.execute(
        select(
            Restaurant.country_code,
            Restaurant.city,
            func.count(),
            func.sum(case((Restaurant.accepts_orders.is_(True), 1), else_=0)),
        )
        .where(live)
        .group_by(Restaurant.country_code, Restaurant.city)
    ).all()
    info = {m.country_code: m for m in db.scalars(select(Market))}
    out: dict[int, dict] = {}
    for cc, city, total, orderable in rows:
        m = info.get(cc)
        c = out.setdefault(
            cc,
            {"country_code": cc, "name": m.name if m else country_name(cc), "currency": m.currency if m else "",
             "restaurants": 0, "orderable": 0, "cities": []},
        )
        c["restaurants"] += total
        c["orderable"] += int(orderable or 0)
        c["cities"].append({"city": city, "restaurants": total, "orderable": int(orderable or 0)})
    for c in out.values():
        c["cities"].sort(key=lambda x: (-x["orderable"], -x["restaurants"], x["city"]))
    return sorted(out.values(), key=lambda c: (-c["orderable"], -c["restaurants"], c["name"]))


def _scope(stmt, country: int | None, city: str):
    if country is not None:
        stmt = stmt.where(Restaurant.country_code == country)
    if city:
        stmt = stmt.where(Restaurant.city == city)
    return stmt


@router.get("/restaurants")
def list_restaurants(
    country: int | None = None,
    city: str = "",
    q: str = "",
    area: str = "",
    veg: bool = False,
    cuisine: str = "",
    orderable: bool = False,
    sort: str = "rating",
    limit: int = Query(24, ge=1, le=100),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    stmt = _scope(select(Restaurant).where(Restaurant.is_approved.is_(True)), country, city)
    if area:
        stmt = stmt.where(Restaurant.area == area)
    if veg:
        stmt = stmt.where(Restaurant.veg_only.is_(True))
    if orderable:
        stmt = stmt.where(Restaurant.accepts_orders.is_(True))
    if cuisine:
        stmt = stmt.where(Restaurant.cuisines.ilike(f"%{cuisine}%"))
    if q.strip():
        like = f"%{q.strip()}%"
        dish_rest_ids = select(MenuItem.restaurant_id).where(MenuItem.name.ilike(like))
        stmt = stmt.where(
            or_(Restaurant.name.ilike(like), Restaurant.cuisines.ilike(like), Restaurant.id.in_(dish_rest_ids))
        )

    total = db.scalar(select(func.count()).select_from(stmt.subquery()))
    # places that can take orders first, then open before closed, then the chosen order
    order_by = [Restaurant.accepts_orders.desc(), Restaurant.is_open.desc()]
    if sort == "time":
        order_by += [Restaurant.prep_minutes.asc(), Restaurant.name]
    elif sort == "name":
        order_by += [func.lower(Restaurant.name)]
    elif sort == "cost":
        order_by += [Restaurant.avg_cost_minor.asc(), Restaurant.name]
    else:
        order_by += [Restaurant.rating.desc(), Restaurant.rating_count.desc(), Restaurant.name]
    rows = db.scalars(stmt.order_by(*order_by, Restaurant.id).limit(limit).offset(offset)).all()
    return {"total": total, "offset": offset, "items": [restaurant_out(r) for r in rows]}


@router.get("/filters")
def filters(country: int | None = None, city: str = "", db: Session = Depends(get_db)):
    """Localities and cuisines available in the selected city, for the filter dropdowns."""
    base = _scope(select(Restaurant).where(Restaurant.is_approved.is_(True)), country, city)
    sub = base.subquery()
    areas = db.execute(
        select(sub.c.area, func.count()).group_by(sub.c.area).order_by(func.count().desc(), sub.c.area).limit(80)
    ).all()
    cuisine_counts: dict[str, int] = {}
    for (c,) in db.execute(select(sub.c.cuisines)).all():
        for x in c.split(","):
            x = x.strip()
            if x:
                cuisine_counts[x] = cuisine_counts.get(x, 0) + 1
    has_veg = db.scalar(select(func.count()).select_from(sub).where(sub.c.veg_only.is_(True))) > 0
    return {
        "areas": [{"name": a, "count": n} for a, n in areas],
        "cuisines": [c for c, _ in sorted(cuisine_counts.items(), key=lambda kv: (-kv[1], kv[0]))[:40]],
        "has_veg": has_veg,
    }


@router.get("/localities")
def localities(country: int, city: str, db: Session = Depends(get_db)):
    """Neighbourhoods of a city with an approximate centre, for choosing a delivery address."""
    rows = db.execute(
        select(Restaurant.area, func.avg(Restaurant.lat), func.avg(Restaurant.lng), func.count())
        .where(Restaurant.is_approved.is_(True), Restaurant.country_code == country, Restaurant.city == city)
        .group_by(Restaurant.area)
        .order_by(Restaurant.area)
    ).all()
    return [{"name": a, "lat": round(la, 5), "lng": round(lo, 5), "count": n} for a, la, lo, n in rows]


@router.get("/restaurants/{rid}")
def get_restaurant(rid: int, db: Session = Depends(get_db)):
    r = db.get(Restaurant, rid)
    if not r or not r.is_approved:
        raise HTTPException(404, "Restaurant not found")
    items = db.scalars(select(MenuItem).where(MenuItem.restaurant_id == rid).order_by(MenuItem.id)).all()
    return {**restaurant_out(r), "menu": [item_out(i) for i in items]}


@router.get("/coupons")
def public_coupons(country: int | None = None, db: Session = Depends(get_db)):
    stmt = select(Coupon).where(Coupon.active.is_(True))
    if country is not None:
        stmt = stmt.where(or_(Coupon.country_code.is_(None), Coupon.country_code == country))
    m = {mk.country_code: mk.currency for mk in db.scalars(select(Market))}
    return [
        {
            "code": c.code, "percent": c.percent, "max_discount_minor": c.max_discount_minor,
            "min_order_minor": c.min_order_minor, "country_code": c.country_code,
            "currency": m.get(c.country_code, "") if c.country_code is not None else "",
        }
        for c in db.scalars(stmt).all()
    ]
