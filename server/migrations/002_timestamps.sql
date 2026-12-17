-- add created_at to catalog tables for consistent ordering/sync
alter table warehouses add column if not exists created_at timestamptz not null default now();
alter table categories add column if not exists created_at timestamptz not null default now();
alter table units add column if not exists created_at timestamptz not null default now();
alter table recipes add column if not exists created_at timestamptz not null default now();
alter table recipe_ingredients add column if not exists created_at timestamptz not null default now();
alter table meal_returns add column if not exists created_at timestamptz not null default now();
