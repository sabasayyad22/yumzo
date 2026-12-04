"""Sample Pune data so the app works on first run.

IMPORTANT: restaurant names/areas are real Pune places, but locations are approximate and the
menus and prices are ILLUSTRATIVE. Replace them with verified data (admin CSV import) before real use.
"""
import os

from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import settings
from .markets import ensure_markets
from .models import Address, Coupon, MenuItem, Restaurant, User
from .security import hash_password
from .zomato import import_zomato

DEMO_PASSWORD = "Demo@1234"

# name, area, address, lat, lng, cuisines, veg_only, emoji, rating, prep, description, menu
# menu: (category, name, description, price_rupees, is_veg)
RESTAURANTS = [
    ("Vaishali", "FC Road", "Fergusson College Road, Deccan Gymkhana", 18.5226, 73.8412,
     "South Indian, Maharashtrian, Snacks", True, "🥞", 4.4, 18,
     "Iconic FC Road eatery known for dosas, misal and filter coffee.",
     [("Breakfast", "Sada Dosa", "Crisp rice crepe with sambar and chutneys", 110, True),
      ("Breakfast", "Masala Dosa", "Potato-stuffed dosa with chutneys", 140, True),
      ("Breakfast", "Misal Pav", "Spicy sprouted-lentil curry with pav", 130, True),
      ("Snacks", "Sabudana Vada", "Crunchy tapioca fritters, 2 pcs", 90, True),
      ("Snacks", "Medu Vada", "Lentil doughnuts with sambar, 2 pcs", 100, True),
      ("Beverages", "Filter Coffee", "Hot South Indian filter coffee", 50, True)]),
    ("Roopali", "FC Road", "Fergusson College Road, Deccan Gymkhana", 18.5232, 73.8409,
     "South Indian, Chaat", True, "🍛", 4.2, 20,
     "Popular FC Road restaurant for South Indian breakfast and snacks.",
     [("Mains", "Idli Sambar", "Soft idlis with sambar, 3 pcs", 90, True),
      ("Mains", "Uttapam", "Thick rice pancake with onion and tomato", 130, True),
      ("Mains", "Paneer Butter Masala", "Rich tomato-cream paneer curry", 220, True),
      ("Mains", "Butter Naan", "Tandoor-baked soft bread", 45, True),
      ("Chaat", "Sev Puri", "Crisp puris with chutneys and sev", 80, True),
      ("Beverages", "Masala Chaas", "Spiced buttermilk", 40, True)]),
    ("German Bakery", "Koregaon Park", "North Main Road, Koregaon Park", 18.5362, 73.8940,
     "Bakery, Cafe, Continental", False, "🥐", 4.1, 22,
     "Well-known Koregaon Park cafe and bakery.",
     [("Bakery", "Chocolate Croissant", "Buttery croissant with chocolate", 140, True),
      ("Bakery", "Blueberry Muffin", "Freshly baked muffin", 110, True),
      ("Cafe", "Veg Sandwich", "Grilled sandwich with fresh veggies", 190, True),
      ("Cafe", "Chicken Sandwich", "Grilled chicken sandwich", 240, False),
      ("Cafe", "Cappuccino", "Espresso with steamed milk", 150, True),
      ("Cafe", "Cold Coffee", "Chilled coffee with ice cream", 180, True)]),
    ("Kayani Bakery", "Camp", "East Street, Camp", 18.5155, 73.8750,
     "Bakery, Parsi, Snacks", False, "🍪", 4.5, 15,
     "Legendary Camp bakery famous for Shrewsbury biscuits and mawa cake.",
     [("Bakery", "Shrewsbury Biscuits (250g)", "Buttery melt-in-mouth biscuits", 180, True),
      ("Bakery", "Mawa Cake Slice", "Soft cardamom mawa cake", 70, True),
      ("Bakery", "Khari Biscuits (250g)", "Flaky puff biscuits", 120, True),
      ("Savouries", "Chicken Puff", "Flaky pastry with spiced chicken", 60, False),
      ("Savouries", "Veg Puff", "Flaky pastry with spiced vegetables", 40, True)]),
    ("Goodluck Cafe", "Deccan", "Deccan Gymkhana", 18.5172, 73.8394,
     "Irani Cafe, Mughlai, Breakfast", False, "☕", 4.3, 20,
     "Classic Irani cafe loved for bun maska and keema pav.",
     [("Breakfast", "Bun Maska", "Soft bun with butter", 50, True),
      ("Breakfast", "Egg Bhurji Pav", "Spiced scrambled eggs with pav", 110, False),
      ("Mains", "Keema Pav", "Minced mutton curry with pav", 190, False),
      ("Mains", "Veg Cutlet Pav", "Crispy cutlet with pav", 110, True),
      ("Beverages", "Irani Chai", "Strong milky tea", 30, True)]),
    ("Shreyas", "Apte Road", "Apte Road, Deccan Gymkhana", 18.5180, 73.8420,
     "Maharashtrian Thali, Pure Veg", True, "🍱", 4.4, 25,
     "Traditional Maharashtrian thali restaurant.",
     [("Thali", "Maharashtrian Thali", "Seasonal veg, dal, rice, chapati, sweet", 320, True),
      ("Thali", "Mini Thali", "Lighter thali with 2 vegetables", 240, True),
      ("Sides", "Aamras Puri (seasonal)", "Mango pulp with puris", 180, True),
      ("Sides", "Sol Kadhi", "Kokum and coconut cooler", 60, True)]),
    ("Bedekar Misal", "Narayan Peth", "Narayan Peth", 18.5140, 73.8530,
     "Misal, Maharashtrian Snacks", True, "🌶️", 4.5, 15,
     "Old-city misal institution.",
     [("Misal", "Special Misal", "Fiery sprouts curry with farsan and pav", 130, True),
      ("Misal", "Sada Misal", "Milder misal with pav", 110, True),
      ("Sides", "Extra Pav (2)", "Soft pav", 20, True),
      ("Beverages", "Taak", "Spiced buttermilk", 30, True)]),
    ("Chitale Bandhu Mithaiwale", "Sadashiv Peth", "Bajirao Road, Sadashiv Peth", 18.5160, 73.8530,
     "Sweets, Snacks", True, "🍬", 4.6, 12,
     "Pune's famous sweet shop, known for bakarwadi and shrikhand.",
     [("Sweets", "Amrakhand (250g)", "Mango shrikhand", 190, True),
      ("Sweets", "Shrikhand Elaichi (250g)", "Cardamom shrikhand", 160, True),
      ("Snacks", "Bakarwadi (250g)", "Crisp spiral snack", 150, True),
      ("Snacks", "Kaju Katli (250g)", "Cashew fudge", 340, True)]),
]

