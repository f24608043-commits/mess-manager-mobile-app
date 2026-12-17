import Dexie, { type Table } from "dexie";
import type { Item, SyncQueueItem } from "./types";

/**
 * Local-first database. All reads come from here so the app works fully
 * offline; writes are applied optimistically and mirrored to the server via
 * the sync_queue table (see sync.ts).
 */

export interface MetaRow {
  key: string;
  value: unknown;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyRow = Record<string, any>;

class MessDB extends Dexie {
  items!: Table<any, string>;
  categories!: Table<any, string>;
  units!: Table<any, string>;
  warehouses!: Table<any, string>;
  suppliers!: Table<any, string>;
  purchases!: Table<any, string>;
  purchase_items!: Table<any, string>;
  supplier_payments!: Table<any, string>;
  stock_movements!: Table<any, string>;
  stock_balances!: Table<any, string>;
  stock_issues!: Table<any, string>;
  stock_issue_items!: Table<any, string>;
  wastage!: Table<any, string>;
  stock_adjustments!: Table<any, string>;
  stock_transfers!: Table<any, string>;
  recipes!: Table<any, string>;
  recipe_ingredients!: Table<any, string>;
  meal_plans!: Table<any, string>;
  meals!: Table<any, string>;
  meal_consumptions!: Table<any, string>;
  meal_returns!: Table<any, string>;
  expenses!: Table<any, string>;
  budgets!: Table<any, string>;
  notifications!: Table<any, string>;
  users!: Table<any, string>;
  audit_logs!: Table<any, string>;
  sync_queue!: Table<SyncQueueItem, string>;
  meta!: Table<MetaRow, string>;

