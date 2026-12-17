-- Mess Manager — initial schema (Neon Postgres / any Postgres 15+)
-- Multi-tenant: every business row is scoped by organization_id.
-- Stock truth = stock_movements; stock_balances is a maintained projection.

-- gen_random_uuid() is built into Postgres 13+ (no extension needed)

create type user_role as enum ('admin','storekeeper','cook','accountant','auditor');
create type category_type as enum ('item','expense');
create type warehouse_type as enum ('store','kitchen','other');
create type movement_type as enum
  ('purchase_receive','meal_issue','manual_issue','return','wastage','adjustment','transfer_out','transfer_in','opening');
create type purchase_status as enum ('unpaid','partial','paid','cancelled');
create type payment_method as enum ('cash','bank_transfer','cheque','card','other');
create type meal_status as enum ('planned','preparing','completed','cancelled');
create type plan_status as enum ('planned','preparing','completed','cancelled');
create type adjustment_status as enum ('pending','approved','rejected');
create type transfer_status as enum ('pending','approved','completed','cancelled');

-- ============ ORGANIZATION & USERS ============

create table organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  currency text not null default 'PKR',
  locale text not null default 'en',
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table users (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  username text not null,
  email text,
  password_hash text not null,
  display_name text not null,
  role user_role not null default 'storekeeper',
  pin_hash text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (org_id, username)
);
create index users_org_idx on users(org_id);

-- ============ CATALOG ============

create table categories (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  type category_type not null,
  name text not null,
  name_ur text,
  parent_id uuid references categories(id) on delete set null,
  unique (org_id, type, name)
);

create table units (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references organizations(id) on delete cascade, -- null = global default
  code text not null,          -- kg, g, l, ml, pcs, dozen, pkt, bag, carton
  name text not null,
  name_ur text,
  base_unit text,              -- canonical unit this converts to (null = is base)
  conversion_factor numeric,   -- qty_in_base = qty * factor (e.g. bag=50 kg)
  unique (org_id, code)
);

create table warehouses (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  name text not null,
  name_ur text,
  type warehouse_type not null default 'store',
  is_active boolean not null default true
);

create table items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  name text not null,
  name_ur text,
  category_id uuid references categories(id) on delete set null,
  unit_id uuid references units(id),
  min_stock numeric not null default 0,
  storage_location text,
  warehouse_id uuid references warehouses(id),
  image_url text,
  tracks_expiry boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create index items_org_idx on items(org_id);
create index items_name_idx on items(org_id, lower(name));

-- ============ STOCK ============

create table stock_balances (
  item_id uuid not null references items(id) on delete cascade,
  warehouse_id uuid not null references warehouses(id) on delete cascade,
  qty numeric not null default 0,       -- in item's base unit
  avg_cost numeric not null default 0,  -- weighted average unit cost
  updated_at timestamptz not null default now(),
  primary key (item_id, warehouse_id)
);

