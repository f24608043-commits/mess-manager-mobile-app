# Mess Manager — Mobile App

Offline-first React Native (Expo) app for hostel mess food stock & meal management.
Talks to the Mess Manager REST API (`server/`) and keeps a full local copy of the
data in SQLite so every screen works without internet. Writes are queued locally
and pushed to `/api/sync/push` when connectivity returns.

## Requirements

- Node.js 18+ and npm
- Expo Go app (Android/iOS) **or** a development build (`npx expo run:android`)
- The Mess Manager API server running (`server/`)

## Setup

```bash
cd mobile
npm install
npx expo start
```

Scan the QR code with Expo Go, or press `a` for an Android emulator.

### Android emulator + Expo Go (verified workflow)

```bash
# one-time per emulator boot
adb reverse tcp:8081 tcp:8081   # device -> Metro
adb reverse tcp:4000 tcp:4000   # device -> API (only needed with .env localhost URL)

# then open the project URL inside Expo Go
adb shell am start -a android.intent.action.VIEW -d "exp://localhost:8081"
```

If `10.0.2.2:4000` is unreachable (firewall), put
`EXPO_PUBLIC_API_URL=http://localhost:4000` in `mobile/.env` — Metro picks it up
on restart and `adb reverse tcp:4000` carries the traffic.

`npx expo run:android` builds a standalone dev-client APK instead; the first
build downloads the Android NDK (~2 GB) so it is slow on first run.

## API base URL

Resolution order:

1. `EXPO_PUBLIC_API_URL` environment variable (recommended)
2. `extra.apiUrl` in `app.json`
3. Platform default: Android emulator → `http://10.0.2.2:4000`, everything else → `http://localhost:4000`

| Device | Value |
|---|---|
| Android emulator | `http://10.0.2.2:4000` (default) — or `http://localhost:4000` + `adb reverse tcp:4000 tcp:4000` if the firewall blocks `10.0.2.2` |
| Physical device (same Wi-Fi) | `http://<your-PC-LAN-IP>:4000` |
| iOS simulator | `http://localhost:4000` |

Set it via `.env` in this folder:

```
EXPO_PUBLIC_API_URL=http://192.168.1.10:4000
```

The server must listen on `0.0.0.0` (not just localhost) for physical devices.

## Demo logins

| User | Password | Role |
|---|---|---|
| `admin` | `admin123` | admin (everything) |
| `storekeeper` | `store123` | storekeeper |
| `cook` | `cook123` | cook |
| `accountant` | `acc123` | accountant |

## Building a standalone APK

```bash
# dev client
npx expo run:android

# or EAS build (cloud)
npm i -g eas-cli
eas build --platform android --profile preview
```

## Architecture

```
App.tsx                  navigators (bottom tabs + native stack), sync banner
src/
  api.ts                 REST client, token/session storage, API_BASE resolution
  auth.tsx               login/logout/session context (SecureStore + AsyncStorage)
  db.ts                  expo-sqlite schema (mirrors server), stock math, local writes
  sync.tsx               sync engine + status context (NetInfo-driven push/pull)
  hooks.ts               useQuery — reactive SQLite queries
  catalog.ts             item/warehouse/category/unit query helpers
  theme.ts               colors, money/date formatting
  components.tsx         shared UI kit (big buttons, cards, pickers, badges)
  screens/               Login, Home, Stock, Purchases, Meals, More + sub-screens
```

### Offline-first data flow

- **Reads** always come from SQLite (`src/db.ts`), so every screen works offline.
- **Writes** are applied to SQLite immediately *and* enqueued in the local
  `sync_queue` table with a client-generated UUID idempotency key.
- The sync engine (`src/sync.tsx`) watches NetInfo. When online it pushes queued
  ops in batches of ≤100 to `POST /api/sync/push`, then pulls
  `GET /api/sync/pull?since=<lastSync>` and upserts every table.
- Ops use the exact server op names (`purchase.create`, `meal.issue`,
  `adjustment.decide`, …) and payloads documented in `docs/API.md`.
- A banner on every screen shows `Offline / Syncing / N pending / All synced`.
- **Local stock math** mirrors `server/src/lib/stock.ts`: inbound movements
  (`purchase_receive`, `transfer_in`, `return`, `opening`) add qty with weighted
  average cost; outbound (`meal_issue`, `manual_issue`, `wastage`,
  `transfer_out`) subtract; `adjustment` applies a signed delta. After sync the
  server is authoritative and overwrites local balances.

### Known limitation

`GET /api/sync/pull` does not include `recipe_ingredients`, `stock_batches`, or
`audit_logs`. The app fetches recipe ingredients via `GET /api/recipes` (online)
after each sync; stock batches are server-internal, and the audit log screen
requires a connection. Purchases whose `amount_paid`/`status` change due to a
later payment may lag one sync cycle locally (full data on next cold login).

## Design notes

Emerald green (#087A40 / #04552D), off-white background, white rounded cards,
orange = low stock, red = out of stock / debt, `Rs.` currency formatting.
Large touch targets and plain-language labels for non-technical mess staff.
