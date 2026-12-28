-- Migration 005: Create missing tables in Supabase to match SQLite schema
-- Safe to run multiple times - uses IF NOT EXISTS everywhere
-- Only creates tables that are missing based on the query results

-- ============================================================================
-- Level 1: No dependencies
-- ============================================================================

-- units (missing in Supabase)
CREATE TABLE IF NOT EXISTS units (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  name_ur TEXT,
  base_unit TEXT,
  conversion_factor REAL DEFAULT 1,
  org_id TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  mess_code TEXT NOT NULL,
  deleted_at TIMESTAMPTZ,
  server_seq BIGINT DEFAULT 0
);

-- warehouses (missing in Supabase)
CREATE TABLE IF NOT EXISTS warehouses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  name_ur TEXT,
  is_active INTEGER DEFAULT 1,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  mess_code TEXT NOT NULL,
  deleted_at TIMESTAMPTZ,
  server_seq BIGINT DEFAULT 0
);

-- ============================================================================
-- Level 3: Depends on Level 1 & 2
-- ============================================================================

-- recipes (missing in Supabase)
CREATE TABLE IF NOT EXISTS recipes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  name_ur TEXT,
  meal_type TEXT,
  base_servings REAL DEFAULT 1,
  instructions TEXT,
  notes TEXT,
  image_uri TEXT,
  is_active INTEGER DEFAULT 1,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  mess_code TEXT NOT NULL,
  deleted_at TIMESTAMPTZ,
  server_seq BIGINT DEFAULT 0
);

-- recipe_ingredients (missing in Supabase)
CREATE TABLE IF NOT EXISTS recipe_ingredients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recipe_id UUID REFERENCES recipes(id),
  item_id UUID REFERENCES items(id),
  qty REAL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  mess_code TEXT NOT NULL,
  deleted_at TIMESTAMPTZ,
  server_seq BIGINT DEFAULT 0
);

-- ============================================================================
-- Level 4: Meal planning
-- ============================================================================

-- weekly_menu_templates (missing in Supabase)
CREATE TABLE IF NOT EXISTS weekly_menu_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  is_active INTEGER DEFAULT 1,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  mess_code TEXT NOT NULL,
  deleted_at TIMESTAMPTZ,
  server_seq BIGINT DEFAULT 0
);

-- weekly_menu_template_meals (missing in Supabase)
CREATE TABLE IF NOT EXISTS weekly_menu_template_meals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id UUID REFERENCES weekly_menu_templates(id),
  day_of_week INTEGER,
  meal_type TEXT,
  expected_people INTEGER DEFAULT 100,
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  mess_code TEXT NOT NULL,
  deleted_at TIMESTAMPTZ,
  server_seq BIGINT DEFAULT 0,
  UNIQUE(template_id, day_of_week, meal_type)
);

-- weekly_menu_template_dishes (missing in Supabase)
CREATE TABLE IF NOT EXISTS weekly_menu_template_dishes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  template_meal_id UUID REFERENCES weekly_menu_template_meals(id),
  recipe_id UUID REFERENCES recipes(id),
  custom_name TEXT,
  sort_order INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  mess_code TEXT NOT NULL,
  deleted_at TIMESTAMPTZ,
  server_seq BIGINT DEFAULT 0
);

-- ============================================================================
-- Level 5: Stock operations
-- ============================================================================

-- receipts (missing in Supabase)
CREATE TABLE IF NOT EXISTS receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_no TEXT,
  received_from TEXT,
  receipt_type TEXT,
  received_at TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  mess_code TEXT NOT NULL,
  deleted_at TIMESTAMPTZ,
  server_seq BIGINT DEFAULT 0
);

-- receipt_items (missing in Supabase)
CREATE TABLE IF NOT EXISTS receipt_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_id UUID REFERENCES receipts(id),
  item_id UUID REFERENCES items(id),
  qty REAL,
  mess_code TEXT NOT NULL,
  deleted_at TIMESTAMPTZ,
  server_seq BIGINT DEFAULT 0
);

-- stock_issues (missing in Supabase)
CREATE TABLE IF NOT EXISTS stock_issues (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  warehouse_id UUID REFERENCES warehouses(id),
  purpose TEXT,
  issued_to TEXT,
  issued_by TEXT,
  issued_at TEXT,
  note TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  mess_code TEXT NOT NULL,
  deleted_at TIMESTAMPTZ,
  server_seq BIGINT DEFAULT 0
);

-- stock_issue_items (missing in Supabase)
CREATE TABLE IF NOT EXISTS stock_issue_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  issue_id UUID REFERENCES stock_issues(id),
  item_id UUID REFERENCES items(id),
  qty REAL,
  mess_code TEXT NOT NULL,
  deleted_at TIMESTAMPTZ,
  server_seq BIGINT DEFAULT 0
);

-- stock_movements (missing in Supabase)
CREATE TABLE IF NOT EXISTS stock_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id UUID REFERENCES items(id),
  warehouse_id UUID REFERENCES warehouses(id),
  type TEXT,
  qty REAL,
  ref_type TEXT,
  ref_id TEXT,
  note TEXT,
  occurred_at TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  mess_code TEXT NOT NULL,
  deleted_at TIMESTAMPTZ,
  server_seq BIGINT DEFAULT 0
);

-- wastage (missing in Supabase)
CREATE TABLE IF NOT EXISTS wastage (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id UUID REFERENCES items(id),
  warehouse_id UUID REFERENCES warehouses(id),
  qty REAL,
  reason TEXT,
  wastage_date TEXT,
  meal_id UUID,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  mess_code TEXT NOT NULL,
  deleted_at TIMESTAMPTZ,
  server_seq BIGINT DEFAULT 0
);

-- stock_adjustments (missing in Supabase)
CREATE TABLE IF NOT EXISTS stock_adjustments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id UUID REFERENCES items(id),
  warehouse_id UUID REFERENCES warehouses(id),
  system_qty REAL,
  actual_qty REAL,
  difference REAL,
  reason TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  mess_code TEXT NOT NULL,
  deleted_at TIMESTAMPTZ,
  server_seq BIGINT DEFAULT 0
);

-- stock_transfers (missing in Supabase)
CREATE TABLE IF NOT EXISTS stock_transfers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id UUID REFERENCES items(id),
  from_warehouse_id UUID REFERENCES warehouses(id),
  to_warehouse_id UUID REFERENCES warehouses(id),
  qty REAL,
  note TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  completed_at TEXT,
  mess_code TEXT NOT NULL,
  deleted_at TIMESTAMPTZ,
  server_seq BIGINT DEFAULT 0
);

-- ============================================================================
-- Level 7: Notes
-- ============================================================================

-- notes (missing in Supabase)
CREATE TABLE IF NOT EXISTS notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT,
  body TEXT,
  category TEXT,
  priority TEXT DEFAULT 'normal',
  pinned INTEGER DEFAULT 0,
  done INTEGER DEFAULT 0,
  item_id UUID REFERENCES items(id),
  ref_type TEXT,
  ref_id TEXT,
  reminder_at TIMESTAMPTZ,
  photo_uri TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  mess_code TEXT NOT NULL,
  deleted_at TIMESTAMPTZ,
  server_seq BIGINT DEFAULT 0
);

-- ============================================================================
-- Reload PostgREST schema
-- ============================================================================

NOTIFY pgrst, 'reload schema';
