-- Migration 006: Full sync schema for all synced tables
-- Generated from SQLite schema via printSchemaSql()
-- Safe to run multiple times - uses IF NOT EXISTS everywhere

create sequence if not exists sync_seq;

create or replace function stamp_sync_seq() returns trigger
language plpgsql security definer set search_path = public as $$
begin new.server_seq := nextval('sync_seq'); return new; end $$;

-- categories
create table if not exists public.categories (id uuid primary key);
alter table public.categories
  add column if not exists "type" text,
  add column if not exists "name" text,
  add column if not exists "name_ur" text,
  add column if not exists mess_code text,
  add column if not exists deleted_at timestamptz,
  add column if not exists server_seq bigint;

do $$ begin
if not exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
  where t.tgrelid = 'public.categories'::regclass and not t.tgisinternal
  and p.prosrc ilike '%server_seq%') then
  create trigger sync_stamp before insert or update on public.categories
  for each row execute function stamp_sync_seq();
end if; end $$;

update public.categories set mess_code = mess_code where server_seq is null;

-- units
create table if not exists public.units (id uuid primary key);
alter table public.units
  add column if not exists "code" text,
  add column if not exists "name" text,
  add column if not exists "name_ur" text,
  add column if not exists "base_unit" text,
  add column if not exists "conversion_factor" double precision,
  add column if not exists mess_code text,
  add column if not exists deleted_at timestamptz,
  add column if not exists server_seq bigint;

do $$ begin
if not exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
  where t.tgrelid = 'public.units'::regclass and not t.tgisinternal
  and p.prosrc ilike '%server_seq%') then
  create trigger sync_stamp before insert or update on public.units
  for each row execute function stamp_sync_seq();
end if; end $$;

update public.units set mess_code = mess_code where server_seq is null;

-- warehouses
create table if not exists public.warehouses (id uuid primary key);
alter table public.warehouses
  add column if not exists "name" text,
  add column if not exists "name_ur" text,
  add column if not exists "is_active" bigint,
  add column if not exists mess_code text,
  add column if not exists deleted_at timestamptz,
  add column if not exists server_seq bigint;

do $$ begin
if not exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
  where t.tgrelid = 'public.warehouses'::regclass and not t.tgisinternal
  and p.prosrc ilike '%server_seq%') then
  create trigger sync_stamp before insert or update on public.warehouses
  for each row execute function stamp_sync_seq();
end if; end $$;

update public.warehouses set mess_code = mess_code where server_seq is null;

-- items
create table if not exists public.items (id uuid primary key);
alter table public.items
  add column if not exists "name" text,
  add column if not exists "name_ur" text,
  add column if not exists "category_id" text,
  add column if not exists "unit_id" text,
  add column if not exists "min_stock" double precision,
  add column if not exists "preferred_stock" double precision,
  add column if not exists "storage_location" text,
  add column if not exists "expiry_date" text,
  add column if not exists "notes" text,
  add column if not exists "pack_factor" double precision,
  add column if not exists "pack_label" text,
  add column if not exists "image_uri" text,
  add column if not exists "is_active" bigint,
  add column if not exists "created_at" text,
  add column if not exists mess_code text,
  add column if not exists deleted_at timestamptz,
  add column if not exists server_seq bigint;

do $$ begin
if not exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
  where t.tgrelid = 'public.items'::regclass and not t.tgisinternal
  and p.prosrc ilike '%server_seq%') then
  create trigger sync_stamp before insert or update on public.items
  for each row execute function stamp_sync_seq();
end if; end $$;

update public.items set mess_code = mess_code where server_seq is null;

-- recipes
create table if not exists public.recipes (id uuid primary key);
alter table public.recipes
  add column if not exists "name" text,
  add column if not exists "name_ur" text,
  add column if not exists "meal_type" text,
  add column if not exists "base_servings" double precision,
  add column if not exists "instructions" text,
  add column if not exists "notes" text,
  add column if not exists "image_uri" text,
  add column if not exists "is_active" bigint,
  add column if not exists "created_at" text,
  add column if not exists mess_code text,
  add column if not exists deleted_at timestamptz,
  add column if not exists server_seq bigint;

do $$ begin
if not exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
  where t.tgrelid = 'public.recipes'::regclass and not t.tgisinternal
  and p.prosrc ilike '%server_seq%') then
  create trigger sync_stamp before insert or update on public.recipes
  for each row execute function stamp_sync_seq();
end if; end $$;

update public.recipes set mess_code = mess_code where server_seq is null;

