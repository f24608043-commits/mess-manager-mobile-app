-- Migration 004: Sync Foundation
-- Adds sync infrastructure (mess_code, deleted_at, server_seq) to all tables
-- Creates missing tables for full sync
-- One transaction - no data loss

BEGIN;

-- Helper function for server_seq
CREATE OR REPLACE FUNCTION set_server_seq()
RETURNS TRIGGER AS $$
BEGIN
    NEW.server_seq = COALESCE(
        (SELECT MAX(server_seq) FROM server_seq_counter WHERE table_name = TG_TABLE_NAME),
        0
    ) + 1;
    INSERT INTO server_seq_counter (table_name, server_seq)
    VALUES (TG_TABLE_NAME, NEW.server_seq)
    ON CONFLICT (table_name) DO UPDATE SET server_seq = NEW.server_seq;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Helper function for updated_at
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Server seq counter table
CREATE TABLE IF NOT EXISTS server_seq_counter (
    table_name TEXT PRIMARY KEY,
    server_seq BIGINT NOT NULL DEFAULT 0
);

-- Add sync columns to existing tables
ALTER TABLE categories ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE categories ADD COLUMN IF NOT EXISTS server_seq BIGINT;
CREATE TRIGGER categories_set_server_seq BEFORE INSERT OR UPDATE ON categories FOR EACH ROW EXECUTE FUNCTION set_server_seq();

ALTER TABLE units ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE units ADD COLUMN IF NOT EXISTS server_seq BIGINT;
CREATE TRIGGER units_set_server_seq BEFORE INSERT OR UPDATE ON units FOR EACH ROW EXECUTE FUNCTION set_server_seq();

ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS server_seq BIGINT;
CREATE TRIGGER warehouses_set_server_seq BEFORE INSERT OR UPDATE ON warehouses FOR EACH ROW EXECUTE FUNCTION set_server_seq();

ALTER TABLE items ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE items ADD COLUMN IF NOT EXISTS server_seq BIGINT;
CREATE TRIGGER items_set_server_seq BEFORE INSERT OR UPDATE ON items FOR EACH ROW EXECUTE FUNCTION set_server_seq();

ALTER TABLE recipes ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE recipes ADD COLUMN IF NOT EXISTS server_seq BIGINT;
CREATE TRIGGER recipes_set_server_seq BEFORE INSERT OR UPDATE ON recipes FOR EACH ROW EXECUTE FUNCTION set_server_seq();

ALTER TABLE recipe_ingredients ADD COLUMN IF NOT EXISTS mess_code TEXT;
ALTER TABLE recipe_ingredients ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE recipe_ingredients ADD COLUMN IF NOT EXISTS server_seq BIGINT;
CREATE TRIGGER recipe_ingredients_set_server_seq BEFORE INSERT OR UPDATE ON recipe_ingredients FOR EACH ROW EXECUTE FUNCTION set_server_seq();

ALTER TABLE meal_plans ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE meal_plans ADD COLUMN IF NOT EXISTS server_seq BIGINT;
CREATE TRIGGER meal_plans_set_server_seq BEFORE INSERT OR UPDATE ON meal_plans FOR EACH ROW EXECUTE FUNCTION set_server_seq();

ALTER TABLE meal_plan_dishes ADD COLUMN IF NOT EXISTS mess_code TEXT;
ALTER TABLE meal_plan_dishes ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE meal_plan_dishes ADD COLUMN IF NOT EXISTS server_seq BIGINT;
CREATE TRIGGER meal_plan_dishes_set_server_seq BEFORE INSERT OR UPDATE ON meal_plan_dishes FOR EACH ROW EXECUTE FUNCTION set_server_seq();

ALTER TABLE weekly_menu_templates ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE weekly_menu_templates ADD COLUMN IF NOT EXISTS server_seq BIGINT;
CREATE TRIGGER weekly_menu_templates_set_server_seq BEFORE INSERT OR UPDATE ON weekly_menu_templates FOR EACH ROW EXECUTE FUNCTION set_server_seq();

