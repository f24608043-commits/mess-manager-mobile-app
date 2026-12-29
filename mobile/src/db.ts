import * as SQLite from 'expo-sqlite';
import { randomUUID } from 'expo-crypto';

// ============================================================================
// Masjid Mess Manager — local SQLite schema (offline-first, quantity-based)
//
// The database is the single source of truth. There is no server, no sync
// queue and no financial data. Stock truth lives in `stock_movements`;
// `stock_balances` is a projection recomputed from movements after every write.
//
// Schema versioning uses PRAGMA user_version:
//   0/1 -> legacy synced schema (items/purchases/meals/... + financial tables)
//   2    -> offline ration schema (non-UUID IDs)
//   3    -> UUID migration (all IDs are now UUIDs)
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

-- Synchronization state table - centralized sync state management
CREATE TABLE IF NOT EXISTS sync_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  active_mess_code TEXT,
  device_id TEXT,
  last_successful_sync_at TEXT,
  last_attempted_sync_at TEXT,
  last_sync_error TEXT,
  last_applied_server_seq TEXT,
  UNIQUE(id)
);

-- Synchronization diagnostics table - track sync runs for debugging
CREATE TABLE IF NOT EXISTS sync_diagnostics (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL,
  mess_code TEXT,
  device_id TEXT,
  stage TEXT,
  status TEXT,
  timestamp TEXT,
  details TEXT,
  error_code TEXT,
  error_message TEXT
);
CREATE INDEX IF NOT EXISTS idx_sync_diagnostics_run ON sync_diagnostics(run_id);
CREATE INDEX IF NOT EXISTS idx_sync_diagnostics_mess ON sync_diagnostics(mess_code);
CREATE INDEX IF NOT EXISTS idx_sync_diagnostics_timestamp ON sync_diagnostics(timestamp DESC);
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
  if (version < 3) {
    await migrateToUUIDs();
  }
  await seedDefaultsIfEmpty();
  // Clear sync outbox before recreating triggers to remove old entries
  await db.execAsync(`DELETE FROM sync_outbox`);
  await initSyncOutbox();
  // Initialize sync state table
  await initSyncState();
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