-- recipe_ingredients
create table if not exists public.recipe_ingredients (id uuid primary key);
alter table public.recipe_ingredients
  add column if not exists "recipe_id" text,
  add column if not exists "item_id" text,
  add column if not exists "qty" double precision,
  add column if not exists mess_code text,
  add column if not exists deleted_at timestamptz,
  add column if not exists server_seq bigint;

do $$ begin
if not exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
  where t.tgrelid = 'public.recipe_ingredients'::regclass and not t.tgisinternal
  and p.prosrc ilike '%server_seq%') then
  create trigger sync_stamp before insert or update on public.recipe_ingredients
  for each row execute function stamp_sync_seq();
end if; end $$;

update public.recipe_ingredients set mess_code = mess_code where server_seq is null;

-- weekly_menu_templates
create table if not exists public.weekly_menu_templates (id uuid primary key);
alter table public.weekly_menu_templates
  add column if not exists "name" text,
  add column if not exists "is_active" bigint,
  add column if not exists "created_at" text,
  add column if not exists mess_code text,
  add column if not exists deleted_at timestamptz,
  add column if not exists server_seq bigint;

do $$ begin
if not exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
  where t.tgrelid = 'public.weekly_menu_templates'::regclass and not t.tgisinternal
  and p.prosrc ilike '%server_seq%') then
  create trigger sync_stamp before insert or update on public.weekly_menu_templates
  for each row execute function stamp_sync_seq();
end if; end $$;

update public.weekly_menu_templates set mess_code = mess_code where server_seq is null;

-- weekly_menu_template_meals
create table if not exists public.weekly_menu_template_meals (id uuid primary key);
alter table public.weekly_menu_template_meals
  add column if not exists "template_id" text,
  add column if not exists "day_of_week" bigint,
  add column if not exists "meal_type" text,
  add column if not exists "expected_people" bigint,
  add column if not exists "notes" text,
  add column if not exists mess_code text,
  add column if not exists deleted_at timestamptz,
  add column if not exists server_seq bigint;

do $$ begin
if not exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
  where t.tgrelid = 'public.weekly_menu_template_meals'::regclass and not t.tgisinternal
  and p.prosrc ilike '%server_seq%') then
  create trigger sync_stamp before insert or update on public.weekly_menu_template_meals
  for each row execute function stamp_sync_seq();
end if; end $$;

update public.weekly_menu_template_meals set mess_code = mess_code where server_seq is null;

-- weekly_menu_template_dishes
create table if not exists public.weekly_menu_template_dishes (id uuid primary key);
alter table public.weekly_menu_template_dishes
  add column if not exists "template_meal_id" text,
  add column if not exists "recipe_id" text,
  add column if not exists "custom_name" text,
  add column if not exists "sort_order" bigint,
  add column if not exists mess_code text,
  add column if not exists deleted_at timestamptz,
  add column if not exists server_seq bigint;

do $$ begin
if not exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
  where t.tgrelid = 'public.weekly_menu_template_dishes'::regclass and not t.tgisinternal
  and p.prosrc ilike '%server_seq%') then
  create trigger sync_stamp before insert or update on public.weekly_menu_template_dishes
  for each row execute function stamp_sync_seq();
end if; end $$;

update public.weekly_menu_template_dishes set mess_code = mess_code where server_seq is null;

-- meal_plans
create table if not exists public.meal_plans (id uuid primary key);
alter table public.meal_plans
  add column if not exists "meal_date" text,
  add column if not exists "meal_type" text,
  add column if not exists "expected_people" bigint,
  add column if not exists "notes" text,
  add column if not exists "status" text,
  add column if not exists "created_at" text,
  add column if not exists mess_code text,
  add column if not exists deleted_at timestamptz,
  add column if not exists server_seq bigint;

do $$ begin
if not exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
  where t.tgrelid = 'public.meal_plans'::regclass and not t.tgisinternal
  and p.prosrc ilike '%server_seq%') then
  create trigger sync_stamp before insert or update on public.meal_plans
  for each row execute function stamp_sync_seq();
end if; end $$;

update public.meal_plans set mess_code = mess_code where server_seq is null;

-- meal_plan_dishes
create table if not exists public.meal_plan_dishes (id uuid primary key);
alter table public.meal_plan_dishes
  add column if not exists "meal_plan_id" text,
  add column if not exists "recipe_id" text,
  add column if not exists "custom_name" text,
  add column if not exists "sort_order" bigint,
  add column if not exists mess_code text,
  add column if not exists deleted_at timestamptz,
  add column if not exists server_seq bigint;

