# Mess Manager — API Contract (v1)

Base URL: `NEXT_PUBLIC_API_URL` / mobile `API_BASE` — default `http://localhost:4000`.
All endpoints under `/api`. Auth: `Authorization: Bearer <jwt>` (except `/api/auth/login`, `/api/health`).

## Auth
- `POST /api/auth/login` `{username, password}` → `{token, user, org}`
- `GET /api/auth/me` → `{user, org}`
- `GET/POST /api/users`, `PATCH /api/users/:id` (admin)

## Catalog
- `GET /api/categories?type=item|expense` · `POST /api/categories`
- `GET /api/units` (global + org) · `POST /api/units`
- `GET/POST /api/warehouses`
- `GET /api/items?q=&category_id=&warehouse_id=` → items with `qty`, `avg_cost`, `stock_value`, `unit_code`, `category_name`
- `POST /api/items` `{name, name_ur?, category_id?, unit_id?, min_stock?, storage_location?, warehouse_id?, tracks_expiry?}
- `GET /api/items/:id` → `{item, balances[], movements[]}`
- `PATCH /api/items/:id`

## Stock
- `GET /api/stock/balances?warehouse_id=` → per item+warehouse qty, avg_cost, stock_value
- `GET /api/stock/movements?item_id=&warehouse_id=&type=&from=&to=&limit=`
- `GET /api/stock/low` → items at/below min stock with status `low|out`
- `GET /api/stock/valuation` → `{total_value, item_count}`
- `GET /api/stock/shopping-list` → suggested purchases `{buy_qty, last_price, est_cost}`

## Suppliers & Purchases
- `GET/POST /api/suppliers` · `GET /api/suppliers/:id` → `{supplier, purchases, payments, price_history}`
- `POST /api/purchases` `{id(uuid), invoice_no, supplier_id?, purchase_date?, transport?, discount?, amount_paid?, payment_method?, notes?, warehouse_id?, items:[{item_id, qty, unit_price, unit_id?, expiry_date?}]}` → updates stock, batches, avg cost. Idempotent by `id`.
- `GET /api/purchases?from=&to=&supplier_id=&status=` · `GET /api/purchases/:id` → `{purchase, items, payments}`
- `POST /api/supplier-payments` `{id, supplier_id, purchase_id?, amount, method, paid_at?, note?}`
- `GET /api/supplier-payments`

## Operations
- `POST /api/issues` `{id, warehouse_id, purpose, recipient?, issued_at?, items:[{item_id, qty}]}`
- `GET /api/issues`
- `POST /api/wastage` `{id, item_id, warehouse_id, qty, reason?, wastage_date?}`
- `GET /api/wastage`
- `POST /api/adjustments` `{id, item_id, warehouse_id, actual_qty, reason?}` → pending
- `GET /api/adjustments?status=` · `POST /api/adjustments/:id/decision` `{approve: bool}` (admin)
- `POST /api/transfers` `{id, item_id, from_warehouse_id, to_warehouse_id, qty, note?}`
- `GET /api/transfers` · `POST /api/transfers/:id/complete`

## Meals
- `GET /api/recipes` (includes `ingredients[]`) · `POST /api/recipes` `{name, name_ur?, meal_type?, base_servings?, ingredients:[{item_id, qty}]}` · `PATCH /api/recipes/:id`
- `POST /api/meals/calculate` `{recipe_id, servings, warehouse_id?}` → scaled ingredients + cost estimate (no stock change)
- `GET/POST /api/meal-plans` · `PATCH /api/meal-plans/:id` `{status}`
- `POST /api/meals` `{id, name, meal_date, meal_type, planned_servings, recipe_id?, meal_plan_id?, warehouse_id, cook_name?, cooking_expense?, ingredients?[{item_id,qty}]}` → issues stock (meal_issue movements). If `ingredients` omitted and `recipe_id` given, auto-scaled from recipe.
- `POST /api/meals/:id/complete` `{actual_servings?, returns?[{item_id,qty,unit_cost?}], waste_qty?, waste_cost?, cooking_expense?}`
- `GET /api/meals?from=&to=&status=` (includes `ingredients`, `returns`) · `GET /api/meals/:id`

## Finance
- `POST /api/expenses` `{id, category_id?, amount, expense_date?, method?, description?, receipt_url?}`
- `GET /api/expenses?from=&to=` · `GET /api/expenses/summary?from=&to=`
- `GET /api/budgets` · `PUT /api/budgets/:month(YYYY-MM)` `{amount}` · `GET /api/budgets/status?month=`

## Reports
- `GET /api/dashboard?period=daily|weekly|monthly`
- `GET /api/reports/daily-register?date=`
- `GET /api/reports/meal-analytics?month=YYYY-MM`
- `GET /api/reports/expenses?month=` · `/api/reports/purchases?from=&to=`
- `GET /api/reports/supplier-balances` · `/api/reports/wastage?from=&to=`
- `GET /api/reports/price-history/:itemId` · `/api/reports/stock-audit?status=&from=&to=`

## Admin
- `GET /api/notifications` · `POST /api/notifications/:id/read` · `POST /api/notifications/generate` (admin)
- `GET /api/audit-logs` (admin/auditor)
- `GET/PUT /api/settings`

## Sync (offline-first)
- `POST /api/sync/push` `{device_id, ops:[{key, op, payload}]}` → `{results:[{key,op,status:applied|duplicate|failed,error?}]}`
  Ops: `purchase.create, payment.create, issue.create, wastage.create, adjustment.request, adjustment.decide, transfer.create, transfer.complete, meal.issue, meal.complete, expense.create, item.create, supplier.create, recipe.create, meal_plan.create`
- `GET /api/sync/pull?since=<iso>` → `{synced_at, data:{...all tables...}}`
  Returns 27 tables incl. `recipe_ingredients`, `stock_batches`, `audit_logs`.
  Mutable tables are filtered by `coalesce(updated_at, created_at)` so updates
  (meal completion, payment status, approvals) propagate — upsert by primary
  key; `stock_balances` is always returned in full.

## Roles
`admin` > `storekeeper` > `cook` > `accountant` > `auditor` (read-only). Server enforces per-route.

## Conventions
- All entity IDs are client-generatable UUIDs → idempotent creates.
- Money/qty are numeric; quantities in item base unit (kg/L/pcs).
- `stock_movements` is the ledger; balances are derived server-side.
- Dates: `YYYY-MM-DD`; timestamps ISO-8601.