// ---------- UUID migration (version 2 -> 3) ----------
async function migrateToUUIDs() {
  const d = db!;
  console.log('Migrating to UUID IDs...');
  
  // Create temporary mapping table
  await d.execAsync(`
    CREATE TABLE IF NOT EXISTS id_mapping (
      old_id TEXT PRIMARY KEY,
      new_id TEXT NOT NULL,
      table_name TEXT NOT NULL
    );
  `);
  
  // Helper to generate and store mapping
  const mapId = async (tableName: string, oldId: string): Promise<string> => {
    const existing = await d.getFirstAsync<{ new_id: string }>(
      `SELECT new_id FROM id_mapping WHERE old_id = ? AND table_name = ?`, [oldId, tableName]);
    if (existing) return existing.new_id;
    
    const newId = await randomUUID();
    await d.runAsync(`INSERT INTO id_mapping (old_id, new_id, table_name) VALUES (?, ?, ?)`,
      [oldId, newId, tableName]);
    return newId;
  };
  
  // Tables to migrate (in dependency order)
  // Note: stock_balances is excluded - it's a computed table rebuilt from stock_movements
  const tables = [
    { name: 'categories', fk: [] },
    { name: 'units', fk: [] },
    { name: 'warehouses', fk: [] },
    { name: 'items', fk: ['category_id', 'unit_id'] },
    { name: 'recipes', fk: [] },
    { name: 'recipe_ingredients', fk: ['recipe_id', 'item_id'] },
    { name: 'weekly_menu_templates', fk: [] },
    { name: 'weekly_menu_template_meals', fk: ['template_id'] },
    { name: 'weekly_menu_template_dishes', fk: ['template_meal_id', 'recipe_id'] },
    { name: 'meal_plans', fk: [] },
    { name: 'meal_plan_dishes', fk: ['plan_id', 'recipe_id'] },
    { name: 'meal_plan_overrides', fk: [] },
    { name: 'receipts', fk: [] },
    { name: 'receipt_items', fk: ['receipt_id', 'item_id'] },
    { name: 'stock_issues', fk: ['warehouse_id'] },
    { name: 'stock_issue_items', fk: ['issue_id', 'item_id'] },
    { name: 'stock_movements', fk: ['item_id', 'warehouse_id'] },
    { name: 'wastage', fk: ['item_id', 'warehouse_id'] },
    { name: 'stock_adjustments', fk: ['item_id', 'warehouse_id'] },
    { name: 'stock_transfers', fk: ['item_id', 'from_warehouse_id', 'to_warehouse_id'] },
    { name: 'meals', fk: ['meal_plan_id'] },
    { name: 'meal_dishes', fk: ['meal_id', 'recipe_id'] },
    { name: 'meal_consumptions', fk: ['meal_id', 'item_id'] },
    { name: 'meal_returns', fk: ['meal_id', 'item_id'] },
    { name: 'notes', fk: ['item_id'] },
  ];
  
  // Foreign key column to parent table mapping
  const fkToTable: Record<string, string> = {
    'category_id': 'categories',
    'unit_id': 'units',
    'warehouse_id': 'warehouses',
    'from_warehouse_id': 'warehouses',
    'to_warehouse_id': 'warehouses',
    'item_id': 'items',
    'recipe_id': 'recipes',
    'meal_plan_id': 'meal_plans',
    'template_id': 'weekly_menu_templates',
    'template_meal_id': 'weekly_menu_template_meals',
    'receipt_id': 'receipts',
    'issue_id': 'stock_issues',
    'meal_id': 'meals',
    'plan_id': 'meal_plans',
  };
  
  // Phase 1: Generate new UUIDs for all records
  for (const { name } of tables) {
    const records = await d.getAllAsync<{ id: string }>(`SELECT id FROM ${name}`);
    for (const { id } of records) {
      // Skip if already a UUID
      if (id.match(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i)) continue;
      await mapId(name, id);
    }
  }
  
  // Phase 2: Update all IDs and foreign keys in a single transaction
  await d.execAsync('BEGIN IMMEDIATE');
  try {
    // Update primary IDs first
    for (const { name } of tables) {
      const mappings = await d.getAllAsync<{ old_id: string; new_id: string }>(
        `SELECT old_id, new_id FROM id_mapping WHERE table_name = ?`, [name]);
      for (const { old_id, new_id } of mappings) {
        await d.runAsync(`UPDATE ${name} SET id = ? WHERE id = ?`, [new_id, old_id]);
      }
    }
    
    // Update foreign keys
    for (const { name, fk } of tables) {
      for (const fkCol of fk) {
        const parentTable = fkToTable[fkCol];
        if (!parentTable) continue;
        
        const mappings = await d.getAllAsync<{ old_id: string; new_id: string }>(
          `SELECT old_id, new_id FROM id_mapping WHERE table_name = ?`, [parentTable]);
        for (const { old_id, new_id } of mappings) {
          await d.runAsync(`UPDATE ${name} SET ${fkCol} = ? WHERE ${fkCol} = ?`, [new_id, old_id]);
        }
      }
    }
    
    await d.execAsync('COMMIT');
  } catch (e) {
    await d.execAsync('ROLLBACK').catch(() => {});
    throw e;
  }
  
  // Cleanup mapping table
  await d.execAsync('DROP TABLE IF EXISTS id_mapping');
  
  // Update schema version
  await d.execAsync('PRAGMA user_version = 3');
  console.log('UUID migration complete');
}

