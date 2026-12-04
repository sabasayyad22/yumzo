"""Import the public "Zomato restaurants" CSV (Kaggle layout) into Yumzo.

Run from the backend folder:   python -m app.zomato ../data/zomato.csv
Or upload it in Admin → Import. Safe to re-run: rows are matched on the dataset's Restaurant ID.

What it does (and why):
  * Decodes the file (it is not UTF-8) and repairs the garbled accents it contains, where the original character is
    unambiguous (e.g. "Cafí©" -> "Café"). Some characters were destroyed at the source and can't be recovered.
  * Takes currency from the COUNTRY, not the CSV's Currency column (which mislabels several countries).
  * Skips rows with no usable coordinates (we can't price delivery without a location).
  * Restaurants with "Has Online delivery = Yes" become orderable; the rest are listings only.
  * The dataset has no menus, so orderable restaurants get an ILLUSTRATIVE menu (flagged menu_is_sample).
"""
import csv
import io
import re
import statistics
import sys
from collections import defaultdict

from sqlalchemy import select
from sqlalchemy.orm import Session

from .markets import ensure_markets
from .models import Market, MenuItem, Restaurant
from .sample_menus import build_menu

# Longest/most specific first. Keys are what the file contains when decoded as latin-1.
REPAIRS: list[tuple[str, str]] = [
    ("Brasí_lia", "Brasília"),
    ("\x81ô", "ş"), ("ÛÁ", "İ"), ("Û±", "ı"), ("Ûô", "ğ"),
    ("í\x88", "Ç"), ("í\x81", "Á"), ("í\x80", "Á"), ("í\x8a", "É"),
    ("í©", "é"), ("í£", "ã"), ("íç", "á"), ("íÇ", "ô"), ("í¢", "â"), ("íæ", "à"), ("íÂ", "è"), ("íì", "Ü"),
    ("äó»", "'"), ("äóñ", "–"),
    ("\x8cæ", " "), ("\x8cÁ", "º"), ("\x8c_", ""),
]
C1 = re.compile(r"[\x80-\x9f]")

EMOJI = [
    ("Pizza", "🍕"), ("Burger", "🍔"), ("Sushi", "🍣"), ("Japanese", "🍣"), ("Mexican", "🌮"), ("Chinese", "🥡"),
    ("Italian", "🍝"), ("Biryani", "🍛"), ("North Indian", "🍛"), ("Mughlai", "🍛"), ("South Indian", "🥞"),
    ("Bakery", "🥐"), ("Cafe", "☕"), ("Coffee", "☕"), ("Tea", "🍵"), ("Ice Cream", "🍦"), ("Desserts", "🍰"),
    ("Mithai", "🍬"), ("Seafood", "🦐"), ("BBQ", "🍖"), ("Steak", "🥩"), ("Salad", "🥗"), ("Healthy Food", "🥗"),
    ("Sandwich", "🥪"), ("Street Food", "🌯"), ("Fast Food", "🍟"), ("Thai", "🍜"), ("Asian", "🍜"),
    ("Lebanese", "🧆"), ("Mediterranean", "🧆"), ("Breakfast", "🍳"), ("Beverages", "🥤"),
]


def repair(text: str) -> str:
    for bad, good in REPAIRS:
        if bad in text:
            text = text.replace(bad, good)
    return " ".join(C1.sub("", text).split())


def decode(data: bytes) -> str:
    try:
        return data.decode("utf-8-sig")
    except UnicodeDecodeError:
        return data.decode("latin-1")  # the original dataset is not valid UTF-8


def _f(v: str, default: float = 0.0) -> float:
    try:
        return float(v)
    except (TypeError, ValueError):
        return default


def emoji_for(cuisines: list[str]) -> str:
    for key, e in EMOJI:
        if key in cuisines:
            return e
    return "🍽️"


