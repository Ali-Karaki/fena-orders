# Fena Orders

The Orders microservice for the Fena full-stack assessment: customers browse products, place orders
in GBP or EUR with UK or Irish VAT and an optional coupon, pay (simulated), get a confirmation email
(simulated), and can cancel or get a full refund. Unpaid orders expire after 10 minutes without the
browser.

**Read first:** [docs/orders-brief.pdf](docs/orders-brief.pdf): architecture (current and production),
decisions and trade-offs, business assumptions, limitations, tests, production readiness and AI usage.

**Demo video (3½ minutes):** [watch on Google Drive](https://drive.google.com/file/d/1JFBmSh1Q22USEviZHwBArMkKndwtPfhG/view): every feature in the running app, from
ordering and paying to refunds, retries and expiry (recorded with a 90-second payment window).

![Current architecture](docs/architecture-current.png)

## What is here

| Path | What it is |
| --- | --- |
| `services/orders` | NestJS service, one codebase with two entrypoints: `main.api.ts` (HTTP) and `main.worker.ts` (outbox relay, expiry sweep, refund jobs). TypeORM + PostgreSQL, BullMQ on Redis. |
| `services/notifications-stub` | Stands in for the Notifications service another team owns: consumes order events and logs the email; has a fail switch. |
| `web` | React + Vite + TanStack Query. Shop, basket and review, orders, order page with actions, Simulation page. |
| `e2e` | Playwright customer journey on a desktop and a phone viewport. |
| `scripts/race-demo.mjs` | Races across several API containers. |
| `docs/` | The submission document and diagrams. |

## Run it

Needs Node.js 22 and Docker.

```sh
npm install
cp .env.example .env      # optional: ports and timings
npm run infra:up          # PostgreSQL :15432 and Redis :16379 (AOF, noeviction)
npm run db:setup          # build, migrate, seed demo data
npm run dev               # API :4100, worker, Notifications stub :4200, web http://localhost:5173
```

Open http://localhost:5173. The sign-in page lists demo customers, one per case: every coupon type,
no coupons, only expired coupons, Ireland in EUR, Ireland paying in GBP, the UK paying in EUR.

Things to try:

- Order the **Rattan Lounge Chair** (2 in stock) or the **Teak Garden Bench** (3 in stock, more are
  backordered); the **Marble Coffee Table** is sold out.
- On an order: **Pay (fails)** three times cancels it and puts its items back in the basket.
- Leave an order unpaid: set `ORDER_EXPIRY_SECONDS=60` in `.env` to see it expire within a minute.
- Put the same coupon on two orders and pay both: the second is cancelled with a clear message.
- **Simulation** page: make refunds or emails fail, and watch them retry. Paid orders keep working.

`npm run db:seed` resets the data at any time (it empties every table).

### Several instances

```sh
npm run scale:up          # 3 APIs (:4101-4103), 2 workers, stub (:4201), web (http://localhost:5180)
npm run scale:seed
npm run scale:race        # 8 buyers for 2 chairs, one idempotency key on 3 instances, pay vs cancel
npm run scale:down        # removes those containers; PostgreSQL and Redis keep running
```

The containers share the same PostgreSQL and Redis as `npm run dev`. 3 and 2 are only an example.

## Tests

They run against the real PostgreSQL and Redis (a separate `orders_test` database and Redis db 1, so
the demo data is untouched). CI runs all of them on every push.

```sh
npm test -w @fena/orders                 # pricing, ordering, payments, expiry, relay, refunds, random races
npm test -w @fena/notifications-stub
npx playwright install chromium         # once, for the browser test
npm test -w @fena/e2e                    # after db:setup; starts npm run dev if nothing is running
```

`PW_CHANNEL=chrome` runs the browser test on an installed Chrome instead of Playwright's own browser;
`RACE_SEEDS=50` searches more random interleavings.

## API

| Method and path | Does |
| --- | --- |
| `GET /products?currency=GBP\|EUR` | Catalogue in one currency, with availability |
| `GET /customers/lookup?email=` | The customer, their country, currency and coupons (404 if unknown) |
| `POST /orders/quote` | Price a basket with every rule checked; saves nothing |
| `POST /orders` | Place an order (needs `Idempotency-Key`) |
| `GET /orders?email=`, `GET /orders/:id` | Orders with their statuses and the actions allowed now |
| `POST /orders/:id/payments` | One simulated attempt, `{ "outcome": "succeeded" \| "failed" }` (needs `Idempotency-Key`) |
| `POST /orders/:id/cancel` | Cancel an unpaid order |
| `POST /orders/:id/refund` | Ask for a full refund (202; the worker carries it out) |
| `GET /simulation`, `PUT /simulation/refund-fail` | The refund fail switch |
| `GET /health` | PostgreSQL check |

Errors come back as `{ "error": { "code", "message", "details" } }`.
