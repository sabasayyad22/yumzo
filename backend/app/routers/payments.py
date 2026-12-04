import hashlib
import hmac
import json
import secrets

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db
from ..deps import require_roles
from ..models import Order, OrderEvent, Payment, User
from ..services import finalize, set_status, auto_assign_rider  # noqa: F401

router = APIRouter(prefix="/payments", tags=["payments"])

RZP = "https://api.razorpay.com/v1"


class VerifyIn(BaseModel):
    order_id: int
    provider_order_id: str
    provider_payment_id: str = ""
    signature: str = ""


def _my_order(db: Session, order_id: int, user: User) -> Order:
    order = db.get(Order, order_id)
    if not order or order.customer_id != user.id:
        raise HTTPException(404, "Order not found")
    return order


def mark_paid(db: Session, order: Order, payment: Payment, provider_payment_id: str) -> None:
    """Idempotent: safe to call from both the client verify call and the webhook."""
    if payment.status == "PAID":
        return
    payment.status = "PAID"
    payment.provider_payment_id = provider_payment_id
    order.payment_status = "PAID"
    if order.status == "PENDING_PAYMENT":
        set_status(order, "PLACED", "Payment received")


@router.post("/{order_id}/create")
def create_payment(order_id: int, user: User = Depends(require_roles("customer")), db: Session = Depends(get_db)):
    order = _my_order(db, order_id, user)
    if order.payment_method != "ONLINE" or order.status != "PENDING_PAYMENT":
        raise HTTPException(409, "This order does not need an online payment")
    if settings.razorpay_enabled:
        resp = httpx.post(
            f"{RZP}/orders",
            auth=(settings.RAZORPAY_KEY_ID, settings.RAZORPAY_KEY_SECRET),
            json={"amount": order.total_minor, "currency": order.currency, "receipt": f"order_{order.id}"},
            timeout=15,
        )
        if resp.status_code >= 400:
            raise HTTPException(502, "Could not start the payment. Please try again.")
        provider_order_id = resp.json()["id"]
        provider, mode = "razorpay", "razorpay"
    else:
        provider_order_id = f"mock_{order.id}_{secrets.token_hex(4)}"
        provider, mode = "mock", "mock"
    db.add(Payment(order_id=order.id, provider=provider, provider_order_id=provider_order_id, amount_minor=order.total_minor))
    db.commit()
    return {
        "mode": mode,
        "provider_order_id": provider_order_id,
        "amount_minor": order.total_minor,
        "currency": order.currency,
        "key_id": settings.RAZORPAY_KEY_ID if mode == "razorpay" else "",
    }


@router.post("/verify")
def verify_payment(body: VerifyIn, user: User = Depends(require_roles("customer")), db: Session = Depends(get_db)):
    order = _my_order(db, body.order_id, user)
    payment = db.scalar(
        select(Payment).where(Payment.order_id == order.id, Payment.provider_order_id == body.provider_order_id)
    )
    if not payment:
        raise HTTPException(404, "Payment not found")
    if payment.status == "PAID":
        return {"status": "PAID"}

    if payment.provider == "razorpay":
        expected = hmac.new(
            settings.RAZORPAY_KEY_SECRET.encode(),
            f"{body.provider_order_id}|{body.provider_payment_id}".encode(),
            hashlib.sha256,
        ).hexdigest()
        ok = hmac.compare_digest(expected, body.signature)
    else:  # demo mode: no real money moves
        ok = body.signature == "mock_success"

    if not ok:
        payment.status = "FAILED"
        order.payment_status = "FAILED"
        db.commit()
        raise HTTPException(400, "Payment could not be verified")

    mark_paid(db, order, payment, body.provider_payment_id or f"mock_pay_{secrets.token_hex(4)}")
    finalize(db, order)
    return {"status": "PAID"}


@router.post("/webhook")
async def webhook(request: Request, db: Session = Depends(get_db)):
    """Razorpay server-to-server confirmation (covers the case where the browser closes mid-payment)."""
    if not settings.RAZORPAY_WEBHOOK_SECRET:
        raise HTTPException(404, "Webhook not configured")
    raw = await request.body()
    sig = request.headers.get("X-Razorpay-Signature", "")
    expected = hmac.new(settings.RAZORPAY_WEBHOOK_SECRET.encode(), raw, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, sig):
        raise HTTPException(400, "Bad signature")
    event = json.loads(raw)
    if event.get("event") == "payment.captured":
        entity = event["payload"]["payment"]["entity"]
        payment = db.scalar(select(Payment).where(Payment.provider_order_id == entity.get("order_id")))
        if payment:
            order = db.get(Order, payment.order_id)
            mark_paid(db, order, payment, entity.get("id", ""))
            finalize(db, order)
    return {"ok": True}


def refund_payment(db: Session, order: Order) -> None:
    payment = db.scalar(select(Payment).where(Payment.order_id == order.id, Payment.status == "PAID"))
    if not payment:
        return
    if payment.provider == "razorpay" and payment.provider_payment_id:
        try:
            httpx.post(
                f"{RZP}/payments/{payment.provider_payment_id}/refund",
                auth=(settings.RAZORPAY_KEY_ID, settings.RAZORPAY_KEY_SECRET),
                json={"amount": payment.amount_minor},
                timeout=15,
            ).raise_for_status()
        except Exception:
            order.events.append(OrderEvent(status=order.status, note="Refund needs manual review"))
            return
    payment.status = "REFUNDED"
    order.payment_status = "REFUNDED"
    order.events.append(OrderEvent(status=order.status, note="Refund initiated"))