ALTER TABLE weekly_menu_template_meals ADD COLUMN IF NOT EXISTS mess_code TEXT;
ALTER TABLE weekly_menu_template_meals ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE weekly_menu_template_meals ADD COLUMN IF NOT EXISTS server_seq BIGINT;
CREATE TRIGGER weekly_menu_template_meals_set_server_seq BEFORE INSERT OR UPDATE ON weekly_menu_template_meals FOR EACH ROW EXECUTE FUNCTION set_server_seq();

ALTER TABLE weekly_menu_template_dishes ADD COLUMN IF NOT EXISTS mess_code TEXT;
ALTER TABLE weekly_menu_template_dishes ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE weekly_menu_template_dishes ADD COLUMN IF NOT EXISTS server_seq BIGINT;
CREATE TRIGGER weekly_menu_template_dishes_set_server_seq BEFORE INSERT OR UPDATE ON weekly_menu_template_dishes FOR EACH ROW EXECUTE FUNCTION set_server_seq();

ALTER TABLE meal_plan_overrides ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE meal_plan_overrides ADD COLUMN IF NOT EXISTS server_seq BIGINT;
CREATE TRIGGER meal_plan_overrides_set_server_seq BEFORE INSERT OR UPDATE ON meal_plan_overrides FOR EACH ROW EXECUTE FUNCTION set_server_seq();

ALTER TABLE stock_movements ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE stock_movements ADD COLUMN IF NOT EXISTS server_seq BIGINT;
CREATE TRIGGER stock_movements_set_server_seq BEFORE INSERT OR UPDATE ON stock_movements FOR EACH ROW EXECUTE FUNCTION set_server_seq();

-- Create missing tables
CREATE TABLE IF NOT EXISTS receipts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    mess_code TEXT NOT NULL,
    receipt_no TEXT,
    received_from TEXT,
    receipt_type TEXT DEFAULT 'market',
    received_at TIMESTAMPTZ,
    notes TEXT,
    deleted_at TIMESTAMPTZ,
    server_seq BIGINT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE TRIGGER receipts_set_server_seq BEFORE INSERT OR UPDATE ON receipts FOR EACH ROW EXECUTE FUNCTION set_server_seq();
CREATE TRIGGER receipts_set_updated_at BEFORE UPDATE ON receipts FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TABLE IF NOT EXISTS receipt_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    mess_code TEXT NOT NULL,
    receipt_id UUID NOT NULL REFERENCES receipts(id) ON DELETE CASCADE,
    item_id UUID NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    qty REAL NOT NULL,
    deleted_at TIMESTAMPTZ,
    server_seq BIGINT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE TRIGGER receipt_items_set_server_seq BEFORE INSERT OR UPDATE ON receipt_items FOR EACH ROW EXECUTE FUNCTION set_server_seq();

