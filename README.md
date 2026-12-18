# Mess Manager — Hostel Mess Food Stock & Meal Management

A complete digital mess management system: **React Native (Expo) mobile app + REST API + PostgreSQL (Neon or embedded PGlite)**, designed offline-first so storekeepers and cooks can work without internet. Focus: stock quantities, recipes, meal planning (menu), purchases/supply, and meal issue — prices are tracked but secondary.

## Repository layout

```
server/   Fastify + TypeScript REST API, Postgres schema/migrations, seed data
mobile/   Expo (React Native) + TypeScript app — expo-sqlite offline DB + sync queue
docs/     API.md — full endpoint reference for the mobile client
```

## Quick start (zero external services)

The server runs against an **embedded Postgres (PGlite)** — no Neon account or Docker needed:

```bash
npm install                      # installs server workspace
npm run migrate                  # creates schema in server/.pglite-data
npm run seed                     # demo org, users, items, recipes
npm run dev:server               # API on http://localhost:4000
```

Demo logins: `admin/admin123`, `storekeeper/store123`, `cook/cook123`, `accountant/acc123`.

> Note: only ONE process may use `server/.pglite-data` at a time. The dev server
> runs migrations automatically on boot; run `npm run migrate`/`seed` only while
> the dev server is stopped.

## Mobile app (Expo)

```bash
cd mobile
npm install
npx expo start
```

Then either:

- **Expo Go (fastest for development)** — install Expo Go on the device/emulator
  and open `exp://<metro-host>:8081`. On an Android emulator, run
  `adb reverse tcp:8081 tcp:8081` first and open `exp://localhost:8081`.
- **Development build** — `npx expo run:android` (requires Android SDK + JDK 17+;
  first build downloads the NDK, which is large).
- **Production APK** — `eas build --platform android --profile preview` (cloud,
  no local Android toolchain needed).

See `mobile/README.md` for API URL configuration and architecture details.

### Emulator ↔ API connectivity

- Android emulator default: `http://10.0.2.2:4000` (reaches host loopback).
- If Windows Firewall blocks it, set `mobile/.env` to
  `EXPO_PUBLIC_API_URL=http://localhost:4000` and run
  `adb reverse tcp:4000 tcp:4000` — the device then reaches the API through adb.
- Physical device on same Wi-Fi: `EXPO_PUBLIC_API_URL=http://<PC-LAN-IP>:4000`
  (server already listens on `0.0.0.0`).

## Using Neon PostgreSQL (production / multi-device)

1. Create a project at https://neon.tech → copy the pooled connection string.
2. `cp .env.example .env` and set:
   - `DATABASE_URL` — Neon pooled string (`...-pooler...`)
   - `DATABASE_URL_DIRECT` — direct string (optional, for migrations)
   - `JWT_SECRET` — long random string
   - `CORS_ORIGINS` — allowed origins (unused by the mobile app)
3. `npm run migrate && npm run seed && npm run dev:server`

The same `DATABASE_URL` can be used by any standard Postgres client; the API is
database-agnostic Postgres 15+.

## Architecture highlights

- **`stock_movements` is the ledger.** Every receive/issue/meal/wastage/adjustment
  writes a movement; `stock_balances` is a transactional projection updated only
  inside the same DB transaction (`server/src/lib/stock.ts`).
- **Weighted-average costing**: purchases update each item's average cost;
  meal costs snapshot unit costs at issue time so history never rewrites.
- **Offline-first mobile**: the app keeps a full local copy in SQLite
  (`mobile/src/db.ts`), writes locally first, and replays through
  `POST /api/sync/push` with client-generated UUIDs + idempotency keys.
  `GET /api/sync/pull?since=` returns incremental changes (creates + updates).
  A sync banner shows Online / Offline / Pending / Syncing / Synced / Failed.
- **Roles**: admin, storekeeper, cook, accountant, auditor — enforced server-side.

## API

See `docs/API.md` for the complete contract.

## Roadmap status

Implemented: full schema, auth/roles, catalog, purchases + supplier payments,
stock issues/wastage/adjustments/transfers, recipes + ingredients, meal
planner/issue/complete, expenses/budgets, reports + dashboard, sync push/pull,
seed data, and the Expo mobile app (verified running in the Android emulator
via Expo Go: login, dashboard, stock, recipes, meal planner, sync).
