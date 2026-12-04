import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import settings
from .db import SessionLocal, engine
from .markets import ensure_markets
from .models import Base
from .realtime import hub
from .routers import admin, auth, orders, owner, payments, restaurants, rider
from .seed import seed


@asynccontextmanager
async def lifespan(app: FastAPI):
    if not settings.DATABASE_URL.startswith("sqlite") and settings.SECRET_KEY.startswith(("dev-secret", "change-me")):
        raise RuntimeError("Set a strong SECRET_KEY (e.g. `openssl rand -hex 32`) before running against a real database.")
    hub.loop = asyncio.get_running_loop()
    Base.metadata.create_all(engine)
    with SessionLocal() as db:
        ensure_markets(db)
        if settings.SEED_SAMPLE_DATA:
            seed(db, demo_users=settings.SEED_DEMO_USERS)
    yield


app = FastAPI(title="Yumzo API", version="1.0.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware, allow_origins=settings.CORS_ORIGINS, allow_credentials=True, allow_methods=["*"], allow_headers=["*"]
)

for r in (auth.router, restaurants.router, orders.router, payments.router, owner.router, rider.router, admin.router):
    app.include_router(r, prefix="/api")


@app.get("/api/health")
def health():
    return {"ok": True, "payments": "razorpay" if settings.razorpay_enabled else "demo"}
