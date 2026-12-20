# Mess Manager — Use Cases

A simple guide to everything this app does, written for the people who will
actually use it: storekeepers, cooks, and mess managers.

---

## 1. Daily Stock Management

### "What ration do we have left?"
- Open the **Stock** tab to see every item (rice, daal, oil, chicken, spices…)
- Each item shows its **current quantity** and unit (kg, litre, packet…)
- Items running low or finished show a **red/orange badge**
- Search by name or filter by category (Grains, Dairy, Meat, Spices…)

### "New ration arrived"
- Tap **Receive Stock** on Home (or Stock tab)
- Enter who it came from (market, donation, someone returning stock)
- Add each item and quantity — one receipt can have many items
- Stock counts update instantly; the entry appears in **Activity**

### "We used stock for something"
- Tap **Use Stock**
- Pick the purpose: general use, guests, event, staff, donation, damaged, expired, wastage
- Record who issued it and who received it
- Quantities go down automatically

### "Something spoiled or expired"
- Record it under **Use Stock → Wastage** or the dedicated wastage entry
- The system keeps the history so you can see patterns later

---

## 2. Meal Planning & Cooking

### "What are we cooking today / this week?"
- **Meals → Meal Planner**: plan day-by-day (breakfast, lunch, dinner)
- A meal can have **multiple dishes** (e.g., Pulao + Daal + Roti)
- Switch between **daily view** and **weekly view**
- Copy yesterday's or last week's menu to save time

### "Create a new dish / recipe"
- **Meals → Menu Builder**: give the dish a name (English + اردو)
- Set base servings and list ingredients with quantities
- Add cooking instructions
- The dish is now available for any meal plan

### "Cook for 50 people — how much of each ingredient?"
- **Meals → Prepare Meal**
- Pick the planned meal (or cook ad-hoc)
- Enter expected people count
- The app **automatically scales every ingredient** and shows:
  - **Required** vs **Available** quantity for each item
- If stock is short, you'll see a warning
- Tap **Confirm & Issue Ingredients** → stock is deducted automatically,
  the meal is recorded in history

### "What did we cook last week?"
- **Meals → Meal History**: every meal with date, dishes, servings, cook name

---

## 3. Notes & Reminders

- **Notes tab** or the **Add Note** quick action on Home
- Write reminders like "Order rice before Friday" or "Generator repair"
- Set a **priority**, **category**, and optional **due date**
- Notes appear on the Home dashboard so nothing is forgotten
- Link a note to a specific stock item if needed

---

## 4. Activity History (the digital register)

- **Activity tab** = the automatic ration register
- Every receipt, issue, meal, return, wastage, and adjustment is logged
- Shows: item, quantity (+/−), who/what/where, and when
- Filter by type (Received, Used, Meal, Returned, Wastage…) or date
  (Today, Yesterday, 7 days, This month, All time)
- Replaces the handwritten register — nothing gets lost

---

## 5. Reports

- **Settings → Reports**
- **Current Inventory**: what's in stock right now
- **Daily Ration Register**: what came in and went out per day
- **Incoming Stock**: receipts over a period
- Export any report as **CSV** (opens in Excel / Google Sheets)

---

## 6. Backup & Safety

- **Settings → Backup & Restore → Create Backup**
- Saves the entire database as a JSON file via the share sheet
  (send to Drive, WhatsApp, USB, email…)
- **Restore Backup** brings everything back on this or another phone
- Recommended: take a backup weekly and before big changes

---

## 7. Language & Accessibility

- **Settings → Language**: English or اردو
- Urdu mode switches the whole app to **right-to-left** layout
- Stock items and dishes can have **both English and Urdu names**
- Optional **PIN lock** in Settings so only authorized people open the app

---

## 8. Setup & Management (Settings)

- **Mess name** in English and اردو
- **Default people count** for meal planning
- Manage **categories**, **units** (kg, litre, packet, dozen…), and
  **storage locations** (Main Store, Kitchen, Cold Room…)
- **Load Sample Data** for trying the app (only works when empty)
- **Reset App Data** erases everything (asks for confirmation)

---

## Real-life scenarios

| Situation | What you do |
|---|---|
| Storekeeper arrives in the morning | Open Stock tab → check what's low → note it |
| Truck delivers rice and oil | Receive Stock → add items & quantities → done |
| Cook asks "can we make pulao for 80?" | Meals → Prepare Meal → see required vs available instantly |
| Meal is cooked | Confirm & Issue → ingredients deducted automatically |
| Someone asks "how much chicken did we use this week?" | Activity tab → filter "Meal" / "7 days" |
| Rice bag torn / expired | Use Stock → Wastage → record quantity |
| Manager wants monthly report | Settings → Reports → export CSV |
| Phone is lost / replaced | Restore from the backup JSON file |
| No internet at the mosque | Doesn't matter — the app never needs internet |

---

## What the app does NOT do (by design)

- No money/prices/accounts — it's purely **quantity-based**
- No internet/login required — works in airplane mode
- No automatic sync between phones yet (use Backup/Restore to move data)
