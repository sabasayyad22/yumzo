from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db
from ..deps import require_roles
from ..models import Order, OrderEvent, User
from ..serializers import order_out
from ..services import ACTIVE_DELIVERY, finalize, haversine_km, set_status

router = APIRouter(prefix="/rider", tags=["rider"])
rider_only = require_roles("rider")


class PresenceIn(BaseModel):
    is_online: bool
    lat: float | None = None
    lng: float | None = None


class LocationIn(BaseModel):
    lat: float
    lng: float


class DeliverIn(BaseModel):
    otp: str


def _mine(db: Session, order_id: int, user: User) -> Order:
    order = db.get(Order, order_id)
    if not order or order.rider_id != user.id:
        raise HTTPException(404, "Order not found")
    return order


@router.post("/presence")
def presence(body: PresenceIn, user: User = Depends(rider_only), db: Session = Depends(get_db)):
    user.is_online = body.is_online
    if body.lat is not None and body.lng is not None:
        user.lat, user.lng = body.lat, body.lng
    db.commit()
    return {"is_online": user.is_online, "lat": user.lat, "lng": user.lng}


@router.post("/location")
def location(body: LocationIn, user: User = Depends(rider_only), db: Session = Depends(get_db)):
    user.lat, user.lng = body.lat, body.lng
    db.commit()
    return {"ok": True}


@router.get("/me")
def rider_me(user: User = Depends(rider_only), db: Session = Depends(get_db)):
    delivered = db.scalar(
        select(func.count()).select_from(Order).where(Order.rider_id == user.id, Order.status == "DELIVERED")
    )
    earned = db.execute(
        select(Order.currency, func.coalesce(func.sum(Order.delivery_fee_minor), 0))
        .where(Order.rider_id == user.id, Order.status == "DELIVERED")
        .group_by(Order.currency)
    ).all()
    return {
        "is_online": user.is_online,
        "lat": user.lat,
        "lng": user.lng,
        "deliveries": delivered,
        "earnings": [{"currency": c, "amount_minor": int(a)} for c, a in earned],
    }


@router.get("/orders")
def my_deliveries(scope: str = "active", user: User = Depends(rider_only), db: Session = Depends(get_db)):
    stmt = select(Order).where(Order.rider_id == user.id)
    if scope == "active":
        stmt = stmt.where(Order.status.in_(ACTIVE_DELIVERY))
    rows = db.scalars(stmt.order_by(Order.id.desc()).limit(100)).all()
    return [order_out(o, "rider") for o in rows]


@router.get("/available")
def available(user: User = Depends(rider_only), db: Session = Depends(get_db)):
    if user.lat is None:
        return []  # we need the rider's location to show nearby work
    rows = db.scalars(
        select(Order).where(Order.rider_id.is_(None), Order.status.in_(("ACCEPTED", "PREPARING", "READY"))).order_by(Order.id)
    ).all()
    out = []
    for o in rows:
        km = haversine_km(user.lat, user.lng, o.restaurant.lat, o.restaurant.lng)
        if km <= settings.MAX_RIDER_KM:
            d = order_out(o, "rider")
            d["pickup_distance_km"] = round(km, 1)
            out.append(d)
    return out


@router.post("/orders/{order_id}/claim")
def claim(order_id: int, user: User = Depends(rider_only), db: Session = Depends(get_db)):
    if not user.is_online:
        raise HTTPException(409, "Go online to accept deliveries")
    active = db.scalar(
        select(func.count()).select_from(Order).where(Order.rider_id == user.id, Order.status.in_(ACTIVE_DELIVERY))
    )
    if active:
        raise HTTPException(409, "Finish your current delivery first")
    order = db.get(Order, order_id)
    if not order or order.rider_id is not None or order.status not in ("ACCEPTED", "PREPARING", "READY"):
        raise HTTPException(409, "This delivery is no longer available")
    if user.lat is None or haversine_km(user.lat, user.lng, order.restaurant.lat, order.restaurant.lng) > settings.MAX_RIDER_KM:
        raise HTTPException(409, "This delivery is too far from your current location")
    order.rider_id = user.id
    order.events.append(OrderEvent(status=order.status, note=f"Rider {user.name} assigned"))
    order = finalize(db, order)
    return order_out(order, "rider")


@router.post("/orders/{order_id}/pickup")
def pickup(order_id: int, user: User = Depends(rider_only), db: Session = Depends(get_db)):
    order = _mine(db, order_id, user)
    if order.status != "READY":
        raise HTTPException(409, "The food is not ready for pickup yet")
    set_status(order, "PICKED_UP", "Rider picked up your order")
    order = finalize(db, order)
    return order_out(order, "rider")


@router.post("/orders/{order_id}/deliver")
def deliver(order_id: int, body: DeliverIn, user: User = Depends(rider_only), db: Session = Depends(get_db)):
    order = _mine(db, order_id, user)
    if order.status != "PICKED_UP":
        raise HTTPException(409, "Pick up the order first")
    if body.otp.strip() != order.delivery_otp:
        raise HTTPException(400, "Wrong delivery code. Ask the customer for the 4-digit code in their app.")
    set_status(order, "DELIVERED", "Delivered to customer")
    if order.payment_method == "COD":
        order.payment_status = "PAID"
        order.events.append(OrderEvent(status="DELIVERED", note="Cash collected"))
    order = finalize(db, order)
    return order_out(order, "rider")
