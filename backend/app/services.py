import math
import secrets

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import settings
from .models import Coupon, Market, MenuItem, Order, OrderEvent, OrderItem, Restaurant, User, utcnow
from .realtime import hub

ACTIVE_DELIVERY = ("ACCEPTED", "PREPARING", "READY", "PICKED_UP")

TRANSITIONS: dict[str, set[str]] = {
    "PENDING_PAYMENT": {"PLACED", "CANCELLED"},
    "PLACED": {"ACCEPTED", "REJECTED", "CANCELLED"},
    "ACCEPTED": {"PREPARING", "CANCELLED"},
    "PREPARING": {"READY"},
    "READY": {"PICKED_UP"},
    "PICKED_UP": {"DELIVERED"},
}


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def money_text(minor: int, currency: str) -> str:
    major = minor / 100
    return f"{currency} {major:,.0f}" if minor % 100 == 0 else f"{currency} {major:,.2f}"


def delivery_fee_minor(market: Market, km: float) -> int:
    return market.base_fee_minor + math.ceil(max(0.0, km - market.free_km)) * market.per_km_minor


def eta_minutes(restaurant: Restaurant, km: float) -> int:
    return int(restaurant.prep_minutes + 8 + km * 4)


def price_order(
    db: Session,
    restaurant: Restaurant,
    lines: list[tuple[int, int, str]],
    lat: float,
    lng: float,
    coupon_code: str = "",
) -> dict:
    """Server-side pricing. Never trust prices from the client."""
    if not restaurant.is_approved or not restaurant.is_open:
        raise HTTPException(400, "This restaurant is not accepting orders right now")
    if not restaurant.accepts_orders:
        raise HTTPException(400, "This restaurant isn't taking Yumzo orders yet")
    if restaurant.menu_is_sample and not settings.ALLOW_SAMPLE_MENU_ORDERS:
        raise HTTPException(400, "This restaurant hasn't published its own menu yet")
    market = db.get(Market, restaurant.country_code)
    if not market:
        raise HTTPException(400, "We don't deliver in this country yet")
    cur = market.currency
    if not lines:
        raise HTTPException(400, "Your cart is empty")
    ids = [i for i, _, _ in lines]
    items = {
        m.id: m
        for m in db.scalars(
            select(MenuItem).where(MenuItem.id.in_(ids), MenuItem.restaurant_id == restaurant.id)
        ).all()
    }
    priced = []
    subtotal = 0
    for item_id, qty, note in lines:
        m = items.get(item_id)
        if not m:
            raise HTTPException(400, f"Item {item_id} is not on this restaurant's menu")
        if not m.available:
            raise HTTPException(400, f"'{m.name}' is currently unavailable")
        if qty < 1 or qty > 20:
            raise HTTPException(400, "Quantity must be between 1 and 20")
        subtotal += m.price_minor * qty
        priced.append((m, qty, note[:200]))
    if subtotal < restaurant.min_order_minor:
        raise HTTPException(400, f"Minimum order is {money_text(restaurant.min_order_minor, cur)}")

    km = haversine_km(restaurant.lat, restaurant.lng, lat, lng)
    if km > market.max_km:
        raise HTTPException(400, f"Sorry, this address is {km:.1f} km away. We deliver up to {market.max_km:g} km.")

    discount = 0
    code = ""
    if coupon_code:
        c = db.scalar(select(Coupon).where(Coupon.code == coupon_code.strip().upper(), Coupon.active.is_(True)))
        if not c or c.country_code not in (None, restaurant.country_code):
            raise HTTPException(400, "Invalid or expired coupon")
        if subtotal < c.min_order_minor:
            raise HTTPException(400, f"Coupon needs a minimum order of {money_text(c.min_order_minor, cur)}")
        discount = subtotal * c.percent // 100
        if c.max_discount_minor > 0:  # 0 = no cap
            discount = min(discount, c.max_discount_minor)
        code = c.code

    fee = delivery_fee_minor(market, km)
    tax = round((subtotal - discount) * market.tax_percent / 100)
    total = subtotal - discount + fee + tax
    return {
        "lines": priced,
        "subtotal": subtotal,
        "discount": discount,
        "coupon": code,
        "fee": fee,
        "tax": tax,
        "total": total,
        "km": round(km, 2),
        "eta": eta_minutes(restaurant, km),
        "currency": cur,
    }


def new_otp() -> str:
    return f"{secrets.randbelow(10000):04d}"


def create_order(db: Session, customer: User, restaurant: Restaurant, quote: dict, address: dict, method: str, notes: str) -> Order:
    order = Order(
        customer_id=customer.id,
        restaurant_id=restaurant.id,
        status="PENDING_PAYMENT" if method == "ONLINE" else "PLACED",
        payment_method=method,
        currency=quote["currency"],
        subtotal_minor=quote["subtotal"],
        discount_minor=quote["discount"],
        delivery_fee_minor=quote["fee"],
        tax_minor=quote["tax"],
        total_minor=quote["total"],
        coupon_code=quote["coupon"],
        address_line=address["line"],
        address_lat=address["lat"],
        address_lng=address["lng"],
        distance_km=quote["km"],
        notes=notes[:300],
        delivery_otp=new_otp(),
        eta_minutes=quote["eta"],
    )
    for m, qty, note in quote["lines"]:
        order.items.append(
            OrderItem(menu_item_id=m.id, name=m.name, price_minor=m.price_minor, quantity=qty, note=note, is_veg=m.is_veg)
        )
    order.events.append(OrderEvent(status=order.status, note="Order created"))
    db.add(order)
    db.flush()
    return order


def set_status(order: Order, new: str, note: str = "") -> None:
    if new not in TRANSITIONS.get(order.status, set()):
        raise HTTPException(409, f"Cannot move order from {order.status} to {new}")
    order.status = new
    order.updated_at = utcnow()
    order.events.append(OrderEvent(status=new, note=note))


def auto_assign_rider(db: Session, order: Order) -> None:
    """Assign the nearest online rider who is not already on a delivery."""
    if order.rider_id:
        return
    busy = set(
        db.scalars(select(Order.rider_id).where(Order.rider_id.is_not(None), Order.status.in_(ACTIVE_DELIVERY))).all()
    )
    riders = db.scalars(
        select(User).where(User.role == "rider", User.is_online.is_(True), User.is_active.is_(True), User.lat.is_not(None))
    ).all()
    rest = order.restaurant
    free = [
        r
        for r in riders
        if r.id not in busy and haversine_km(r.lat, r.lng, rest.lat, rest.lng) <= settings.MAX_RIDER_KM
    ]
    if not free:
        return
    best = min(free, key=lambda r: haversine_km(r.lat, r.lng, rest.lat, rest.lng))
    order.rider_id = best.id
    order.events.append(OrderEvent(status=order.status, note=f"Rider {best.name} assigned"))


def refund_if_paid(db: Session, order: Order) -> None:
    from .routers.payments import refund_payment  # local import to avoid cycle

    if order.payment_status == "PAID" and order.payment_method == "ONLINE":
        refund_payment(db, order)


def finalize(db: Session, order: Order) -> Order:
    db.commit()
    db.refresh(order)
    # Payload carries no order details (e.g. the delivery OTP); clients refetch over the authorized REST API.
    hub.notify(order.id, {"type": "order_update", "order_id": order.id, "status": order.status})
    return order
