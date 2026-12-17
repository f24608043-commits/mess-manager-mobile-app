import * as SQLite from 'expo-sqlite';

// Local SQLite mirror of the server schema (server/migrations/001_init.sql).
// All ids are TEXT (UUIDs), timestamps/dates TEXT ISO, money/qty REAL, bools INTEGER.
// recipe_ingredients and sync_queue are local additions (recipe ingredients are
// fetched via GET /api/recipes since sync/pull does not include them).

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY, org_id TEXT, type TEXT, name TEXT, name_ur TEXT, parent_id TEXT);
CREATE TABLE IF NOT EXISTS units (
  id TEXT PRIMARY KEY, org_id TEXT, code TEXT, name TEXT, name_ur TEXT,
  base_unit TEXT, conversion_factor REAL);
CREATE TABLE IF NOT EXISTS warehouses (
  id TEXT PRIMARY KEY, org_id TEXT, name TEXT, name_ur TEXT, type TEXT, is_active INTEGER);
CREATE TABLE IF NOT EXISTS items (
  id TEXT PRIMARY KEY, org_id TEXT, name TEXT, name_ur TEXT, category_id TEXT,
  unit_id TEXT, min_stock REAL DEFAULT 0, storage_location TEXT, warehouse_id TEXT,
  image_url TEXT, tracks_expiry INTEGER DEFAULT 0, is_active INTEGER DEFAULT 1,
  created_at TEXT);
CREATE TABLE IF NOT EXISTS suppliers (
  id TEXT PRIMARY KEY, org_id TEXT, name TEXT, phone TEXT, address TEXT,
  notes TEXT, is_active INTEGER DEFAULT 1, created_at TEXT);

CREATE TABLE IF NOT EXISTS stock_balances (
  item_id TEXT NOT NULL, warehouse_id TEXT NOT NULL,
  qty REAL DEFAULT 0, avg_cost REAL DEFAULT 0, updated_at TEXT,
  PRIMARY KEY (item_id, warehouse_id));
CREATE TABLE IF NOT EXISTS stock_movements (
  id TEXT PRIMARY KEY, org_id TEXT, item_id TEXT, warehouse_id TEXT, type TEXT,
  qty REAL, unit_cost REAL, ref_type TEXT, ref_id TEXT, note TEXT,
  user_id TEXT, occurred_at TEXT, created_at TEXT);
CREATE INDEX IF NOT EXISTS sm_item_idx ON stock_movements(item_id, occurred_at DESC);

