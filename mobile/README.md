# Mess Manager — Mobile App

Offline-first ration & meal manager for mosques, hostels and messes (React Native + Expo).
**No server, no account, no internet required** — everything lives in on-device SQLite.
Designed for storekeepers, cooks and mess managers with little technical knowledge:
quantity-based stock, recipes with automatic ingredient scaling, meal planning,
notes & reminders, quantity reports, local backup/restore, and optional PIN lock.

## Requirements

- Node.js 18+ and npm
- Expo Go app (Android/iOS) **or** a development build (`npx expo run:android`)

## Setup

```bash
cd mobile
npm install
npx expo start
```

Scan the QR code with Expo Go, or press `a` for an Android emulator.

### Android emulator + Expo Go (verified workflow)

```bash
adb reverse tcp:8081 tcp:8081   # device -> Metro
adb shell am start -a android.intent.action.VIEW -d "exp://localhost:8081"
```

The app needs **no API server** — it is fully self-contained.

## Building a standalone APK

Local build works, but this machine needed three environment fixes (all
already applied — see notes below):

```bash
JAVA_HOME="C:\Program Files\Android\Android Studio\jbr" \
ANDROID_HOME="C:\AndroidSDK" \
cd android && ./gradlew app:assembleRelease
```

The produced APK is at `android/app/build/outputs/apk/release/app-release.apk`.

### Local-build fixes applied on this machine

1. **SDK junction**: `C:\AndroidSDK` → `%LOCALAPPDATA%\Android\Sdk`.
   The Windows username contains a space ("Abu Bakar"), which made CMake
   emit 8.3 short paths (`CLANG_~1.EXE`) for the NDK compiler. clang decides
   C vs C++ driver mode from argv[0], so `CLANG_~1.EXE` was treated as the C
   driver and never linked libc++ (`std::__ndk1` undefined symbols). A
   space-free SDK path fixes this.
2. **NDK toolchain**: `ndk/27.1.12297006/build/cmake/android.toolchain.cmake`
   was patched to default `ANDROID_USE_LEGACY_TOOLCHAIN_FILE` to `false`
   (backup: `android.toolchain.cmake.bak`), so CMake's Android-Common module
   applies `-stdlib=libc++` instead of relying on the legacy flag path.
3. **Ninja 1.12.1**: copied over `cmake/*/bin/ninja.exe` in the SDK — the
   bundled 1.10.2 fails on object paths >260 chars (long-path support).
4. **Build from a space/short path**: the project was copied to `C:\proj\mobile`
   (no spaces, short root) because the username path also produced over-long
   mirrored object paths under `node_modules/**/.cxx`. Re-copy after changes:
   `robocopy <mobile> C:\proj\mobile /E /XD .git .cxx .gradle`

Alternative: cloud build (needs a free Expo account):

```bash
npx eas-cli@latest build --platform android --profile preview
```

## Architecture

```
App.tsx                  navigators (bottom tabs + native stack), PIN lock gate
src/
  db.ts                  expo-sqlite schema, stock math, all data-access helpers
  hooks.ts               useQuery — reactive SQLite queries
  i18n.tsx               English / Urdu strings + RTL switching
  theme.ts               colors, quantity/date formatting
  components.tsx         shared UI kit (big buttons, cards, pickers, badges)
  LockScreen.tsx         optional local PIN lock (expo-secure-store)
  screens/
    HomeScreen           dashboard: stock stats, today's menu, alerts, notes
    StockScreens         items list/detail/add/edit/archive, categories
    OpsScreens           receive, issue, wastage, verification, transfers,
                         shopping list
    ActivityScreens      chronological movement feed + filters
    MealsScreens         dish/recipe builder, meal planner (daily/weekly),
                         prepare & scale, meal history
    NotesScreens         notes, priorities, reminders
    SettingsScreens      profile, language, PIN, categories, units,
                         locations, backup/restore, reset, sample data
    ReportScreens        quantity reports + CSV export
```

### Data model (all local, all quantity-based — no money)

- **`stock_movements` is the ledger.** Every receive / issue / meal issue /
  return / wastage / adjustment writes a signed movement;
  `stock_balances` is a transactional projection updated inside the same
  `BEGIN IMMEDIATE … COMMIT` transaction (`src/db.ts`). Insufficient stock is
  rejected before the write.
- **Recipes** (`recipes` + `recipe_ingredients`) store ingredient quantities for
  `base_servings`; the meal screen scales them to the expected headcount and
  shows required-vs-available per ingredient before issuing.
- **Meal plans** (`meal_plans` + `meal_plan_dishes`) support multiple dishes per
  meal per day; **`meals` + `meal_dishes` + `meal_consumptions`** record what
  was actually cooked and deducted.
- **Notes/reminders** live in `notes` (with optional `reminder_at`).
- **Settings** (mess name EN/UR, default people, language) live in `app_settings`.
- Old synced installs are migrated in place (`user_version` 1 → 2): purchases
  become receipts, legacy meals/recipes/notes are preserved, and financial
  tables/columns are dropped.

### Backup & restore

Settings → Backup & Restore exports the whole database as a plain JSON file
(`mess-backup-YYYY-MM-DD.json`) via the Android share sheet, and restores it
with a file picker. Keep backups on Drive/USB/another device.

### Design notes

Emerald green (#087A40 / #04552D), off-white background, white rounded cards,
orange = low stock, red = out of stock. Large touch targets, plain-language
labels, English + اردو (full RTL) for non-technical mess staff.