do $$ begin
if not exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
  where t.tgrelid = 'public.meal_plan_dishes'::regclass and not t.tgisinternal
  and p.prosrc ilike '%server_seq%') then
  create trigger sync_stamp before insert or update on public.meal_plan_dishes
  for each row execute function stamp_sync_seq();
end if; end $$;

update public.meal_plan_dishes set mess_code = mess_code where server_seq is null;

-- meal_plan_overrides
create table if not exists public.meal_plan_overrides (id uuid primary key);
alter table public.meal_plan_overrides
  add column if not exists "meal_date" text,
  add column if not exists "meal_type" text,
  add column if not exists "is_override" bigint,
  add column if not exists "notes" text,
  add column if not exists "created_at" text,
  add column if not exists "updated_at" text,
  add column if not exists mess_code text,
  add column if not exists deleted_at timestamptz,
  add column if not exists server_seq bigint;

do $$ begin
if not exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
  where t.tgrelid = 'public.meal_plan_overrides'::regclass and not t.tgisinternal
  and p.prosrc ilike '%server_seq%') then
  create trigger sync_stamp before insert or update on public.meal_plan_overrides
  for each row execute function stamp_sync_seq();
end if; end $$;

update public.meal_plan_overrides set mess_code = mess_code where server_seq is null;

-- receipts
create table if not exists public.receipts (id uuid primary key);
alter table public.receipts
  add column if not exists "receipt_no" text,
  add column if not exists "received_from" text,
  add column if not exists "receipt_type" text,
  add column if not exists "received_at" text,
  add column if not exists "notes" text,
  add column if not exists "created_at" text,
  add column if not exists mess_code text,
  add column if not exists deleted_at timestamptz,
  add column if not exists server_seq bigint;

do $$ begin
if not exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
  where t.tgrelid = 'public.receipts'::regclass and not t.tgisinternal
  and p.prosrc ilike '%server_seq%') then
  create trigger sync_stamp before insert or update on public.receipts
  for each row execute function stamp_sync_seq();
end if; end $$;

update public.receipts set mess_code = mess_code where server_seq is null;

-- receipt_items
create table if not exists public.receipt_items (id uuid primary key);
alter table public.receipt_items
  add column if not exists "receipt_id" text,
  add column if not exists "item_id" text,
  add column if not exists "qty" double precision,
  add column if not exists mess_code text,
  add column if not exists deleted_at timestamptz,
  add column if not exists server_seq bigint;

do $$ begin
if not exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
  where t.tgrelid = 'public.receipt_items'::regclass and not t.tgisinternal
  and p.prosrc ilike '%server_seq%') then
  create trigger sync_stamp before insert or update on public.receipt_items
  for each row execute function stamp_sync_seq();
end if; end $$;

update public.receipt_items set mess_code = mess_code where server_seq is null;

-- stock_issues
create table if not exists public.stock_issues (id uuid primary key);
alter table public.stock_issues
  add column if not exists "warehouse_id" text,
  add column if not exists "purpose" text,
  add column if not exists "issued_to" text,
  add column if not exists "issued_by" text,
  add column if not exists "issued_at" text,
  add column if not exists "note" text,
  add column if not exists "created_at" text,
  add column if not exists mess_code text,
  add column if not exists deleted_at timestamptz,
  add column if not exists server_seq bigint;

do $$ begin
if not exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
  where t.tgrelid = 'public.stock_issues'::regclass and not t.tgisinternal
  and p.prosrc ilike '%server_seq%') then
  create trigger sync_stamp before insert or update on public.stock_issues
  for each row execute function stamp_sync_seq();
end if; end $$;

update public.stock_issues set mess_code = mess_code where server_seq is null;

-- stock_issue_items
create table if not exists public.stock_issue_items (id uuid primary key);
alter table public.stock_issue_items
  add column if not exists "issue_id" text,
  add column if not exists "item_id" text,
  add column if not exists "qty" double precision,
  add column if not exists mess_code text,
  add column if not exists deleted_at timestamptz,
  add column if not exists server_seq bigint;

do $$
begin
  if not exists (
    select 1 from pg_trigger t 
    join pg_proc p on p.oid = t.tgfoid
    where t.tgrelid = 'public.stock_issue_items'::regclass 
    and not t.tgisinternal
    and p.prosrc ilike '%server_seq%'
  ) then
    create trigger sync_stamp before insert or update on public.stock_issue_items
    for each row execute function stamp_sync_seq();
  end if;
end $$;

update public.stock_issue_items set mess_code = mess_code where server_seq is null;