# code, percent, max discount (minor units, 0 = no cap), min order (minor units), country (None = everywhere)
COUPONS = [
    ("WELCOME50", 50, 10000, 20000, 1),
    ("PUNE20", 20, 8000, 15000, 1),
    ("FEAST10", 10, 5000, 0, 1),
    ("YUMZO10", 10, 0, 0, None),  # 10% off, any country
]


def seed(db: Session, demo_users: bool = True, with_zomato: bool = True) -> None:
    ensure_markets(db)
    if db.scalar(select(Restaurant).limit(1)):
        return

    owner = None
    if demo_users:
        pw = hash_password(DEMO_PASSWORD)
        admin = User(name="Admin", email="admin@yumzo.dev", phone="9000000001", password_hash=hash_password("Admin@1234"), role="admin")
        owner = User(name="Demo Owner", email="owner@yumzo.dev", phone="9000000002", password_hash=pw, role="owner")
        customer = User(name="Demo Customer", email="customer@yumzo.dev", phone="9000000003", password_hash=pw, role="customer")
        rider = User(name="Demo Rider", email="rider@yumzo.dev", phone="9000000004", password_hash=pw, role="rider",
                     is_online=True, lat=18.5204, lng=73.8567)
        db.add_all([admin, owner, customer, rider])
        db.flush()
        db.add(Address(user_id=customer.id, label="Home", line="Flat 12, Lane 5, Model Colony, Shivajinagar, Pune",
                       area="Shivajinagar", lat=18.5314, lng=73.8446))

    for i, (name, area, addr, lat, lng, cuisines, veg, emoji, rating, prep, desc, menu) in enumerate(RESTAURANTS):
        r = Restaurant(
            owner_id=owner.id if owner and i == 0 else None,
            name=name, area=area, address=addr, lat=lat, lng=lng, cuisines=cuisines, veg_only=veg,
            emoji=emoji, rating=rating, rating_count=50, prep_minutes=prep, description=desc,
            min_order_minor=10000, is_approved=True,
            country_code=1, city="Pune", currency="INR", accepts_orders=True, menu_is_sample=True,
        )
        for cat, item, d, price, is_veg in menu:
            r.items.append(MenuItem(category=cat, name=item, description=d, price_minor=price * 100, is_veg=is_veg))
        db.add(r)

    for code, pct, cap, minimum, country in COUPONS:
        db.add(Coupon(code=code, percent=pct, max_discount_minor=cap, min_order_minor=minimum, country_code=country))
    db.commit()

    # Worldwide listings from the Zomato dataset, if the file is present
    if with_zomato and settings.SEED_ZOMATO and os.path.exists(settings.ZOMATO_CSV):
        with open(settings.ZOMATO_CSV, "rb") as fh:
            import_zomato(db, fh.read())
