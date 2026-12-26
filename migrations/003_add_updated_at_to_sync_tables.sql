-- Migration 003: Add updated_at columns to sync tables
-- This migration adds updated_at timestamps to tables used in synchronization
-- to enable incremental sync (pull changes since last sync)

-- Add updated_at to stock_movements
ALTER TABLE stock_movements ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

-- Add updated_at to meal_plans
ALTER TABLE meal_plans ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

-- Add updated_at to meal_plan_dishes
ALTER TABLE meal_plan_dishes ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

-- Add updated_at to recipes
ALTER TABLE recipes ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

-- Add updated_at to recipe_ingredients
ALTER TABLE recipe_ingredients ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

-- Add updated_at to categories
ALTER TABLE categories ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

-- Add updated_at to units
ALTER TABLE units ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

-- Add updated_at to warehouses
ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

-- Add updated_at to weekly_menu_templates
ALTER TABLE weekly_menu_templates ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

-- Add updated_at to weekly_menu_template_meals
ALTER TABLE weekly_menu_template_meals ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

-- Add updated_at to weekly_menu_template_dishes
ALTER TABLE weekly_menu_template_dishes ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

-- Create triggers to auto-update updated_at on record updates
-- This ensures the timestamp is always current when records are modified

-- stock_movements trigger
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ language 'plpgsql';

-- Apply triggers to all tables
DROP TRIGGER IF EXISTS update_stock_movements_updated_at ON stock_movements;
CREATE TRIGGER update_stock_movements_updated_at
    BEFORE UPDATE ON stock_movements
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_meal_plans_updated_at ON meal_plans;
CREATE TRIGGER update_meal_plans_updated_at
    BEFORE UPDATE ON meal_plans
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_meal_plan_dishes_updated_at ON meal_plan_dishes;
CREATE TRIGGER update_meal_plan_dishes_updated_at
    BEFORE UPDATE ON meal_plan_dishes
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_recipes_updated_at ON recipes;
CREATE TRIGGER update_recipes_updated_at
    BEFORE UPDATE ON recipes
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_recipe_ingredients_updated_at ON recipe_ingredients;
CREATE TRIGGER update_recipe_ingredients_updated_at
    BEFORE UPDATE ON recipe_ingredients
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_categories_updated_at ON categories;
CREATE TRIGGER update_categories_updated_at
    BEFORE UPDATE ON categories
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_units_updated_at ON units;
CREATE TRIGGER update_units_updated_at
    BEFORE UPDATE ON units
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_warehouses_updated_at ON warehouses;
CREATE TRIGGER update_warehouses_updated_at
    BEFORE UPDATE ON warehouses
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_weekly_menu_templates_updated_at ON weekly_menu_templates;
CREATE TRIGGER update_weekly_menu_templates_updated_at
    BEFORE UPDATE ON weekly_menu_templates
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_weekly_menu_template_meals_updated_at ON weekly_menu_template_meals;
CREATE TRIGGER update_weekly_menu_template_meals_updated_at
    BEFORE UPDATE ON weekly_menu_template_meals
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_weekly_menu_template_dishes_updated_at ON weekly_menu_template_dishes;
CREATE TRIGGER update_weekly_menu_template_dishes_updated_at
    BEFORE UPDATE ON weekly_menu_template_dishes
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

-- Add indexes on updated_at for better sync query performance
CREATE INDEX IF NOT EXISTS idx_stock_movements_updated_at ON stock_movements(updated_at);
CREATE INDEX IF NOT EXISTS idx_meal_plans_updated_at ON meal_plans(updated_at);
CREATE INDEX IF NOT EXISTS idx_meal_plan_dishes_updated_at ON meal_plan_dishes(updated_at);
CREATE INDEX IF NOT EXISTS idx_recipes_updated_at ON recipes(updated_at);
CREATE INDEX IF NOT EXISTS idx_recipe_ingredients_updated_at ON recipe_ingredients(updated_at);
CREATE INDEX IF NOT EXISTS idx_categories_updated_at ON categories(updated_at);
CREATE INDEX IF NOT EXISTS idx_units_updated_at ON units(updated_at);
CREATE INDEX IF NOT EXISTS idx_warehouses_updated_at ON warehouses(updated_at);
CREATE INDEX IF NOT EXISTS idx_weekly_menu_templates_updated_at ON weekly_menu_templates(updated_at);
CREATE INDEX IF NOT EXISTS idx_weekly_menu_template_meals_updated_at ON weekly_menu_template_meals(updated_at);
CREATE INDEX IF NOT EXISTS idx_weekly_menu_template_dishes_updated_at ON weekly_menu_template_dishes(updated_at);