CREATE TABLE IF NOT EXISTS purchases (
  id TEXT PRIMARY KEY, org_id TEXT, invoice_no TEXT, supplier_id TEXT,
  purchase_date TEXT, subtotal REAL, transport REAL, discount REAL, total REAL,
  amount_paid REAL, status TEXT, notes TEXT, receipt_url TEXT,
  idempotency_key TEXT, created_by TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS purchase_items (
  id TEXT PRIMARY KEY, purchase_id TEXT, item_id TEXT, qty REAL, unit_id TEXT,
  unit_price REAL, total REAL, batch_id TEXT);
CREATE INDEX IF NOT EXISTS pi_purchase_idx ON purchase_items(purchase_id);
CREATE TABLE IF NOT EXISTS supplier_payments (
  id TEXT PRIMARY KEY, org_id TEXT, supplier_id TEXT, purchase_id TEXT,
  amount REAL, method TEXT, paid_at TEXT, note TEXT, idempotency_key TEXT,
  created_by TEXT, created_at TEXT);

CREATE TABLE IF NOT EXISTS recipes (
  id TEXT PRIMARY KEY, org_id TEXT, name TEXT, name_ur TEXT, meal_type TEXT,
  base_servings REAL DEFAULT 1, notes TEXT, is_active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS recipe_ingredients (
  id TEXT PRIMARY KEY, recipe_id TEXT, item_id TEXT, qty REAL);
CREATE INDEX IF NOT EXISTS ri_recipe_idx ON recipe_ingredients(recipe_id);
CREATE TABLE IF NOT EXISTS meal_plans (
  id TEXT PRIMARY KEY, org_id TEXT, recipe_id TEXT, custom_name TEXT,
  meal_date TEXT, meal_type TEXT, planned_servings INTEGER, status TEXT,
  warehouse_id TEXT, created_by TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS meals (
  id TEXT PRIMARY KEY, org_id TEXT, meal_plan_id TEXT, recipe_id TEXT, name TEXT,
  meal_date TEXT, meal_type TEXT, planned_servings INTEGER, actual_servings INTEGER,
  status TEXT, cook_name TEXT, warehouse_id TEXT, cooking_expense REAL,
  ingredient_cost REAL, total_cost REAL, waste_qty REAL, waste_cost REAL,
  idempotency_key TEXT, created_by TEXT, completed_by TEXT, completed_at TEXT,
  created_at TEXT);
CREATE TABLE IF NOT EXISTS meal_consumptions (
  id TEXT PRIMARY KEY, meal_id TEXT, item_id TEXT, qty REAL, unit_cost REAL,
  stock_movement_id TEXT);
CREATE TABLE IF NOT EXISTS meal_returns (
  id TEXT PRIMARY KEY, meal_id TEXT, item_id TEXT, qty REAL, unit_cost REAL,
  stock_movement_id TEXT);

CREATE TABLE IF NOT EXISTS stock_issues (
  id TEXT PRIMARY KEY, org_id TEXT, warehouse_id TEXT, purpose TEXT, recipient TEXT,
  issued_by TEXT, issued_at TEXT, note TEXT, idempotency_key TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS stock_issue_items (
  id TEXT PRIMARY KEY, issue_id TEXT, item_id TEXT, qty REAL, stock_movement_id TEXT);
CREATE TABLE IF NOT EXISTS wastage (
  id TEXT PRIMARY KEY, org_id TEXT, item_id TEXT, warehouse_id TEXT, qty REAL,
  reason TEXT, wastage_date TEXT, unit_cost REAL, value REAL,
  stock_movement_id TEXT, idempotency_key TEXT, created_by TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS stock_adjustments (
  id TEXT PRIMARY KEY, org_id TEXT, item_id TEXT, warehouse_id TEXT,
  system_qty REAL, actual_qty REAL, difference REAL, reason TEXT, status TEXT,
  requested_by TEXT, approved_by TEXT, decided_at TEXT, stock_movement_id TEXT,
  idempotency_key TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS stock_transfers (
  id TEXT PRIMARY KEY, org_id TEXT, item_id TEXT, from_warehouse_id TEXT,
  to_warehouse_id TEXT, qty REAL, status TEXT, note TEXT, requested_by TEXT,
  approved_by TEXT, idempotency_key TEXT, created_at TEXT, completed_at TEXT);
CREATE TABLE IF NOT EXISTS expenses (
  id TEXT PRIMARY KEY, org_id TEXT, category_id TEXT, amount REAL,
  expense_date TEXT, method TEXT, description TEXT, receipt_url TEXT,
  idempotency_key TEXT, created_by TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS budgets (
  id TEXT PRIMARY KEY, org_id TEXT, month TEXT, amount REAL);
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY, org_id TEXT, user_id TEXT, type TEXT, title TEXT,
  body TEXT, read INTEGER DEFAULT 0, created_at TEXT);
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, org_id TEXT, username TEXT, email TEXT,
  password_hash TEXT, display_name TEXT, role TEXT, pin_hash TEXT,
  is_active INTEGER DEFAULT 1, created_at TEXT);

-- local-only: pending ops waiting to be pushed to /api/sync/push
CREATE TABLE IF NOT EXISTS sync_queue (
  key TEXT PRIMARY KEY, op TEXT NOT NULL, payload_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', attempts INTEGER DEFAULT 0,
  last_error TEXT, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS sq_status_idx ON sync_queue(status);
`;

let db: SQLite.SQLiteDatabase | null = null;

export async function initDb(): Promise<SQLite.SQLiteDatabase> {
  if (db) return db;
  db = await SQLite.openDatabaseAsync('mess_manager.db');
  await db.execAsync('PRAGMA journal_mode = WAL;');
  await db.execAsync(SCHEMA);
  return db;
}
export function getDb(): SQLite.SQLiteDatabase {
  if (!db) throw new Error('db_not_initialized');
  return db;
}

export async function exec(sql: string, params: any[] = []) {
  return getDb().runAsync(sql, params);
}
export async function all<T = any>(sql: string, params: any[] = []): Promise<T[]> {
  const r = await getDb().getAllAsync<T>(sql, params);
  return r as T[];
}
export async function get<T = any>(sql: string, params: any[] = []): Promise<T | null> {
  return getDb().getFirstAsync<T>(sql, params);
}

// ---------- change notifications (UI refresh after local writes / sync) ----------
const changeListeners = new Set<() => void>();
export function onDbChange(l: () => void): () => void {
  changeListeners.add(l);
  return () => changeListeners.delete(l);
}
export function notifyDbChange() {
  changeListeners.forEach(l => { try { l(); } catch {} });
}

// ---------- meta ----------
export async function metaGet(key: string): Promise<string | null> {
  const r = await get<{ value: string }>('select value from meta where key=?', [key]);
  return r?.value ?? null;
}
export async function metaSet(key: string, value: string) {
  await exec('insert or replace into meta(key,value) values(?,?)', [key, value]);
}

// ---------- sync pull upserts ----------

// Tables pulled from /api/sync/pull -> local table name (same names).
export const PULL_TABLES = [
  'items', 'categories', 'units', 'warehouses', 'suppliers', 'recipes',
  'stock_balances', 'stock_movements', 'purchases', 'purchase_items',
  'supplier_payments', 'meals', 'meal_consumptions', 'meal_returns',
  'stock_issues', 'stock_issue_items', 'wastage', 'stock_adjustments',
  'stock_transfers', 'expenses', 'budgets', 'meal_plans', 'users', 'notifications',
] as const;

const tableColsCache = new Map<string, Set<string>>();
async function tableCols(table: string): Promise<Set<string>> {
  let cols = tableColsCache.get(table);
  if (!cols) {
    const info = await getDb().getAllAsync<{ name: string }>(`PRAGMA table_info(${table})`);
    cols = new Set(info.map(c => c.name));
    tableColsCache.set(table, cols);
  }
  return cols;
}

/** Insert or replace rows pulled from the server. Rows are plain objects. */
export async function upsertRows(table: string, rows: any[]) {
  if (!rows?.length) return;
  const cols = await tableCols(table);
  for (const row of rows) {
    const keys = Object.keys(row).filter(k => cols.has(k));
    if (!keys.length) continue;
    const sql = `insert or replace into ${table}(${keys.join(',')}) values(${keys.map(() => '?').join(',')})`;
    await exec(sql, keys.map(k => normalize(row[k])));
  }
}

function normalize(v: any): any {
  if (v === undefined || v === null) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'object') return JSON.stringify(v);
  return v;
}

// Recipe ingredients come via GET /api/recipes (each recipe has .ingredients[]).
export async function upsertRecipeIngredients(recipeId: string, ingredients: any[]) {
  await exec('delete from recipe_ingredients where recipe_id=?', [recipeId]);
  for (const ing of ingredients ?? []) {
    await exec(
      'insert or replace into recipe_ingredients(id,recipe_id,item_id,qty) values(?,?,?,?)',
      [ing.id ?? `${recipeId}:${ing.item_id}`, recipeId, ing.item_id, Number(ing.qty) ?? 0]);
  }
}

// ---------- local stock math (mirrors server/src/lib/stock.ts) ----------

const SIGN: Record<string, number> = {
  purchase_receive: 1, opening: 1, return: 1, transfer_in: 1,
  meal_issue: -1, manual_issue: -1, wastage: -1, transfer_out: -1,
  adjustment: 1, // signed delta carried in qty
};

export async function insertMovement(m: {
  id: string; item_id: string; warehouse_id: string; type: string;
  qty: number; unit_cost?: number | null; ref_type?: string | null;
  ref_id?: string | null; note?: string | null; occurred_at?: string;
}) {
  // idempotent: skip if movement already exists
  const dup = await get('select id from stock_movements where id=?', [m.id]);
  if (dup) return;
  const absQty = Math.abs(Number(m.qty));
  const delta = m.type === 'adjustment' ? Number(m.qty) : SIGN[m.type] * absQty;

  await exec(
    'insert or ignore into stock_balances(item_id,warehouse_id,qty,avg_cost,updated_at) values(?,?,0,0,?)',
    [m.item_id, m.warehouse_id, new Date().toISOString()]);
  const bal = await get<{ qty: number; avg_cost: number }>(
    'select qty, avg_cost from stock_balances where item_id=? and warehouse_id=?',
    [m.item_id, m.warehouse_id]);
  const oldQty = Number(bal?.qty ?? 0);
  const oldAvg = Number(bal?.avg_cost ?? 0);
  const newQty = oldQty + delta;
  if (newQty < -1e-9) {
    throw new Error(`insufficient_stock: have ${oldQty}, need ${Math.abs(delta)}`);
  }
  let newAvg = oldAvg;
  if (delta > 0 && m.unit_cost != null && newQty > 0) {
    newAvg = (oldQty * oldAvg + delta * Number(m.unit_cost)) / newQty;
  } else if (newQty <= 0) {
    newAvg = 0;
  }
  newAvg = Math.round(newAvg * 10000) / 10000;

  await exec(
    `insert into stock_movements(id,org_id,item_id,warehouse_id,type,qty,unit_cost,ref_type,ref_id,note,occurred_at,created_at)
     values(?,?,?,?,?,?,?,?,?,?,?,?)`,
    [m.id, null, m.item_id, m.warehouse_id, m.type, delta, m.unit_cost ?? null,
     m.ref_type ?? null, m.ref_id ?? null, m.note ?? null,
     m.occurred_at ?? new Date().toISOString(), new Date().toISOString()]);
  await exec(
    'update stock_balances set qty=?, avg_cost=?, updated_at=? where item_id=? and warehouse_id=?',
    [Math.max(newQty, 0), newAvg, new Date().toISOString(), m.item_id, m.warehouse_id]);
}

/**
 * Child tables whose rows get server-generated UUIDs (purchase_items,
 * stock_issue_items, meal_consumptions, meal_returns) can't be reconciled by id.
 * For every parent id present in this pull, wipe local child rows first — the
 * server rows that follow are authoritative. Parents still pending in the local
 * queue never appear in the pull, so their local children are preserved.
 */
export async function reconcilePulledChildren(data: Record<string, any[] | undefined>) {
  const mappings: [string, string][] = [
    ['purchase_items', 'purchase_id'],
    ['stock_issue_items', 'issue_id'],
    ['meal_consumptions', 'meal_id'],
    ['meal_returns', 'meal_id'],
  ];
  for (const [table, parentCol] of mappings) {
    const rows = data[table];
    if (!Array.isArray(rows) || !rows.length) continue;
    const parentIds = [...new Set(rows.map(r => r[parentCol]).filter(Boolean))];
    for (const pid of parentIds) {
      await exec(`delete from ${table} where ${parentCol}=?`, [pid]);
    }
  }
  // budgets: drop optimistic 'local:' rows once the server row for that month arrives
  await exec(
    `delete from budgets where id like 'local:%'
       and exists (select 1 from budgets b2 where b2.id not like 'local:%' and b2.month = budgets.month)`);
}

/**
 * After a successful sync pull, remove locally-synthesized stock movements
 * (ids contain ':') whose entity has been confirmed by the server — the pull
 * brings the real server movements (UUID ids) for the same ref. Movements whose
 * entity is still sitting in the local sync_queue are kept so offline history
 * stays intact until the op is pushed.
 */
export async function purgeConfirmedLocalMovements() {
  await exec(
    `delete from stock_movements
     where instr(id, ':') > 0 and ref_id is not null
       and not exists (
         select 1 from sync_queue q
         where q.payload_json like '%' || stock_movements.ref_id || '%'
       )`);
}

export async function balanceOf(itemId: string, warehouseId: string) {
  const b = await get<{ qty: number; avg_cost: number }>(
    'select qty, avg_cost from stock_balances where item_id=? and warehouse_id=?',
    [itemId, warehouseId]);
  return { qty: Number(b?.qty ?? 0), avgCost: Number(b?.avg_cost ?? 0) };
}

// ---------- local entity writes (mirror what the server will apply) ----------

export async function localPurchase(p: any) {
  await upsertRows('purchases', [{
    id: p.id, org_id: p.org_id ?? null, invoice_no: p.invoice_no,
    supplier_id: p.supplier_id ?? null, purchase_date: p.purchase_date ?? null,
    subtotal: p.subtotal ?? 0, transport: p.transport ?? 0, discount: p.discount ?? 0,
    total: p.total ?? 0, amount_paid: p.amount_paid ?? 0,
    status: p.status ?? 'unpaid', notes: p.notes ?? null,
    receipt_url: p.receipt_url ?? null, idempotency_key: p.idempotency_key ?? null,
    created_by: p.created_by ?? null, created_at: p.created_at ?? new Date().toISOString(),
  }]);
  for (const it of p.items ?? []) {
    await upsertRows('purchase_items', [{
      id: it.id ?? `${p.id}:${it.item_id}`, purchase_id: p.id, item_id: it.item_id,
      qty: it.qty, unit_id: it.unit_id ?? null, unit_price: it.unit_price,
      total: Number(it.qty) * Number(it.unit_price), batch_id: null,
    }]);
    await insertMovement({
      id: it.movement_id ?? `${p.id}:mv:${it.item_id}`, item_id: it.item_id,
      warehouse_id: p.warehouse_id, type: 'purchase_receive', qty: it.qty,
      unit_cost: it.unit_price, ref_type: 'purchase', ref_id: p.id,
      occurred_at: p.purchase_date ? `${p.purchase_date}T00:00:00Z` : undefined,
    });
  }
  if (Number(p.amount_paid) > 0 && p.supplier_id) {
    await upsertRows('supplier_payments', [{
      id: p.initial_payment_id ?? `${p.id}:pay`, org_id: p.org_id ?? null,
      supplier_id: p.supplier_id, purchase_id: p.id, amount: p.amount_paid,
      method: p.payment_method ?? 'cash', paid_at: new Date().toISOString(),
      note: 'against invoice', created_by: p.created_by ?? null,
      created_at: new Date().toISOString(),
    }]);
  }
}

export async function localPayment(pay: any) {
  await upsertRows('supplier_payments', [{
    id: pay.id, org_id: pay.org_id ?? null, supplier_id: pay.supplier_id,
    purchase_id: pay.purchase_id ?? null, amount: pay.amount,
    method: pay.method ?? 'cash', paid_at: pay.paid_at ?? new Date().toISOString(),
    note: pay.note ?? null, created_by: pay.created_by ?? null,
    created_at: new Date().toISOString(),
  }]);
  if (pay.purchase_id) {
    const pur = await get<any>('select * from purchases where id=?', [pay.purchase_id]);
    if (pur) {
      const paid = Number(pur.amount_paid ?? 0) + Number(pay.amount);
      const total = Number(pur.total ?? 0);
      await exec('update purchases set amount_paid=?, status=? where id=?',
        [paid, paid >= total ? 'paid' : paid > 0 ? 'partial' : 'unpaid', pur.id]);
    }
  }
}

export async function localIssue(issue: any) {
  await upsertRows('stock_issues', [{
    id: issue.id, org_id: issue.org_id ?? null, warehouse_id: issue.warehouse_id,
    purpose: issue.purpose, recipient: issue.recipient ?? null,
    issued_by: issue.issued_by ?? null,
    issued_at: issue.issued_at ?? new Date().toISOString(),
    note: issue.note ?? null, created_at: new Date().toISOString(),
  }]);
  for (const it of issue.items ?? []) {
    const mvId = it.movement_id ?? `${issue.id}:mv:${it.item_id}:${Math.random().toString(36).slice(2, 8)}`;
    await upsertRows('stock_issue_items', [{
      id: it.id ?? `${issue.id}:${it.item_id}:${Math.random().toString(36).slice(2, 8)}`,
      issue_id: issue.id, item_id: it.item_id, qty: it.qty, stock_movement_id: mvId,
    }]);
    await insertMovement({
      id: mvId, item_id: it.item_id,
      warehouse_id: issue.warehouse_id, type: 'manual_issue', qty: it.qty,
      ref_type: 'issue', ref_id: issue.id, note: issue.purpose,
      occurred_at: issue.issued_at,
    });
  }
}

export async function localWastage(w: any) {
  const bal = await balanceOf(w.item_id, w.warehouse_id);
  const unitCost = bal.avgCost;
  const value = Math.round(Number(w.qty) * unitCost * 100) / 100;
  await upsertRows('wastage', [{
    id: w.id, org_id: w.org_id ?? null, item_id: w.item_id,
    warehouse_id: w.warehouse_id, qty: w.qty, reason: w.reason ?? null,
    wastage_date: w.wastage_date ?? null, unit_cost: unitCost, value,
    stock_movement_id: `${w.id}:mv`, created_by: w.created_by ?? null,
    created_at: new Date().toISOString(),
  }]);
  await insertMovement({
    id: `${w.id}:mv`, item_id: w.item_id, warehouse_id: w.warehouse_id,
    type: 'wastage', qty: w.qty, unit_cost: unitCost, ref_type: 'wastage',
    ref_id: w.id, note: w.reason, occurred_at: w.wastage_date,
  });
}

export async function localAdjustmentRequest(a: any) {
  const bal = await balanceOf(a.item_id, a.warehouse_id);
  const actual = Number(a.actual_qty);
  const diff = Math.round((actual - bal.qty) * 10000) / 10000;
  await upsertRows('stock_adjustments', [{
    id: a.id, org_id: a.org_id ?? null, item_id: a.item_id,
    warehouse_id: a.warehouse_id, system_qty: bal.qty, actual_qty: actual,
    difference: diff, reason: a.reason ?? null, status: 'pending',
    requested_by: a.requested_by ?? null, created_at: new Date().toISOString(),
  }]);
}

export async function localAdjustmentDecide(a: any) {
  const adj = await get<any>('select * from stock_adjustments where id=?', [a.id]);
  if (!adj || adj.status !== 'pending') return;
  if (a.approve && Number(adj.difference) !== 0) {
    const bal = await balanceOf(adj.item_id, adj.warehouse_id);
    await insertMovement({
      id: `${a.id}:mv`, item_id: adj.item_id, warehouse_id: adj.warehouse_id,
      type: 'adjustment', qty: Number(adj.difference),
      unit_cost: bal.avgCost || null, ref_type: 'adjustment', ref_id: a.id,
      note: adj.reason,
    });
    await exec('update stock_adjustments set stock_movement_id=? where id=?', [`${a.id}:mv`, a.id]);
  }
  await exec(`update stock_adjustments set status=?, decided_at=? where id=?`,
    [a.approve ? 'approved' : 'rejected', new Date().toISOString(), a.id]);
}

export async function localTransferCreate(t: any) {
  await upsertRows('stock_transfers', [{
    id: t.id, org_id: t.org_id ?? null, item_id: t.item_id,
    from_warehouse_id: t.from_warehouse_id, to_warehouse_id: t.to_warehouse_id,
    qty: t.qty, status: 'pending', note: t.note ?? null,
    requested_by: t.requested_by ?? null, created_at: new Date().toISOString(),
  }]);
}

export async function localTransferComplete(t: any) {
  const tr = await get<any>('select * from stock_transfers where id=?', [t.id ?? t.transfer_id]);
  if (!tr || tr.status === 'completed') return;
  const src = await balanceOf(tr.item_id, tr.from_warehouse_id);
  await insertMovement({
    id: `${tr.id}:out`, item_id: tr.item_id, warehouse_id: tr.from_warehouse_id,
    type: 'transfer_out', qty: tr.qty, unit_cost: src.avgCost, ref_type: 'transfer', ref_id: tr.id,
  });
  await insertMovement({
    id: `${tr.id}:in`, item_id: tr.item_id, warehouse_id: tr.to_warehouse_id,
    type: 'transfer_in', qty: tr.qty, unit_cost: src.avgCost, ref_type: 'transfer', ref_id: tr.id,
  });
  await exec(`update stock_transfers set status='completed', completed_at=? where id=?`,
    [new Date().toISOString(), tr.id]);
}

export async function localMealIssue(m: any) {
  await upsertRows('meals', [{
    id: m.id, org_id: m.org_id ?? null, meal_plan_id: m.meal_plan_id ?? null,
    recipe_id: m.recipe_id ?? null, name: m.name, meal_date: m.meal_date,
    meal_type: m.meal_type ?? 'lunch', planned_servings: m.planned_servings ?? null,
    status: 'preparing', cook_name: m.cook_name ?? null, warehouse_id: m.warehouse_id,
    cooking_expense: Number(m.cooking_expense ?? 0), ingredient_cost: m.ingredient_cost ?? 0,
    total_cost: m.total_cost ?? 0, created_by: m.created_by ?? null,
    created_at: m.created_at ?? new Date().toISOString(),
  }]);
  let ingredientCost = 0;
  for (const ing of m.ingredients ?? []) {
    const qtyN = Number(ing.qty);
    if (!(qtyN > 0)) continue;
    const unitCost = ing.unit_cost ?? (await balanceOf(ing.item_id, m.warehouse_id)).avgCost;
    const mvId = `${m.id}:mv:${ing.item_id}:${Math.random().toString(36).slice(2, 8)}`;
    await upsertRows('meal_consumptions', [{
      id: `${m.id}:mc:${ing.item_id}:${Math.random().toString(36).slice(2, 8)}`,
      meal_id: m.id, item_id: ing.item_id,
      qty: qtyN, unit_cost: unitCost, stock_movement_id: mvId,
    }]);
    await insertMovement({
      id: mvId, item_id: ing.item_id,
      warehouse_id: m.warehouse_id, type: 'meal_issue', qty: qtyN,
      unit_cost: unitCost, ref_type: 'meal', ref_id: m.id,
      occurred_at: `${m.meal_date}T00:00:00Z`,
    });
    ingredientCost += qtyN * unitCost;
  }
  const total = Math.round((ingredientCost + Number(m.cooking_expense ?? 0)) * 100) / 100;
  await exec('update meals set ingredient_cost=?, total_cost=? where id=?',
    [Math.round(ingredientCost * 100) / 100, total, m.id]);
}

export async function localMealComplete(mealId: string, p: any) {
  const meal = await get<any>('select * from meals where id=?', [mealId]);
  if (!meal) return;
  let returnedValue = 0;
  const wh = meal.warehouse_id;
  for (const ret of p.returns ?? []) {
    const qtyN = Number(ret.qty);
    if (!(qtyN > 0)) continue;
    let unitCost = ret.unit_cost != null ? Number(ret.unit_cost) : NaN;
    if (!Number.isFinite(unitCost)) {
      const cons = await get<any>(
        'select unit_cost from meal_consumptions where meal_id=? and item_id=? limit 1',
        [mealId, ret.item_id]);
      unitCost = cons ? Number(cons.unit_cost) : (await balanceOf(ret.item_id, wh)).avgCost;
    }
    const mvId = `${mealId}:retmv:${ret.item_id}:${Math.random().toString(36).slice(2, 8)}`;
    await upsertRows('meal_returns', [{
      id: `${mealId}:mr:${ret.item_id}:${Math.random().toString(36).slice(2, 8)}`,
      meal_id: mealId, item_id: ret.item_id, qty: qtyN, unit_cost: unitCost,
      stock_movement_id: mvId,
    }]);
    await insertMovement({
      id: mvId, item_id: ret.item_id, warehouse_id: wh, type: 'return', qty: qtyN,
      unit_cost: unitCost, ref_type: 'meal_return', ref_id: mealId,
    });
    returnedValue += qtyN * unitCost;
  }
  returnedValue = Math.round(returnedValue * 100) / 100;
  const ingredientCost = Math.max(0, Math.round((Number(meal.ingredient_cost ?? 0) - returnedValue) * 100) / 100);
  const cooking = p.cooking_expense != null ? Number(p.cooking_expense) : Number(meal.cooking_expense ?? 0);
  const total = Math.round((ingredientCost + cooking) * 100) / 100;
  await exec(
    `update meals set status='completed', actual_servings=?, cooking_expense=?,
       ingredient_cost=?, total_cost=?, waste_qty=?, waste_cost=?, completed_at=? where id=?`,
    [p.actual_servings ?? meal.actual_servings ?? null, cooking, ingredientCost, total,
     p.waste_qty ?? meal.waste_qty ?? null, p.waste_cost ?? meal.waste_cost ?? null,
     new Date().toISOString(), mealId]);
  if (meal.meal_plan_id) {
    await exec(`update meal_plans set status='completed' where id=?`, [meal.meal_plan_id]);
  }
}

export async function localExpense(e: any) {
  await upsertRows('expenses', [{
    id: e.id, org_id: e.org_id ?? null, category_id: e.category_id ?? null,
    amount: e.amount, expense_date: e.expense_date ?? null,
    method: e.method ?? 'cash', description: e.description ?? null,
    receipt_url: e.receipt_url ?? null, created_by: e.created_by ?? null,
    created_at: e.created_at ?? new Date().toISOString(),
  }]);
}

export async function localBudgetSet(b: any) {
  const month = b.month.includes('-01') || b.month.length === 10 ? b.month : `${b.month}-01`;
  const existing = await get<any>('select id from budgets where month=? order by rowid desc limit 1', [month]);
  await exec('insert or replace into budgets(id,org_id,month,amount) values(?,?,?,?)',
    [existing?.id ?? `local:${month}`, b.org_id ?? null, month, Number(b.amount)]);
}

export async function localItemCreate(i: any) {
  await upsertRows('items', [{
    id: i.id, org_id: i.org_id ?? null, name: i.name, name_ur: i.name_ur ?? null,
    category_id: i.category_id ?? null, unit_id: i.unit_id ?? null,
    min_stock: Number(i.min_stock ?? 0), storage_location: i.storage_location ?? null,
    warehouse_id: i.warehouse_id ?? null, image_url: i.image_url ?? null,
    tracks_expiry: i.tracks_expiry ? 1 : 0, is_active: 1,
    created_at: i.created_at ?? new Date().toISOString(),
  }]);
}
export async function localItemUpdate(i: any) {
  const cols = ['name', 'name_ur', 'category_id', 'unit_id', 'min_stock',
    'storage_location', 'warehouse_id', 'image_url', 'tracks_expiry', 'is_active'] as const;
  const sets: string[] = [];
  const params: any[] = [];
  for (const c of cols) {
    if (i[c] !== undefined) { sets.push(`${c}=?`); params.push(normalize(i[c])); }
  }
  if (sets.length) await exec(`update items set ${sets.join(',')} where id=?`, [...params, i.id]);
}

export async function localSupplierCreate(s: any) {
  await upsertRows('suppliers', [{
    id: s.id, org_id: s.org_id ?? null, name: s.name, phone: s.phone ?? null,
    address: s.address ?? null, notes: s.notes ?? null, is_active: 1,
    created_at: s.created_at ?? new Date().toISOString(),
  }]);
}

export async function localRecipeCreate(r: any) {
  await upsertRows('recipes', [{
    id: r.id, org_id: r.org_id ?? null, name: r.name, name_ur: r.name_ur ?? null,
    meal_type: r.meal_type ?? null, base_servings: Number(r.base_servings ?? 1),
    notes: r.notes ?? null, is_active: 1,
  }]);
  await upsertRecipeIngredients(r.id, r.ingredients);
}
export async function localRecipeUpdate(r: any) {
  const cols = ['name', 'name_ur', 'meal_type', 'base_servings', 'notes', 'is_active'] as const;
  const sets: string[] = [];
  const params: any[] = [];
  for (const c of cols) {
    if (r[c] !== undefined) { sets.push(`${c}=?`); params.push(normalize(r[c])); }
  }
  if (sets.length) await exec(`update recipes set ${sets.join(',')} where id=?`, [...params, r.id]);
  if (Array.isArray(r.ingredients)) await upsertRecipeIngredients(r.id, r.ingredients);
}

export async function localMealPlanCreate(p: any) {
  await upsertRows('meal_plans', [{
    id: p.id, org_id: p.org_id ?? null, recipe_id: p.recipe_id ?? null,
    custom_name: p.custom_name ?? null, meal_date: p.meal_date,
    meal_type: p.meal_type ?? 'lunch', planned_servings: p.planned_servings ?? null,
    status: 'planned', warehouse_id: p.warehouse_id ?? null,
    created_by: p.created_by ?? null, created_at: p.created_at ?? new Date().toISOString(),
  }]);
}
