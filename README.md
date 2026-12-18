# Mess Manager — Ration & Meal Management for Mosques, Hostels & Messes

A simple, **fully offline** mobile app (React Native + Expo) for managing ration
stock and meals: quantities in, quantities out, remaining stock, daily/weekly
menus, automatic ingredient calculation, and quantity-based reports — all stored
in on-device SQLite. No server, no account, no internet required.

Built for storekeepers, cooks and mess managers with little technical
knowledge: large buttons, plain-language labels, English + اردو (RTL), and an
optional local PIN lock.

## Repository layout

```
mobile/   Expo (React Native) + TypeScript app — the product (see mobile/README.md)
server/   Optional Fastify + Postgres REST API kept for future multi-device sync
          (NOT required by the app — the app never calls it)
docs/     API.md — server endpoint reference (optional backend only)
```

## Quick start

```bash
cd mobile
npm install
npx expo start
```

Scan the QR code with Expo Go (Android/iOS), or press `a` for an Android
emulator:

```bash
adb reverse tcp:8081 tcp:8081
adb shell am start -a android.intent.action.VIEW -d "exp://localhost:8081"
```

## Features

- **Stock**: items with categories, units, min-stock alerts, preferred stock,
  pack sizes, expiry dates; receive / issue / return / wastage / verification /
  transfer / shopping list — all quantity-based (no money).
- **Activity**: chronological movement feed with type/date/search filters.
- **Meals**: dish & recipe builder (ingredients scaled to base servings),
  daily/weekly meal planner with multiple dishes per meal, ad-hoc meal
  preparation with required-vs-available ingredient check and automatic stock
  deduction, meal history.
- **Notes**: notes with priority, categories, linked ration items and reminders.
- **Reports**: current inventory, daily ration register, incoming stock —
  quantity-based, CSV export via share sheet.
- **Settings**: mess name (English/اردو), default headcount, language with RTL,
  categories, units, storage locations, optional PIN lock, backup/restore
  (JSON export/import), sample data, full reset.
- **Offline**: works in airplane mode; all data persists in SQLite across
  restarts. Legacy synced installs are migrated in place preserving stock,
  recipes, meals and notes.

## Optional backend (`server/`)

The Fastify + Postgres API is retained for a possible future multi-device sync
layer. The mobile app does **not** use it — normal operation never touches the
network. See `server/README` / `docs/API.md` if you want to run it.

## Building a standalone APK

```bash
cd mobile
npx expo run:android                                        # dev client
npx eas-cli@latest build --platform android --profile preview   # cloud APK
```
