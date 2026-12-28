-- Initial schema for mess-manager sync
-- Based on actual SQLite schema from db.ts
-- No foreign key constraints - app handles referential integrity
-- Permissive RLS for sync operations

-- Enable UUID extension
create extension if not exists "uuid-ossp";

-- Create sequence for server_seq
create sequence if not exists sync_seq;

-- Function to stamp server_seq on insert/update
create or replace function stamp_sync_seq()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.server_seq := nextval('sync_seq');
  return new;
end;
$$;

-- ============================================================================
-- Core tables
-- ============================================================================

create table if not exists categories (
  id uuid primary key default gen_random_uuid(),
  type text default 'item',
  name text,
  name_ur text,
  created_at text,
  updated_at text,
  mess_code text,
  deleted_at timestamptz,
  server_seq bigint
);

create table if not exists units (
  id uuid primary key default gen_random_uuid(),
  code text,
  name text,
  name_ur text,
  base_unit text,
  conversion_factor double precision default 1,
  created_at text,
  updated_at text,
  mess_code text,
  deleted_at timestamptz,
  server_seq bigint
);

create table if not exists warehouses (
  id uuid primary key default gen_random_uuid(),
  name text,
  name_ur text,
  is_active integer default 1,
  created_at text,
  updated_at text,
  mess_code text,
  deleted_at timestamptz,
  server_seq bigint
);

create table if not exists items (
  id uuid primary key default gen_random_uuid(),
  name text,
  name_ur text,
  category_id uuid,
  unit_id uuid,
  min_stock double precision default 0,
  preferred_stock double precision default 0,
  storage_location text,
  expiry_date text,
  notes text,
  pack_factor double precision default 1,
  pack_label text,
  image_uri text,
  is_active integer default 1,
  created_at text,
  mess_code text,
  deleted_at timestamptz,
  server_seq bigint
);

-- ============================================================================
-- Stock tables
-- ============================================================================

create table if not exists stock_balances (
  item_id uuid not null,
  warehouse_id uuid not null,
  qty double precision default 0,
  updated_at text,
  primary key (item_id, warehouse_id)
);

create table if not exists stock_movements (
  id uuid primary key default gen_random_uuid(),
  item_id uuid,
  warehouse_id uuid,
  type text,
  qty double precision,
  ref_type text,
  ref_id uuid,
  note text,
  occurred_at text,
  created_at text,
  updated_at text,
  mess_code text,
  deleted_at timestamptz,
  server_seq bigint
);

create index if not exists sm_item_idx on stock_movements(item_id, occurred_at desc);
create index if not exists sm_ref_idx on stock_movements(ref_type, ref_id);
create index if not exists sm_date_idx on stock_movements(occurred_at desc);

create table if not exists receipts (
  id uuid primary key default gen_random_uuid(),
  receipt_no text,
  received_from text,
  receipt_type text,
  received_at text,
  notes text,
  created_at text,
  mess_code text,
  deleted_at timestamptz,
  server_seq bigint
);

create table if not exists receipt_items (
  id uuid primary key default gen_random_uuid(),
  receipt_id uuid,
  item_id uuid,
  qty double precision,
  mess_code text,
  deleted_at timestamptz,
  server_seq bigint
);

create index if not exists ri_receipt_idx on receipt_items(receipt_id);

create table if not exists stock_issues (
  id uuid primary key default gen_random_uuid(),
  warehouse_id uuid,
  purpose text,
  issued_to text,
  issued_by text,
  issued_at text,
  note text,
  created_at text,
  mess_code text,
  deleted_at timestamptz,
  server_seq bigint
);

create table if not exists stock_issue_items (
  id uuid primary key default gen_random_uuid(),
  issue_id uuid,
  item_id uuid,
  qty double precision,
  mess_code text,
  deleted_at timestamptz,
  server_seq bigint
);

create index if not exists sii_issue_idx on stock_issue_items(issue_id);

create table if not exists wastage (
  id uuid primary key default gen_random_uuid(),
  item_id uuid,
  warehouse_id uuid,
  qty double precision,
  reason text,
  wastage_date text,
  meal_id uuid,
  created_at text,
  mess_code text,
  deleted_at timestamptz,
  server_seq bigint
);

