# Mess Manager — Hostel Mess Food Stock & Meal Management

A complete digital mess management system: **Flutter mobile app + Next.js web app + REST API + PostgreSQL (Neon)**, designed offline-first so storekeepers and cooks can work without internet.

## Repository layout

```
server/   Fastify + TypeScript REST API, Postgres schema/migrations, seed data
web/      Next.js 15 + TypeScript + Tailwind + Dexie.js (offline-first)
mobile/   React Native (Expo) + TypeScript app — expo-sqlite offline DB + sync queue
shared    API contract: docs/API.md
docs/     API.md — full endpoint reference for both clients
```

## Quick start (zero external services)

The server can run against an **embedded Postgres (PGlite)** — no Neon account or Docker needed:

```bash
npm install                      # installs server + web workspaces
npm run migrate                  # creates schema in server/.pglite-data
npm run seed                     # demo org, users, items, recipes
npm run dev:server               # API on http://localhost:4000
npm run dev:web                  # web app on http://localhost:3000
```

Demo logins: `admin/admin123`, `storekeeper/store123`, `cook/cook123`, `accountant/acc123`.

> Note: only ONE process may use `server/.pglite-data` at a time. The dev server
> runs migrations automatically on boot; run `npm run migrate`/`seed` only while
> the dev server is stopped.

## Using Neon PostgreSQL (production / multi-device)

1. Create a project at https://neon.tech → copy the pooled connection string.
2. `cp .env.example .env` and set:
   - `DATABASE_URL` — Neon pooled string (`...-pooler...`)
   - `DATABASE_URL_DIRECT` — direct string (optional, for migrations)
   - `JWT_SECRET` — long random string
   - `CORS_ORIGINS` — your web app origin(s)
3. `npm run migrate && npm run seed && npm run dev:server`

The same `DATABASE_URL` can be used by any standard Postgres client; the API is
database-agnostic Postgres 15+.

## Architecture highlights

- **`stock_movements` is the ledger.** Every receive/issue/meal/wastage/adjustment
  writes a movement; `stock_balances` is a transactional projection updated only
  inside the same DB transaction (`server/src/lib/stock.ts`).
- **Weighted-average costing**: purchases update each item's average cost;
  meal costs snapshot unit costs at issue time so history never rewrites.
- **Offline-first clients**: both apps keep a full local copy (Dexie / Drift),
  write locally first, and replay through `POST /api/sync/push` with
  client-generated UUIDs + idempotency keys. `GET /api/sync/pull?since=` returns
  incremental changes. Sync status is surfaced in both UIs.
- **Roles**: admin, storekeeper, cook, accountant, auditor — enforced server-side.

## API

See `docs/API.md` for the complete contract shared by web and mobile.

## Mobile app

See `mobile/README.md` for Expo setup (`npx expo start`, API_BASE via
`EXPO_PUBLIC_API_URL`, emulator `10.0.2.2` vs device LAN IP, EAS Build).

## Roadmap status

Implemented in this scaffold: full schema, auth/roles, catalog, purchases +
supplier payments, stock issues/wastage/adjustments/transfers, recipes,
meal calculate/issue/complete, expenses/budgets, reports + dashboard, sync
push/pull, seed data, and both client apps (web build verified; mobile
code complete pending Expo/SDK verification).
