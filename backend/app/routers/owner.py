from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import require_roles
from ..models import Market, MenuItem, Order, Restaurant, User
from ..serializers import item_out, order_out, restaurant_out
from ..services import auto_assign_rider, finalize, refund_if_paid, set_status

router = APIRouter(prefix="/owner", tags=["restaurant owner"])
owner_only = require_roles("owner")


class RestaurantIn(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    description: str = Field(default="", max_length=1000)
    country_code: int
    city: str = Field(min_length=2, max_length=100)
    area: str = Field(min_length=2, max_length=100)
    address: str = Field(default="", max_length=400)
    lat: float
    lng: float
    cuisines: str = Field(default="", max_length=200)
    veg_only: bool = False
    emoji: str = Field(default="🍽️", max_length=8)
    prep_minutes: int = Field(default=20, ge=5, le=120)
    min_order_minor: int = Field(default=0, ge=0)
    fssai: str = Field(default="", max_length=30)
    phone: str = Field(default="", max_length=20)


class RestaurantPatch(BaseModel):
    is_open: bool | None = None
    prep_minutes: int | None = Field(default=None, ge=5, le=120)
    min_order_minor: int | None = Field(default=None, ge=0)
    description: str | None = Field(default=None, max_length=1000)
    phone: str | None = Field(default=None, max_length=20)


class ItemIn(BaseModel):
    category: str = Field(default="Menu", max_length=80)
    name: str = Field(min_length=2, max_length=160)
    description: str = Field(default="", max_length=400)
    price_minor: int = Field(gt=0, le=100_000_000_000)
    is_veg: bool = True
    available: bool = True


class ItemPatch(BaseModel):
    category: str | None = Field(default=None, max_length=80)
    name: str | None = Field(default=None, min_length=2, max_length=160)
    description: str | None = Field(default=None, max_length=400)
    price_minor: int | None = Field(default=None, gt=0, le=100_000_000_000)
    is_veg: bool | None = None
    available: bool | None = None


def _own(db: Session, user: User, rid: int) -> Restaurant:
    r = db.get(Restaurant, rid)
    if not r or r.owner_id != user.id:
        raise HTTPException(404, "Restaurant not found")
    return r


@router.get("/restaurants")
def my_restaurants(user: User = Depends(owner_only), db: Session = Depends(get_db)):
    rows = db.scalars(select(Restaurant).where(Restaurant.owner_id == user.id)).all()
    return [restaurant_out(r) for r in rows]


@router.post("/restaurants")
def create_restaurant(body: RestaurantIn, user: User = Depends(owner_only), db: Session = Depends(get_db)):
    market = db.get(Market, body.country_code)
    if not market:
        raise HTTPException(422, "We don't operate in that country yet")
    r = Restaurant(owner_id=user.id, is_approved=False, currency=market.currency, **body.model_dump())
    db.add(r)
    db.commit()
    return restaurant_out(r)


@router.patch("/restaurants/{rid}")
def update_restaurant(rid: int, body: RestaurantPatch, user: User = Depends(owner_only), db: Session = Depends(get_db)):
    r = _own(db, user, rid)
    for k, v in body.model_dump(exclude_none=True).items():
        setattr(r, k, v)
    db.commit()
    return restaurant_out(r)


@router.get("/restaurants/{rid}/menu")
def menu(rid: int, user: User = Depends(owner_only), db: Session = Depends(get_db)):
    _own(db, user, rid)
    items = db.scalars(select(MenuItem).where(MenuItem.restaurant_id == rid).order_by(MenuItem.id)).all()
    return [item_out(i) for i in items]


@router.post("/restaurants/{rid}/menu")
def add_item(rid: int, body: ItemIn, user: User = Depends(owner_only), db: Session = Depends(get_db)):
    _own(db, user, rid)
    m = MenuItem(restaurant_id=rid, **body.model_dump())
    db.add(m)
    db.commit()
    return item_out(m)


@router.patch("/restaurants/{rid}/menu/{item_id}")
def edit_item(rid: int, item_id: int, body: ItemPatch, user: User = Depends(owner_only), db: Session = Depends(get_db)):
    _own(db, user, rid)
    m = db.get(MenuItem, item_id)
    if not m or m.restaurant_id != rid:
        raise HTTPException(404, "Item not found")
    for k, v in body.model_dump(exclude_none=True).items():
        setattr(m, k, v)
    db.commit()
    return item_out(m)


@router.delete("/restaurants/{rid}/menu/{item_id}")
def delete_item(rid: int, item_id: int, user: User = Depends(owner_only), db: Session = Depends(get_db)):
    _own(db, user, rid)
    m = db.get(MenuItem, item_id)
    if not m or m.restaurant_id != rid:
        raise HTTPException(404, "Item not found")
    db.delete(m)
    db.commit()
    return {"ok": True}


@router.get("/restaurants/{rid}/orders")
def restaurant_orders(rid: int, scope: str = "active", user: User = Depends(owner_only), db: Session = Depends(get_db)):
    _own(db, user, rid)
    stmt = select(Order).where(Order.restaurant_id == rid)
    if scope == "active":
        stmt = stmt.where(Order.status.in_(("PLACED", "ACCEPTED", "PREPARING", "READY", "PICKED_UP")))
    rows = db.scalars(stmt.order_by(Order.id.desc()).limit(100)).all()
    return [order_out(o, "owner") for o in rows]


ACTIONS = {"accept": "ACCEPTED", "reject": "REJECTED", "preparing": "PREPARING", "ready": "READY"}


@router.post("/orders/{order_id}/{action}")
def order_action(order_id: int, action: str, user: User = Depends(owner_only), db: Session = Depends(get_db)):
    if action not in ACTIONS:
        raise HTTPException(404, "Unknown action")
    order = db.get(Order, order_id)
    if not order or order.restaurant.owner_id != user.id:
        raise HTTPException(404, "Order not found")
    note = {"accept": "Restaurant accepted the order", "reject": "Restaurant could not take this order",
            "preparing": "Food is being prepared", "ready": "Food is ready for pickup"}[action]
    set_status(order, ACTIONS[action], note)
    if action == "accept":
        auto_assign_rider(db, order)
    if action == "reject":
        refund_if_paid(db, order)
    order = finalize(db, order)
    return order_out(order, "owner")
