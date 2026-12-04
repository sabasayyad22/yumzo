from .markets import country_name
from .models import MenuItem, Order, Restaurant, User


def iso(dt) -> str | None:
    return dt.isoformat() + "Z" if dt else None


def user_out(u: User) -> dict:
    return {"id": u.id, "name": u.name, "email": u.email, "phone": u.phone, "role": u.role, "is_active": u.is_active}


def item_out(m: MenuItem) -> dict:
    return {
        "id": m.id,
        "restaurant_id": m.restaurant_id,
        "category": m.category,
        "name": m.name,
        "description": m.description,
        "price_minor": m.price_minor,
        "is_veg": m.is_veg,
        "available": m.available,
    }


def restaurant_out(r: Restaurant) -> dict:
    return {
        "id": r.id,
        "name": r.name,
        "description": r.description,
        "area": r.area,
        "address": r.address,
        "lat": r.lat,
        "lng": r.lng,
        "cuisines": [c.strip() for c in r.cuisines.split(",") if c.strip()],
        "veg_only": r.veg_only,
        "emoji": r.emoji,
        "rating": round(r.rating, 1),
        "rating_count": r.rating_count,
        "prep_minutes": r.prep_minutes,
        "min_order_minor": r.min_order_minor,
        "is_open": r.is_open,
        "is_approved": r.is_approved,
        "fssai": r.fssai,
        "phone": r.phone,
        "country_code": r.country_code,
        "country": country_name(r.country_code),
        "city": r.city,
        "currency": r.currency,
        "accepts_orders": r.accepts_orders,
        "menu_is_sample": r.menu_is_sample,
        "avg_cost_minor": r.avg_cost_minor,
        "price_range": r.price_range,
        "source": r.source,
    }


def order_out(o: Order, viewer: str = "customer") -> dict:
    data = {
        "id": o.id,
        "status": o.status,
        "currency": o.currency,
        "payment_method": o.payment_method,
        "payment_status": o.payment_status,
        "subtotal_minor": o.subtotal_minor,
        "discount_minor": o.discount_minor,
        "delivery_fee_minor": o.delivery_fee_minor,
        "tax_minor": o.tax_minor,
        "total_minor": o.total_minor,
        "coupon_code": o.coupon_code,
        "address_line": o.address_line,
        "address_lat": o.address_lat,
        "address_lng": o.address_lng,
        "distance_km": o.distance_km,
        "notes": o.notes,
        "eta_minutes": o.eta_minutes,
        "created_at": iso(o.created_at),
        "updated_at": iso(o.updated_at),
        "restaurant": {
            "id": o.restaurant.id,
            "name": o.restaurant.name,
            "area": o.restaurant.area,
            "address": o.restaurant.address,
            "emoji": o.restaurant.emoji,
            "lat": o.restaurant.lat,
            "lng": o.restaurant.lng,
            "phone": o.restaurant.phone,
        },
        "customer": {"name": o.customer.name, "phone": o.customer.phone},
        "rider": {"name": o.rider.name, "phone": o.rider.phone} if o.rider else None,
        "items": [
            {"menu_item_id": i.menu_item_id, "name": i.name, "quantity": i.quantity, "price_minor": i.price_minor, "note": i.note, "is_veg": i.is_veg}
            for i in o.items
        ],
        "events": [{"status": e.status, "note": e.note, "at": iso(e.created_at)} for e in o.events],
    }
    # The delivery OTP is only ever shown to the customer who placed the order.
    if viewer == "customer" and o.status not in ("DELIVERED", "CANCELLED", "REJECTED"):
        data["delivery_otp"] = o.delivery_otp
    return data