CREATE TABLE IF NOT EXISTS stock_issues (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    mess_code TEXT NOT NULL,
    warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
    purpose TEXT,
    issued_to TEXT,
    issued_by TEXT,
    issued_at TIMESTAMPTZ,
    note TEXT,
    deleted_at TIMESTAMPTZ,
    server_seq BIGINT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE TRIGGER stock_issues_set_server_seq BEFORE INSERT OR UPDATE ON stock_issues FOR EACH ROW EXECUTE FUNCTION set_server_seq();

CREATE TABLE IF NOT EXISTS stock_issue_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    mess_code TEXT NOT NULL,
    issue_id UUID NOT NULL REFERENCES stock_issues(id) ON DELETE CASCADE,
    item_id UUID NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    qty REAL NOT NULL,
    deleted_at TIMESTAMPTZ,
    server_seq BIGINT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE TRIGGER stock_issue_items_set_server_seq BEFORE INSERT OR UPDATE ON stock_issue_items FOR EACH ROW EXECUTE FUNCTION set_server_seq();

CREATE TABLE IF NOT EXISTS meals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    mess_code TEXT NOT NULL,
    meal_plan_id UUID REFERENCES meal_plans(id) ON DELETE SET NULL,
    name TEXT,
    meal_date DATE,
    meal_type TEXT,
    planned_servings INTEGER,
    actual_servings INTEGER,
    status TEXT,
    cook_name TEXT,
    notes TEXT,
    completed_at TIMESTAMPTZ,
    deleted_at TIMESTAMPTZ,
    server_seq BIGINT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE TRIGGER meals_set_server_seq BEFORE INSERT OR UPDATE ON meals FOR EACH ROW EXECUTE FUNCTION set_server_seq();
CREATE TRIGGER meals_set_updated_at BEFORE UPDATE ON meals FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TABLE IF NOT EXISTS meal_dishes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    mess_code TEXT NOT NULL,
    meal_id UUID NOT NULL REFERENCES meals(id) ON DELETE CASCADE,
    recipe_id UUID REFERENCES recipes(id) ON DELETE SET NULL,
    custom_name TEXT,
    sort_order INTEGER DEFAULT 0,
    deleted_at TIMESTAMPTZ,
    server_seq BIGINT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE TRIGGER meal_dishes_set_server_seq BEFORE INSERT OR UPDATE ON meal_dishes FOR EACH ROW EXECUTE FUNCTION set_server_seq();

CREATE TABLE IF NOT EXISTS meal_consumptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    mess_code TEXT NOT NULL,
    meal_id UUID NOT NULL REFERENCES meals(id) ON DELETE CASCADE,
    item_id UUID NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    qty REAL NOT NULL,
    deleted_at TIMESTAMPTZ,
    server_seq BIGINT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE TRIGGER meal_consumptions_set_server_seq BEFORE INSERT OR UPDATE ON meal_consumptions FOR EACH ROW EXECUTE FUNCTION set_server_seq();

CREATE TABLE IF NOT EXISTS meal_returns (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    mess_code TEXT NOT NULL,
    meal_id UUID NOT NULL REFERENCES meals(id) ON DELETE CASCADE,
    item_id UUID NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    qty REAL NOT NULL,
    deleted_at TIMESTAMPTZ,
    server_seq BIGINT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE TRIGGER meal_returns_set_server_seq BEFORE INSERT OR UPDATE ON meal_returns FOR EACH ROW EXECUTE FUNCTION set_server_seq();

CREATE TABLE IF NOT EXISTS wastage (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    mess_code TEXT NOT NULL,
    item_id UUID NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
    qty REAL NOT NULL,
    reason TEXT,
    wastage_date DATE,
    meal_id UUID REFERENCES meals(id) ON DELETE SET NULL,
    deleted_at TIMESTAMPTZ,
    server_seq BIGINT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE TRIGGER wastage_set_server_seq BEFORE INSERT OR UPDATE ON wastage FOR EACH ROW EXECUTE FUNCTION set_server_seq();

CREATE TABLE IF NOT EXISTS stock_adjustments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    mess_code TEXT NOT NULL,
    item_id UUID NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
    system_qty REAL,
    actual_qty REAL,
    difference REAL,
    reason TEXT,
    deleted_at TIMESTAMPTZ,
    server_seq BIGINT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE TRIGGER stock_adjustments_set_server_seq BEFORE INSERT OR UPDATE ON stock_adjustments FOR EACH ROW EXECUTE FUNCTION set_server_seq();

CREATE TABLE IF NOT EXISTS stock_transfers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    mess_code TEXT NOT NULL,
    item_id UUID NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    from_warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
    to_warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
    qty REAL NOT NULL,
    note TEXT,
    completed_at TIMESTAMPTZ,
    deleted_at TIMESTAMPTZ,
    server_seq BIGINT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE TRIGGER stock_transfers_set_server_seq BEFORE INSERT OR UPDATE ON stock_transfers FOR EACH ROW EXECUTE FUNCTION set_server_seq();

CREATE TABLE IF NOT EXISTS notes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    mess_code TEXT NOT NULL,
    title TEXT,
    body TEXT,
    category TEXT,
    priority TEXT DEFAULT 'normal',
    pinned BOOLEAN DEFAULT FALSE,
    done BOOLEAN DEFAULT FALSE,
    item_id UUID REFERENCES items(id) ON DELETE SET NULL,
    ref_type TEXT,
    ref_id UUID,
    reminder_at TIMESTAMPTZ,
    photo_uri TEXT,
    deleted_at TIMESTAMPTZ,
    server_seq BIGINT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE TRIGGER notes_set_server_seq BEFORE INSERT OR UPDATE ON notes FOR EACH ROW EXECUTE FUNCTION set_server_seq();
CREATE TRIGGER notes_set_updated_at BEFORE UPDATE ON notes FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- Enable RLS on new tables
ALTER TABLE receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE receipt_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_issues ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_issue_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE meals ENABLE ROW LEVEL SECURITY;
ALTER TABLE meal_dishes ENABLE ROW LEVEL SECURITY;
ALTER TABLE meal_consumptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE meal_returns ENABLE ROW LEVEL SECURITY;
ALTER TABLE wastage ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_adjustments ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_transfers ENABLE ROW LEVEL SECURITY;
ALTER TABLE notes ENABLE ROW LEVEL SECURITY;

-- RLS policies (full access)
CREATE POLICY "Enable all access for receipts" ON receipts FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Enable all access for receipt_items" ON receipt_items FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Enable all access for stock_issues" ON stock_issues FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Enable all access for stock_issue_items" ON stock_issue_items FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Enable all access for meals" ON meals FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Enable all access for meal_dishes" ON meal_dishes FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Enable all access for meal_consumptions" ON meal_consumptions FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Enable all access for meal_returns" ON meal_returns FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Enable all access for wastage" ON wastage FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Enable all access for stock_adjustments" ON stock_adjustments FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Enable all access for stock_transfers" ON stock_transfers FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Enable all access for notes" ON notes FOR ALL USING (true) WITH CHECK (true);

-- Indexes for sync
CREATE INDEX IF NOT EXISTS idx_categories_server_seq ON categories(server_seq);
CREATE INDEX IF NOT EXISTS idx_categories_mess_code ON categories(mess_code);
CREATE INDEX IF NOT EXISTS idx_units_server_seq ON units(server_seq);
CREATE INDEX IF NOT EXISTS idx_units_mess_code ON units(mess_code);
CREATE INDEX IF NOT EXISTS idx_warehouses_server_seq ON warehouses(server_seq);
CREATE INDEX IF NOT EXISTS idx_warehouses_mess_code ON warehouses(mess_code);
CREATE INDEX IF NOT EXISTS idx_items_server_seq ON items(server_seq);
CREATE INDEX IF NOT EXISTS idx_items_mess_code ON items(mess_code);
CREATE INDEX IF NOT EXISTS idx_recipes_server_seq ON recipes(server_seq);
CREATE INDEX IF NOT EXISTS idx_recipes_mess_code ON recipes(mess_code);
CREATE INDEX IF NOT EXISTS idx_recipe_ingredients_server_seq ON recipe_ingredients(server_seq);
CREATE INDEX IF NOT EXISTS idx_recipe_ingredients_mess_code ON recipe_ingredients(mess_code);
CREATE INDEX IF NOT EXISTS idx_meal_plans_server_seq ON meal_plans(server_seq);
CREATE INDEX IF NOT EXISTS idx_meal_plans_mess_code ON meal_plans(mess_code);
CREATE INDEX IF NOT EXISTS idx_meal_plan_dishes_server_seq ON meal_plan_dishes(server_seq);
CREATE INDEX IF NOT EXISTS idx_meal_plan_dishes_mess_code ON meal_plan_dishes(mess_code);
CREATE INDEX IF NOT EXISTS idx_weekly_menu_templates_server_seq ON weekly_menu_templates(server_seq);
CREATE INDEX IF NOT EXISTS idx_weekly_menu_templates_mess_code ON weekly_menu_templates(mess_code);
CREATE INDEX IF NOT EXISTS idx_weekly_menu_template_meals_server_seq ON weekly_menu_template_meals(server_seq);
CREATE INDEX IF NOT EXISTS idx_weekly_menu_template_meals_mess_code ON weekly_menu_template_meals(mess_code);
CREATE INDEX IF NOT EXISTS idx_weekly_menu_template_dishes_server_seq ON weekly_menu_template_dishes(server_seq);
CREATE INDEX IF NOT EXISTS idx_weekly_menu_template_dishes_mess_code ON weekly_menu_template_dishes(mess_code);
CREATE INDEX IF NOT EXISTS idx_meal_plan_overrides_server_seq ON meal_plan_overrides(server_seq);
CREATE INDEX IF NOT EXISTS idx_meal_plan_overrides_mess_code ON meal_plan_overrides(mess_code);
CREATE INDEX IF NOT EXISTS idx_stock_movements_server_seq ON stock_movements(server_seq);
CREATE INDEX IF NOT EXISTS idx_stock_movements_mess_code ON stock_movements(mess_code);
CREATE INDEX IF NOT EXISTS idx_receipts_server_seq ON receipts(server_seq);
CREATE INDEX IF NOT EXISTS idx_receipts_mess_code ON receipts(mess_code);
CREATE INDEX IF NOT EXISTS idx_receipt_items_server_seq ON receipt_items(server_seq);
CREATE INDEX IF NOT EXISTS idx_receipt_items_mess_code ON receipt_items(mess_code);
CREATE INDEX IF NOT EXISTS idx_stock_issues_server_seq ON stock_issues(server_seq);
CREATE INDEX IF NOT EXISTS idx_stock_issues_mess_code ON stock_issues(mess_code);
CREATE INDEX IF NOT EXISTS idx_stock_issue_items_server_seq ON stock_issue_items(server_seq);
CREATE INDEX IF NOT EXISTS idx_stock_issue_items_mess_code ON stock_issue_items(mess_code);
CREATE INDEX IF NOT EXISTS idx_meals_server_seq ON meals(server_seq);
CREATE INDEX IF NOT EXISTS idx_meals_mess_code ON meals(mess_code);
CREATE INDEX IF NOT EXISTS idx_meal_dishes_server_seq ON meal_dishes(server_seq);
CREATE INDEX IF NOT EXISTS idx_meal_dishes_mess_code ON meal_dishes(mess_code);
CREATE INDEX IF NOT EXISTS idx_meal_consumptions_server_seq ON meal_consumptions(server_seq);
CREATE INDEX IF NOT EXISTS idx_meal_consumptions_mess_code ON meal_consumptions(mess_code);
CREATE INDEX IF NOT EXISTS idx_meal_returns_server_seq ON meal_returns(server_seq);
CREATE INDEX IF NOT EXISTS idx_meal_returns_mess_code ON meal_returns(mess_code);
CREATE INDEX IF NOT EXISTS idx_wastage_server_seq ON wastage(server_seq);
CREATE INDEX IF NOT EXISTS idx_wastage_mess_code ON wastage(mess_code);
CREATE INDEX IF NOT EXISTS idx_stock_adjustments_server_seq ON stock_adjustments(server_seq);
CREATE INDEX IF NOT EXISTS idx_stock_adjustments_mess_code ON stock_adjustments(mess_code);
CREATE INDEX IF NOT EXISTS idx_stock_transfers_server_seq ON stock_transfers(server_seq);
CREATE INDEX IF NOT EXISTS idx_stock_transfers_mess_code ON stock_transfers(mess_code);
CREATE INDEX IF NOT EXISTS idx_notes_server_seq ON notes(server_seq);
CREATE INDEX IF NOT EXISTS idx_notes_mess_code ON notes(mess_code);

COMMIT;
