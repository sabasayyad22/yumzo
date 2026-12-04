import os
from pathlib import Path


class Settings:
    DATABASE_URL: str = os.getenv("DATABASE_URL", "sqlite:///./yumzo.db")
    SECRET_KEY: str = os.getenv("SECRET_KEY", "dev-secret-change-me-in-production")
    ACCESS_MINUTES: int = int(os.getenv("ACCESS_MINUTES", "60"))
    REFRESH_DAYS: int = int(os.getenv("REFRESH_DAYS", "7"))
    CORS_ORIGINS: list[str] = [
        o.strip()
        for o in os.getenv("CORS_ORIGINS", "http://localhost:5173,http://localhost:3000").split(",")
        if o.strip()
    ]
    # Payments: leave blank to use the built-in demo (mock) payment mode.
    RAZORPAY_KEY_ID: str = os.getenv("RAZORPAY_KEY_ID", "")
    RAZORPAY_KEY_SECRET: str = os.getenv("RAZORPAY_KEY_SECRET", "")
    RAZORPAY_WEBHOOK_SECRET: str = os.getenv("RAZORPAY_WEBHOOK_SECRET", "")
    # Seeding
    SEED_SAMPLE_DATA: bool = os.getenv("SEED_SAMPLE_DATA", "1") == "1"
    SEED_DEMO_USERS: bool = os.getenv("SEED_DEMO_USERS", "1") == "1"
    # Business rules
    MAX_DELIVERY_KM: float = float(os.getenv("MAX_DELIVERY_KM", "12"))  # default for new markets
    MAX_RIDER_KM: float = float(os.getenv("MAX_RIDER_KM", "15"))  # auto-assign only riders this close to the restaurant
    # Imported restaurants get illustrative menus. Set to 0 before a real launch so nobody can order from a
    # menu that isn't the restaurant's own.
    ALLOW_SAMPLE_MENU_ORDERS: bool = os.getenv("ALLOW_SAMPLE_MENU_ORDERS", "1") == "1"
    SEED_ZOMATO: bool = os.getenv("SEED_ZOMATO", "1") == "1"
    ZOMATO_CSV: str = os.getenv(
        "ZOMATO_CSV", str(Path(__file__).resolve().parents[2] / "data" / "zomato.csv")
    )

    @property
    def razorpay_enabled(self) -> bool:
        return bool(self.RAZORPAY_KEY_ID and self.RAZORPAY_KEY_SECRET)


settings = Settings()