create table stock_movements (
  id uuid primary key,                  -- client-generated UUID (idempotency)
  org_id uuid not null references organizations(id) on delete cascade,
  item_id uuid not null references items(id),
  warehouse_id uuid not null references warehouses(id),
  type movement_type not null,
  qty numeric not null,                 -- signed: +in / -out
  unit_cost numeric,                    -- cost per unit at time of movement
  ref_type text,                       -- purchase|meal|issue|adjustment|transfer|wastage
  ref_id uuid,
  note text,
  user_id uuid references users(id),
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index sm_item_idx on stock_movements(item_id, occurred_at desc);
create index sm_org_idx on stock_movements(org_id, occurred_at desc);

create table stock_batches (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  item_id uuid not null references items(id) on delete cascade,
  warehouse_id uuid not null references warehouses(id),
  purchase_id uuid,
  qty_received numeric not null,
  qty_remaining numeric not null,
  unit_cost numeric not null,
  expiry_date date,
  received_at timestamptz not null default now()
);
create index batches_fefo_idx on stock_batches(item_id, warehouse_id, expiry_date nulls last, received_at);

-- ============ SUPPLIERS & PURCHASES ============

create table suppliers (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  name text not null,
  phone text,
  address text,
  notes text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table purchases (
  id uuid primary key,                  -- client-generated UUID
  org_id uuid not null references organizations(id) on delete cascade,
  invoice_no text not null,
  supplier_id uuid references suppliers(id),
  purchase_date date not null default current_date,
  subtotal numeric not null default 0,
  transport numeric not null default 0,
  discount numeric not null default 0,
  total numeric not null default 0,
  amount_paid numeric not null default 0,
  status purchase_status not null default 'unpaid',
  notes text,
  receipt_url text,
  idempotency_key text unique,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  unique (org_id, invoice_no)
);

create table purchase_items (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references purchases(id) on delete cascade,
  item_id uuid not null references items(id),
  qty numeric not null,
  unit_id uuid references units(id),
  unit_price numeric not null,
  total numeric not null,
  batch_id uuid references stock_batches(id)
);
create index pi_purchase_idx on purchase_items(purchase_id);

create table supplier_payments (
  id uuid primary key,                  -- client-generated UUID
  org_id uuid not null references organizations(id) on delete cascade,
  supplier_id uuid not null references suppliers(id),
  purchase_id uuid references purchases(id),
  amount numeric not null,
  method payment_method not null default 'cash',
  paid_at timestamptz not null default now(),
  note text,
  idempotency_key text unique,
  created_by uuid references users(id),
  created_at timestamptz not null default now()
);
create index sp_supplier_idx on supplier_payments(supplier_id);

-- ============ MEALS ============

create table recipes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  name text not null,
  name_ur text,
  meal_type text,                       -- breakfast|lunch|dinner|tea|snack|event|custom
  base_servings numeric not null default 1,
  notes text,
  is_active boolean not null default true
);

create table recipe_ingredients (
  id uuid primary key default gen_random_uuid(),
  recipe_id uuid not null references recipes(id) on delete cascade,
  item_id uuid not null references items(id),
  qty numeric not null                -- qty for base_servings, in item base unit
);
create index ri_recipe_idx on recipe_ingredients(recipe_id);

create table meal_plans (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  recipe_id uuid references recipes(id) on delete set null,
  custom_name text,
  meal_date date not null,
  meal_type text not null,
  planned_servings integer,
  status plan_status not null default 'planned',
  warehouse_id uuid references warehouses(id),
  created_by uuid references users(id),
  created_at timestamptz not null default now()
);
create index mp_org_date_idx on meal_plans(org_id, meal_date);

create table meals (
  id uuid primary key,                  -- client-generated UUID
  org_id uuid not null references organizations(id) on delete cascade,
  meal_plan_id uuid references meal_plans(id) on delete set null,
  recipe_id uuid references recipes(id),
  name text not null,
  meal_date date not null,
  meal_type text not null default 'lunch',
  planned_servings integer,
  actual_servings integer,
  status meal_status not null default 'preparing',
  cook_name text,
  warehouse_id uuid references warehouses(id),
  cooking_expense numeric not null default 0,
  ingredient_cost numeric not null default 0,
  total_cost numeric not null default 0,
  waste_qty numeric,
  waste_cost numeric,
  idempotency_key text unique,
  created_by uuid references users(id),
  completed_by uuid references users(id),
  completed_at timestamptz,
  created_at timestamptz not null default now()
);
create index meals_org_date_idx on meals(org_id, meal_date desc);

create table meal_consumptions (
  id uuid primary key default gen_random_uuid(),
  meal_id uuid not null references meals(id) on delete cascade,
  item_id uuid not null references items(id),
  qty numeric not null,
  unit_cost numeric not null,
  stock_movement_id uuid references stock_movements(id)
);
create index mc_meal_idx on meal_consumptions(meal_id);

create table meal_returns (
  id uuid primary key default gen_random_uuid(),
  meal_id uuid not null references meals(id) on delete cascade,
  item_id uuid not null references items(id),
  qty numeric not null,
  unit_cost numeric not null,
  stock_movement_id uuid references stock_movements(id)
);

-- ============ OTHER OPERATIONS ============

create table stock_issues (
  id uuid primary key,                  -- client UUID
  org_id uuid not null references organizations(id) on delete cascade,
  warehouse_id uuid not null references warehouses(id),
  purpose text not null,
  recipient text,
  issued_by uuid references users(id),
  issued_at timestamptz not null default now(),
  note text,
  idempotency_key text unique,
  created_at timestamptz not null default now()
);

create table stock_issue_items (
  id uuid primary key default gen_random_uuid(),
  issue_id uuid not null references stock_issues(id) on delete cascade,
  item_id uuid not null references items(id),
  qty numeric not null,
  stock_movement_id uuid references stock_movements(id)
);

create table stock_adjustments (
  id uuid primary key,                  -- client UUID
  org_id uuid not null references organizations(id) on delete cascade,
  item_id uuid not null references items(id),
  warehouse_id uuid not null references warehouses(id),
  system_qty numeric not null,
  actual_qty numeric not null,
  difference numeric not null,
  reason text,
  status adjustment_status not null default 'pending',
  requested_by uuid references users(id),
  approved_by uuid references users(id),
  decided_at timestamptz,
  stock_movement_id uuid references stock_movements(id),
  idempotency_key text unique,
  created_at timestamptz not null default now()
);

create table wastage (
  id uuid primary key,                  -- client UUID
  org_id uuid not null references organizations(id) on delete cascade,
  item_id uuid not null references items(id),
  warehouse_id uuid not null references warehouses(id),
  qty numeric not null,
  reason text,
  wastage_date date not null default current_date,
  unit_cost numeric,
  value numeric,
  stock_movement_id uuid references stock_movements(id),
  idempotency_key text unique,
  created_by uuid references users(id),
  created_at timestamptz not null default now()
);

create table stock_transfers (
  id uuid primary key,                  -- client UUID
  org_id uuid not null references organizations(id) on delete cascade,
  item_id uuid not null references items(id),
  from_warehouse_id uuid not null references warehouses(id),
  to_warehouse_id uuid not null references warehouses(id),
  qty numeric not null,
  status transfer_status not null default 'pending',
  note text,
  requested_by uuid references users(id),
  approved_by uuid references users(id),
  idempotency_key text unique,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create table expenses (
  id uuid primary key,                  -- client UUID
  org_id uuid not null references organizations(id) on delete cascade,
  category_id uuid references categories(id),
  amount numeric not null,
  expense_date date not null default current_date,
  method payment_method not null default 'cash',
  description text,
  receipt_url text,
  idempotency_key text unique,
  created_by uuid references users(id),
  created_at timestamptz not null default now()
);
create index exp_org_date_idx on expenses(org_id, expense_date desc);

create table budgets (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  month date not null,                  -- first day of month
  amount numeric not null,
  unique (org_id, month)
);

-- ============ SYSTEM ============

create table notifications (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  user_id uuid references users(id) on delete cascade, -- null = broadcast to org
  type text not null,
  title text not null,
  body text,
  read boolean not null default false,
  created_at timestamptz not null default now()
);
create index notif_user_idx on notifications(user_id, read, created_at desc);

create table audit_logs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  user_id uuid references users(id),
  action text not null,
  entity text not null,
  entity_id uuid,
  payload jsonb,
  created_at timestamptz not null default now()
);
create index audit_org_idx on audit_logs(org_id, created_at desc);

create table sync_queue (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  device_id text not null,
  op text not null,
  payload jsonb not null,
  idempotency_key text not null,
  status text not null default 'pending', -- pending|applied|failed
  error text,
  received_at timestamptz not null default now(),
  applied_at timestamptz,
  unique (device_id, idempotency_key)
);
create index sq_pending_idx on sync_queue(status, received_at);
