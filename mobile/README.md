# Mess Manager — Mobile App (Flutter)

Offline-first Flutter app for hostel mess food stock & meal management.
Reads always come from the local Drift/SQLite database; writes are applied
locally and queued in `sync_queue`, then pushed to the server when online.

## Stack

- Flutter (Dart 3) · `flutter_riverpod` · `drift` + `sqlite3_flutter_libs`
- `dio` (API client with Bearer-token auth) · `connectivity_plus`
- `flutter_secure_storage` (JWT) · `go_router` · `intl` · `uuid`

## Setup

```bash
cd mobile
flutter pub get

# Generate Drift code (creates lib/data/local/database.g.dart)
dart run build_runner build --delete-conflicting-outputs
```

If the `android/` platform folder is incomplete, regenerate it once
(existing files such as the manifest are preserved):

```bash
flutter create --platforms=android .
```

## Running

The API base URL defaults to `http://10.0.2.2:4000` (Android emulator →
host machine). Override with `--dart-define`:

```bash
# Android emulator (default — no flag needed)
flutter run

# Android emulator, explicit
flutter run --dart-define=API_BASE=http://10.0.2.2:4000

# Physical device — use your PC's LAN IP
flutter run --dart-define=API_BASE=http://192.168.1.10:4000

# Desktop / same machine
flutter run -d windows --dart-define=API_BASE=http://localhost:4000
```

Make sure the Fastify server is running (`server/`, port 4000) and the
phone/emulator can reach it. For physical devices the phone must be on the
same Wi-Fi network.

### Demo logins

| Role         | Username       | Password  |
|--------------|----------------|-----------|
| Admin        | `admin`        | `admin123`|
| Storekeeper  | `storekeeper`  | `store123`|
| Cook         | `cook`         | `cook123` |
| Accountant   | `accountant`   | `acc123`  |

## Architecture

```
lib/
  main.dart / app.dart           entry + MaterialApp.router
  core/
    config.dart                  API_BASE dart-define
    theme.dart                   emerald green theme
    api.dart                     Dio client + providers
    auth.dart                    login/logout/session state
    token_storage.dart           JWT in flutter_secure_storage
    router.dart                  go_router route table
    sync.dart                    SyncService + sync status provider
    data_providers.dart          Drift-backed list providers
    widgets.dart                 AppScaffold, SyncBanner, StatCard…
  data/
    local/database.dart          Drift schema (mess_manager.db)
    local/db_helpers.dart        generic query/upsert + stock math
    remote/*_api.dart            per-domain REST clients (docs/API.md)
    remote/refresh.dart          API → Drift refresh helpers
    repositories/repository.dart offline-first write ops + sync enqueue
  features/
    auth/      splash + login
    home/      dashboard (period toggle, stats, quick actions, alerts)
    stock/     list, detail (ledger + receive/issue/waste), add/edit item
    purchases/ list, new (multi-item, live totals), detail + payments
    meals/     plans/recipes/history, recipe editor, prepare, complete
    ops/       issues, wastage, verification, transfers, shopping list
    finance/   expenses, budgets
    more/      suppliers, reports, users, notifications, audit,
               settings, sync queue, logout
```

### Offline-first rules

- All reads: Drift (`customSelect`/`customStatement` over the schema).
- All writes: local insert + row in `sync_queue` `{key(uuid), op, payload,
  status, attempts, last_error, created_at}`.
- `SyncService` (started after login) watches connectivity; when online it
  POSTs `/api/sync/push` in batches of ≤100 ops, marks results, then GETs
  `/api/sync/pull?since=` and bulk-upserts into Drift.
- Local stock math mirrors the server sign rules
  (`purchase_receive/return/transfer_in/opening +`;
  `meal_issue/manual_issue/wastage/transfer_out −`; `adjustment` signed)
  so balances stay accurate offline. Server stays authoritative on sync.
- All created entities use client-generated UUIDs → idempotent creates.

### Sync ops used

`item.create`, `supplier.create`, `purchase.create`, `payment.create`,
`issue.create`, `wastage.create`, `adjustment.request`,
`adjustment.decide`, `transfer.create`, `transfer.complete`,
`meal_plan.create`, `recipe.create`, `meal.issue`, `meal.complete`,
`expense.create` — matching `docs/API.md`.

## Android notes

- `AndroidManifest.xml` has `INTERNET` permission and
  `usesCleartextTraffic="true"` for dev HTTP. **For production**, set it to
  `false` and serve the API over HTTPS.
- App icons: drop PNGs into `android/app/src/main/res/mipmap-*/` or use
  `flutter_launcher_icons`; the manifest already references
  `@mipmap/ic_launcher`.

## Known limitations

- Budgets have no sync op in the API contract — `PUT /api/budgets/:month`
  is called directly when online; offline changes are local-only.
- Item/recipe edits are applied locally (no update op exists); the server
  copy is refreshed on the next sync pull.
- Ad-hoc quick receive on the item detail screen is recorded as a
  supplier-less purchase so it syncs correctly.
- `flutter analyze`/`build_runner` could not be run in the build
  environment — run `dart run build_runner build` before first run.