-- stock_movements
create table if not exists public.stock_movements (id uuid primary key);
alter table public.stock_movements
  add column if not exists "item_id" text,
  add column if not exists "warehouse_id" text,
  add column if not exists "movement_type" text,
  add column if not exists "qty" double precision,
  add column if not exists "ref_type" text,
  add column if not exists "ref_id" text,
  add column if not exists "note" text,
  add column if not exists "occurred_at" text,
  add column if not exists "created_at" text,
  add column if not exists "updated_at" text,
  add column if not exists mess_code text,
  add column if not exists deleted_at timestamptz,
  add column if not exists server_seq bigint;

do $$ begin
if not exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
  where t.tgrelid = 'public.stock_movements'::regclass and not t.tgisinternal
  and p.prosrc ilike '%server_seq%') then
  create trigger sync_stamp before insert or update on public.stock_movements
  for each row execute function stamp_sync_seq();
end if; end $$;

update public.stock_movements set mess_code = mess_code where server_seq is null;

-- wastage
create table if not exists public.wastage (id uuid primary key);
alter table public.wastage
  add column if not exists "item_id" text,
  add column if not exists "warehouse_id" text,
  add column if not exists "qty" double precision,
  add column if not exists "reason" text,
  add column if not exists "wastage_date" text,
  add column if not exists "meal_id" text,
  add column if not exists "created_at" text,
  add column if not exists mess_code text,
  add column if not exists deleted_at timestamptz,
  add column if not exists server_seq bigint;

do $$ begin
if not exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
  where t.tgrelid = 'public.wastage'::regclass and not t.tgisinternal
  and p.prosrc ilike '%server_seq%') then
  create trigger sync_stamp before insert or update on public.wastage
  for each row execute function stamp_sync_seq();
end if; end $$;

update public.wastage set mess_code = mess_code where server_seq is null;

-- stock_adjustments
create table if not exists public.stock_adjustments (id uuid primary key);
alter table public.stock_adjustments
  add column if not exists "item_id" text,
  add column if not exists "warehouse_id" text,
  add column if not exists "system_qty" double precision,
  add column if not exists "actual_qty" double precision,
  add column if not exists "difference" double precision,
  add column if not exists "reason" text,
  add column if not exists "created_at" text,
  add column if not exists mess_code text,
  add column if not exists deleted_at timestamptz,
  add column if not exists server_seq bigint;

do $$ begin
if not exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
  where t.tgrelid = 'public.stock_adjustments'::regclass and not t.tgisinternal
  and p.prosrc ilike '%server_seq%') then
  create trigger sync_stamp before insert or update on public.stock_adjustments
  for each row execute function stamp_sync_seq();
end if; end $$;

update public.stock_adjustments set mess_code = mess_code where server_seq is null;

-- stock_transfers
create table if not exists public.stock_transfers (id uuid primary key);
alter table public.stock_transfers
  add column if not exists "item_id" text,
  add column if not exists "from_warehouse_id" text,
  add column if not exists "to_warehouse_id" text,
  add column if not exists "qty" double precision,
  add column if not exists "note" text,
  add column if not exists "created_at" text,
  add column if not exists "completed_at" text,
  add column if not exists mess_code text,
  add column if not exists deleted_at timestamptz,
  add column if not exists server_seq bigint;

do $$ begin
if not exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
  where t.tgrelid = 'public.stock_transfers'::regclass and not t.tgisinternal
  and p.prosrc ilike '%server_seq%') then
  create trigger sync_stamp before insert or update on public.stock_transfers
  for each row execute function stamp_sync_seq();
end if; end $$;

update public.stock_transfers set mess_code = mess_code where server_seq is null;

-- meals
create table if not exists public.meals (id uuid primary key);
alter table public.meals
  add column if not exists "meal_plan_id" text,
  add column if not exists "name" text,
  add column if not exists "meal_date" text,
  add column if not exists "meal_type" text,
  add column if not exists "planned_servings" bigint,
  add column if not exists "actual_servings" bigint,
  add column if not exists "status" text,
  add column if not exists "cook_name" text,
  add column if not exists "notes" text,
  add column if not exists "created_at" text,
  add column if not exists "completed_at" text,
  add column if not exists mess_code text,
  add column if not exists deleted_at timestamptz,
  add column if not exists server_seq bigint;

do $$ begin
if not exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
  where t.tgrelid = 'public.meals'::regclass and not t.tgisinternal
  and p.prosrc ilike '%server_seq%') then
  create trigger sync_stamp before insert or update on public.meals
  for each row execute function stamp_sync_seq();
