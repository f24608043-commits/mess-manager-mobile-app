import * as SQLite from 'expo-sqlite';
import { randomUUID } from 'expo-crypto';
import { initSyncOutbox } from './syncOutbox';

// ============================================================================
// Masjid Mess Manager — local SQLite schema (offline-first, quantity-based)
//
// The database is the single source of truth. There is no server, no sync
// queue and no financial data. Stock truth lives in `stock_movements`;
// `stock_balances` is a projection recomputed from movements after every write.
//
// Schema versioning uses PRAGMA user_version:
//   0/1 -> legacy synced schema (items/purchases/meals/... + financial tables)
//   2    -> offline ration schema (this file)
// ============================================================================

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY, type TEXT DEFAULT 'item', name TEXT, name_ur TEXT, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS units (
  id TEXT PRIMARY KEY, code TEXT, name TEXT, name_ur TEXT,
  base_unit TEXT, conversion_factor REAL DEFAULT 1, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS warehouses (
  id TEXT PRIMARY KEY, name TEXT, name_ur TEXT, is_active INTEGER DEFAULT 1, created_at TEXT, updated_at TEXT);

CREATE TABLE IF NOT EXISTS items (
  id TEXT PRIMARY KEY, name TEXT, name_ur TEXT, category_id TEXT,
  unit_id TEXT, min_stock REAL DEFAULT 0, preferred_stock REAL DEFAULT 0,
  storage_location TEXT, expiry_date TEXT, notes TEXT,
  pack_factor REAL DEFAULT 1, pack_label TEXT,
  image_uri TEXT, is_active INTEGER DEFAULT 1, created_at TEXT);

-- stock_balances.qty is the only balance kept (no costs)
CREATE TABLE IF NOT EXISTS stock_balances (
  item_id TEXT NOT NULL, warehouse_id TEXT NOT NULL,
  qty REAL DEFAULT 0, updated_at TEXT,
  PRIMARY KEY (item_id, warehouse_id));

-- the ledger: every quantity change is one row
CREATE TABLE IF NOT EXISTS stock_movements (
  id TEXT PRIMARY KEY, item_id TEXT, warehouse_id TEXT, type TEXT,
  qty REAL, ref_type TEXT, ref_id TEXT, note TEXT,
  occurred_at TEXT, created_at TEXT, updated_at TEXT);
CREATE INDEX IF NOT EXISTS sm_item_idx ON stock_movements(item_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS sm_ref_idx ON stock_movements(ref_type, ref_id);
CREATE INDEX IF NOT EXISTS sm_date_idx ON stock_movements(occurred_at DESC);

-- incoming stock (replaces the old purchases module — no prices)
CREATE TABLE IF NOT EXISTS receipts (
  id TEXT PRIMARY KEY, receipt_no TEXT, received_from TEXT, receipt_type TEXT,
  received_at TEXT, notes TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS receipt_items (
  id TEXT PRIMARY KEY, receipt_id TEXT, item_id TEXT, qty REAL);
CREATE INDEX IF NOT EXISTS ri_receipt_idx ON receipt_items(receipt_id);

-- manual stock usage (replaces stock_issues)
CREATE TABLE IF NOT EXISTS stock_issues (
  id TEXT PRIMARY KEY, warehouse_id TEXT, purpose TEXT, issued_to TEXT,
  issued_by TEXT, issued_at TEXT, note TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS stock_issue_items (
  id TEXT PRIMARY KEY, issue_id TEXT, item_id TEXT, qty REAL);
CREATE INDEX IF NOT EXISTS sii_issue_idx ON stock_issue_items(issue_id);

CREATE TABLE IF NOT EXISTS wastage (
  id TEXT PRIMARY KEY, item_id TEXT, warehouse_id TEXT, qty REAL,
  reason TEXT, wastage_date TEXT, created_at TEXT);

CREATE TABLE IF NOT EXISTS stock_adjustments (
  id TEXT PRIMARY KEY, item_id TEXT, warehouse_id TEXT,
  system_qty REAL, actual_qty REAL, difference REAL, reason TEXT,
  created_at TEXT);

CREATE TABLE IF NOT EXISTS stock_transfers (
  id TEXT PRIMARY KEY, item_id TEXT, from_warehouse_id TEXT,
  to_warehouse_id TEXT, qty REAL, note TEXT, created_at TEXT,
  completed_at TEXT);

-- dishes (menu builder) — a recipe is a named set of ingredient quantities
-- scaled to base_servings people
CREATE TABLE IF NOT EXISTS recipes (
  id TEXT PRIMARY KEY, name TEXT, name_ur TEXT, meal_type TEXT,
  base_servings REAL DEFAULT 1, instructions TEXT, notes TEXT,
  image_uri TEXT, is_active INTEGER DEFAULT 1, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS recipe_ingredients (
  id TEXT PRIMARY KEY, recipe_id TEXT, item_id TEXT, qty REAL, created_at TEXT, updated_at TEXT);
CREATE INDEX IF NOT EXISTS rci_recipe_idx ON recipe_ingredients(recipe_id);

-- meal plans: one row per date+meal_type, dishes stored in meal_plan_dishes
CREATE TABLE IF NOT EXISTS meal_plans (
  id TEXT PRIMARY KEY, meal_date TEXT, meal_type TEXT, expected_people INTEGER,
  notes TEXT, status TEXT DEFAULT 'planned', created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS meal_plan_dishes (
  id TEXT PRIMARY KEY, plan_id TEXT, recipe_id TEXT, custom_name TEXT,
  sort_order INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT);
CREATE INDEX IF NOT EXISTS mpd_plan_idx ON meal_plan_dishes(plan_id);

-- weekly menu templates: recurring menu for each day of week
CREATE TABLE IF NOT EXISTS weekly_menu_templates (
  id TEXT PRIMARY KEY, name TEXT, is_active INTEGER DEFAULT 1, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS weekly_menu_template_meals (
  id TEXT PRIMARY KEY, template_id TEXT, day_of_week INTEGER, meal_type TEXT,
  expected_people INTEGER DEFAULT 100, notes TEXT, created_at TEXT, updated_at TEXT,
  UNIQUE(template_id, day_of_week, meal_type));
CREATE TABLE IF NOT EXISTS weekly_menu_template_dishes (
  id TEXT PRIMARY KEY, template_meal_id TEXT, recipe_id TEXT, custom_name TEXT,
  sort_order INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT);
CREATE INDEX IF NOT EXISTS wmt_template_idx ON weekly_menu_template_meals(template_id);
CREATE INDEX IF NOT EXISTS wmt_dish_idx ON weekly_menu_template_dishes(template_meal_id);

-- meal plan overrides: date-specific overrides of recurring templates
CREATE TABLE IF NOT EXISTS meal_plan_overrides (
  id TEXT PRIMARY KEY, mess_code TEXT, meal_date TEXT, meal_type TEXT,
  is_override INTEGER DEFAULT 1, notes TEXT, created_at TEXT, updated_at TEXT,
  UNIQUE(mess_code, meal_date, meal_type));
CREATE INDEX IF NOT EXISTS mpo_date_idx ON meal_plan_overrides(meal_date);

-- prepared meals (snapshot of what was actually cooked)
CREATE TABLE IF NOT EXISTS meals (
  id TEXT PRIMARY KEY, meal_plan_id TEXT, name TEXT,
  meal_date TEXT, meal_type TEXT, planned_servings INTEGER,
  actual_servings INTEGER, status TEXT, cook_name TEXT,
  notes TEXT, created_at TEXT, completed_at TEXT);
CREATE TABLE IF NOT EXISTS meal_dishes (
  id TEXT PRIMARY KEY, meal_id TEXT, recipe_id TEXT, custom_name TEXT,
  sort_order INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS meal_consumptions (
  id TEXT PRIMARY KEY, meal_id TEXT, item_id TEXT, qty REAL);
CREATE TABLE IF NOT EXISTS meal_returns (
  id TEXT PRIMARY KEY, meal_id TEXT, item_id TEXT, qty REAL);

-- notes & reminders (the Notes tab / mess diary)
CREATE TABLE IF NOT EXISTS notes (
  id TEXT PRIMARY KEY, title TEXT, body TEXT, category TEXT,
  priority TEXT DEFAULT 'normal', pinned INTEGER DEFAULT 0, done INTEGER DEFAULT 0,
  item_id TEXT, ref_type TEXT, ref_id TEXT,
  reminder_at TEXT, photo_uri TEXT,
  created_at TEXT, updated_at TEXT);
CREATE INDEX IF NOT EXISTS notes_created_idx ON notes(created_at DESC);
`;

// Columns added to legacy tables (CREATE IF NOT EXISTS won't alter them).
const ALTER_ITEMS = [
  'ALTER TABLE items ADD COLUMN preferred_stock REAL DEFAULT 0',
  'ALTER TABLE items ADD COLUMN expiry_date TEXT',
  'ALTER TABLE items ADD COLUMN notes TEXT',
  'ALTER TABLE items ADD COLUMN pack_factor REAL DEFAULT 1',
  'ALTER TABLE items ADD COLUMN pack_label TEXT',
  'ALTER TABLE items ADD COLUMN image_uri TEXT',
  'ALTER TABLE wastage ADD COLUMN meal_id TEXT',
  'ALTER TABLE meal_plans ADD COLUMN expected_people INTEGER',
  'ALTER TABLE meal_plans ADD COLUMN notes TEXT',
  'ALTER TABLE meals ADD COLUMN notes TEXT',
  'ALTER TABLE stock_issues ADD COLUMN issued_to TEXT',
  'ALTER TABLE recipes ADD COLUMN instructions TEXT',
  'ALTER TABLE recipes ADD COLUMN image_uri TEXT',
  'ALTER TABLE recipes ADD COLUMN created_at TEXT',
];
// Legacy tables whose columns must be dropped (financial data).
const DROP_TABLES = [
  'supplier_payments', 'expenses', 'budgets', 'users', 'notifications',
  'sync_queue', 'suppliers', 'purchase_items', 'purchases',
];
// Legacy columns to drop where supported (SQLite >= 3.35).
const DROP_COLUMNS: [string, string][] = [
  ['stock_balances', 'avg_cost'],
  ['stock_movements', 'unit_cost'],
  ['meals', 'cooking_expense'], ['meals', 'ingredient_cost'],
  ['meals', 'total_cost'], ['meals', 'waste_cost'], ['meals', 'waste_qty'],
  ['meal_consumptions', 'unit_cost'], ['meal_returns', 'unit_cost'],
  ['wastage', 'unit_cost'], ['wastage', 'value'],
];

let db: SQLite.SQLiteDatabase | null = null;

async function tryExec(sql: string) {
  try { await db!.execAsync(sql); } catch { /* column/table already gone or unsupported */ }
}

export async function initDb(): Promise<SQLite.SQLiteDatabase> {
  if (db) return db;
  db = await SQLite.openDatabaseAsync('mess_manager.db');
  await db.execAsync('PRAGMA journal_mode = WAL;');
  const ver = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const version = Number(ver?.user_version ?? 0);

  // 1. ensure every table exists (idempotent)
  await db.execAsync(SCHEMA);
  // 2. ensure new item columns exist on legacy installs
  for (const sql of ALTER_ITEMS) await tryExec(sql);
  // 3. idempotent fixups for columns renamed since the legacy schema
  await legacyFixups();

  if (version < 2) {
    await migrateV1toV2();
    await db.execAsync('PRAGMA user_version = 2');
  }
  await seedDefaultsIfEmpty();
  await initSyncOutbox();
  return db;
}

// Idempotent repairs for databases created by the legacy synced schema.
// Safe to run on every startup — every step is a no-op once applied.
async function legacyFixups() {
  const d = db!;
  await tryExec(`update stock_movements set type='receive' where type='purchase_receive'`);
  await tryExec(`update stock_movements set type='issue' where type='manual_issue'`);
  await tryExec(`update stock_movements set type='meal_return' where type='return'`);
  await tryExec(`update meal_plans set expected_people=planned_servings where expected_people is null`);
  await tryExec(`update stock_issues set issued_to=recipient where issued_to is null`);
  await tryExec(`update recipes set created_at=datetime('now') where created_at is null`);
  // recipe_ingredients gained an id PK — rebuild it preserving rows
  const riCols = await d.getAllAsync<{ name: string }>(`PRAGMA table_info(recipe_ingredients)`);
  if (riCols.length && !riCols.some(c => c.name === 'id')) {
    await tryExec(`alter table recipe_ingredients rename to recipe_ingredients_old`);
    await d.execAsync(
      `CREATE TABLE recipe_ingredients (
         id TEXT PRIMARY KEY, recipe_id TEXT, item_id TEXT, qty REAL);
       CREATE INDEX IF NOT EXISTS rci_recipe_idx ON recipe_ingredients(recipe_id);`);
    await tryExec(
      `insert into recipe_ingredients(id,recipe_id,item_id,qty)
       select lower(hex(randomblob(16))), recipe_id, item_id, qty from recipe_ingredients_old`);
    await tryExec(`drop table recipe_ingredients_old`);
  }
}

// ---------- migration: legacy synced schema -> offline ration schema ----------
async function migrateV1toV2() {
  const d = db!;
  // receipts <- purchases (quantities preserved, money ignored)
  const hasPurchases = await d.getFirstAsync<{ n: number }>(
    `select count(*) n from sqlite_master where type='table' and name='purchases'`);
  const oldCols = hasPurchases
    ? await d.getAllAsync<{ name: string }>(`PRAGMA table_info(purchases)`)
    : [];
  const colNames = new Set(oldCols.map(c => c.name));
  if (colNames.has('id')) {
    const purRows = await d.getAllAsync<any>('select * from purchases');
    const supName = new Map<string, string>();
    const hasSup = await d.getFirstAsync<{ n: number }>(
      `select count(*) n from sqlite_master where type='table' and name='suppliers'`);
    if (hasSup) {
      for (const s of await d.getAllAsync<any>('select id,name from suppliers')) supName.set(s.id, s.name);
    }
    for (const p of purRows) {
      const from = (p.supplier_id && supName.get(p.supplier_id)) || p.invoice_no || 'Market';
      const rtype = /donat/i.test(String(p.notes ?? '') + String(p.invoice_no ?? '')) ? 'donation' : 'market';
      await d.runAsync(
        `insert or ignore into receipts(id,receipt_no,received_from,receipt_type,received_at,notes,created_at)
         values(?,?,?,?,?,?,?)`,
        [p.id, p.invoice_no ?? null, from, rtype,
         p.purchase_date ?? p.created_at ?? new Date().toISOString(),
         p.notes ?? null, p.created_at ?? new Date().toISOString()]);
      const items = await d.getAllAsync<any>(
        `select * from purchase_items where purchase_id=?`, [p.id]).catch(() => [] as any[]);
      for (const it of items) {
        await d.runAsync(
          `insert or ignore into receipt_items(id,receipt_id,item_id,qty) values(?,?,?,?)`,
          [`${p.id}:${it.item_id}`, p.id, it.item_id, Number(it.qty) || 0]);
      }
    }
  }
  // meal_plan_dishes <- meal_plans.recipe_id / custom_name
  const plans = await d.getAllAsync<any>(`select * from meal_plans`).catch(() => [] as any[]);
  for (const p of plans) {
    if (p.recipe_id || p.custom_name) {
      await d.runAsync(
        `insert or ignore into meal_plan_dishes(id,plan_id,recipe_id,custom_name,sort_order) values(?,?,?,?,0)`,
        [`${p.id}:d0`, p.id, p.recipe_id ?? null, p.custom_name ?? null]);
    }
    // multi-dish snapshot for prepared meals
    const meals = await d.getAllAsync<any>(`select * from meals where meal_plan_id=?`, [p.id])
      .catch(() => [] as any[]);
    for (const m of meals) {
      if (m.recipe_id || m.name) {
        await d.runAsync(
          `insert or ignore into meal_dishes(id,meal_id,recipe_id,custom_name,sort_order) values(?,?,?,?,0)`,
          [`${m.id}:d0`, m.id, m.recipe_id ?? null, m.custom_name ?? m.name ?? null]);
      }
    }
  }
  // remove financial tables & cost columns
  for (const t of DROP_TABLES) await tryExec(`DROP TABLE IF EXISTS ${t}`);
  for (const [t, c] of DROP_COLUMNS) await tryExec(`ALTER TABLE ${t} DROP COLUMN ${c}`);
  // strip supplier/payments leftovers inside receipts
  await tryExec(`update items set is_active=1 where is_active is null`);
}

// ---------- default seed data (only when tables are empty) ----------
async function seedDefaultsIfEmpty() {
  const d = db!;
  const anyCat = await d.getFirstAsync<{ n: number }>(`select count(*) n from categories`);
  if (!anyCat?.n) {
    const itemCats: [string, string, string?][] = [
      ['cat-grains', 'Grains', 'اناج'], ['cat-pulses', 'Pulses', 'دال'],
      ['cat-veg', 'Vegetables', 'سبزیاں'], ['cat-meat', 'Meat', 'گوشت'],
      ['cat-oil', 'Oil & Ghee', 'تیل اور گھی'], ['cat-dairy', 'Dairy', 'دودھ'],
      ['cat-spices', 'Spices', 'مصالحے'], ['cat-grocery', 'Groceries', 'راشن'],
      ['cat-breakfast', 'Breakfast Items', 'ناشتہ'], ['cat-bev', 'Beverages', 'مشروبات'],
      ['cat-other', 'Other', 'دیگر'],
    ];
    for (const [id, name, name_ur] of itemCats) {
      await d.runAsync(`insert or ignore into categories(id,type,name,name_ur) values(?,?,?,?)`,
        [id, 'item', name, name_ur ?? null]);
    }
    const noteCats: [string, string][] = [
      ['ncat-general', 'General'], ['ncat-stock', 'Ration Stock'],
      ['ncat-meal', 'Meal Preparation'], ['ncat-donation', 'Donation'],
      ['ncat-kitchen', 'Kitchen'], ['ncat-maint', 'Maintenance'],
      ['ncat-important', 'Important'], ['ncat-other', 'Other'],
    ];
    for (const [id, name] of noteCats) {
      await d.runAsync(`insert or ignore into categories(id,type,name,name_ur) values(?,?,?,?)`,
        [id, 'note', name, null]);
    }
  }
  const anyUnit = await d.getFirstAsync<{ n: number }>(`select count(*) n from units`);
  if (!anyUnit?.n) {
    const units: [string, string, string, string?][] = [
      ['u-kg', 'kg', 'Kilogram', 'کلوگرام'], ['u-g', 'g', 'Gram', 'گرام'],
      ['u-l', 'l', 'Litre', 'لیٹر'], ['u-ml', 'ml', 'Millilitre', 'ملی لیٹر'],
      ['u-pc', 'pc', 'Piece', 'عدد'], ['u-pkt', 'pkt', 'Packet', 'پیکٹ'],
      ['u-bag', 'bag', 'Bag', 'بوری'], ['u-ctn', 'ctn', 'Carton', 'کارتن'],
      ['u-doz', 'doz', 'Dozen', 'درجن'],
    ];
    for (const [id, code, name, name_ur] of units) {
      await d.runAsync(`insert or ignore into units(id,code,name,name_ur,base_unit,conversion_factor) values(?,?,?,?,?,1)`,
        [id, code, name, name_ur ?? null, code]);
    }
  }
  const anyWh = await d.getFirstAsync<{ n: number }>(`select count(*) n from warehouses`);
  if (!anyWh?.n) {
    await d.runAsync(`insert or ignore into warehouses(id,name,name_ur,is_active) values('wh-main','Main Store','مرکزی گودام',1)`);
  }
  const defaults: [string, string][] = [
    ['mess_name', 'Mustafai-Mess'], ['mess_name_ur', ''],
    ['mess_code', ''], ['language', 'en'], ['default_people', '100'],
    ['pin_hash', ''], ['last_backup_at', ''],
  ];
  for (const [k, v] of defaults) {
    await d.runAsync(`insert or replace into app_settings(key,value) values(?,?)`, [k, v]);
  }

  // Generate unique mess code if not exists
  const existingCode = await d.getFirstAsync<{ value: string }>(`select value from app_settings where key='mess_code'`);
  if (!existingCode?.value) {
    const code = 'M' + Math.random().toString(36).substring(2, 8).toUpperCase();
    await d.runAsync(`insert or replace into app_settings(key,value) values(?,?)`, ['mess_code', code]);
  }

  // Seed ration items if items table is empty
  const anyItem = await d.getFirstAsync<{ n: number }>(`select count(*) n from items`);
  if (!anyItem?.n) {
    const now = new Date().toISOString();
    const whId = 'wh-main';
    
    // Ration items with categories and quantities
    const rationItems: [string, string, string, string, number, string][] = [
      // Grains (اناج)
      ['item-rice', 'Rice', 'cat-grains', 'u-kg', 180, 'kg'],
      ['item-wheat-flour', 'Wheat Flour', 'cat-grains', 'u-kg', 192, 'kg'],
      ['item-maize-flour', 'Maize Flour', 'cat-grains', 'u-kg', 2, 'kg'],
      ['item-yellow-maize', 'Yellow Maize', 'cat-grains', 'u-pkt', 15, 'pkt'],
      ['item-chickpea-flour', 'Chickpea Flour', 'cat-grains', 'u-pkt', 11, 'pkt'],
      ['item-millet', 'Millet', 'cat-grains', 'u-kg', 500, 'kg'],
      ['item-wheat-chaff', 'Wheat Chaff', 'cat-grains', 'u-kg', 1200, 'kg'],
      ['item-oil', 'Oil', 'cat-oil', 'u-l', 45, 'L'],
      ['item-salt', 'Salt', 'cat-spices', 'u-bag', 1, 'bag'],
      ['item-sugar', 'Sugar', 'cat-grocery', 'u-kg', 50, 'kg'],
      ['item-lentils', 'Lentils', 'cat-pulses', 'u-kg', 50, 'kg'],
      // Spices (مصالحے)
      ['item-red-chili', 'Red Chili', 'cat-spices', 'u-pkt', 451, 'pkt'],
      ['item-black-pepper', 'Black Pepper', 'cat-spices', 'u-pkt', 55, 'pkt'],
      ['item-green-chili', 'Green Chili', 'cat-veg', 'u-pkt', 25, 'pkt'],
      ['item-cumin', 'Cumin', 'cat-spices', 'u-pkt', 40, 'pkt'],
      ['item-fenugreek', 'Fenugreek', 'cat-spices', 'u-pkt', 50, 'pkt'],
      ['item-turmeric', 'Turmeric', 'cat-spices', 'u-pkt', 80, 'pkt'],
      ['item-mixed-spices', 'Mixed Spices', 'cat-spices', 'u-pkt', 600, 'pkt'],
      ['item-coriander', 'Coriander', 'cat-spices', 'u-pkt', 110, 'pkt'],
      ['item-bay-leaf', 'Bay Leaf', 'cat-spices', 'u-pkt', 50, 'pkt'],
      ['item-cardamom', 'Cardamom', 'cat-spices', 'u-pkt', 9, 'pkt'],
      ['item-ginger', 'Ginger', 'cat-spices', 'u-pkt', 8, 'pkt'],
      ['item-garlic', 'Garlic', 'cat-spices', 'u-pkt', 5, 'pkt'],
      ['item-nutmeg', 'Nutmeg', 'cat-spices', 'u-pkt', 1, 'pkt'],
      ['item-cloves', 'Cloves', 'cat-spices', 'u-pkt', 5, 'pkt'],
      ['item-cinnamon', 'Cinnamon', 'cat-spices', 'u-pkt', 1, 'pkt'],
      ['item-star-anise', 'Star Anise', 'cat-spices', 'u-pkt', 1, 'pkt'],
      ['item-mace', 'Mace', 'cat-spices', 'u-pkt', 2, 'pkt'],
      // Beans (دالیں)
      ['item-chickpeas', 'Chickpeas', 'cat-pulses', 'u-kg', 375, 'kg'],
      ['item-black-chickpeas', 'Black Chickpeas', 'cat-pulses', 'u-kg', 50, 'kg'],
      ['item-toor-dal', 'Toor Dal', 'cat-pulses', 'u-kg', 300, 'kg'],
      ['item-masoor-dal', 'Masoor Dal', 'cat-pulses', 'u-kg', 400, 'kg'],
      ['item-moong-dal', 'Moong Dal', 'cat-pulses', 'u-kg', 125, 'kg'],
      ['item-urad-dal', 'Urad Dal', 'cat-pulses', 'u-kg', 150, 'kg'],
      ['item-rajma', 'Rajma', 'cat-pulses', 'u-kg', 100, 'kg'],
      ['item-lobia', 'Lobia', 'cat-pulses', 'u-kg', 350, 'kg'],
      ['item-white-chickpeas', 'White Chickpeas', 'cat-pulses', 'u-kg', 6, 'kg'],
      ['item-sabut-masoor', 'Sabut Masoor', 'cat-pulses', 'u-kg', 11, 'kg'],
      ['item-chana-dal', 'Chana Dal', 'cat-pulses', 'u-kg', 1, 'kg'],
      ['item-soybean', 'Soybean', 'cat-pulses', 'u-kg', 2, 'kg'],
      ['item-moth', 'Moth', 'cat-pulses', 'u-kg', 5, 'kg'],
      ['item-sabut-urad', 'Sabut Urad', 'cat-pulses', 'u-kg', 14, 'kg'],
      ['item-chickpea-flour2', 'Chickpea Flour', 'cat-pulses', 'u-kg', 2, 'kg'],
      // Other Items
      ['item-rice2', 'Rice', 'cat-grains', 'u-kg', 125, 'kg'],
      ['item-onion', 'Onion', 'cat-veg', 'u-kg', 75, 'kg'],
      ['item-potato', 'Potato', 'cat-veg', 'u-kg', 100, 'kg'],
      ['item-eggs', 'Eggs', 'cat-meat', 'u-pc', 50, 'pc'],
      ['item-tea', 'Tea', 'cat-bev', 'u-kg', 10, 'kg'],
      ['item-soap', 'Soap', 'cat-other', 'u-ctn', 1, 'ctn'],
      ['item-tape', 'Tape', 'cat-other', 'u-pkt', 5, 'pkt'],
      ['item-tape-roll', 'Tape Roll', 'cat-other', 'u-pc', 2, 'pc'],
      ['item-milk-powder', 'Milk Powder', 'cat-dairy', 'u-g', 200, 'g'],
      ['item-detergent', 'Detergent', 'cat-other', 'u-pkt', 30, 'pkt'],
      ['item-bucket', 'Bucket', 'cat-other', 'u-pc', 20, 'pc'],
      ['item-jug', 'Jug', 'cat-other', 'u-pc', 2, 'pc'],
      ['item-mug', 'Mug', 'cat-other', 'u-pc', 20, 'pc'],
      ['item-glass', 'Glass', 'cat-other', 'u-pc', 10, 'pc'],
      ['item-plate', 'Plate', 'cat-other', 'u-pkt', 1, 'pkt'],
      ['item-spoon', 'Spoon', 'cat-other', 'u-pkt', 1, 'pkt'],
    ];

    for (const [id, name, catId, unitId, qty, unitCode] of rationItems) {
      await d.runAsync(
        `insert or ignore into items(id,name,category_id,unit_id,created_at) values(?,?,?,?,?)`,
        [id, name, catId, unitId, now]);
      await d.runAsync(
        `insert or ignore into stock_balances(item_id,warehouse_id,qty,updated_at) values(?,?,?,?)`,
        [id, whId, qty, now]);
      await d.runAsync(
        `insert or ignore into stock_movements(id,item_id,warehouse_id,type,qty,ref_type,occurred_at,created_at) values(?,?,?,?,?,?,?,?)`,
        [`${id}:opening`, id, whId, 'opening', qty, 'opening', now, now]);
    }

    // Recipes for weekly menu
    const recipes: [string, string, string][] = [
      ['rec-potato-egg-bhujia', 'Potato Egg Bhujia', 'breakfast'],
      ['rec-potato-carrot', 'Potato Carrot', 'lunch'],
      ['rec-haleem', 'Haleem', 'dinner'],
      ['rec-black-chickpeas', 'Black Chickpeas', 'lunch'],
      ['rec-potato-spinach', 'Potato Spinach', 'lunch'],
      ['rec-chickpea-rice', 'Chickpea Rice', 'dinner'],
      ['rec-milk-baqar-khani', 'Milk Baqar Khani', 'breakfast'],
      ['rec-potato-chicken', 'Potato Chicken', 'lunch'],
      ['rec-moong-masoor-dal', 'Moong Masoor Dal', 'dinner'],
      ['rec-chicken-chickpeas', 'Chicken Chickpeas', 'lunch'],
      ['rec-karhi-pakora', 'Karhi Pakora', 'dinner'],
      ['rec-sabut-masoor', 'Sabut Masoor', 'lunch'],
      ['rec-tea-rusk', 'Tea Rusk', 'breakfast'],
      ['rec-chicken-biryani', 'Chicken Biryani', 'lunch'],
      ['rec-dal-pumpkin', 'Dal Pumpkin', 'dinner'],
      ['rec-shahi-chickpeas', 'Shahi Chickpeas', 'lunch'],
      ['rec-spinach-turnips', 'Spinach Turnips', 'lunch'],
      ['rec-dal-rice', 'Dal Rice', 'dinner'],
      ['rec-rajma', 'Rajma', 'lunch'],
      ['rec-potato-mutton', 'Potato Mutton', 'dinner'],
    ];

    for (const [id, name, mealType] of recipes) {
      await d.runAsync(
        `insert or ignore into recipes(id,name,meal_type,base_servings,created_at) values(?,?,?,100,?)`,
        [id, name, mealType, now]);
    }

    // Meal plans for 7 days
    const weeklyMenu: [string, string, string[]][] = [
      ['2026-12-29', 'Monday', ['rec-potato-egg-bhujia', 'rec-potato-carrot', 'rec-haleem']],
      ['2026-12-30', 'Tuesday', ['rec-black-chickpeas', 'rec-potato-spinach', 'rec-chickpea-rice']],
      ['2026-12-31', 'Wednesday', ['rec-milk-baqar-khani', 'rec-potato-chicken', 'rec-moong-masoor-dal']],
      ['2027-01-01', 'Thursday', ['rec-chicken-chickpeas', 'rec-karhi-pakora', 'rec-sabut-masoor']],
      ['2027-01-02', 'Friday', ['rec-tea-rusk', 'rec-chicken-biryani', 'rec-dal-pumpkin']],
      ['2027-01-03', 'Saturday', ['rec-shahi-chickpeas', 'rec-spinach-turnips', 'rec-karhi-pakora']],
      ['2027-01-04', 'Sunday', ['rec-dal-rice', 'rec-rajma', 'rec-potato-mutton']],
    ];

    for (const [date, day, recipeIds] of weeklyMenu) {
      for (let i = 0; i < recipeIds.length; i++) {
        const recipeId = recipeIds[i];
        const mealType = i === 0 ? 'breakfast' : (i === 1 ? 'lunch' : 'dinner');
        const planId = `plan-${date}-${mealType}`;
        await d.runAsync(
          `insert or ignore into meal_plans(id,meal_date,meal_type,expected_people,status,created_at) values(?,?,?,?,?,?)`,
          [planId, date, mealType, 100, 'planned', now]);
        await d.runAsync(
          `insert or ignore into meal_plan_dishes(id,plan_id,recipe_id,sort_order) values(?,?,?,?)`,
          [`${planId}:d0`, planId, recipeId, 0]);
      }
    }
  }
}

export function getDb(): SQLite.SQLiteDatabase {
  if (!db) throw new Error('db_not_initialized');
  return db;
}

export async function exec(sql: string, params: any[] = []) {
  return getDb().runAsync(sql, params);
}
export async function all<T = any>(sql: string, params: any[] = []): Promise<T[]> {
  return getDb().getAllAsync<T>(sql, params) as Promise<T[]>;
}
export async function get<T = any>(sql: string, params: any[] = []): Promise<T | null> {
  return getDb().getFirstAsync<T>(sql, params);
}

/** Run multiple writes atomically; rolls back on error.
 *  Uses execAsync BEGIN/COMMIT — withExclusiveTransactionAsync deadlocks when
 *  the callback issues further queries on the same connection. */
export async function tx<T>(fn: () => Promise<T>): Promise<T> {
  const d = getDb();
  await d.execAsync('BEGIN IMMEDIATE');
  try {
    const r = await fn();
    await d.execAsync('COMMIT');
    return r;
  } catch (e) {
    await d.execAsync('ROLLBACK').catch(() => {});
    throw e;
  }
}

// ---------- change notifications (UI refresh after writes) ----------
const changeListeners = new Set<() => void>();
export function onDbChange(l: () => void): () => void {
  changeListeners.add(l);
  return () => changeListeners.delete(l);
}
export function notifyDbChange() {
  changeListeners.forEach(l => { try { l(); } catch {} });
}

// ---------- settings ----------
export async function settingGet(key: string): Promise<string> {
  const r = await get<{ value: string }>('select value from app_settings where key=?', [key]);
  return r?.value ?? '';
}
export async function settingSet(key: string, value: string) {
  await exec('insert or replace into app_settings(key,value) values(?,?)', [key, String(value)]);
}

// ---------- stock math ----------

export const MOVEMENT_SIGNS: Record<string, number> = {
  receive: 1, opening: 1, return: 1, meal_return: 1, transfer_in: 1,
  issue: -1, meal_issue: -1, wastage: -1, transfer_out: -1,
  adjustment: 0, // signed delta in qty
};
// legacy type names that may still exist in old rows
const LEGACY_SIGN: Record<string, number> = {
  purchase_receive: 1, manual_issue: -1,
};

export function movementDelta(type: string, qty: number): number {
  if (type === 'adjustment') return Number(qty);
  const s = MOVEMENT_SIGNS[type] ?? LEGACY_SIGN[type];
  if (s === undefined) return 0;
  return s * Math.abs(Number(qty));
}

export async function balanceOf(itemId: string, warehouseId: string): Promise<number> {
  const b = await get<{ qty: number }>(
    'select qty from stock_balances where item_id=? and warehouse_id=?',
    [itemId, warehouseId]);
  return Number(b?.qty ?? 0);
}

/** Recompute a balance from the movement ledger (source of truth). */
export async function recomputeBalance(itemId: string, warehouseId: string) {
  const rows = await all<{ type: string; qty: number }>(
    `select type, qty from stock_movements where item_id=? and warehouse_id=?`,
    [itemId, warehouseId]);
  let qty = 0;
  for (const r of rows) qty += movementDelta(r.type, r.qty);
  qty = Math.round(qty * 10000) / 10000;
  await exec(
    `insert or replace into stock_balances(item_id,warehouse_id,qty,updated_at) values(?,?,?,?)`,
    [itemId, warehouseId, Math.max(qty, 0), new Date().toISOString()]);
  return qty;
}

export async function totalQtyOf(itemId: string): Promise<number> {
  const r = await get<{ q: number }>(
    `select coalesce(sum(qty),0) q from stock_balances where item_id=?`, [itemId]);
  return Number(r?.q ?? 0);
}

/** Insert a ledger row, then recompute the balance. Validates negative stock. */
export async function insertMovement(m: {
  id?: string; item_id: string; warehouse_id: string; type: string;
  qty: number; ref_type?: string | null; ref_id?: string | null;
  note?: string | null; occurred_at?: string;
}) {
  const id = m.id ?? randomUUID();
  const dup = await get('select id from stock_movements where id=?', [id]);
  if (dup) return id;
  const delta = movementDelta(m.type, m.qty);
  if (delta < 0) {
    const cur = await balanceOf(m.item_id, m.warehouse_id);
    if (cur + delta < -1e-9) {
      throw new Error(`insufficient_stock: have ${cur}, need ${Math.abs(delta)}`);
    }
  }
  await exec(
    `insert into stock_movements(id,item_id,warehouse_id,type,qty,ref_type,ref_id,note,occurred_at,created_at)
     values(?,?,?,?,?,?,?,?,?,?)`,
    [id, m.item_id, m.warehouse_id, m.type, delta, m.ref_type ?? null, m.ref_id ?? null,
     m.note ?? null, m.occurred_at ?? new Date().toISOString(), new Date().toISOString()]);
  await recomputeBalance(m.item_id, m.warehouse_id);
  return id;
}

// ---------- item helpers ----------

export async function itemUnitCode(itemId: string): Promise<string> {
  const r = await get<{ code: string }>(
    `select u.code from items i join units u on u.id=i.unit_id where i.id=?`, [itemId]);
  return r?.code ?? '';
}

// ---------- receipts (incoming stock) ----------

export async function receiptCreate(r: {
  id?: string; receipt_no?: string; received_from?: string; receipt_type?: string;
  received_at?: string; notes?: string;
  items: { item_id: string; qty: number; warehouse_id?: string }[];
}) {
  const id = r.id ?? randomUUID();
  const wh = r.items[0]?.warehouse_id ?? (await defaultWarehouseId());
  await tx(async () => {
    await exec(
      `insert into receipts(id,receipt_no,received_from,receipt_type,received_at,notes,created_at)
       values(?,?,?,?,?,?,?)`,
      [id, r.receipt_no ?? null, r.received_from ?? null,
       r.receipt_type ?? 'market', r.received_at ?? new Date().toISOString(),
       r.notes ?? null, new Date().toISOString()]);
    for (const it of r.items) {
      const qtyN = Number(it.qty);
      if (!(qtyN > 0)) continue;
      await exec(`insert into receipt_items(id,receipt_id,item_id,qty) values(?,?,?,?)`,
        [randomUUID(), id, it.item_id, qtyN]);
      await insertMovement({
        item_id: it.item_id, warehouse_id: it.warehouse_id ?? wh,
        type: 'receive', qty: qtyN, ref_type: 'receipt', ref_id: id,
        occurred_at: r.received_at,
      });
    }
  });
  notifyDbChange();
  return id;
}

export async function receiptDelete(id: string) {
  const rows = await all<any>(`select * from receipt_items where receipt_id=?`, [id]);
  await tx(async () => {
    for (const it of rows) {
      const wh = await warehouseOfMovement(`${id}`) ?? (await defaultWarehouseId());
      await exec(`delete from stock_movements where ref_type='receipt' and ref_id=? and item_id=?`, [id, it.item_id]);
      await recomputeBalance(it.item_id, wh);
    }
    await exec(`delete from receipt_items where receipt_id=?`, [id]);
    await exec(`delete from receipts where id=?`, [id]);
  });
  notifyDbChange();
}

async function warehouseOfMovement(_refId: string): Promise<string | null> {
  return defaultWarehouseId();
}

export async function receiptUpdate(id: string, r: {
  receipt_no?: string; received_from?: string; receipt_type?: string;
  received_at?: string; notes?: string;
  items: { item_id: string; qty: number; warehouse_id?: string }[];
}) {
  await receiptDelete(id);
  await receiptCreate({ ...r, id });
}

// ---------- stock issues (manual use) ----------

export async function issueCreate(i: {
  id?: string; warehouse_id?: string; purpose?: string; issued_to?: string;
  issued_by?: string; issued_at?: string; note?: string;
  items: { item_id: string; qty: number }[];
}) {
  const id = i.id ?? randomUUID();
  const wh = i.warehouse_id ?? (await defaultWarehouseId());
  await tx(async () => {
    await exec(
      `insert into stock_issues(id,warehouse_id,purpose,issued_to,issued_by,issued_at,note,created_at)
       values(?,?,?,?,?,?,?,?)`,
      [id, wh, i.purpose ?? 'general', i.issued_to ?? null, i.issued_by ?? null,
       i.issued_at ?? new Date().toISOString(), i.note ?? null, new Date().toISOString()]);
    for (const it of i.items) {
      const qtyN = Number(it.qty);
      if (!(qtyN > 0)) continue;
      await exec(`insert into stock_issue_items(id,issue_id,item_id,qty) values(?,?,?,?)`,
        [randomUUID(), id, it.item_id, qtyN]);
      await insertMovement({
        item_id: it.item_id, warehouse_id: wh, type: 'issue', qty: qtyN,
        ref_type: 'issue', ref_id: id, note: i.purpose, occurred_at: i.issued_at,
      });
    }
  });
  notifyDbChange();
  return id;
}

export async function issueDelete(id: string) {
  const rows = await all<any>(`select * from stock_issue_items where issue_id=?`, [id]);
  const iss = await get<any>(`select warehouse_id from stock_issues where id=?`, [id]);
  await tx(async () => {
    for (const it of rows) {
      await exec(`delete from stock_movements where ref_type='issue' and ref_id=? and item_id=?`, [id, it.item_id]);
      await recomputeBalance(it.item_id, iss?.warehouse_id ?? (await defaultWarehouseId()));
    }
    await exec(`delete from stock_issue_items where issue_id=?`, [id]);
    await exec(`delete from stock_issues where id=?`, [id]);
  });
  notifyDbChange();
}

// ---------- wastage ----------

export async function wastageCreate(w: {
  id?: string; item_id: string; warehouse_id?: string; qty: number;
  reason?: string; wastage_date?: string;
}) {
  const id = w.id ?? randomUUID();
  const wh = w.warehouse_id ?? (await defaultWarehouseId());
  await tx(async () => {
    await exec(
      `insert into wastage(id,item_id,warehouse_id,qty,reason,wastage_date,created_at) values(?,?,?,?,?,?,?)`,
      [id, w.item_id, wh, Number(w.qty), w.reason ?? null,
       w.wastage_date ?? new Date().toISOString().slice(0, 10), new Date().toISOString()]);
    await insertMovement({
      item_id: w.item_id, warehouse_id: wh, type: 'wastage', qty: w.qty,
      ref_type: 'wastage', ref_id: id, note: w.reason, occurred_at: w.wastage_date,
    });
  });
  notifyDbChange();
  return id;
}

export async function wastageDelete(id: string) {
  const w = await get<any>(`select * from wastage where id=?`, [id]);
  if (!w) return;
  await tx(async () => {
    await exec(`delete from stock_movements where ref_type='wastage' and ref_id=?`, [id]);
    await exec(`delete from wastage where id=?`, [id]);
    await recomputeBalance(w.item_id, w.warehouse_id);
  });
  notifyDbChange();
}

// ---------- stock verification / adjustment ----------

export async function adjustmentCreate(a: {
  id?: string; item_id: string; warehouse_id?: string;
  actual_qty: number; reason?: string;
}) {
  const id = a.id ?? randomUUID();
  const wh = a.warehouse_id ?? (await defaultWarehouseId());
  const sys = await balanceOf(a.item_id, wh);
  const actual = Number(a.actual_qty);
  const diff = Math.round((actual - sys) * 10000) / 10000;
  if (Math.abs(diff) < 1e-9) return null;
  await tx(async () => {
    await exec(
      `insert into stock_adjustments(id,item_id,warehouse_id,system_qty,actual_qty,difference,reason,created_at)
       values(?,?,?,?,?,?,?,?)`,
      [id, a.item_id, wh, sys, actual, diff, a.reason ?? null, new Date().toISOString()]);
    await insertMovement({
      item_id: a.item_id, warehouse_id: wh, type: 'adjustment', qty: diff,
      ref_type: 'adjustment', ref_id: id, note: a.reason,
    });
  });
  notifyDbChange();
  return id;
}

// ---------- transfers ----------

export async function transferCreate(t: {
  id?: string; item_id: string; from_warehouse_id: string; to_warehouse_id: string;
  qty: number; note?: string;
}) {
  const id = t.id ?? randomUUID();
  await tx(async () => {
    await exec(
      `insert into stock_transfers(id,item_id,from_warehouse_id,to_warehouse_id,qty,note,created_at,completed_at)
       values(?,?,?,?,?,?,?,?)`,
      [id, t.item_id, t.from_warehouse_id, t.to_warehouse_id, Number(t.qty),
       t.note ?? null, new Date().toISOString(), new Date().toISOString()]);
    await insertMovement({ item_id: t.item_id, warehouse_id: t.from_warehouse_id,
      type: 'transfer_out', qty: t.qty, ref_type: 'transfer', ref_id: id });
    await insertMovement({ item_id: t.item_id, warehouse_id: t.to_warehouse_id,
      type: 'transfer_in', qty: t.qty, ref_type: 'transfer', ref_id: id });
  });
  notifyDbChange();
  return id;
}

// ---------- meal plans (multi-dish) ----------

export async function planCreate(p: {
  id?: string; meal_date: string; meal_type: string; expected_people?: number;
  notes?: string; dishes: { recipe_id?: string; custom_name?: string }[];
}) {
  const id = p.id ?? randomUUID();
  await tx(async () => {
    await exec(
      `insert into meal_plans(id,meal_date,meal_type,expected_people,notes,status,created_at)
       values(?,?,?,?,?,'planned',?)`,
      [id, p.meal_date, p.meal_type, p.expected_people ?? null,
       p.notes ?? null, new Date().toISOString()]);
    let ord = 0;
    for (const dsh of p.dishes) {
      await exec(
        `insert into meal_plan_dishes(id,plan_id,recipe_id,custom_name,sort_order) values(?,?,?,?,?)`,
        [randomUUID(), id, dsh.recipe_id ?? null, dsh.custom_name ?? null, ord++]);
    }
  });
  notifyDbChange();
  return id;
}

export async function planUpdate(id: string, p: {
  meal_date?: string; meal_type?: string; expected_people?: number;
  notes?: string; dishes?: { recipe_id?: string; custom_name?: string }[];
}) {
  await tx(async () => {
    const fields: [string, any][] = [
      ['meal_date', p.meal_date], ['meal_type', p.meal_type],
      ['expected_people', p.expected_people], ['notes', p.notes],
    ];
    const sets: string[] = [];
    const params: any[] = [];
    for (const [k, v] of fields) {
      if (v !== undefined) { sets.push(`${k}=?`); params.push(v); }
    }
    if (sets.length) await exec(`update meal_plans set ${sets.join(',')} where id=?`, [...params, id]);
    if (Array.isArray(p.dishes)) {
      await exec(`delete from meal_plan_dishes where plan_id=?`, [id]);
      let ord = 0;
      for (const d of p.dishes) {
        await exec(`insert into meal_plan_dishes(id,plan_id,recipe_id,custom_name,sort_order) values(?,?,?,?,?)`,
          [randomUUID(), id, d.recipe_id ?? null, d.custom_name ?? null, ord++]);
      }
    }
  });
  notifyDbChange();
}

export async function planDelete(id: string) {
  await tx(async () => {
    await exec(`delete from meal_plan_dishes where plan_id=?`, [id]);
    await exec(`delete from meal_plans where id=?`, [id]);
  });
  notifyDbChange();
}

export async function planDishes(planId: string) {
  return all<any>(
    `select d.*, r.name as recipe_name, r.name_ur as recipe_name_ur, r.base_servings
     from meal_plan_dishes d left join recipes r on r.id=d.recipe_id
     where d.plan_id=? order by d.sort_order`, [planId]);
}

// ---------- recipes (menu builder) ----------

export async function recipeCreate(r: {
  id?: string; name: string; name_ur?: string; meal_type?: string;
  base_servings?: number; instructions?: string; notes?: string;
  image_uri?: string;
  ingredients: { item_id: string; qty: number }[];
}) {
  const id = r.id ?? randomUUID();
  await tx(async () => {
    await exec(
      `insert into recipes(id,name,name_ur,meal_type,base_servings,instructions,notes,image_uri,is_active,created_at)
       values(?,?,?,?,?,?,?,?,1,?)`,
      [id, r.name, r.name_ur ?? null, r.meal_type ?? null,
       Number(r.base_servings) || 1, r.instructions ?? null, r.notes ?? null,
       r.image_uri ?? null, new Date().toISOString()]);
    for (const ing of r.ingredients) {
      const q = Number(ing.qty);
      if (!(q > 0)) continue;
      await exec(`insert into recipe_ingredients(id,recipe_id,item_id,qty) values(?,?,?,?)`,
        [randomUUID(), id, ing.item_id, q]);
    }
  });
  notifyDbChange();
  return id;
}

export async function recipeUpdate(id: string, r: {
  name?: string; name_ur?: string; meal_type?: string; base_servings?: number;
  instructions?: string; notes?: string; image_uri?: string; is_active?: number;
  ingredients?: { item_id: string; qty: number }[];
}) {
  const fields: [string, any][] = [
    ['name', r.name], ['name_ur', r.name_ur], ['meal_type', r.meal_type],
    ['base_servings', r.base_servings != null ? Number(r.base_servings) : undefined],
    ['instructions', r.instructions], ['notes', r.notes], ['image_uri', r.image_uri],
    ['is_active', r.is_active],
  ];
  const sets: string[] = [];
  const params: any[] = [];
  for (const [k, v] of fields) {
    if (v !== undefined) { sets.push(`${k}=?`); params.push(v); }
  }
  await tx(async () => {
    if (sets.length) await exec(`update recipes set ${sets.join(',')} where id=?`, [...params, id]);
    if (Array.isArray(r.ingredients)) {
      await exec(`delete from recipe_ingredients where recipe_id=?`, [id]);
      for (const ing of r.ingredients) {
        const q = Number(ing.qty);
        if (!(q > 0)) continue;
        await exec(`insert into recipe_ingredients(id,recipe_id,item_id,qty) values(?,?,?,?)`,
          [randomUUID(), id, ing.item_id, q]);
      }
    }
  });
  notifyDbChange();
}

export async function recipeDelete(id: string) {
  // archive rather than delete so meal history keeps its snapshot
  await recipeUpdate(id, { is_active: 0 });
}

// ---------- meals (prepare / complete) ----------

/**
 * Ingredient requirement for a set of dishes at a given serving count.
 * Returns consolidated [{item_id, name, unit_code, required, available}].
 */
export async function mealRequirements(dishes: {
  recipe_id?: string; custom_name?: string; servings?: number;
}[], expectedPeople: number, warehouseId?: string) {
  const wh = warehouseId ?? (await defaultWarehouseId());
  const totals = new Map<string, number>();
  for (const d of dishes) {
    if (!d.recipe_id) continue;
    const r = await get<any>(`select * from recipes where id=?`, [d.recipe_id]);
    if (!r) continue;
    const servings = Number(d.servings) || expectedPeople || Number(r.base_servings) || 1;
    const scale = servings / (Number(r.base_servings) || 1);
    const ings = await all<any>(`select * from recipe_ingredients where recipe_id=?`, [d.recipe_id]);
    for (const ing of ings) {
      totals.set(ing.item_id, (totals.get(ing.item_id) ?? 0) + Number(ing.qty) * scale);
    }
  }
  const out: any[] = [];
  for (const [itemId, required] of totals) {
    const it = await get<any>(
      `select i.*, c.name as category_name, u.code as unit_code
       from items i left join categories c on c.id=i.category_id left join units u on u.id=i.unit_id
       where i.id=?`, [itemId]);
    const available = wh ? await balanceOf(itemId, wh) : await totalQtyOf(itemId);
    out.push({
      item_id: itemId, name: it?.name ?? 'Unknown', name_ur: it?.name_ur,
      unit_code: it?.unit_code ?? '', required: Math.round(required * 1000) / 1000,
      available: Math.round(available * 1000) / 1000,
      shortage: Math.max(0, Math.round((required - available) * 1000) / 1000),
    });
  }
  return out;
}

/** Confirm & issue ingredients for a meal (deducts stock, status -> cooking). */
export async function mealIssue(m: {
  id?: string; meal_plan_id?: string; name: string; meal_date: string;
  meal_type?: string; planned_servings?: number; cook_name?: string;
  warehouse_id?: string; notes?: string;
  dishes: { recipe_id?: string; custom_name?: string }[];
  ingredients: { item_id: string; qty: number }[];
}) {
  const id = m.id ?? randomUUID();
  const wh = m.warehouse_id ?? (await defaultWarehouseId());
  await tx(async () => {
    await exec(
      `insert into meals(id,meal_plan_id,name,meal_date,meal_type,planned_servings,actual_servings,
         status,cook_name,notes,created_at) values(?,?,?,?,?,?,?,?,?,?,?)`,
      [id, m.meal_plan_id ?? null, m.name, m.meal_date, m.meal_type ?? 'lunch',
       m.planned_servings ?? null, null, 'cooking', m.cook_name ?? null,
       m.notes ?? null, new Date().toISOString()]);
    let ord = 0;
    for (const d of m.dishes) {
      await exec(`insert into meal_dishes(id,meal_id,recipe_id,custom_name,sort_order) values(?,?,?,?,?)`,
        [randomUUID(), id, d.recipe_id ?? null, d.custom_name ?? null, ord++]);
    }
    for (const ing of m.ingredients) {
      const q = Number(ing.qty);
      if (!(q > 0)) continue;
      await exec(`insert into meal_consumptions(id,meal_id,item_id,qty) values(?,?,?,?)`,
        [randomUUID(), id, ing.item_id, q]);
      await insertMovement({
        item_id: ing.item_id, warehouse_id: wh, type: 'meal_issue', qty: q,
        ref_type: 'meal', ref_id: id, occurred_at: `${m.meal_date}T00:00:00Z`,
      });
    }
    if (m.meal_plan_id) {
      await exec(`update meal_plans set status='cooking' where id=?`, [m.meal_plan_id]);
    }
  });
  notifyDbChange();
  return id;
}

/** Complete a meal: record servings, returns and wastage. */
export async function mealComplete(mealId: string, p: {
  actual_servings?: number; cook_name?: string; notes?: string;
  returns?: { item_id: string; qty: number }[];
  wastage?: { item_id: string; qty: number; reason?: string }[];
}) {
  const meal = await get<any>(`select * from meals where id=?`, [mealId]);
  if (!meal) return;
  const wh = await warehouseOfMeal(mealId) ?? (await defaultWarehouseId());
  await tx(async () => {
    for (const ret of p.returns ?? []) {
      const q = Number(ret.qty);
      if (!(q > 0)) continue;
      await exec(`insert into meal_returns(id,meal_id,item_id,qty) values(?,?,?,?)`,
        [randomUUID(), mealId, ret.item_id, q]);
      await insertMovement({
        item_id: ret.item_id, warehouse_id: wh, type: 'meal_return', qty: q,
        ref_type: 'meal_return', ref_id: mealId,
      });
    }
    for (const w of p.wastage ?? []) {
      const q = Number(w.qty);
      if (!(q > 0)) continue;
      const wid = randomUUID();
      await exec(
        `insert into wastage(id,item_id,warehouse_id,qty,reason,wastage_date,created_at,meal_id)
         values(?,?,?,?,?,?,?,?)`,
        [wid, w.item_id, wh, q, w.reason ?? 'meal waste',
         new Date().toISOString().slice(0, 10), new Date().toISOString(), mealId]);
      await insertMovement({
        item_id: w.item_id, warehouse_id: wh, type: 'wastage', qty: q,
        ref_type: 'meal_wastage', ref_id: mealId, note: w.reason ?? 'meal waste',
      });
    }
    await exec(
      `update meals set status='completed', actual_servings=?, cook_name=coalesce(?,cook_name),
         notes=coalesce(?,notes), completed_at=? where id=?`,
      [p.actual_servings ?? null, p.cook_name ?? null, p.notes ?? null,
       new Date().toISOString(), mealId]);
    if (meal.meal_plan_id) {
      await exec(`update meal_plans set status='completed' where id=?`, [meal.meal_plan_id]);
    }
  });
  notifyDbChange();
}

/** Delete a meal and reverse every stock effect it caused. */
export async function mealDelete(mealId: string) {
  const meal = await get<any>(`select * from meals where id=?`, [mealId]);
  if (!meal) return;
  const wh = await defaultWarehouseId();
  await tx(async () => {
    // capture items before deleting children (for balance recompute)
    const touched = await all<{ item_id: string }>(
      `select item_id from meal_consumptions where meal_id=?
       union select item_id from meal_returns where meal_id=?`, [mealId, mealId]);
    // remove wastage rows this meal created (they carry mealId in note? no —
    // meal wastage movements use ref_type='meal_wastage'; wastage rows are
    // standalone records, so delete only movements and child rows)
    await exec(
      `delete from stock_movements
       where (ref_type='meal' and ref_id=?)
          or (ref_type='meal_return' and ref_id=?)
          or (ref_type='meal_wastage' and ref_id=?)`,
      [mealId, mealId, mealId]);
    await exec(`delete from wastage where meal_id=?`, [mealId]);
    await exec(`delete from meal_consumptions where meal_id=?`, [mealId]);
    await exec(`delete from meal_returns where meal_id=?`, [mealId]);
    await exec(`delete from meal_dishes where meal_id=?`, [mealId]);
    await exec(`delete from meals where id=?`, [mealId]);
    // recompute balances for every touched item
    for (const it of touched) await recomputeBalance(it.item_id, wh);
    if (meal.meal_plan_id) {
      await exec(`update meal_plans set status='planned' where id=? and status='cooking'`, [meal.meal_plan_id]);
    }
  });
  notifyDbChange();
}

async function warehouseOfMeal(_mealId: string): Promise<string | null> {
  return defaultWarehouseId();
}

// ---------- notes & reminders ----------

export async function noteCreate(n: any) {
  const id = n.id ?? randomUUID();
  const now = new Date().toISOString();
  await exec(
    `insert into notes(id,title,body,category,priority,pinned,done,item_id,ref_type,ref_id,
       reminder_at,photo_uri,created_at,updated_at) values(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [id, n.title ?? '', n.body ?? null, n.category ?? 'ncat-general',
     n.priority ?? 'normal', n.pinned ? 1 : 0, n.done ? 1 : 0,
     n.item_id ?? null, n.ref_type ?? null, n.ref_id ?? null,
     n.reminder_at ?? null, n.photo_uri ?? null, now, now]);
  notifyDbChange();
  return id;
}

export async function noteUpdate(id: string, n: any) {
  const fields = ['title', 'body', 'category', 'priority', 'pinned', 'done',
    'item_id', 'ref_type', 'ref_id', 'reminder_at', 'photo_uri'] as const;
  const sets: string[] = [];
  const params: any[] = [];
  for (const f of fields) {
    if (n[f] !== undefined) {
      sets.push(`${f}=?`);
      params.push(f === 'pinned' || f === 'done' ? (n[f] ? 1 : 0) : n[f]);
    }
  }
  if (sets.length) {
    await exec(`update notes set ${sets.join(',')}, updated_at=? where id=?`,
      [...params, new Date().toISOString(), id]);
  }
  notifyDbChange();
}

export async function noteDelete(id: string) {
  await exec(`delete from notes where id=?`, [id]);
  notifyDbChange();
}

// ---------- catalog helpers ----------

export async function defaultWarehouseId(): Promise<string> {
  const w = await get<any>(`select id from warehouses where is_active=1 order by rowid limit 1`);
  if (w) return w.id;
  await exec(`insert into warehouses(id,name,name_ur,is_active) values('wh-main','Main Store','مرکزی گودام',1)`);
  return 'wh-main';
}

export async function listItems(q?: string, categoryId?: string, status?: string) {
  const params: any[] = [];
  let where = `where i.is_active=1`;
  if (q) { where += ` and (i.name like ? or ifnull(i.name_ur,'') like ?)`; params.push(`%${q}%`, `%${q}%`); }
  if (categoryId) { where += ` and i.category_id=?`; params.push(categoryId); }
  const rows = await all<any>(
    `select i.*, c.name as category_name, c.name_ur as category_name_ur,
       u.code as unit_code, u.name as unit_name,
       (select coalesce(sum(sb.qty),0) from stock_balances sb where sb.item_id=i.id) as total_qty
     from items i
     left join categories c on c.id=i.category_id
     left join units u on u.id=i.unit_id
     ${where} order by i.name`, params);
  return rows.filter(r => {
    if (!status) return true;
    const qty = Number(r.total_qty ?? 0);
    const min = Number(r.min_stock ?? 0);
    const st = qty <= 0 ? 'out' : (min > 0 && qty <= min ? 'low' : 'ok');
    return st === status;
  });
}

export async function listCategories(type = 'item') {
  return all<any>(`select * from categories where type=? order by name`, [type]);
}
export async function listUnits() {
  return all<any>(`select * from units order by code`);
}
export async function listWarehouses() {
  return all<any>(`select * from warehouses where is_active=1 order by name`);
}
export async function listRecipes(activeOnly = true) {
  return all<any>(
    `select * from recipes ${activeOnly ? 'where is_active=1' : ''} order by name`);
}

// ---------- weekly menu templates ----------

export async function listWeeklyTemplates() {
  return all<any>(`select * from weekly_menu_templates where is_active=1 order by created_at desc`);
}

export async function getWeeklyTemplate(id: string) {
  return get<any>(`select * from weekly_menu_templates where id=?`, [id]);
}

export async function createWeeklyTemplate(name: string) {
  const id = randomUUID();
  await exec(
    `insert into weekly_menu_templates(id,name,is_active,created_at) values(?,?,1,?)`,
    [id, name, new Date().toISOString()]
  );
  notifyDbChange();
  return id;
}

export async function updateWeeklyTemplate(id: string, name: string) {
  await exec(`update weekly_menu_templates set name=? where id=?`, [name, id]);
  notifyDbChange();
}

export async function deleteWeeklyTemplate(id: string) {
  await exec(`update weekly_menu_templates set is_active=0 where id=?`, [id]);
  notifyDbChange();
}

export async function getWeeklyTemplateMeals(templateId: string) {
  return all<any>(
    `select * from weekly_menu_template_meals where template_id=? order by day_of_week, meal_type`,
    [templateId]
  );
}

export async function saveWeeklyTemplateMeal(templateId: string, dayOfWeek: number, mealType: string, expectedPeople: number, notes: string): Promise<string> {
  const existing = await get<any>(
    `select id from weekly_menu_template_meals where template_id=? and day_of_week=? and meal_type=?`,
    [templateId, dayOfWeek, mealType]
  );
  if (existing) {
    await exec(
      `update weekly_menu_template_meals set expected_people=?, notes=? where id=?`,
      [expectedPeople, notes, existing.id]
    );
    return existing.id;
  } else {
    const id = randomUUID();
    await exec(
      `insert into weekly_menu_template_meals(id,template_id,day_of_week,meal_type,expected_people,notes) values(?,?,?,?,?,?)`,
      [id, templateId, dayOfWeek, mealType, expectedPeople, notes]
    );
    return id;
  }
  notifyDbChange();
}

export async function getWeeklyTemplateDishes(templateMealId: string) {
  return all<any>(
    `select wmt.*, r.name as recipe_name from weekly_menu_template_dishes wmt
     left join recipes r on r.id=wmt.recipe_id where wmt.template_meal_id=? order by sort_order`,
    [templateMealId]
  );
}

export async function saveWeeklyTemplateDishes(templateMealId: string, dishes: { recipe_id?: string; custom_name?: string }[]) {
  await exec(`delete from weekly_menu_template_dishes where template_meal_id=?`, [templateMealId]);
  for (const d of dishes) {
    const id = randomUUID();
    await exec(
      `insert into weekly_menu_template_dishes(id,template_meal_id,recipe_id,custom_name,sort_order) values(?,?,?,?,?)`,
      [id, templateMealId, d.recipe_id || null, d.custom_name || null, 0]
    );
  }
  notifyDbChange();
}

export async function applyWeeklyTemplateToDate(templateId: string, startDate: string, endDate?: string) {
  const templateMeals = await getWeeklyTemplateMeals(templateId);
  const start = new Date(startDate + 'T00:00:00');
  const end = endDate ? new Date(endDate + 'T00:00:00') : new Date(start);
  end.setDate(end.getDate() + 6); // Default to 7 days if no end date
  
  const currentDate = new Date(start);
  while (currentDate <= end) {
    const dateStr = currentDate.toISOString().slice(0, 10);
    const dayOfWeek = currentDate.getDay(); // 0 = Sunday, 1 = Monday, etc.
    
    const dayMeals = templateMeals.filter(m => m.day_of_week === dayOfWeek);
    
    for (const tm of dayMeals) {
      const dishes = await getWeeklyTemplateDishes(tm.id);
      const planId = randomUUID();
      await exec(
        `insert into meal_plans(id,meal_date,meal_type,expected_people,notes,status,created_at) values(?,?,?,?,?,?,?)`,
        [planId, dateStr, tm.meal_type, tm.expected_people, tm.notes, 'planned', new Date().toISOString()]
      );
      
      for (const d of dishes) {
        const dishId = randomUUID();
        await exec(
          `insert into meal_plan_dishes(id,plan_id,recipe_id,custom_name,sort_order) values(?,?,?,?,?)`,
          [dishId, planId, d.recipe_id, d.custom_name, 0]
        );
      }
    }
    currentDate.setDate(currentDate.getDate() + 1);
  }
  notifyDbChange();
}

// ---------- meal plan overrides ----------

export async function getMealPlanOverride(messCode: string, date: string, mealType: string) {
  return get<any>(
    `select * from meal_plan_overrides where mess_code=? and meal_date=? and meal_type=?`,
    [messCode, date, mealType]
  );
}

export async function getMealPlanOverridesForDate(messCode: string, date: string) {
  return all<any>(
    `select * from meal_plan_overrides where mess_code=? and meal_date=?`,
    [messCode, date]
  );
}

export async function getMealPlanOverridesForRange(messCode: string, startDate: string, endDate: string) {
  return all<any>(
    `select * from meal_plan_overrides where mess_code=? and meal_date between ? and ? order by meal_date, meal_type`,
    [messCode, startDate, endDate]
  );
}

export async function createMealPlanOverride(messCode: string, date: string, mealType: string, notes: string) {
  const id = randomUUID();
  await exec(
    `insert into meal_plan_overrides(id,mess_code,meal_date,meal_type,is_override,notes,created_at,updated_at) values(?,?,?,?,1,?,?,?)`,
    [id, messCode, date, mealType, notes, new Date().toISOString(), new Date().toISOString()]
  );
  notifyDbChange();
  return id;
}

export async function updateMealPlanOverride(id: string, notes: string) {
  await exec(
    `update meal_plan_overrides set notes=?, updated_at=? where id=?`,
    [notes, new Date().toISOString(), id]
  );
  notifyDbChange();
}

export async function deleteMealPlanOverride(id: string) {
  await exec(`delete from meal_plan_overrides where id=?`, [id]);
  notifyDbChange();
}

export async function resetMealPlanToTemplate(messCode: string, date: string, mealType: string) {
  await exec(
    `delete from meal_plan_overrides where mess_code=? and meal_date=? and meal_type=?`,
    [messCode, date, mealType]
  );
  notifyDbChange();
  // Also delete the specific meal plan to force re-application from template
  await exec(`delete from meal_plans where meal_date=? and meal_type=?`, [date, mealType]);
}

export async function recipeIngredients(recipeId: string) {
  return all<any>(
    `select ri.*, i.name as item_name, i.name_ur as item_name_ur, u.code as unit_code
     from recipe_ingredients ri
     join items i on i.id=ri.item_id
     left join units u on u.id=i.unit_id
     where ri.recipe_id=?`, [recipeId]);
}
export async function itemMovements(itemId: string, limit = 200) {
  return all<any>(
    `select m.*, w.name as warehouse_name from stock_movements m
     left join warehouses w on w.id=m.warehouse_id
     where m.item_id=? order by m.occurred_at desc, m.rowid desc limit ?`, [itemId, limit]);
}

// ---------- sample data ----------

export async function loadSampleData() {
  const existing = await get<{ n: number }>(`select count(*) n from items`);
  if (existing && Number(existing.n) > 0) return;
  
  const wh = await defaultWarehouseId();
  
  // GRAINS (اناج)
  const grains: [string, string, string, string, number, string][] = [
    ['rice', 'Rice', 'چاول', 'cat-grains', 180, 'u-kg'],
    ['wheat-flour', 'Wheat Flour (Aata)', 'آٹا', 'cat-grains', 192, 'u-kg'],
    ['maize-flour', 'Maize Flour', 'مکئی کا آٹا', 'cat-grains', 2, 'u-kg'],
    ['yellow-maize', 'Yellow Maize', 'پیلا مکئی', 'cat-grains', 15, 'u-pkt'],
    ['chickpea-flour', 'Chickpea Flour (Besan)', 'بیسن', 'cat-grains', 11, 'u-pkt'],
    ['millet', 'Millet (Bajra)', 'باجرا', 'cat-grains', 500, 'u-kg'],
    ['wheat-chaff', 'Wheat Chaff', 'گھوں کا بھوسہ', 'cat-grains', 1200, 'u-kg'],
    ['oil', 'Cooking Oil', 'تیل', 'cat-oil', 45, 'u-l'],
    ['salt', 'Salt', 'نمک', 'cat-spices', 1, 'u-bag'],
    ['sugar', 'Sugar', 'چینی', 'cat-grocery', 50, 'u-kg'],
    ['lentils', 'Lentils', 'دال', 'cat-pulses', 50, 'u-kg'],
  ];

  // SPICES (مصالحے)
  const spices: [string, string, string, string, number, string][] = [
    ['red-chili', 'Red Chili', 'لال مرچ', 'cat-spices', 451, 'u-pkt'],
    ['black-pepper', 'Black Pepper', 'کالی مرچ', 'cat-spices', 55, 'u-pkt'],
    ['green-chili', 'Green Chili', 'ہری مرچ', 'cat-spices', 25, 'u-pkt'],
    ['cumin', 'Cumin (Zeera)', 'زیرہ', 'cat-spices', 40, 'u-pkt'],
    ['fenugreek', 'Fenugreek (Methi)', 'میتھی', 'cat-spices', 50, 'u-pkt'],
    ['turmeric', 'Turmeric (Haldi)', 'ہلدی', 'cat-spices', 80, 'u-pkt'],
    ['mixed-spices', 'Mixed Spices (Garam Masala)', 'گرم مصالحہ', 'cat-spices', 600, 'u-pkt'],
    ['coriander', 'Coriander (Dhania)', 'دھنیا', 'cat-spices', 110, 'u-pkt'],
    ['bay-leaf', 'Bay Leaf (Tez Patta)', 'تہ پتہ', 'cat-spices', 50, 'u-pkt'],
    ['cardamom', 'Cardamom (Elaichi)', 'ایلاچی', 'cat-spices', 9, 'u-pkt'],
    ['ginger', 'Ginger (Adrak)', 'ادرک', 'cat-spices', 8, 'u-pkt'],
    ['garlic', 'Garlic (Lehsan)', 'لہسن', 'cat-spices', 5, 'u-pkt'],
    ['nutmeg', 'Nutmeg (Jaifal)', 'جائفال', 'cat-spices', 1, 'u-pkt'],
    ['cloves', 'Cloves (Long)', 'لونگ', 'cat-spices', 5, 'u-pkt'],
    ['cinnamon', 'Cinnamon (Dar Chini)', 'دار چینی', 'cat-spices', 1, 'u-pkt'],
    ['star-anise', 'Star Anise (Badiyan)', 'بادیان', 'cat-spices', 1, 'u-pkt'],
    ['mace', 'Mace (Jaitri)', 'جیتری', 'cat-spices', 2, 'u-pkt'],
  ];

  // BEANS (دالیں)
  const beans: [string, string, string, string, number, string][] = [
    ['chickpeas', 'Chickpeas (Chana)', 'چنے', 'cat-pulses', 375, 'u-kg'],
    ['black-chickpeas', 'Black Chickpeas (Kale Chane)', 'کالے چنے', 'cat-pulses', 50, 'u-kg'],
    ['toor-dal', 'Toor Dal', 'تور دال', 'cat-pulses', 300, 'u-kg'],
    ['masoor-dal', 'Masoor Dal', 'مسور دال', 'cat-pulses', 400, 'u-kg'],
    ['moong-dal', 'Moong Dal', 'مونگ دال', 'cat-pulses', 125, 'u-kg'],
    ['urad-dal', 'Urad Dal', 'اوراد دال', 'cat-pulses', 150, 'u-kg'],
    ['rajma', 'Rajma (Kidney Beans)', 'راجماش', 'cat-pulses', 100, 'u-kg'],
    ['lobia', 'Lobia', 'لوبیا', 'cat-pulses', 350, 'u-kg'],
    ['white-chickpeas', 'White Chickpeas (Kabuli Chana)', 'کابلی چنے', 'cat-pulses', 6, 'u-kg'],
    ['masoor-sabut', 'Sabut Masoor', 'ثابت مسور', 'cat-pulses', 11, 'u-kg'],
    ['chana-dal', 'Chana Dal', 'چنا دال', 'cat-pulses', 1, 'u-kg'],
    ['soybean', 'Soybean', 'سویا بین', 'cat-pulses', 2, 'u-kg'],
    ['moth', 'Moth', 'موٹھ', 'cat-pulses', 5, 'u-kg'],
    ['urad-sabut', 'Sabut Urad', 'ثابت اوراد', 'cat-pulses', 14, 'u-kg'],
    ['chickpea-flour-dal', 'Chickpea Flour (Besan)', 'بیسن', 'cat-pulses', 2, 'u-kg'],
  ];

  // OTHER ITEMS (دیگر اشیاء)
  const other: [string, string, string, string, number, string][] = [
    ['rice-other', 'Rice', 'چاول', 'cat-grocery', 125, 'u-kg'],
    ['onion', 'Onion', 'پیاز', 'cat-veg', 75, 'u-kg'],
    ['potato', 'Potato', 'آلو', 'cat-veg', 100, 'u-kg'],
    ['egg', 'Eggs', 'انڈے', 'cat-dairy', 50, 'u-pc'],
    ['tea', 'Tea', 'چائے', 'cat-bev', 10, 'u-kg'],
    ['soap', 'Soap', 'صابن', 'cat-other', 1, 'u-ctn'],
    ['tape', 'Tape', 'ٹیپ', 'cat-other', 5, 'u-pkt'],
    ['tape-roll', 'Tape Roll', 'ٹیپ رول', 'cat-other', 2, 'u-pc'],
    ['milk-powder', 'Milk Powder', 'دودھ پاؤڈر', 'cat-dairy', 200, 'u-g'],
    ['detergent', 'Detergent', 'صابن پاؤڈر', 'cat-other', 30, 'u-pkt'],
    ['bucket', 'Bucket', 'بالٹی', 'cat-other', 20, 'u-pc'],
    ['jug', 'Jug', 'گھڑا', 'cat-other', 2, 'u-pc'],
    ['mug', 'Mug', 'مگ', 'cat-other', 20, 'u-pc'],
    ['glass', 'Glass', 'گلاس', 'cat-other', 10, 'u-pc'],
    ['plate', 'Plate', 'پلیٹ', 'cat-other', 1, 'u-pkt'],
    ['spoon', 'Spoon', 'چمچ', 'cat-other', 1, 'u-pkt'],
    ['tape-2', 'Tape', 'ٹیپ', 'cat-other', 1, 'u-pkt'],
  ];

  const allItems = [...grains, ...spices, ...beans, ...other];
  const idMap = new Map<string, string>();
  
  for (const [key, name, nameUr, cat, qty, unit] of allItems) {
    const id = `item-${key}`;
    idMap.set(key, id);
    await exec(
      `insert or ignore into items(id,name,name_ur,category_id,unit_id,min_stock,preferred_stock,pack_factor,created_at)
       values(?,?,?,?,?,?,?,1,?)`,
      [id, name, nameUr, cat, unit, Math.round(qty * 0.15), qty, new Date().toISOString()]);
    await insertMovement({
      id: `${id}-open`, item_id: id, warehouse_id: wh,
      type: 'opening', qty, ref_type: 'sample', ref_id: 'sample',
      note: 'Opening stock', occurred_at: new Date().toISOString(),
    });
  }

  // Weekly Menu Recipes
  const recipes: [string, string, string, number, [string, number][]][] = [
    // Monday
    ['Potato Egg Bhujia', 'آلو انڈے کی بھجیا', 'breakfast', 100, [['potato', 15], ['egg', 10], ['oil', 2], ['onion', 3], ['salt', 0.3], ['red-chili', 0.1]]],
    ['Potato Carrot', 'آلو گاجر', 'lunch', 100, [['potato', 20], ['onion', 5], ['oil', 3], ['salt', 0.3], ['turmeric', 0.2]]],
    ['Haleem', 'حلیم', 'dinner', 100, [['wheat-flour', 8], ['chickpeas', 5], ['lentils', 3], ['oil', 4], ['onion', 5], ['garlic', 0.5], ['ginger', 0.5], ['mixed-spices', 0.3]]],
    
    // Tuesday
    ['Black Chickpeas', 'کالے چنے', 'breakfast', 100, [['black-chickpeas', 10], ['onion', 3], ['oil', 2], ['salt', 0.3], ['red-chili', 0.2]]],
    ['Potato Spinach', 'آلو پالک', 'lunch', 100, [['potato', 15], ['onion', 4], ['oil', 3], ['salt', 0.3], ['turmeric', 0.2]]],
    ['Chickpea Rice', 'چنے والے چاول', 'dinner', 100, [['rice', 12], ['chickpeas', 6], ['oil', 3], ['onion', 4], ['salt', 0.3], ['cumin', 0.2]]],
    
    // Wednesday
    ['Milk Baqar Khani', 'دودھ باقرخانی', 'breakfast', 100, [['milk-powder', 20], ['wheat-flour', 5], ['sugar', 5], ['oil', 1]]],
    ['Potato Chicken', 'آلو چکن', 'lunch', 100, [['potato', 15], ['onion', 5], ['oil', 3], ['salt', 0.3], ['turmeric', 0.2], ['red-chili', 0.2]]],
    ['Moong Masoor Dal', 'مونگ مسور دال', 'dinner', 100, [['moong-dal', 4], ['masoor-dal', 4], ['oil', 2], ['onion', 3], ['salt', 0.3], ['turmeric', 0.2]]],
    
    // Thursday
    ['Chicken Chickpeas', 'چکن چنے', 'breakfast', 100, [['chickpeas', 8], ['onion', 4], ['oil', 3], ['salt', 0.3], ['red-chili', 0.2]]],
    ['Karhi Pakora', 'کڑھی پکوڑا', 'lunch', 100, [['chickpea-flour', 5], ['onion', 3], ['oil', 3], ['salt', 0.3], ['turmeric', 0.2]]],
    ['Sabut Masoor', 'ثابت مسور', 'dinner', 100, [['masoor-sabut', 6], ['oil', 2], ['onion', 3], ['salt', 0.3], ['red-chili', 0.2]]],
    
    // Friday
    ['Tea Rusk', 'چائے رسک', 'breakfast', 100, [['tea', 2], ['sugar', 3], ['milk-powder', 10]]],
    ['Chicken Biryani', 'چکن بریانی', 'lunch', 100, [['rice', 15], ['onion', 6], ['oil', 4], ['salt', 0.5], ['mixed-spices', 0.5], ['red-chili', 0.3]]],
    ['Dal Pumpkin', 'دال کدو', 'dinner', 100, [['toor-dal', 5], ['onion', 4], ['oil', 2], ['salt', 0.3], ['turmeric', 0.2]]],
    
    // Saturday
    ['Shahi Chickpeas', 'شاہی چنے', 'breakfast', 100, [['chickpeas', 10], ['onion', 4], ['oil', 3], ['salt', 0.3], ['mixed-spices', 0.3]]],
    ['Spinach Turnips', 'پالک شلجم', 'lunch', 100, [['onion', 5], ['oil', 3], ['salt', 0.3], ['turmeric', 0.2]]],
    ['Karhi Pakora', 'کڑھی پکوڑا', 'dinner', 100, [['chickpea-flour', 5], ['onion', 3], ['oil', 3], ['salt', 0.3], ['turmeric', 0.2]]],
    
    // Sunday
    ['Dal Rice', 'دال چاول', 'breakfast', 100, [['rice', 10], ['toor-dal', 5], ['oil', 2], ['onion', 3], ['salt', 0.3]]],
    ['Rajma', 'راجماش', 'lunch', 100, [['rajma', 8], ['onion', 4], ['oil', 2], ['salt', 0.3], ['red-chili', 0.2]]],
    ['Potato Mutton', 'آلو مٹن', 'dinner', 100, [['potato', 15], ['onion', 5], ['oil', 3], ['salt', 0.3], ['turmeric', 0.2], ['red-chili', 0.2]]],
  ];

  const recipeIdMap = new Map<string, string>();
  for (const [name, nameUr, mtype, servings, ings] of recipes) {
    const rid = `recipe-${name.replace(/\W+/g, '-').toLowerCase()}`;
    recipeIdMap.set(name, rid);
    // Check if recipe already exists
    const existing = await get<any>(`select id from recipes where id=?`, [rid]);
    if (!existing) {
      await recipeCreate({
        id: rid, name, name_ur: nameUr, meal_type: mtype, base_servings: servings,
        ingredients: ings.map(([k, q]) => ({ item_id: idMap.get(k)!, qty: q })),
      });
    }
  }

  // Weekly Meal Plans (starting from a reference date)
  const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const mealTypes = ['breakfast', 'lunch', 'dinner'];
  const recipeNames = [
    ['Potato Egg Bhujia', 'Potato Carrot', 'Haleem'],
    ['Black Chickpeas', 'Potato Spinach', 'Chickpea Rice'],
    ['Milk Baqar Khani', 'Potato Chicken', 'Moong Masoor Dal'],
    ['Chicken Chickpeas', 'Karhi Pakora', 'Sabut Masoor'],
    ['Tea Rusk', 'Chicken Biryani', 'Dal Pumpkin'],
    ['Shahi Chickpeas', 'Spinach Turnips', 'Karhi Pakora'],
    ['Dal Rice', 'Rajma', 'Potato Mutton'],
  ];

  const startDate = new Date();
  startDate.setDate(startDate.getDate() - startDate.getDay() + 1); // Start from Monday

  for (let dayIdx = 0; dayIdx < 7; dayIdx++) {
    const date = new Date(startDate);
    date.setDate(date.getDate() + dayIdx);
    const dateStr = date.toISOString().slice(0, 10);
    
    for (let mealIdx = 0; mealIdx < 3; mealIdx++) {
      const recipeName = recipeNames[dayIdx][mealIdx];
      const recipeId = recipeIdMap.get(recipeName);
      if (recipeId) {
        await planCreate({
          meal_date: dateStr,
          meal_type: mealTypes[mealIdx],
          expected_people: 100,
          dishes: [{ recipe_id: recipeId }],
        });
      }
    }
  }

  notifyDbChange();
}

/**
 * Rebuild stock_balances table from stock_movements
 * Called after sync pull to ensure balances are accurate
 */
export async function rebuildStockBalances() {
  const d = db!;
  await d.execAsync(`
    DELETE FROM stock_balances;
    INSERT INTO stock_balances (item_id, warehouse_id, qty, updated_at)
    SELECT 
        sm.item_id,
        sm.warehouse_id,
        SUM(CASE 
            WHEN sm.type IN ('receive', 'opening', 'return', 'meal_return', 'transfer_in') THEN sm.qty
            WHEN sm.type IN ('issue', 'meal_issue', 'wastage', 'transfer_out') THEN -sm.qty
            WHEN sm.type = 'adjustment' THEN sm.qty
            ELSE 0
        END) as qty,
        datetime('now') as updated_at
    FROM stock_movements sm
    WHERE sm.deleted_at IS NULL
    GROUP BY sm.item_id, sm.warehouse_id;
  `);
  console.log('Stock balances rebuilt from movements');
}