  constructor() {
    super("messmanager");
    this.version(1).stores({
      items: "id, org_id, name, category_id, is_active",
      categories: "id, org_id, type",
      units: "id, org_id",
      warehouses: "id, org_id, is_active",
      suppliers: "id, org_id, name",
      purchases: "id, org_id, supplier_id, purchase_date, status",
      purchase_items: "id, purchase_id, item_id",
      supplier_payments: "id, org_id, supplier_id, purchase_id",
      stock_movements: "id, org_id, item_id, occurred_at, type",
      stock_balances: "pk, item_id, warehouse_id",
      stock_issues: "id, org_id, warehouse_id, issued_at",
      stock_issue_items: "id, issue_id, item_id",
      wastage: "id, org_id, item_id, wastage_date",
      stock_adjustments: "id, org_id, item_id, status",
      stock_transfers: "id, org_id, item_id, status",
      recipes: "id, org_id, name, meal_type",
      recipe_ingredients: "id, recipe_id, item_id",
      meal_plans: "id, org_id, meal_date, status",
      meals: "id, org_id, meal_date, status, meal_type",
      meal_consumptions: "id, meal_id, item_id",
      meal_returns: "id, meal_id, item_id",
      expenses: "id, org_id, expense_date",
      budgets: "id, org_id, month",
      notifications: "id, org_id, read, created_at",
      users: "id, org_id, username, role",
      audit_logs: "id, org_id, created_at",
      sync_queue: "key, op, status, created_at",
      meta: "key",
    });
    // v2: compound index for balance lookups by (item, warehouse)
    this.version(2).stores({
      stock_balances: "pk, item_id, warehouse_id, [item_id+warehouse_id]",
    });
  }
}

export const db = new MessDB();

// ---------- meta helpers ----------

export async function getMeta<T>(key: string, fallback: T): Promise<T> {
  const row = await db.meta.get(key);
  return row ? (row.value as T) : fallback;
}
export async function setMeta(key: string, value: unknown) {
  await db.meta.put({ key, value });
}

// ---------- sync pull ----------

const PULL_TABLES = new Set([
  "items", "categories", "units", "warehouses", "suppliers", "recipes",
  "stock_balances", "stock_movements", "purchases", "purchase_items",
  "supplier_payments", "meals", "meal_consumptions", "meal_returns",
  "stock_issues", "stock_issue_items", "wastage", "stock_adjustments",
  "stock_transfers", "expenses", "budgets", "meal_plans", "users",
  "notifications",
]);

function balancePk(r: AnyRow): string {
  return `${r.item_id}|${r.warehouse_id}`;
}

/**
 * Apply a /api/sync/pull payload. Upserts by primary key — safe for both
 * full and incremental (since-filtered) pulls.
 */
export async function applyPull(
  data: Record<string, AnyRow[]>,
  syncedAt?: string
): Promise<void> {
  await db.transaction("rw", db.tables, async () => {
    for (const [key, rows] of Object.entries(data)) {
      if (!PULL_TABLES.has(key) || !Array.isArray(rows)) continue;
      const table = db.table(key);
      if (!rows.length) continue;
      if (key === "stock_balances") {
        const prepared = rows.map((r) => ({ ...r, pk: balancePk(r) }));
        await table.bulkPut(prepared);
      } else {
        await table.bulkPut(rows);
      }
    }
    if (syncedAt) await db.meta.put({ key: "lastSyncAt", value: syncedAt });
    await db.meta.put({ key: "lastPullAt", value: new Date().toISOString() });
  });
}

// ---------- local stock math (mirrors server lib/stock.ts) ----------

const SIGN: Record<string, 1 | -1> = {
  purchase_receive: 1,
  opening: 1,
  return: 1,
  transfer_in: 1,
  meal_issue: -1,
  manual_issue: -1,
  wastage: -1,
  transfer_out: -1,
  adjustment: 1,
};

export interface LocalBalance {
  item_id: string;
  warehouse_id: string;
  qty: number;
  avg_cost: number;
  pk?: string;
}

export async function getBalance(
  itemId: string,
  warehouseId: string
): Promise<LocalBalance> {
  const row = await db.stock_balances
    .where("[item_id+warehouse_id]")
    .equals([itemId, warehouseId])
    .first();
  return (
    row ?? { item_id: itemId, warehouse_id: warehouseId, qty: 0, avg_cost: 0 }
  );
}

export async function getAllBalances(): Promise<LocalBalance[]> {
  return (await db.stock_balances.toArray()) as LocalBalance[];
}

/**
 * Apply a signed delta to a local balance row using the same weighted-average
 * rules as the server. Used for optimistic UI after queued writes; the next
 * pull reconciles with server truth.
 */
export async function applyLocalMovement(opts: {
  itemId: string;
  warehouseId: string;
  type: string;
  qty: number; // positive magnitude; 'adjustment' may be signed
  unitCost?: number | null;
}): Promise<void> {
  if (!opts.warehouseId) return;
  const bal = await getBalance(opts.itemId, opts.warehouseId);
  const qty = Math.abs(Number(opts.qty));
  const delta =
    opts.type === "adjustment" ? Number(opts.qty) : (SIGN[opts.type] ?? 1) * qty;
  const oldQty = Number(bal.qty ?? 0);
  const oldAvg = Number(bal.avg_cost ?? 0);
  let newQty = oldQty + delta;
  if (newQty < 0) newQty = 0; // never show negative locally

  let newAvg = oldAvg;
  if (delta > 0 && opts.unitCost != null && newQty > 0) {
    newAvg = (oldQty * oldAvg + delta * Number(opts.unitCost)) / newQty;
  } else if (newQty <= 0) {
    newAvg = 0;
  }
  newAvg = Math.round(newAvg * 10000) / 10000;

  await db.stock_balances.put({
    pk: `${opts.itemId}|${opts.warehouseId}`,
    item_id: opts.itemId,
    warehouse_id: opts.warehouseId,
    qty: Math.round(newQty * 10000) / 10000,
    avg_cost: newAvg,
    updated_at: new Date().toISOString(),
  });
}

// ---------- queries used across pages ----------

export async function listItems(q?: string, categoryId?: string) {
  // note: boolean is not a valid IndexedDB key — filter in memory
  let rows = (await db.items.toArray()).filter((r) => r.is_active !== false);
  if (categoryId) rows = rows.filter((r) => r.category_id === categoryId);
  if (q) {
    const s = q.toLowerCase();
    rows = rows.filter(
      (r) =>
        String(r.name ?? "").toLowerCase().includes(s) ||
        String(r.name_ur ?? "").includes(q)
    );
  }
  return rows;
}

export type ItemWithStock = Item & {
  category_name?: string;
  unit_code?: string;
  unit_name?: string;
  qty: number;
  avg_cost: number;
  stock_value: number;
};

export async function itemsWithStock(): Promise<ItemWithStock[]> {
  const [rawItems, cats, units, balances] = await Promise.all([
    db.items.toArray(),
    db.categories.toArray(),
    db.units.toArray(),
    db.stock_balances.toArray(),
  ]);
  const items = rawItems as Item[];
  const catMap = new Map(cats.map((c) => [c.id, c]));
  const unitMap = new Map(units.map((u) => [u.id, u]));
  return items
    .filter((i) => i.is_active)
    .map((i) => {
      const cat = i.category_id ? catMap.get(i.category_id) : undefined;
      const unit = i.unit_id ? unitMap.get(i.unit_id) : undefined;
      const bals = balances.filter((b) => b.item_id === i.id);
      const qty = bals.reduce((s, b) => s + Number(b.qty ?? 0), 0);
      const value = bals.reduce(
        (s, b) => s + Number(b.qty ?? 0) * Number(b.avg_cost ?? 0),
        0
      );
      const avg = qty > 0 ? value / qty : 0;
      return {
        ...i,
        category_name: cat?.name,
        unit_code: unit?.code,
        unit_name: unit?.name,
        qty,
        avg_cost: avg,
        stock_value: value,
      };
    })
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

export async function pendingQueueCount(): Promise<number> {
  return db.sync_queue.where("status").equals("pending").count();
}

export async function pendingQueueItems(): Promise<SyncQueueItem[]> {
  return db.sync_queue.where("status").equals("pending").toArray();
}