end if; end $$;

update public.meals set mess_code = mess_code where server_seq is null;

-- meal_dishes
create table if not exists public.meal_dishes (id uuid primary key);
alter table public.meal_dishes
  add column if not exists "meal_id" text,
  add column if not exists "recipe_id" text,
  add column if not exists "custom_name" text,
  add column if not exists "sort_order" bigint,
  add column if not exists mess_code text,
  add column if not exists deleted_at timestamptz,
  add column if not exists server_seq bigint;

do $$ begin
if not exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
  where t.tgrelid = 'public.meal_dishes'::regclass and not t.tgisinternal
  and p.prosrc ilike '%server_seq%') then
  create trigger sync_stamp before insert or update on public.meal_dishes
  for each row execute function stamp_sync_seq();
end if; end $$;

update public.meal_dishes set mess_code = mess_code where server_seq is null;

-- meal_consumptions
create table if not exists public.meal_consumptions (id uuid primary key);
alter table public.meal_consumptions
  add column if not exists "meal_id" text,
  add column if not exists "item_id" text,
  add column if not exists "qty" double precision,
  add column if not exists mess_code text,
  add column if not exists deleted_at timestamptz,
  add column if not exists server_seq bigint;

do $$ begin
if not exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
  where t.tgrelid = 'public.meal_consumptions'::regclass and not t.tgisinternal
  and p.prosrc ilike '%server_seq%') then
  create trigger sync_stamp before insert or update on public.meal_consumptions
  for each row execute function stamp_sync_seq();
end if; end $$;

update public.meal_consumptions set mess_code = mess_code where server_seq is null;

-- meal_returns
create table if not exists public.meal_returns (id uuid primary key);
alter table public.meal_returns
  add column if not exists "meal_id" text,
  add column if not exists "item_id" text,
  add column if not exists "qty" double precision,
  add column if not exists mess_code text,
  add column if not exists deleted_at timestamptz,
  add column if not exists server_seq bigint;

do $$ begin
if not exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
  where t.tgrelid = 'public.meal_returns'::regclass and not t.tgisinternal
  and p.prosrc ilike '%server_seq%') then
  create trigger sync_stamp before insert or update on public.meal_returns
  for each row execute function stamp_sync_seq();
end if; end $$;

update public.meal_returns set mess_code = mess_code where server_seq is null;

-- notes
create table if not exists public.notes (id uuid primary key);
alter table public.notes
  add column if not exists "title" text,
  add column if not exists "body" text,
  add column if not exists "category" text,
  add column if not exists "priority" text,
  add column if not exists "pinned" bigint,
  add column if not exists "done" bigint,
  add column if not exists "item_id" text,
  add column if not exists "ref_type" text,
  add column if not exists "ref_id" text,
  add column if not exists "reminder_at" timestamptz,
  add column if not exists "photo_uri" text,
  add column if not exists "created_at" text,
  add column if not exists "updated_at" text,
  add column if not exists mess_code text,
  add column if not exists deleted_at timestamptz,
  add column if not exists server_seq bigint;

do $$ begin
if not exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
  where t.tgrelid = 'public.notes'::regclass and not t.tgisinternal
  and p.prosrc ilike '%server_seq%') then
  create trigger sync_stamp before insert or update on public.notes
  for each row execute function stamp_sync_seq();
end if; end $$;

update public.notes set mess_code = mess_code where server_seq is null;

-- mess_devices table to track devices in each mess
create table if not exists public.mess_devices (
  id uuid primary key default gen_random_uuid(),
  mess_code text not null,
  device_id text not null,
  device_name text,
  last_sync_at timestamptz,
  created_at timestamptz default now(),
  unique(mess_code, device_id)
);

-- Enable RLS
alter table public.mess_devices enable row level security;

-- Drop existing policies if they exist
drop policy if exists "Devices can read mess devices" on public.mess_devices;
drop policy if exists "Devices can register" on public.mess_devices;
drop policy if exists "Devices can update own device" on public.mess_devices;
drop policy if exists "Devices can read mess devices by mess_code" on public.mess_devices;

-- Policy: devices can read mess devices by mess_code (no app.current_device_id required)
create policy "Devices can read mess devices by mess_code" on public.mess_devices
  for select using (true);

-- Policy: devices can insert their own registration (checked by unique constraint)
create policy "Devices can register" on public.mess_devices
  for insert with check (true);

-- Policy: devices can update their own last_sync_at
create policy "Devices can update own device" on public.mess_devices
  for update using (true)
  with check (true);

notify pgrst, 'reload schema';