def import_zomato(db: Session, data: bytes, make_menus: bool = True) -> dict:
    ensure_markets(db)
    rows = list(csv.DictReader(io.StringIO(decode(data))))
    needed = {"Restaurant ID", "Restaurant Name", "Country Code", "City", "Latitude", "Longitude"}
    if not rows or not needed <= set(rows[0].keys()):
        raise ValueError("This doesn't look like the Zomato restaurants CSV (missing expected columns)")

    markets = {m.country_code: m for m in db.scalars(select(Market))}
    existing = {r.source_id: r for r in db.scalars(select(Restaurant).where(Restaurant.source == "zomato"))}
    has_menu = set(db.scalars(select(MenuItem.restaurant_id).distinct()))

    # Typical per-country cost for restaurants that don't list one
    by_range: dict[tuple[int, int], list[float]] = defaultdict(list)
    by_country: dict[int, list[float]] = defaultdict(list)
    for r in rows:
        cost = _f(r.get("Average Cost for two", ""))
        if cost > 0:
            cc = int(_f(r["Country Code"]))
            by_country[cc].append(cost)
            by_range[(cc, int(_f(r.get("Price range", ""))))].append(cost)

    rep = {"rows": len(rows), "created": 0, "updated": 0, "skipped_no_coordinates": 0,
           "skipped_unknown_country": 0, "skipped_other": 0, "orderable": 0, "listing_only": 0,
           "menus_generated": 0}
    cities: set[tuple[int, str]] = set()

    for n, r in enumerate(rows, start=1):
        cc = int(_f(r["Country Code"]))
        market = markets.get(cc)
        if not market:
            rep["skipped_unknown_country"] += 1
            continue
        lat, lng = _f(r["Latitude"]), _f(r["Longitude"])
        if (lat == 0 and lng == 0) or abs(lat) > 90 or abs(lng) > 180:
            rep["skipped_no_coordinates"] += 1
            continue
        name, sid, city = repair(r["Restaurant Name"]), r["Restaurant ID"].strip(), repair(r["City"])
        if not name or not sid or not city:
            rep["skipped_other"] += 1
            continue

        cuisines = [c.strip() for c in r.get("Cuisines", "").split(",") if c.strip()]
        pr = int(_f(r.get("Price range", "")))
        cost = _f(r.get("Average Cost for two", ""))
        guess = cost or (statistics.median(by_range.get((cc, pr)) or by_country.get(cc) or [20.0]))
        votes = int(_f(r.get("Votes", "")))
        fields = dict(
            name=name[:160], area=repair(r.get("Locality", ""))[:100] or city, address=repair(r.get("Address", ""))[:400],
            lat=lat, lng=lng, cuisines=", ".join(cuisines)[:200], emoji=emoji_for(cuisines),
            rating=_f(r.get("Aggregate rating", "")), rating_count=votes,
            prep_minutes=18 + int(sid) % 14 if sid.isdigit() else 25,
            country_code=cc, city=city[:100], currency=market.currency,
            avg_cost_minor=round(cost * 100), price_range=pr, is_approved=True, is_open=True,
        )
        accepts = r.get("Has Online delivery", "").strip().lower() == "yes"

        row = existing.get(sid)
        if row is None:
            row = Restaurant(source="zomato", source_id=sid, accepts_orders=accepts, **fields)
            db.add(row)
            existing[sid] = row
            rep["created"] += 1
        else:
            if row.owner_id is None:  # never overwrite a restaurant an owner has claimed
                row.accepts_orders = accepts
            for k, v in fields.items():
                setattr(row, k, v)
            rep["updated"] += 1
        cities.add((cc, city))
        rep["orderable" if row.accepts_orders else "listing_only"] += 1

        if make_menus and row.accepts_orders and (row.id is None or row.id not in has_menu):
            seed = int(sid) if sid.isdigit() else n
            for cat, item, desc, price, veg in build_menu(cuisines, guess / 2, seed):
                row.items.append(MenuItem(category=cat, name=item, description=desc, price_minor=price, is_veg=veg))
            row.menu_is_sample = True
            rep["menus_generated"] += 1

        if n % 1000 == 0:
            db.flush()
    db.commit()
    rep["cities"] = len(cities)
    rep["countries"] = len({c for c, _ in cities})
    return rep


def set_market_ordering(db: Session, country_code: int, enabled: bool) -> dict:
    """Admin switch: allow (or stop) ordering from this country's imported, unclaimed restaurants.
    Enabling gives restaurants without a menu an illustrative one so the flow can be demoed."""
    rows = db.scalars(
        select(Restaurant).where(
            Restaurant.country_code == country_code, Restaurant.source == "zomato", Restaurant.owner_id.is_(None)
        )
    ).all()
    with_menu = set(db.scalars(select(MenuItem.restaurant_id).distinct()))
    costs = [r.avg_cost_minor for r in rows if r.avg_cost_minor > 0]
    typical = statistics.median(costs) if costs else 2000
    changed = menus = 0
    for r in rows:
        if r.accepts_orders != enabled:
            r.accepts_orders = enabled
            changed += 1
        if enabled and r.id not in with_menu:
            seed = int(r.source_id) if r.source_id.isdigit() else r.id
            cuisines = [c.strip() for c in r.cuisines.split(",") if c.strip()]
            for cat, item, desc, price, veg in build_menu(cuisines, (r.avg_cost_minor or typical) / 200, seed):
                r.items.append(MenuItem(category=cat, name=item, description=desc, price_minor=price, is_veg=veg))
            r.menu_is_sample = True
            menus += 1
    db.commit()
    return {"restaurants": len(rows), "changed": changed, "menus_generated": menus}


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("usage: python -m app.zomato path/to/zomato.csv")
    from .db import SessionLocal, engine
    from .models import Base

    Base.metadata.create_all(engine)
    with SessionLocal() as session, open(sys.argv[1], "rb") as fh:
        print(import_zomato(session, fh.read()))