create table if not exists stock_adjustments (
  id uuid primary key default gen_random_uuid(),
  item_id uuid,
  warehouse_id uuid,
  system_qty double precision,
  actual_qty double precision,
  difference double precision,
  reason text,
  created_at text,
  mess_code text,
  deleted_at timestamptz,
  server_seq bigint
);

create table if not exists stock_transfers (
  id uuid primary key default gen_random_uuid(),
  item_id uuid,
  from_warehouse_id uuid,
  to_warehouse_id uuid,
  qty double precision,
  note text,
  created_at text,
  completed_at text,
  mess_code text,
  deleted_at timestamptz,
  server_seq bigint
);

-- ============================================================================
-- Recipe and menu tables
-- ============================================================================

create table if not exists recipes (
  id uuid primary key default gen_random_uuid(),
  name text,
  name_ur text,
  meal_type text,
  base_servings double precision default 1,
  instructions text,
  notes text,
  image_uri text,
  is_active integer default 1,
  created_at text,
  updated_at text,
  mess_code text,
  deleted_at timestamptz,
  server_seq bigint
);

create table if not exists recipe_ingredients (
  id uuid primary key default gen_random_uuid(),
  recipe_id uuid,
  item_id uuid,
  qty double precision,
  created_at text,
  updated_at text,
  mess_code text,
  deleted_at timestamptz,
  server_seq bigint
);

create index if not exists rci_recipe_idx on recipe_ingredients(recipe_id);

create table if not exists meal_plans (
  id uuid primary key default gen_random_uuid(),
  meal_date text,
  meal_type text,
  expected_people integer,
  notes text,
  status text default 'planned',
  created_at text,
  updated_at text,
  mess_code text,
  deleted_at timestamptz,
  server_seq bigint
);

create table if not exists meal_plan_dishes (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid,
  recipe_id uuid,
  custom_name text,
  sort_order integer default 0,
  created_at text,
  updated_at text,
  mess_code text,
  deleted_at timestamptz,
  server_seq bigint
);

create index if not exists mpd_plan_idx on meal_plan_dishes(plan_id);

create table if not exists weekly_menu_templates (
  id uuid primary key default gen_random_uuid(),
  name text,
  is_active integer default 1,
  created_at text,
  updated_at text,
  mess_code text,
  deleted_at timestamptz,
  server_seq bigint
);

create table if not exists weekly_menu_template_meals (
  id uuid primary key default gen_random_uuid(),
  template_id uuid,
  day_of_week integer,
  meal_type text,
  expected_people integer default 100,
  notes text,
  created_at text,
  updated_at text,
  mess_code text,
  deleted_at timestamptz,
  server_seq bigint,
  unique(template_id, day_of_week, meal_type)
);

create table if not exists weekly_menu_template_dishes (
  id uuid primary key default gen_random_uuid(),
  template_meal_id uuid,
  recipe_id uuid,
  custom_name text,
  sort_order integer default 0,
  created_at text,
  updated_at text,
  mess_code text,
  deleted_at timestamptz,
  server_seq bigint
);

create index if not exists wmt_template_idx on weekly_menu_template_meals(template_id);
create index if not exists wmt_dish_idx on weekly_menu_template_dishes(template_meal_id);

create table if not exists meal_plan_overrides (
  id uuid primary key default gen_random_uuid(),
  mess_code text,
  meal_date text,
  meal_type text,
  is_override integer default 1,
  notes text,
  created_at text,
  updated_at text,
  deleted_at timestamptz,
  server_seq bigint,
  unique(mess_code, meal_date, meal_type)
);

create index if not exists mpo_date_idx on meal_plan_overrides(meal_date);

-- ============================================================================
-- Meal execution tables
-- ============================================================================

create table if not exists meals (
  id uuid primary key default gen_random_uuid(),
  meal_plan_id uuid,
  name text,
  meal_date text,
  meal_type text,
  planned_servings integer,
  actual_servings integer,
  status text,
  cook_name text,
  notes text,
  created_at text,
  completed_at text,
  mess_code text,
  deleted_at timestamptz,
  server_seq bigint
);

create table if not exists meal_dishes (
  id uuid primary key default gen_random_uuid(),
  meal_id uuid,
  recipe_id uuid,
  custom_name text,
  sort_order integer default 0,
  mess_code text,
  deleted_at timestamptz,
  server_seq bigint
);

