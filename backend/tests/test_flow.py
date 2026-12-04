import os

os.environ["DATABASE_URL"] = "sqlite:///./test_yumzo.db"
os.environ["SECRET_KEY"] = "test-secret"
os.environ["SEED_ZOMATO"] = "0"  # worldwide data is tested separately with a small fixture

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.db import engine  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Base  # noqa: E402


@pytest.fixture(scope="module")
def client():
    Base.metadata.drop_all(engine)
    with TestClient(app) as c:
        yield c
    Base.metadata.drop_all(engine)
    if os.path.exists("test_yumzo.db"):
        os.remove("test_yumzo.db")


def login(c, email, password):
    r = c.post("/api/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def test_health_and_browse(client):
    assert client.get("/api/health").json()["payments"] == "demo"
    page = client.get("/api/restaurants?country=1&city=Pune").json()
    rs = page["items"]
    assert page["total"] == 8 and len(rs) == 8
    veg = client.get("/api/restaurants?veg=true").json()["items"]
    assert veg and all(r["veg_only"] for r in veg)
    assert any(r["name"] == "Bedekar Misal" for r in client.get("/api/restaurants?q=misal").json()["items"])
    assert len(client.get("/api/restaurants?limit=3").json()["items"]) == 3
    menu = client.get(f"/api/restaurants/{rs[0]['id']}").json()["menu"]
    assert menu


def test_auth_rules(client):
    assert client.post("/api/auth/register", json={"name": "A B", "email": "bad", "password": "longenough1"}).status_code == 422
    assert client.post("/api/auth/register", json={"name": "A B", "email": "x@y.com", "password": "short"}).status_code == 422
    assert client.post("/api/auth/register", json={"name": "A B", "email": "x@y.com", "password": "longenough1", "role": "admin"}).status_code == 422
    assert client.post("/api/auth/login", json={"email": "customer@yumzo.dev", "password": "nope"}).status_code == 401
    assert client.get("/api/orders").status_code == 401
    cust = login(client, "customer@yumzo.dev", "Demo@1234")
    assert client.get("/api/admin/stats", headers=cust).status_code == 403


def test_full_order_flow_online_payment(client):
    cust = login(client, "customer@yumzo.dev", "Demo@1234")
    owner = login(client, "owner@yumzo.dev", "Demo@1234")
    rider = login(client, "rider@yumzo.dev", "Demo@1234")

    rid = next(r["id"] for r in client.get("/api/restaurants?city=Pune").json()["items"] if r["name"] == "Vaishali")
    menu = client.get(f"/api/restaurants/{rid}").json()["menu"]
    items = [{"menu_item_id": menu[0]["id"], "quantity": 2}, {"menu_item_id": menu[2]["id"], "quantity": 1}]
    addr = client.get("/api/auth/addresses", headers=cust).json()[0]

    # a client can't tamper with prices: totals come from the server
    q = client.post("/api/quote", headers=cust, json={"restaurant_id": rid, "items": items, "lat": addr["lat"], "lng": addr["lng"], "coupon_code": "FEAST10"}).json()
    expected_sub = menu[0]["price_minor"] * 2 + menu[2]["price_minor"]
    assert q["subtotal_minor"] == expected_sub
    assert q["discount_minor"] == expected_sub * 10 // 100
    assert q["total_minor"] == q["subtotal_minor"] - q["discount_minor"] + q["delivery_fee_minor"] + q["tax_minor"]

    o = client.post("/api/orders", headers=cust, json={"restaurant_id": rid, "items": items, "address_id": addr["id"], "payment_method": "ONLINE", "coupon_code": "FEAST10"})
    assert o.status_code == 200, o.text
    order = o.json()
    assert order["status"] == "PENDING_PAYMENT"
    assert order["total_minor"] == q["total_minor"]
    oid, otp = order["id"], order["delivery_otp"]

    # not visible to the restaurant until paid
    assert client.get(f"/api/owner/restaurants/{rid}/orders", headers=owner).json() == []

    pay = client.post(f"/api/payments/{oid}/create", headers=cust).json()
    assert pay["mode"] == "mock"
    bad = client.post("/api/payments/verify", headers=cust, json={"order_id": oid, "provider_order_id": pay["provider_order_id"], "signature": "forged"})
    assert bad.status_code == 400
    # failed attempt can be retried with a fresh payment
    pay = client.post(f"/api/payments/{oid}/create", headers=cust).json()
    ok = client.post("/api/payments/verify", headers=cust, json={"order_id": oid, "provider_order_id": pay["provider_order_id"], "signature": "mock_success"})
    assert ok.status_code == 200
    # verifying twice is harmless (idempotent)
    assert client.post("/api/payments/verify", headers=cust, json={"order_id": oid, "provider_order_id": pay["provider_order_id"], "signature": "mock_success"}).status_code == 200
    assert client.get(f"/api/orders/{oid}", headers=cust).json()["status"] == "PLACED"

    # restaurant sees it; rider can't skip steps
    assert len(client.get(f"/api/owner/restaurants/{rid}/orders", headers=owner).json()) == 1
    assert client.post(f"/api/owner/orders/{oid}/ready", headers=owner).status_code == 409
    assert client.post(f"/api/owner/orders/{oid}/accept", headers=owner).json()["status"] == "ACCEPTED"
    # demo rider is online & free, so they were auto-assigned
    assert client.get(f"/api/rider/orders", headers=rider).json()[0]["id"] == oid
    assert client.post(f"/api/owner/orders/{oid}/preparing", headers=owner).status_code == 200
    assert client.post(f"/api/rider/orders/{oid}/pickup", headers=rider).status_code == 409  # not ready yet
    assert client.post(f"/api/owner/orders/{oid}/ready", headers=owner).status_code == 200
    assert client.post(f"/api/rider/orders/{oid}/pickup", headers=rider).status_code == 200
    # owner view never leaks the delivery OTP
    assert "delivery_otp" not in client.get(f"/api/orders/{oid}", headers=owner).json()
    assert client.post(f"/api/rider/orders/{oid}/deliver", headers=rider, json={"otp": "0000" if otp != "0000" else "1111"}).status_code == 400
    done = client.post(f"/api/rider/orders/{oid}/deliver", headers=rider, json={"otp": otp})
    assert done.status_code == 200 and done.json()["status"] == "DELIVERED"

    # review updates the rating, once only
    assert client.post(f"/api/orders/{oid}/review", headers=cust, json={"rating": 5, "comment": "Great"}).status_code == 200
    assert client.post(f"/api/orders/{oid}/review", headers=cust, json={"rating": 5}).status_code == 409
    statuses = [e["status"] for e in client.get(f"/api/orders/{oid}", headers=cust).json()["events"]]
    assert statuses[0] == "PENDING_PAYMENT" and statuses[-1] == "DELIVERED"


def test_cod_cancel_refund_and_access_control(client):
    cust = login(client, "customer@yumzo.dev", "Demo@1234")
    owner = login(client, "owner@yumzo.dev", "Demo@1234")
    admin = login(client, "admin@yumzo.dev", "Admin@1234")
    rid = next(r["id"] for r in client.get("/api/restaurants?city=Pune").json()["items"] if r["name"] == "Vaishali")
    menu = client.get(f"/api/restaurants/{rid}").json()["menu"]
    addr = client.get("/api/auth/addresses", headers=cust).json()[0]
    items = [{"menu_item_id": menu[1]["id"], "quantity": 1}]

    # online order paid, then cancelled before acceptance -> refunded
    o = client.post("/api/orders", headers=cust, json={"restaurant_id": rid, "items": items, "address_id": addr["id"], "payment_method": "ONLINE"}).json()
    pay = client.post(f"/api/payments/{o['id']}/create", headers=cust).json()
    client.post("/api/payments/verify", headers=cust, json={"order_id": o["id"], "provider_order_id": pay["provider_order_id"], "signature": "mock_success"})
    c = client.post(f"/api/orders/{o['id']}/cancel", headers=cust).json()
    assert c["status"] == "CANCELLED" and c["payment_status"] == "REFUNDED"

    # COD order: restaurant rejects; another user can't see someone else's order
    o2 = client.post("/api/orders", headers=cust, json={"restaurant_id": rid, "items": items, "address_id": addr["id"], "payment_method": "COD"}).json()
    assert o2["status"] == "PLACED"
    stranger = client.post("/api/auth/register", json={"name": "Str Anger", "email": "s@x.com", "password": "longenough1"}).json()
    sh = {"Authorization": f"Bearer {stranger['access_token']}"}
    assert client.get(f"/api/orders/{o2['id']}", headers=sh).status_code == 404
    assert client.post(f"/api/owner/orders/{o2['id']}/accept", headers=sh).status_code == 403
    assert client.post(f"/api/owner/orders/{o2['id']}/reject", headers=owner).json()["status"] == "REJECTED"

    # delivery radius + minimum order enforced server-side
    far = client.post("/api/quote", headers=cust, json={"restaurant_id": rid, "items": items, "lat": 19.2, "lng": 73.0})
    assert far.status_code == 400
    tiny = client.post("/api/quote", headers=cust, json={"restaurant_id": rid, "items": [{"menu_item_id": next(m["id"] for m in menu if m["price_minor"] < 10000), "quantity": 1}], "lat": addr["lat"], "lng": addr["lng"]})
    assert tiny.status_code == 400
    assert client.post("/api/quote", headers=cust, json={"restaurant_id": rid, "items": items, "lat": addr["lat"], "lng": addr["lng"], "coupon_code": "NOPE"}).status_code == 400

    stats = client.get("/api/admin/stats", headers=admin).json()
    assert stats["orders_total"] >= 3
    assert stats["revenue"] and stats["revenue"][0]["currency"] == "INR" and stats["revenue"][0]["revenue_minor"] > 0


def test_owner_menu_admin_import(client):
    owner = login(client, "owner@yumzo.dev", "Demo@1234")
    admin = login(client, "admin@yumzo.dev", "Admin@1234")
    mine = client.get("/api/owner/restaurants", headers=owner).json()
    rid = mine[0]["id"]
    added = client.post(f"/api/owner/restaurants/{rid}/menu", headers=owner, json={"name": "Test Dish", "price_minor": 9900, "category": "Specials"}).json()
    client.patch(f"/api/owner/restaurants/{rid}/menu/{added['id']}", headers=owner, json={"available": False})
    menu = client.get(f"/api/restaurants/{rid}").json()["menu"]
    assert next(m for m in menu if m["id"] == added["id"])["available"] is False
    assert client.patch(f"/api/owner/restaurants/{rid}", headers=owner, json={"is_open": False}).json()["is_open"] is False
    client.patch(f"/api/owner/restaurants/{rid}", headers=owner, json={"is_open": True})

    csv_r = "name,country_code,city,area,address,lat,lng,cuisines,veg_only,prep_minutes\nTest Cafe,1,Pune,Baner,Baner Road,18.559,73.786,Cafe,no,15\nBroken,1,Pune,,x,abc,1,,,\nNowhere Cafe,999,Atlantis,Deep,x,1,1,,,\n"
    res = client.post("/api/admin/import/restaurants", headers=admin, files={"file": ("r.csv", csv_r, "text/csv")}).json()
    assert res["created"] == 1 and len(res["errors"]) == 2
    csv_m = "restaurant_name,city,category,item_name,description,price,veg\nTest Cafe,Pune,Coffee,Latte,Milky,150,yes\n"
    res = client.post("/api/admin/import/menu", headers=admin, files={"file": ("m.csv", csv_m, "text/csv")}).json()
    assert res["created"] == 1 and not res["errors"]
    assert "Baner" in [a["name"] for a in client.get("/api/filters?country=1&city=Pune").json()["areas"]]


# --------------------------------------------------------------------------------------------
# Worldwide: multiple currencies, country rules, listing-only restaurants, dataset import
# --------------------------------------------------------------------------------------------
ZOMATO_HEAD = (
    "Restaurant ID,Restaurant Name,Country Code,City,Address,Locality,Locality Verbose,Longitude,Latitude,Cuisines,"
    "Average Cost for two,Currency,Has Table booking,Has Online delivery,Is delivering now,Switch to order menu,"
    "Price range,Aggregate rating,Rating color,Rating text,Votes\n"
)
ZOMATO_ROWS = [
    # id, name, country, city, locality, lng, lat, cuisines, cost, delivery, rating, votes
    (9001, "Souk Kitchen", 214, "Dubai", "Marina", 55.14, 25.08, "Indian, North Indian", 90, "Yes", 4.2, 120),
    (9002, "Cafí© Daniel", 30, "Brasí_lia", "Asa Sul", -47.9, -15.8, "Cafe, Bakery", 60, "No", 4.5, 80),
    (9003, "Lonely Diner", 216, "Albany", "Downtown", -73.75, 42.65, "American, Burger", 25, "No", 0, 0),
    (9004, "Manila Grill", 162, "Makati City", "Poblacion", 121.03, 14.56, "Filipino, BBQ", 1100, "No", 4.1, 300),
    (9005, "No Location", 1, "New Delhi", "CP", 0, 0, "North Indian", 500, "Yes", 3.5, 10),
    (9006, "Delhi Dhaba", 1, "New Delhi", "Saket", 77.2, 28.52, "North Indian, Mughlai", 800, "Yes", 4.0, 500),
]


def zomato_csv() -> bytes:
    lines = []
    for i, n, cc, city, loc, lng, lat, cu, cost, dl, rt, v in ZOMATO_ROWS:
        cur = "Botswana Pula(P)" if cc == 162 else "Dollar($)" if cc == 216 else "X"
        lines.append(f'{i},{n},{cc},{city},"1 Main St, {loc}",{loc},"{loc}, {city}",{lng},{lat},"{cu}",{cost},{cur},No,{dl},No,No,2,{rt},Green,Good,{v}\n')
    return (ZOMATO_HEAD + "".join(lines)).encode("latin-1")


@pytest.fixture(scope="module")
def world(client):
    admin = login(client, "admin@yumzo.dev", "Admin@1234")
    res = client.post("/api/admin/import/zomato", headers=admin, files={"file": ("z.csv", zomato_csv(), "text/csv")})
    assert res.status_code == 200, res.text
    return admin, res.json()


def find(client, name):
    return next(r for r in client.get(f"/api/restaurants?q={name}&limit=50").json()["items"] if r["name"].startswith(name))


def test_zomato_import_cleaning(client, world):
    _, rep = world
    assert rep["rows"] == 6 and rep["created"] == 5 and rep["skipped_no_coordinates"] == 1
    assert rep["orderable"] == 2 and rep["listing_only"] == 3 and rep["menus_generated"] == 2
    cafe = find(client, "Café")
    assert cafe["city"] == "Brasília" and cafe["currency"] == "BRL" and cafe["accepts_orders"] is False
    assert find(client, "Manila")["currency"] == "PHP"  # the CSV says "Botswana Pula" – we use the country
    assert find(client, "Lonely")["currency"] == "USD" and find(client, "Lonely")["rating"] == 0
    # idempotent: importing again changes nothing but updates
    admin = login(client, "admin@yumzo.dev", "Admin@1234")
    again = client.post("/api/admin/import/zomato", headers=admin, files={"file": ("z.csv", zomato_csv(), "text/csv")}).json()
    assert again["created"] == 0 and again["updated"] == 5
    bad = client.post("/api/admin/import/zomato", headers=admin, files={"file": ("x.csv", b"a,b\n1,2\n", "text/csv")})
    assert bad.status_code == 422


def test_markets_cities_and_localities(client, world):
    ms = {m["country_code"]: m for m in client.get("/api/markets").json()}
    assert ms[214]["currency"] == "AED" and ms[214]["cities"][0]["city"] == "Dubai" and ms[214]["orderable"] == 1
    assert ms[1]["name"] == "India" and {c["city"] for c in ms[1]["cities"]} >= {"Pune", "New Delhi"}
    locs = client.get("/api/localities?country=214&city=Dubai").json()
    assert locs[0]["name"] == "Marina" and abs(locs[0]["lat"] - 25.08) < 0.01
    only_orderable = client.get("/api/restaurants?country=1&city=New Delhi&orderable=true").json()
    assert only_orderable["total"] == 1 and only_orderable["items"][0]["name"] == "Delhi Dhaba"
    assert "Indian" in client.get("/api/filters?country=214&city=Dubai").json()["cuisines"]


def test_order_in_another_currency(client, world):
    cust = login(client, "customer@yumzo.dev", "Demo@1234")
    r = find(client, "Souk")
    assert r["menu_is_sample"] is True and r["currency"] == "AED"
    menu = client.get(f"/api/restaurants/{r['id']}").json()["menu"]
    assert menu and all(i["price_minor"] > 0 for i in menu)
    here = {"lat": 25.081, "lng": 55.141}  # ~100 m from the restaurant
    items = [{"menu_item_id": menu[0]["id"], "quantity": 2}]
    q = client.post("/api/quote", headers=cust, json={"restaurant_id": r["id"], **here, "items": items}).json()
    assert q["currency"] == "AED"
    assert q["delivery_fee_minor"] == 500  # base fee of the UAE market (AED 5), inside the free distance
    assert q["tax_minor"] == 0  # no tax configured outside India
    assert q["total_minor"] == q["subtotal_minor"] + 500
    # country-specific coupon from India is rejected, the global one works
    bad = client.post("/api/quote", headers=cust, json={"restaurant_id": r["id"], **here, "items": items, "coupon_code": "WELCOME50"})
    assert bad.status_code == 400
    ok = client.post("/api/quote", headers=cust, json={"restaurant_id": r["id"], **here, "items": items, "coupon_code": "YUMZO10"}).json()
    assert ok["discount_minor"] == q["subtotal_minor"] // 10
    # a Pune address is far outside this market's delivery range
    far = client.post("/api/quote", headers=cust, json={"restaurant_id": r["id"], "lat": 18.52, "lng": 73.85, "items": items})
    assert far.status_code == 400 and "km away" in far.json()["detail"]
    o = client.post("/api/orders", headers=cust, json={"restaurant_id": r["id"], "items": items, "address": {"line": "Marina Tower, Dubai", **here}, "payment_method": "COD"})
    assert o.status_code == 200 and o.json()["currency"] == "AED"
    # the Pune demo rider is ~2,000 km away: never auto-assigned and can't claim it
    owner_q = o.json()["id"]
    rider = login(client, "rider@yumzo.dev", "Demo@1234")
    assert client.get("/api/rider/available", headers=rider).json() == []
    from app.db import SessionLocal
    from app.models import Order

    with SessionLocal() as db:  # pretend the restaurant already accepted it, so only distance can stop the claim
        db.get(Order, owner_q).status = "ACCEPTED"
        db.commit()
    far = client.post(f"/api/rider/orders/{owner_q}/claim", headers=rider)
    assert far.status_code == 409 and "too far" in far.json()["detail"]


def test_listing_only_and_sample_menu_gate(client, world, monkeypatch):
    cust = login(client, "customer@yumzo.dev", "Demo@1234")
    admin, _ = world
    lonely = find(client, "Lonely")
    assert lonely["accepts_orders"] is False
    detail = client.get(f"/api/restaurants/{lonely['id']}").json()
    assert detail["menu"] == []
    blocked = client.post("/api/quote", headers=cust, json={"restaurant_id": lonely["id"], "lat": 42.65, "lng": -73.75, "items": [{"menu_item_id": 1, "quantity": 1}]})
    assert blocked.status_code == 400 and "isn't taking Yumzo orders" in blocked.json()["detail"]

    # admin can switch a whole country on for demos; menus are generated and clearly marked as samples
    r = client.post("/api/admin/markets/216/ordering?enabled=true", headers=admin).json()
    assert r["changed"] == 1 and r["menus_generated"] == 1
    lonely = find(client, "Lonely")
    assert lonely["accepts_orders"] and lonely["menu_is_sample"]
    menu = client.get(f"/api/restaurants/{lonely['id']}").json()["menu"]
    assert menu and any(i["is_veg"] for i in menu)

    # ...and ALLOW_SAMPLE_MENU_ORDERS=0 stops orders against made-up menus (used for a real launch)
    from app.config import settings

    monkeypatch.setattr(settings, "ALLOW_SAMPLE_MENU_ORDERS", False)
    gated = client.post("/api/quote", headers=cust, json={"restaurant_id": lonely["id"], "lat": 42.65, "lng": -73.75, "items": [{"menu_item_id": menu[0]["id"], "quantity": 1}]})
    assert gated.status_code == 400 and "own menu" in gated.json()["detail"]


def test_admin_markets_and_real_menu_replaces_sample(client, world):
    admin, _ = world
    m = next(x for x in client.get("/api/admin/markets", headers=admin).json() if x["country_code"] == 214)
    assert m["currency"] == "AED" and m["max_km"] == 12
    assert client.patch("/api/admin/markets/214", headers=admin, json={"base_fee_minor": 700, "tax_percent": 5}).status_code == 200
    cust = login(client, "customer@yumzo.dev", "Demo@1234")
    r = find(client, "Souk")
    menu = client.get(f"/api/restaurants/{r['id']}").json()["menu"]
    q = client.post("/api/quote", headers=cust, json={"restaurant_id": r["id"], "lat": 25.081, "lng": 55.141, "items": [{"menu_item_id": menu[0]["id"], "quantity": 1}]}).json()
    assert q["delivery_fee_minor"] == 700 and q["tax_minor"] == round(q["subtotal_minor"] * 0.05)

    # uploading the restaurant's real menu replaces the illustrative one
    csv_m = "restaurant_name,city,category,item_name,description,price,veg\nSouk Kitchen,Dubai,Mains,Real Dish,From the actual menu,42.50,yes\n"
    res = client.post("/api/admin/import/menu", headers=admin, files={"file": ("m.csv", csv_m, "text/csv")}).json()
    assert res["created"] == 1 and not res["errors"]
    after = client.get(f"/api/restaurants/{r['id']}").json()
    assert after["menu_is_sample"] is False and [i["name"] for i in after["menu"]] == ["Real Dish"]
    assert after["menu"][0]["price_minor"] == 4250
    assert client.patch("/api/admin/markets/214", headers=admin, json={"base_fee_minor": 500, "tax_percent": 0}).status_code == 200
