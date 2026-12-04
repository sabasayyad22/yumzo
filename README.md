Live Website: https://yumzo-dusky.vercel.app

# Yumzo — Good food. Great mood.

A complete, working food ordering & delivery platform that works worldwide — 15 countries and ~9,000 restaurant listings from the bundled Zomato dataset, each shown in its own currency: customer app, restaurant dashboard, rider app and admin console, with authentication, orders, live tracking and payments. The customer experience uses an warm cream / coral / olive visual system, a cinematic looping food-photo hero, cuisine-matched restaurant photography, and an animated printable receipt after verified online payment.

**Stack:** React + TypeScript + Vite · FastAPI · SQLAlchemy · PostgreSQL (SQLite for quick local runs) · WebSockets · Razorpay (or built-in demo payments)

## Run it (2 minutes, no Docker)

```bash
# 1. Backend  (http://localhost:8000, API docs at /docs)
cd backend
pip install -r requirements.txt
uvicorn app.main:app --reload

# 2. Frontend (http://localhost:5173)
cd frontend
npm install
npm run dev
```

The first start creates `yumzo.db`, loads the 8 sample Pune restaurants, demo accounts and coupons, and imports `data/zomato.csv` (a couple of seconds). **If you ran an earlier version, delete the old `yumzo.db` first** — money is now stored per currency and the schema changed (there are no migrations yet).

## Run it with Docker (PostgreSQL)

```bash
cp .env.example .env        # then edit SECRET_KEY and DB_PASSWORD
docker compose up --build   # app on http://localhost:8080
```

## Demo accounts (only when `SEED_DEMO_USERS=1`)

| Role | Email | Password |
|---|---|---|
| Customer | customer@yumzo.dev | Demo@1234 |
| Restaurant owner (Vaishali) | owner@yumzo.dev | Demo@1234 |
| Rider | rider@yumzo.dev | Demo@1234 |
| Admin | admin@yumzo.dev | Admin@1234 |

Coupons to try: `WELCOME50`, `PUNE20`, `FEAST10` (India only) and `YUMZO10` (every country).

## Try the full flow

1. As **customer**: the app opens on Pune (change city with the 📍 chip in the header, e.g. Dubai pays in AED). Pick Vaishali → add dishes → checkout → pay online (demo payment) or cash on delivery.
2. As **owner** (second browser/incognito): Accept → Start preparing → Mark ready. A rider is auto-assigned.
3. As **rider**: Picked up → enter the customer's 4-digit delivery code → Complete delivery.
4. The customer's order page updates live, then they can rate the order. **Admin** sees revenue and top restaurants.

## What's included

- **Auth & roles:** register/login, JWT access + refresh tokens, PBKDF2 password hashing, login throttling, role-based access (customer / owner / rider / admin).
- **Customer:** search (restaurants, cuisines *and dishes*), area/cuisine/veg filters, menus, cart (single restaurant), country → city → neighbourhood address picker + "use my exact location", coupons, server-side price quote, live order tracking with timeline, delivery code, cancel (auto-refund if paid), reorder, ratings.
- **Orders:** strict state machine (`PENDING_PAYMENT → PLACED → ACCEPTED → PREPARING → READY → PICKED_UP → DELIVERED`, plus cancel/reject). Prices, fees, tax, discounts and delivery radius are all computed on the server — the client can't tamper with them.
- **Payments:** After a successful verified online payment, the order screen animates a receipt down from the top of the viewport. The receipt includes the Yumzo receipt number, order details, itemized totals, paid status and a Print receipt action. **Payments:** Razorpay Orders API with HMAC signature verification and a server-to-server webhook; idempotent verification; refunds on cancel/reject; Cash on Delivery (marked paid when the rider delivers). Without Razorpay keys it runs in a clearly-labelled demo mode.
- **Restaurant dashboard:** live incoming orders with a sound alert, accept/decline, prep status, menu management (add/edit price/availability/delete), open/closed toggle, create & submit a new restaurant for approval.
- **Rider app:** online/offline, auto-assignment to the nearest free rider, manual claim of open deliveries, navigation links, OTP-verified handoff, earnings.
- **Admin:** stats (revenue per currency) & top restaurants, searchable restaurant list with approve/suspend, **Markets** (per-country tax, delivery fees, max distance, and an *enable ordering* switch), orders, users, coupons (global or per country), Zomato dataset re-import and CSV import for restaurants and menus.

## Worldwide data — what is real and what isn't