create table if not exists meal_consumptions (
  id uuid primary key default gen_random_uuid(),
  meal_id uuid,
  item_id uuid,
  qty double precision,
  mess_code text,
  deleted_at timestamptz,
  server_seq bigint
);

create table if not exists meal_returns (
  id uuid primary key default gen_random_uuid(),
  meal_id uuid,
  item_id uuid,
  qty double precision,
  mess_code text,
  deleted_at timestamptz,
  server_seq bigint
);

-- ============================================================================
-- Notes table
-- ============================================================================

create table if not exists notes (
  id uuid primary key default gen_random_uuid(),
  title text,
  body text,
  category text,
  priority text default 'normal',
  pinned integer default 0,
  done integer default 0,
  item_id uuid,
  ref_type text,
  ref_id uuid,
  reminder_at text,
  photo_uri text,
  created_at text,
  updated_at text,
  mess_code text,
  deleted_at timestamptz,
  server_seq bigint
);

create index if not exists notes_created_idx on notes(created_at desc);

-- ============================================================================
-- Device tracking table
-- ============================================================================

create table if not exists mess_devices (
  id uuid primary key default gen_random_uuid(),
  mess_code text not null,
  device_id text not null,
  device_name text,
  last_sync_at timestamptz,
  created_at timestamptz default now(),
  unique(mess_code, device_id)
);

-- ============================================================================
-- Triggers for server_seq on all synced tables
-- ============================================================================

do $$ 
declare
  t text;
begin
  foreach t in array array[
    'categories', 'units', 'warehouses', 'items', 'recipes', 'recipe_ingredients',
    'weekly_menu_templates', 'weekly_menu_template_meals', 'weekly_menu_template_dishes',
    'meal_plans', 'meal_plan_dishes', 'meal_plan_overrides',
    'receipts', 'receipt_items', 'stock_issues', 'stock_issue_items', 'stock_movements',
    'wastage', 'stock_adjustments', 'stock_transfers',
    'meals', 'meal_dishes', 'meal_consumptions', 'meal_returns', 'notes'
  ] loop
    execute format('
      drop trigger if exists sync_stamp_%I on public.%I;
      create trigger sync_stamp_%I
      before insert or update on public.%I
      for each row execute function stamp_sync_seq()
    ', t, t, t, t);
  end loop;
end $$;

-- ============================================================================
-- RLS Policies (permissive for sync)
-- ============================================================================

-- Enable RLS on all synced tables
do $$
declare
  t text;
begin
  foreach t in array array[
    'categories', 'units', 'warehouses', 'items', 'recipes', 'recipe_ingredients',
    'weekly_menu_templates', 'weekly_menu_template_meals', 'weekly_menu_template_dishes',
    'meal_plans', 'meal_plan_dishes', 'meal_plan_overrides',
    'receipts', 'receipt_items', 'stock_issues', 'stock_issue_items', 'stock_movements',
    'wastage', 'stock_adjustments', 'stock_transfers',
    'meals', 'meal_dishes', 'meal_consumptions', 'meal_returns', 'notes'
  ] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- Permissive policies for all tables (mess_code filtering in app)
do $$
declare
  t text;
begin
  foreach t in array array[
    'categories', 'units', 'warehouses', 'items', 'recipes', 'recipe_ingredients',
    'weekly_menu_templates', 'weekly_menu_template_meals', 'weekly_menu_template_dishes',
    'meal_plans', 'meal_plan_dishes', 'meal_plan_overrides',
    'receipts', 'receipt_items', 'stock_issues', 'stock_issue_items', 'stock_movements',
    'wastage', 'stock_adjustments', 'stock_transfers',
    'meals', 'meal_dishes', 'meal_consumptions', 'meal_returns', 'notes'
  ] loop
    execute format('
      drop policy if exists "Enable all access" on public.%I;
      create policy "Enable all access" on public.%I
      for all using (true) with check (true)
    ', t, t);
  end loop;
end $$;

-- RLS for mess_devices
alter table public.mess_devices enable row level security;
drop policy if exists "Enable all access on mess_devices" on public.mess_devices;
create policy "Enable all access on mess_devices" on public.mess_devices
for all using (true) with check (true);

-- ============================================================================
-- Notify schema reload
-- ============================================================================

notify pgrst, 'reload schema';
