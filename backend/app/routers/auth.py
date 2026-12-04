import re
import time
from collections import defaultdict

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import current_user
from ..models import Address, User
from ..security import create_token, decode_token, hash_password, verify_password
from ..serializers import user_out

router = APIRouter(prefix="/auth", tags=["auth"])

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_attempts: dict[str, list[float]] = defaultdict(list)


def _throttle(key: str, limit: int = 8, window: int = 300) -> None:
    now = time.time()
    _attempts[key] = [t for t in _attempts[key] if now - t < window]
    if len(_attempts[key]) >= limit:
        raise HTTPException(429, "Too many attempts. Please try again in a few minutes.")
    _attempts[key].append(now)


class RegisterIn(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    email: str
    phone: str = Field(default="", max_length=20)
    password: str = Field(min_length=8, max_length=100)
    role: str = "customer"


class LoginIn(BaseModel):
    email: str
    password: str


class RefreshIn(BaseModel):
    refresh_token: str


class ProfileIn(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=100)
    phone: str | None = Field(default=None, max_length=20)


class AddressIn(BaseModel):
    label: str = Field(default="Home", max_length=40)
    line: str = Field(min_length=5, max_length=400)
    area: str = Field(default="", max_length=100)
    lat: float
    lng: float


def tokens(user: User) -> dict:
    return {
        "access_token": create_token(user.id, "access"),
        "refresh_token": create_token(user.id, "refresh"),
        "user": user_out(user),
    }


@router.post("/register")
def register(body: RegisterIn, db: Session = Depends(get_db)):
    email = body.email.strip().lower()
    if not EMAIL_RE.match(email):
        raise HTTPException(422, "Enter a valid email address")
    if body.role not in ("customer", "owner", "rider"):
        raise HTTPException(422, "Role must be customer, owner or rider")
    if db.scalar(select(User).where(User.email == email)):
        raise HTTPException(409, "An account with this email already exists")
    user = User(
        name=body.name.strip(), email=email, phone=body.phone.strip(), password_hash=hash_password(body.password), role=body.role
    )
    db.add(user)
    db.commit()
    return tokens(user)


@router.post("/login")
def login(body: LoginIn, db: Session = Depends(get_db)):
    email = body.email.strip().lower()
    _throttle(email)
    user = db.scalar(select(User).where(User.email == email))
    if not user or not verify_password(body.password, user.password_hash):
        raise HTTPException(401, "Incorrect email or password")
    if not user.is_active:
        raise HTTPException(403, "This account has been disabled")
    _attempts.pop(email, None)
    return tokens(user)


@router.post("/refresh")
def refresh(body: RefreshIn, db: Session = Depends(get_db)):
    uid = decode_token(body.refresh_token, "refresh")
    user = db.get(User, uid) if uid else None
    if not user or not user.is_active:
        raise HTTPException(401, "Session expired. Please log in again.")
    return tokens(user)


@router.get("/me")
def me(user: User = Depends(current_user)):
    return user_out(user)


@router.patch("/me")
def update_me(body: ProfileIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if body.name is not None:
        user.name = body.name.strip()
    if body.phone is not None:
        user.phone = body.phone.strip()
    db.commit()
    return user_out(user)


def addr_out(a: Address) -> dict:
    return {"id": a.id, "label": a.label, "line": a.line, "area": a.area, "lat": a.lat, "lng": a.lng}


@router.get("/addresses")
def list_addresses(user: User = Depends(current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(Address).where(Address.user_id == user.id).order_by(Address.id)).all()
    return [addr_out(a) for a in rows]


@router.post("/addresses")
def add_address(body: AddressIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    a = Address(user_id=user.id, **body.model_dump())
    db.add(a)
    db.commit()
    return addr_out(a)


@router.delete("/addresses/{address_id}")
def delete_address(address_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    a = db.get(Address, address_id)
    if not a or a.user_id != user.id:
        raise HTTPException(404, "Address not found")
    db.delete(a)
    db.commit()
    return {"ok": True}