`data/zomato.csv` (9,551 rows) is cleaned on import: text is decoded as latin-1 with a repair table for garbled names (a handful of names can't be recovered), rows without usable coordinates are skipped (~500), and re-importing is safe because rows are matched on the dataset's `Restaurant ID`.

- **Real from the dataset:** name, address, city/neighbourhood, coordinates, cuisines, average cost for two, rating, votes.
- **Not in the dataset:** menus, and the data is old. So **menus and prices are generated estimates** (based on cuisine and the restaurant's average cost) and are labelled "Sample menu" in the app. The currency column in the file is unreliable, so currency is derived from the country.
- **Who can order:** by default only restaurants the dataset marks as having online delivery (India and UAE) accept Yumzo orders. Every other country is browse-only ("Not delivering yet"). In **Admin → Markets** you can switch a whole country on or off.
- **Fees and tax** per country in Admin → Markets start as rough estimates (India 5% tax, others 0%) — set the real values.
- Imported restaurants are not Yumzo partners. Before launch: set `ALLOW_SAMPLE_MENU_ORDERS=0`, and get real menus from restaurants who join (they can sign up as owners and edit their own menu, or you upload CSVs — see `data/*_template.csv`; prices are in the restaurant's currency, and a real menu replaces the sample one).
- Use only data you are licensed to use; check the dataset's licence for commercial use, and don't scrape other apps.

## Using your own restaurant data

1. Fill in `data/restaurants_template.csv` (`country_code` is the Zomato-style code, see **Admin → Markets**; get lat/lng from Google Maps → right-click the pin) and `data/menu_template.csv`.
2. **Admin → Import**: restaurants first, then menus. Re-uploading updates existing rows.
3. Set `SEED_SAMPLE_DATA=0`, `SEED_DEMO_USERS=0` and `SEED_ZOMATO=0` in `.env` before going live (and start with a fresh database).

> ⚠️ The 8 bundled Pune restaurants use real names but approximate locations and illustrative menus.

## Taking real payments (Razorpay)

1. Create a Razorpay account and copy the **Test** keys into `.env` (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`). The checkout popup then uses Razorpay automatically.
2. In the Razorpay dashboard add a webhook to `https://YOUR_DOMAIN/api/payments/webhook` for `payment.captured`, and put its secret in `RAZORPAY_WEBHOOK_SECRET`.
3. Switch to Live keys after KYC. Razorpay accounts take INR by default; other currencies (e.g. AED) must be enabled on your Razorpay account, or use a gateway such as Stripe for international payments.

## Tests

```bash
cd backend && pytest          # order flow, payments, access control, CSV import, worldwide markets
cd frontend && npm run build  # type-check + production build
```

## Before you launch for real

This is a strong foundation, not a finished business. Still needed: licences/tax registration per country and restaurant agreements, a stable `SECRET_KEY` and HTTPS, phone/email verification (SMS OTP provider), live rider GPS on a real map (Google Maps/Mapbox key), push notifications, Redis for WebSockets across multiple servers, database migrations (Alembic) instead of `create_all`, rate limiting at the proxy, and backups.

## Layout

```
backend/app/      main.py, models.py, services.py (pricing + state machine), routers/{auth,restaurants,orders,payments,owner,rider,admin}.py, seed.py
backend/tests/    end-to-end API tests
frontend/src/     pages/{Home,RestaurantPage,Checkout,Orders,Auth,Owner,Rider,Admin}.tsx, state.tsx, api.ts, pay.tsx
data/             CSV import templates
```


## Yumzo visual update

The customer interface uses the agreed 60-30-10 palette: warm cream (#FFF4E8) for the main surface, appetite red (#D94336) for brand elements, and pale green (#DCE9D5) for supporting elements. Deep red (#A92324) is reserved for primary actions such as Pay and Order. Restaurant-card and menu imagery is selected from cuisine/dish keywords so pizza, burgers, Indian food, Asian dishes, desserts and salads use corresponding food photography. Razorpay's checkout theme uses the same deep red. The payment receipt retains its animated drop/unroll and print action.

`data/restaurants_catalog_source.csv` is the separately supplied restaurant catalogue. It is preserved in the project as source data. It does not contain latitude/longitude or the country-code and stable-ID fields required by the live geospatial Zomato importer, so it is not silently merged into the production restaurant table; use the Admin CSV import template after enriching those fields.


## Homepage experience

The public landing page now opens with a cinematic, muted-feeling food-photo sequence (pizza, pasta and grilled food) built as a lightweight CSS cross-fade, followed by the live restaurant discovery experience. Search, city selection, offers, cuisine and neighbourhood filters, and restaurant data continue to come from the existing API. Selecting a restaurant keeps the current menu/cart flow; checkout asks customers to log in or create an account and returns them to checkout with their cart preserved.
