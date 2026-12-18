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

Local build (requires JDK 17+ and Android SDK):

```bash
JAVA_HOME="C:\Program Files\Android\Android Studio\jbr" \
ANDROID_HOME="$LOCALAPPDATA/Android/Sdk" \
npx expo run:android --variant release
```

The produced APK is at `android/app/build/outputs/apk/release/`.

> Note: on this machine the local Gradle build currently fails in the
> react-native-screens/expo-modules-core C++ link step (`std::__ndk1` symbols
> unresolved) — an NDK/CMake toolchain issue in the local SDK, not app code.
> The reliable path is a cloud build:

```bash
npx eas-cli@latest build --platform android --profile preview
```

(EAS needs a free Expo account; no `eas.json` is required for a preview APK —
add one with `"preview": {"android": {"buildType": "apk"}}` if prompted.)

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
