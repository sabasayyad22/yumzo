from fastapi import APIRouter, Depends, HTTPException, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..db import SessionLocal, get_db
from ..deps import current_user, require_roles
from ..models import Address, Coupon, Order, Restaurant, Review, User
from ..realtime import hub
from ..security import decode_token
from ..serializers import order_out
from ..services import create_order, finalize, price_order, refund_if_paid, set_status

router = APIRouter(tags=["orders"])


class LineIn(BaseModel):
    menu_item_id: int
    quantity: int = Field(ge=1, le=20)
    note: str = Field(default="", max_length=200)


class AddressInline(BaseModel):
    line: str = Field(min_length=5, max_length=400)
    lat: float
    lng: float


class OrderIn(BaseModel):
    restaurant_id: int
    items: list[LineIn] = Field(min_length=1, max_length=40)
    address_id: int | None = None
    address: AddressInline | None = None
    payment_method: str = "COD"
    coupon_code: str = ""
    notes: str = Field(default="", max_length=300)


class QuoteIn(BaseModel):
    restaurant_id: int
    items: list[LineIn] = Field(min_length=1, max_length=40)
    lat: float
    lng: float
    coupon_code: str = ""


class ReviewIn(BaseModel):
    rating: int = Field(ge=1, le=5)
    comment: str = Field(default="", max_length=500)


def viewer_role(order: Order, user: User) -> str | None:
    if user.role == "admin":
        return "admin"
    if order.customer_id == user.id:
        return "customer"
    if order.rider_id == user.id:
        return "rider"
    if user.role == "owner" and order.restaurant.owner_id == user.id:
        return "owner"
    return None


def get_visible_order(db: Session, order_id: int, user: User) -> tuple[Order, str]:
    order = db.get(Order, order_id)
    role = viewer_role(order, user) if order else None
    if not order or not role:
        raise HTTPException(404, "Order not found")
    return order, role


def _restaurant_or_404(db: Session, rid: int) -> Restaurant:
    r = db.get(Restaurant, rid)
    if not r:
        raise HTTPException(404, "Restaurant not found")
    return r


@router.post("/quote")
def quote(body: QuoteIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    r = _restaurant_or_404(db, body.restaurant_id)
    q = price_order(db, r, [(i.menu_item_id, i.quantity, i.note) for i in body.items], body.lat, body.lng, body.coupon_code)
    return {
        "subtotal_minor": q["subtotal"],
        "discount_minor": q["discount"],
        "delivery_fee_minor": q["fee"],
        "tax_minor": q["tax"],
        "total_minor": q["total"],
        "distance_km": q["km"],
        "eta_minutes": q["eta"],
        "coupon_code": q["coupon"],
        "currency": q["currency"],
    }


@router.post("/orders")
def place_order(body: OrderIn, user: User = Depends(require_roles("customer")), db: Session = Depends(get_db)):
    if body.payment_method not in ("COD", "ONLINE"):
        raise HTTPException(422, "payment_method must be COD or ONLINE")
    r = _restaurant_or_404(db, body.restaurant_id)
    if body.address_id:
        a = db.get(Address, body.address_id)
        if not a or a.user_id != user.id:
            raise HTTPException(404, "Address not found")
        address = {"line": f"{a.line}", "lat": a.lat, "lng": a.lng}
    elif body.address:
        address = body.address.model_dump()
    else:
        raise HTTPException(422, "Delivery address is required")
    q = price_order(
        db, r, [(i.menu_item_id, i.quantity, i.note) for i in body.items], address["lat"], address["lng"], body.coupon_code
    )
    order = create_order(db, user, r, q, address, body.payment_method, body.notes)
    order = finalize(db, order)
    return order_out(order, "customer")


@router.get("/orders")
def my_orders(user: User = Depends(require_roles("customer")), db: Session = Depends(get_db)):
    rows = db.scalars(select(Order).where(Order.customer_id == user.id).order_by(Order.id.desc()).limit(100)).all()
    return [order_out(o, "customer") for o in rows]


@router.get("/orders/{order_id}")
def get_order(order_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    order, role = get_visible_order(db, order_id, user)
    data = order_out(order, role)
    data["reviewed"] = db.scalar(select(func.count()).select_from(Review).where(Review.order_id == order.id)) > 0
    return data


@router.post("/orders/{order_id}/cancel")
def cancel_order(order_id: int, user: User = Depends(require_roles("customer")), db: Session = Depends(get_db)):
    order, _ = get_visible_order(db, order_id, user)
    if order.status not in ("PENDING_PAYMENT", "PLACED"):
        raise HTTPException(409, "The restaurant has already accepted this order, so it can no longer be cancelled")
    set_status(order, "CANCELLED", "Cancelled by customer")
    refund_if_paid(db, order)
    order = finalize(db, order)
    return order_out(order, "customer")


@router.post("/orders/{order_id}/review")
def review_order(order_id: int, body: ReviewIn, user: User = Depends(require_roles("customer")), db: Session = Depends(get_db)):
    order, _ = get_visible_order(db, order_id, user)
    if order.status != "DELIVERED":
        raise HTTPException(409, "You can review an order once it has been delivered")
    if db.scalar(select(Review).where(Review.order_id == order.id)):
        raise HTTPException(409, "You have already reviewed this order")
    db.add(Review(order_id=order.id, restaurant_id=order.restaurant_id, user_id=user.id, rating=body.rating, comment=body.comment))
    r = order.restaurant
    r.rating = (r.rating * r.rating_count + body.rating) / (r.rating_count + 1)
    r.rating_count += 1
    db.commit()
    return {"ok": True, "rating": round(r.rating, 1)}


@router.websocket("/ws/orders/{order_id}")
async def order_socket(ws: WebSocket, order_id: int, token: str = ""):
    uid = decode_token(token, "access")
    allowed = False
    if uid:
        with SessionLocal() as db:
            user = db.get(User, uid)
            order = db.get(Order, order_id)
            allowed = bool(user and order and viewer_role(order, user))
    if not allowed:
        await ws.close(code=4401)
        return
    await hub.connect(order_id, ws)
    try:
        while True:
            await ws.receive_text()  # keep-alive; clients may send pings
    except WebSocketDisconnect:
        hub.disconnect(order_id, ws)