// ---------- default seed data (only when tables are empty) ----------
async function seedDefaultsIfEmpty() {
  const d = db!;
  const anyCat = await d.getFirstAsync<{ n: number }>(`select count(*) n from categories`);
  if (!anyCat?.n) {
    const itemCats: [string, string, string?][] = [
      ['Grains', 'اناج'], ['Pulses', 'دال'],
      ['Vegetables', 'سبزیاں'], ['Meat', 'گوشت'],
      ['Oil & Ghee', 'تیل اور گھی'], ['Dairy', 'دودھ'],
      ['Spices', 'مصالحے'], ['Groceries', 'راشن'],
      ['Breakfast Items', 'ناشتہ'], ['Beverages', 'مشروبات'],
      ['Other', 'دیگر'],
    ];
    for (const [name, name_ur] of itemCats) {
      await d.runAsync(`insert or ignore into categories(id,type,name,name_ur) values(?,?,?,?)`,
        [await randomUUID(), 'item', name, name_ur ?? null]);
    }
    const noteCats: [string][] = [
      ['General'], ['Ration Stock'],
      ['Meal Preparation'], ['Donation'],
      ['Kitchen'], ['Maintenance'],
      ['Important'], ['Other'],
    ];
    for (const [name] of noteCats) {
      await d.runAsync(`insert or ignore into categories(id,type,name,name_ur) values(?,?,?,?)`,
        [await randomUUID(), 'note', name, null]);
    }
  }
  const anyUnit = await d.getFirstAsync<{ n: number }>(`select count(*) n from units`);
  if (!anyUnit?.n) {
    const units: [string, string, string, string?][] = [
      ['kg', 'Kilogram', 'کلوگرام'], ['g', 'Gram', 'گرام'],
      ['l', 'Litre', 'لیٹر'], ['ml', 'Millilitre', 'ملی لیٹر'],
      ['pc', 'Piece', 'عدد'], ['pkt', 'Packet', 'پیکٹ'],
      ['bag', 'Bag', 'بوری'], ['ctn', 'Carton', 'کارتن'],
      ['doz', 'Dozen', 'درجن'],
    ];
    for (const [code, name, name_ur] of units) {
      await d.runAsync(`insert or ignore into units(id,code,name,name_ur,base_unit,conversion_factor) values(?,?,?,?,?,1)`,
        [await randomUUID(), code, name, name_ur ?? null, code]);
    }
  }
  const anyWh = await d.getFirstAsync<{ n: number }>(`select count(*) n from warehouses`);
  if (!anyWh?.n) {
    await d.runAsync(`insert or ignore into warehouses(id,name,name_ur,is_active) values(?,?,?,1)`,
      [await randomUUID(), 'Main Store', 'مرکزی گودام']);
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
    
    // Get category and unit IDs by name (since they're now UUIDs)
    const catMap = new Map((await d.getAllAsync<{ id: string; name: string }>('select id, name from categories where type="item"')).map(c => [c.name, c.id]));
    const unitMap = new Map((await d.getAllAsync<{ id: string; code: string }>('select id, code from units')).map(u => [u.code, u.id]));
    const whId = (await d.getFirstAsync<{ id: string }>('select id from warehouses limit 1'))?.id;
    
    if (!whId) throw new Error('No warehouse found');
    
    // Ration items with categories and quantities (matching user's provided data)
    const rationItems: [string, string, string, number][] = [
      // Grains (اناج)
      ['Rice', 'Grains', 'kg', 180],
      ['Wheat Flour', 'Grains', 'kg', 192],
      ['Maize Flour', 'Grains', 'kg', 2],
      ['Yellow Maize', 'Grains', 'pkt', 15],
      ['Chickpea Flour', 'Grains', 'pkt', 11],
      ['Millet', 'Grains', 'kg', 500],
      ['Wheat Chaff', 'Grains', 'kg', 1200],
      ['Oil', 'Grains', 'L', 45],
      ['Salt', 'Grains', 'bag', 1],
      ['Sugar', 'Grains', 'kg', 50],
      ['Lentils', 'Grains', 'kg', 50],
      // Spices (مصالحے)
      ['Red Chili', 'Spices', 'pkt', 451],
      ['Black Pepper', 'Spices', 'pkt', 55],
      ['Green Chili', 'Spices', 'pkt', 25],
      ['Cumin', 'Spices', 'pkt', 40],
      ['Fenugreek', 'Spices', 'pkt', 50],
      ['Turmeric', 'Spices', 'pkt', 80],
      ['Mixed Spices', 'Spices', 'pkt', 600],
      ['Coriander', 'Spices', 'pkt', 110],
      ['Bay Leaf', 'Spices', 'pkt', 50],
      ['Cardamom', 'Spices', 'pkt', 9],
      ['Ginger', 'Spices', 'pkt', 8],
      ['Garlic', 'Spices', 'pkt', 5],
      ['Nutmeg', 'Spices', 'pkt', 1],
      ['Cloves', 'Spices', 'pkt', 5],
      ['Cinnamon', 'Spices', 'pkt', 1],
      ['Star Anise', 'Spices', 'pkt', 1],
      ['Mace', 'Spices', 'pkt', 2],
      // Beans (دالیں)
      ['Chickpeas', 'Beans', 'kg', 375],
      ['Black Chickpeas', 'Beans', 'kg', 50],
      ['Toor Dal', 'Beans', 'kg', 300],
      ['Masoor Dal', 'Beans', 'kg', 400],
      ['Moong Dal', 'Beans', 'kg', 125],
      ['Urad Dal', 'Beans', 'kg', 150],
      ['Rajma', 'Beans', 'kg', 100],
      ['Lobia', 'Beans', 'kg', 350],
      ['White Chickpeas', 'Beans', 'kg', 6],
      ['Sabut Masoor', 'Beans', 'kg', 11],
      ['Chana Dal', 'Beans', 'kg', 1],
      ['Soybean', 'Beans', 'kg', 2],
      ['Moth', 'Beans', 'kg', 5],
      ['Sabut Urad', 'Beans', 'kg', 14],
      ['Chickpea Flour', 'Beans', 'kg', 2],
      // Other Items
      ['Rice', 'Other', 'kg', 125],
      ['Onion', 'Other', 'kg', 75],
      ['Potato', 'Other', 'kg', 100],
      ['Eggs', 'Other', 'pc', 50],
      ['Tea', 'Other', 'kg', 10],
      ['Soap', 'Other', 'ctn', 1],
      ['Tape', 'Other', 'pkt', 5],
      ['Tape Roll', 'Other', 'pc', 2],
      ['Milk Powder', 'Other', 'g', 200],
      ['Detergent', 'Other', 'pkt', 30],
      ['Bucket', 'Other', 'pc', 20],
      ['Jug', 'Other', 'pc', 2],
      ['Mug', 'Other', 'pc', 20],
      ['Glass', 'Other', 'pc', 10],
      ['Plate', 'Other', 'pkt', 1],
      ['Spoon', 'Other', 'pkt', 1],
    ];

    for (const [name, catName, unitCode, qty] of rationItems) {
      const catId = catMap.get(catName);
      const unitId = unitMap.get(unitCode);
      if (!catId || !unitId) continue;
      const id = await randomUUID();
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
    const recipes: [string, string][] = [
      ['Potato Egg Bhujia', 'breakfast'],
      ['Potato Carrot', 'lunch'],
      ['Haleem', 'dinner'],
      ['Black Chickpeas', 'lunch'],
      ['Potato Spinach', 'lunch'],
      ['Chickpea Rice', 'dinner'],
      ['Milk Baqar Khani', 'breakfast'],
      ['Potato Chicken', 'lunch'],
      ['Moong Masoor Dal', 'dinner'],
      ['Chicken Chickpeas', 'lunch'],
      ['Karhi Pakora', 'dinner'],
      ['Sabut Masoor', 'lunch'],
      ['Tea Rusk', 'breakfast'],
      ['Chicken Biryani', 'lunch'],
      ['Dal Pumpkin', 'dinner'],
      ['Shahi Chickpeas', 'lunch'],
      ['Spinach Turnips', 'lunch'],
      ['Dal Rice', 'dinner'],
      ['Rajma', 'lunch'],
      ['Potato Mutton', 'dinner'],
    ];

    const recipeMap = new Map<string, string>();
    for (const [name, mealType] of recipes) {
      const id = await randomUUID();
      recipeMap.set(name, id);
      await d.runAsync(
        `insert or ignore into recipes(id,name,meal_type,base_servings,created_at) values(?,?,?,100,?)`,
        [id, name, mealType, now]);
    }

    // Meal plans for 7 days (starting from current Monday)
    const todayDate = new Date();
    const dayOfWeek = todayDate.getDay();
    const monday = new Date(todayDate);
    monday.setDate(todayDate.getDate() - (dayOfWeek === 0 ? 6 : dayOfWeek - 1)); // Get Monday
    
    const weeklyMenu: [string, string[]][] = [
      ['Monday', ['Potato Egg Bhujia', 'Potato Carrot', 'Haleem']],
      ['Tuesday', ['Black Chickpeas', 'Potato Spinach', 'Chickpea Rice']],
      ['Wednesday', ['Milk Baqar Khani', 'Potato Chicken', 'Moong Masoor Dal']],
      ['Thursday', ['Chicken Chickpeas', 'Karhi Pakora', 'Sabut Masoor']],
      ['Friday', ['Tea Rusk', 'Chicken Biryani', 'Dal Pumpkin']],
      ['Saturday', ['Shahi Chickpeas', 'Spinach Turnips', 'Karhi Pakora']],
      ['Sunday', ['Dal Rice', 'Rajma', 'Potato Mutton']],
    ];

    for (let dayIdx = 0; dayIdx < weeklyMenu.length; dayIdx++) {
      const [day, recipeNames] = weeklyMenu[dayIdx];
      const date = new Date(monday);
      date.setDate(monday.getDate() + dayIdx);
      const dateStr = date.toISOString().slice(0, 10);
      
      for (let i = 0; i < recipeNames.length; i++) {
        const recipeName = recipeNames[i];
        const recipeId = recipeMap.get(recipeName);
        if (!recipeId) continue;
        const mealType = i === 0 ? 'breakfast' : (i === 1 ? 'lunch' : 'dinner');
        const planId = await randomUUID();
        await d.runAsync(
          `insert or ignore into meal_plans(id,meal_date,meal_type,expected_people,status,created_at) values(?,?,?,?,?,?)`,
          [planId, dateStr, mealType, 100, 'planned', now]);
        await d.runAsync(
          `insert or ignore into meal_plan_dishes(id,plan_id,recipe_id,sort_order) values(?,?,?,?)`,
          [await randomUUID(), planId, recipeId, 0]);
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

// ---------- sync state management ----------
export async function initSyncState() {
  await db!.execAsync(`
    INSERT OR IGNORE INTO sync_state (id, active_mess_code, device_id, last_successful_sync_at, last_attempted_sync_at, last_sync_error, last_applied_server_seq)
    VALUES (1, NULL, NULL, NULL, NULL, NULL, NULL)
  `);
}

export async function getSyncState() {
  return await db!.getFirstAsync<{
    id: number;
    active_mess_code: string | null;
    device_id: string | null;
    last_successful_sync_at: string | null;
    last_attempted_sync_at: string | null;
    last_sync_error: string | null;
    last_applied_server_seq: string | null;
  }>('SELECT * FROM sync_state WHERE id = 1');
}

export async function updateSyncState(updates: {
  active_mess_code?: string | null;
  device_id?: string | null;
  last_successful_sync_at?: string | null;
  last_attempted_sync_at?: string | null;
  last_sync_error?: string | null;
  last_applied_server_seq?: string | null;
}) {
  const fields = Object.keys(updates).map(k => `${k} = ?`).join(', ');
  const values = Object.values(updates);
  await db!.runAsync(`UPDATE sync_state SET ${fields} WHERE id = 1`, values);
}

export async function clearSyncState() {
  await db!.runAsync(`
    UPDATE sync_state 
    SET active_mess_code = NULL, device_id = NULL, last_successful_sync_at = NULL, 
        last_attempted_sync_at = NULL, last_sync_error = NULL, last_applied_server_seq = NULL
    WHERE id = 1
  `);
}

// ---------- sync diagnostics ----------
export async function logSyncDiagnostic(entry: {
  run_id: string;
  mess_code: string | null;
  device_id: string | null;
  stage: string;
  status: 'STARTED' | 'COMPLETED' | 'FAILED';
  details?: string;
  error_code?: string;
  error_message?: string;
}) {
  await db!.runAsync(`
    INSERT INTO sync_diagnostics (run_id, mess_code, device_id, stage, status, timestamp, details, error_code, error_message)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `, [
    entry.run_id,
    entry.mess_code,
    entry.device_id,
    entry.stage,
    entry.status,
    new Date().toISOString(),
    entry.details || null,
    entry.error_code || null,
    entry.error_message || null,
  ]);
}

export async function getRecentSyncDiagnostics(limit: number = 50) {
  return await db!.getAllAsync<{
    id: number;
    run_id: string;
    mess_code: string | null;
    device_id: string | null;
    stage: string;
    status: string;
    timestamp: string;
    details: string | null;
    error_code: string | null;
    error_message: string | null;
  }>(
    `SELECT * FROM sync_diagnostics ORDER BY timestamp DESC LIMIT ?`,
    [limit]
  );
}

export async function clearOldSyncDiagnostics(daysToKeep: number = 7) {
  const cutoff = new Date(Date.now() - daysToKeep * 24 * 60 * 60 * 1000).toISOString();
  await db!.runAsync(`DELETE FROM sync_diagnostics WHERE timestamp < ?`, [cutoff]);
}

// ---------- sync outbox triggers (internal to avoid circular dependency) ----------
async function dropSyncTriggersInternal() {
  const d = db!;
  const tables = [
    'categories', 'units', 'warehouses', 'items', 'recipes', 'recipe_ingredients',
    'meal_plans', 'meal_plan_dishes', 'weekly_menu_templates',
    'weekly_menu_template_meals', 'weekly_menu_template_dishes',
    'meal_plan_overrides', 'stock_movements', 'receipts', 'stock_issues',
    'meals', 'receipt_items', 'stock_issue_items', 'meal_dishes',
    'meal_consumptions', 'meal_returns', 'wastage', 'stock_adjustments',
    'stock_transfers', 'notes', 'stock_balances'
  ];

  for (const table of tables) {
    await d.execAsync(`DROP TRIGGER IF EXISTS sync_outbox_${table}_insert`);
    await d.execAsync(`DROP TRIGGER IF EXISTS sync_outbox_${table}_update`);
    await d.execAsync(`DROP TRIGGER IF EXISTS sync_outbox_${table}_delete`);
  }
}

async function initSyncOutboxInternal() {
  const d = db!;

  // Create outbox table
  await d.execAsync(`
    CREATE TABLE IF NOT EXISTS sync_outbox (
      id TEXT PRIMARY KEY,
      table_name TEXT NOT NULL,
      operation TEXT NOT NULL,
      record_id TEXT NOT NULL,
      mess_code TEXT NOT NULL,
      data TEXT,
      created_at TEXT NOT NULL,
      synced_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_sync_outbox_synced ON sync_outbox(synced_at);
  `);

  // Drop existing triggers first (idempotent)
  await dropSyncTriggersInternal();

  // Add triggers for all synced tables (excluding stock_balances - computed table)
  const tables = [
    'items', 'categories', 'units', 'warehouses', 'recipes', 'recipe_ingredients',
    'meal_plans', 'meal_plan_dishes', 'weekly_menu_templates',
    'weekly_menu_template_meals', 'weekly_menu_template_dishes',
    'meal_plan_overrides', 'stock_movements', 'receipts', 'stock_issues',
    'meals', 'receipt_items', 'stock_issue_items', 'meal_dishes',
    'meal_consumptions', 'meal_returns', 'wastage', 'stock_adjustments',
    'stock_transfers', 'notes'
  ];

  for (const table of tables) {
    // Get table columns
    const cols = await d.getAllAsync<{ name: string }>(`PRAGMA table_info(${table})`);
    // Filter out columns that don't exist in Supabase schema
    // Different tables have different columns, so filter carefully
    const colNames = cols.map(c => c.name).filter(n => 
      n !== 'created_at' && 
      n !== 'updated_at' &&
      n !== 'created_by' &&
      n !== 'org_id' &&
      n !== 'parent_id' &&
      n !== 'planned_servings' &&
      n !== 'status' &&
      n !== 'warehouse_id' &&
      n !== 'recipe_id' &&
      n !== 'custom_name'
    );

    // Insert trigger
    await d.execAsync(`
      CREATE TRIGGER IF NOT EXISTS sync_outbox_${table}_insert AFTER INSERT ON ${table}
      BEGIN
        INSERT INTO sync_outbox (id, table_name, operation, record_id, mess_code, data, created_at)
        VALUES (lower(hex(randomblob(16))), '${table}', 'create', NEW.id,
          (SELECT value FROM app_settings WHERE key='mess_code'),
          json_object(${colNames.map(c => `'${c}', NEW.${c}`).join(', ')}),
          datetime('now'));
      END;
    `);

    // Update trigger
    await d.execAsync(`
      CREATE TRIGGER IF NOT EXISTS sync_outbox_${table}_update AFTER UPDATE ON ${table}
      BEGIN
        INSERT INTO sync_outbox (id, table_name, operation, record_id, mess_code, data, created_at)
        VALUES (lower(hex(randomblob(16))), '${table}', 'update', NEW.id,
          (SELECT value FROM app_settings WHERE key='mess_code'),
          json_object(${colNames.map(c => `'${c}', NEW.${c}`).join(', ')}),
          datetime('now'));
      END;
    `);

    // Delete trigger
    await d.execAsync(`
      CREATE TRIGGER IF NOT EXISTS sync_outbox_${table}_delete AFTER DELETE ON ${table}
      BEGIN
        INSERT INTO sync_outbox (id, table_name, operation, record_id, mess_code, data, created_at)
        VALUES (lower(hex(randomblob(16))), '${table}', 'delete', OLD.id,
          (SELECT value FROM app_settings WHERE key='mess_code'),
          json_object('id', OLD.id),
          datetime('now'));
      END;
    `);
  }
}

// Export these for external use (sync.ts, importBackup, etc.)
export const dropSyncTriggers = dropSyncTriggersInternal;
export const initSyncOutbox = () => initSyncOutboxInternal();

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

// ---------- backup/restore ----------
export async function exportBackup(): Promise<any> {
  const tables = [
    'categories', 'units', 'warehouses', 'items', 'stock_balances', 'stock_movements',
    'receipts', 'receipt_items', 'stock_issues', 'stock_issue_items', 'wastage',
    'stock_adjustments', 'stock_transfers', 'recipes', 'recipe_ingredients',
    'meal_plans', 'meal_plan_dishes', 'weekly_menu_templates', 'weekly_menu_template_meals',
    'weekly_menu_template_dishes', 'meal_plan_overrides', 'meals', 'meal_dishes',
    'meal_consumptions', 'meal_returns', 'notes', 'app_settings'
  ];
  
  const backup: any = {
    version: 3,
    exported_at: new Date().toISOString(),
    data: {} as Record<string, any[]>
  };
  
  for (const table of tables) {
    backup.data[table] = await all(`SELECT * FROM ${table}`);
  }
  
  return backup;
}

export async function importBackup(backup: any): Promise<void> {
  const db = getDb();
  
  // Drop triggers to avoid adding to outbox during import
  await dropSyncTriggers();
  
  try {
    await db.execAsync('BEGIN IMMEDIATE');
    
    for (const [table, records] of Object.entries(backup.data || {})) {
      if (!Array.isArray(records)) continue;
      
      for (const record of records as any[]) {
        const columns = Object.keys(record);
        const values = columns.map(c => record[c]);
        const placeholders = columns.map(() => '?').join(', ');
        
        await db.runAsync(
          `INSERT OR REPLACE INTO ${table} (${columns.join(', ')}) VALUES (${placeholders})`,
          values
        );
      }
    }
    
    await db.execAsync('COMMIT');
    notifyDbChange();
  } catch (e) {
    await db.execAsync('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    await initSyncOutbox();
  }
}

// ---------- catalog helpers ----------

export async function defaultWarehouseId(): Promise<string> {
  const w = await get<any>(`select id from warehouses where is_active=1 order by rowid limit 1`);
  if (w) return w.id;
  const id = await randomUUID();
  await exec(`insert into warehouses(id,name,name_ur,is_active) values(?,?,?,1)`,
    [id, 'Main Store', 'مرکزی گودام']);
  return id;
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
    GROUP BY sm.item_id, sm.warehouse_id;
  `);
  console.log('Stock balances rebuilt from movements');
}

export async function checkForeignKeys(): Promise<any[]> {
  const d = db!;
  await d.execAsync('PRAGMA foreign_keys = ON');
  const violations = await d.getAllAsync('PRAGMA foreign_key_check');
  await d.execAsync('PRAGMA foreign_keys = OFF');
  return violations;
}
