"""Countries Yumzo can operate in, with currency and starting delivery pricing.

The currency is derived from the country code, NOT from the dataset's "Currency" column, which is
unreliable (for example Philippine restaurants are labelled "Botswana Pula" and four different countries
are all labelled "Dollar($)").

All amounts below are in MAJOR units (rupees, dollars, …). They are sensible starting points, not
researched local rates, and are editable per country in Admin → Markets.
"""
from sqlalchemy.orm import Session

from .config import settings
from .models import Market

# country_code -> (name, ISO currency, tax %, base fee, fee per km beyond free_km)
DEFAULTS: dict[int, tuple[str, str, float, float, float]] = {
    1: ("India", "INR", 5.0, 25, 8),
    14: ("Australia", "AUD", 0.0, 4.0, 1.0),
    30: ("Brazil", "BRL", 0.0, 6.0, 1.5),
    37: ("Canada", "CAD", 0.0, 3.5, 1.0),
    94: ("Indonesia", "IDR", 0.0, 10000, 2500),
    148: ("New Zealand", "NZD", 0.0, 4.5, 1.0),
    162: ("Philippines", "PHP", 0.0, 49, 12),
    166: ("Qatar", "QAR", 0.0, 7, 2),
    184: ("Singapore", "SGD", 0.0, 3.0, 0.8),
    189: ("South Africa", "ZAR", 0.0, 25, 6),
    191: ("Sri Lanka", "LKR", 0.0, 150, 40),
    208: ("Turkey", "TRY", 0.0, 25, 6),
    214: ("United Arab Emirates", "AED", 0.0, 5, 1.5),
    215: ("United Kingdom", "GBP", 0.0, 2.5, 0.7),
    216: ("United States", "USD", 0.0, 3.0, 0.8),
}


def country_name(code: int) -> str:
    return DEFAULTS.get(code, (f"Country {code}",))[0]


def ensure_markets(db: Session) -> None:
    """Create any missing market rows (never overwrites admin edits)."""
    have = {m.country_code for m in db.query(Market.country_code).all()}
    for code, (name, cur, tax, base, per_km) in DEFAULTS.items():
        if code in have:
            continue
        db.add(
            Market(
                country_code=code,
                name=name,
                currency=cur,
                tax_percent=tax,
                base_fee_minor=round(base * 100),
                per_km_minor=round(per_km * 100),
                free_km=2.0,
                max_km=settings.MAX_DELIVERY_KM,
            )
        )
    db.commit()
