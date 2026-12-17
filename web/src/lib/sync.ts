import { api, isOnline, API_URL, getToken } from "./api";
import { db, applyPull, getMeta, setMeta, applyLocalMovement } from "./db";
import type { SyncQueueItem } from "./types";

/**
 * Sync engine.
 *  - All writes go to Dexie first, then a row is appended to sync_queue.
 *  - When online (event + interval + manual), pending ops are pushed in
 *    batches of 200, results applied to the queue, then fresh data is pulled.
 *  - Device id is a persisted UUID so the server can dedupe replays.
 */

export type SyncStatus =
  | "online"
  | "offline"
  | "pending"
  | "syncing"
  | "synced"
  | "failed";

const DEVICE_KEY = "mm_device_id";

export function deviceId(): string {
  let id = localStorage.getItem(DEVICE_KEY);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(DEVICE_KEY, id);
  }
  return id;
}

// ---------- status store (tiny pub/sub for React) ----------

type Listener = () => void;
let status: SyncStatus = "online";
let pendingCount = 0;
const listeners = new Set<Listener>();

function emit() {
  listeners.forEach((l) => l());
}
export function subscribeSync(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}
export function getSyncSnapshot(): { status: SyncStatus; pending: number } {
  return { status, pending: pendingCount };
}

async function refreshPendingCount() {
  pendingCount = await db.sync_queue.where("status").equals("pending").count();
  if (status !== "syncing") {
    status = !isOnline()
      ? "offline"
      : pendingCount > 0
        ? "pending"
        : status === "failed"
          ? "failed"
          : "synced";
  }
  emit();
}

export function setOfflineBanner(offline: boolean) {
  status = offline ? "offline" : status === "offline" ? "synced" : status;
  emit();
}

// ---------- queue ----------

export async function enqueue(
  op: string,
  payload: Record<string, unknown>
): Promise<string> {
  const key = crypto.randomUUID();
  const item: SyncQueueItem = {
    key,
    op,
    payload: { ...payload, id: payload.id ?? key },
    created_at: new Date().toISOString(),
    status: "pending",
    attempts: 0,
  };
  await db.sync_queue.put(item);
  await refreshPendingCount();
  schedulePush();
  return key;
}

// ---------- pull ----------

export async function pullAll(force = false): Promise<void> {
  if (!getToken() || !isOnline()) return;
  const last = await getMeta<string | null>("lastSyncAt", null);
  const since = force || !last ? "1970-01-01" : last;
  const res = await api<{ synced_at: string; data: Record<string, unknown[]> }>(
    `/api/sync/pull?since=${encodeURIComponent(since)}`
  );
  await applyPull(res.data as Record<string, Record<string, unknown>[]>, res.synced_at);
}

// ---------- push ----------

let pushing = false;

export async function pushQueue(): Promise<void> {
  if (pushing || !isOnline() || !getToken()) return;
  pushing = true;
  status = "syncing";
  emit();
  try {
    // retry failed ops automatically up to 3 attempts
    const candidates = await db.sync_queue.toArray();
    const pending = candidates
      .filter((o) => o.status === "pending" || (o.status === "failed" && (o.attempts ?? 0) < 3))
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
    if (pending.length) {
      const batch = pending.slice(0, 200);
      const res = await api<{
        results: { key: string; op: string; status: string; error?: string }[];
      }>(`/api/sync/push`, {
        method: "POST",
        body: {
          device_id: deviceId(),
          ops: batch.map((o) => ({ key: o.key, op: o.op, payload: o.payload })),
        },
      });
      const byKey = new Map(res.results.map((r) => [r.key, r]));
      await db.transaction("rw", db.sync_queue, async () => {
        for (const op of batch) {
          const r = byKey.get(op.key);
          if (!r) continue;
          if (r.status === "applied" || r.status === "duplicate") {
            await db.sync_queue.delete(op.key);
          } else {
            await db.sync_queue.update(op.key, {
              status: "failed",
              error: r.error ?? "failed",
              attempts: (op.attempts ?? 0) + 1,
            });
          }
        }
      });
      // mark remaining failed back to pending for retry next cycle? keep failed visible
      const stillFailed = await db.sync_queue
        .where("status")
        .equals("failed")
        .count();
      status = stillFailed > 0 ? "failed" : "synced";
    } else {
      status = "synced";
    }
    // pull fresh data after successful push
    try {
      await pullAll();
      status = "synced";
    } catch {
      /* pull failure is non-fatal */
    }
  } catch (e) {
    status = "failed";
    console.error("sync push failed", e);
  } finally {
    pushing = false;
    await refreshPendingCount();
    emit();
  }
}

export function markFailedAndRetry() {
  // turn 'failed' rows back into pending on manual retry
  return db.sync_queue
    .where("status")
    .equals("failed")
    .modify({ status: "pending", error: null });
}

let timer: ReturnType<typeof setInterval> | null = null;
let pushScheduled = false;

function schedulePush() {
  if (pushScheduled) return;
  pushScheduled = true;
  setTimeout(() => {
    pushScheduled = false;
    void pushQueue();
  }, 800);
}

export function startSyncEngine() {
  if (timer) return;
  const onOnline = () => {
    setOfflineBanner(false);
    void pushQueue().then(() => pullAll().catch(() => {}));
  };
  const onOffline = () => setOfflineBanner(true);
  window.addEventListener("online", onOnline);
  window.addEventListener("offline", onOffline);
  timer = setInterval(() => {
    void pushQueue();
  }, 30000);
  // initial
  void refreshPendingCount();
  void (async () => {
    try {
      await pullAll();
      status = "synced";
    } catch {
      status = isOnline() ? "failed" : "offline";
    }
    emit();
    await pushQueue();
  })();
}

export async function syncNow(): Promise<void> {
  await markFailedAndRetry();
  await pushQueue();
  await pullAll().catch(() => {});
  await refreshPendingCount();
}

// ---------- optimistic write helpers ----------
// Each helper writes Dexie rows + enqueues the matching sync op + updates
// local stock_balances so the UI reflects the change immediately.

function uuid(): string {
  return crypto.randomUUID();
}

export async function localCreatePurchase(p: {
  id?: string;
  invoice_no: string;
  supplier_id?: string | null;
  purchase_date?: string;
  transport?: number;
  discount?: number;
  amount_paid?: number;
  payment_method?: string;
  notes?: string;
  warehouse_id?: string | null;
  items: { item_id: string; qty: number; unit_price: number; unit_id?: string | null; expiry_date?: string }[];
}) {
  const id = p.id ?? uuid();
  const subtotal = p.items.reduce((s, i) => s + i.qty * i.unit_price, 0);
  const total = subtotal + (p.transport ?? 0) - (p.discount ?? 0);
  const paid = p.amount_paid ?? 0;
  const status =
    paid >= total ? "paid" : paid > 0 ? "partial" : "unpaid";
  const now = new Date().toISOString();

  await db.transaction("rw", [db.purchases, db.purchase_items, db.stock_balances, db.sync_queue], async () => {
    await db.purchases.put({
      id, org_id: "", invoice_no: p.invoice_no,
      supplier_id: p.supplier_id ?? null,
      purchase_date: p.purchase_date ?? now.slice(0, 10),
      subtotal, transport: p.transport ?? 0, discount: p.discount ?? 0,
      total, amount_paid: paid, status,
      notes: p.notes ?? null, created_at: now, optimistic: true,
    });
    for (const it of p.items) {
      await db.purchase_items.put({
        id: uuid(), purchase_id: id, item_id: it.item_id,
        qty: it.qty, unit_id: it.unit_id ?? null,
        unit_price: it.unit_price, total: it.qty * it.unit_price,
      });
      if (p.warehouse_id) {
        await applyLocalMovement({
          itemId: it.item_id, warehouseId: p.warehouse_id,
          type: "purchase_receive", qty: it.qty, unitCost: it.unit_price,
        });
      }
    }
    const key = uuid();
    await db.sync_queue.put({
      key, op: "purchase.create",
      payload: { ...p, id, subtotal, total, status },
      created_at: now, status: "pending",
    });
  });
  await refreshPendingCount();
  schedulePush();
  return id;
}

export async function localCreatePayment(pay: {
  supplier_id: string;
  purchase_id?: string | null;
  amount: number;
  method?: string;
  paid_at?: string;
  note?: string;
}) {
  const id = uuid();
  const now = new Date().toISOString();
  await db.transaction("rw", [db.supplier_payments, db.purchases, db.sync_queue], async () => {
    await db.supplier_payments.put({
      id, supplier_id: pay.supplier_id, purchase_id: pay.purchase_id ?? null,
      amount: pay.amount, method: pay.method ?? "cash",
      paid_at: pay.paid_at ?? now, note: pay.note ?? null, created_at: now,
    });
    if (pay.purchase_id) {
      const pur = await db.purchases.get(pay.purchase_id);
      if (pur) {
        const newPaid = Number(pur.amount_paid ?? 0) + pay.amount;
        const status =
          newPaid >= Number(pur.total) ? "paid" : "partial";
        await db.purchases.update(pay.purchase_id, {
          amount_paid: newPaid, status,
        });
      }
    }
    await db.sync_queue.put({
      key: id, op: "payment.create", payload: { ...pay, id },
      created_at: now, status: "pending",
    });
  });
  await refreshPendingCount();
  schedulePush();
  return id;
}

export async function localCreateIssue(issue: {
  warehouse_id: string;
  purpose: string;
  recipient?: string;
  issued_at?: string;
  note?: string;
  items: { item_id: string; qty: number }[];
}) {
  const id = uuid();
  const now = new Date().toISOString();
  await db.transaction("rw", [db.stock_issues, db.stock_issue_items, db.stock_balances, db.sync_queue], async () => {
    await db.stock_issues.put({
      id, warehouse_id: issue.warehouse_id, purpose: issue.purpose,
      recipient: issue.recipient ?? null, issued_at: issue.issued_at ?? now,
      note: issue.note ?? null, created_at: now,
    });
    for (const it of issue.items) {
      const bal = await db.stock_balances
        .where("[item_id+warehouse_id]").equals([it.item_id, issue.warehouse_id]).first();
      await db.stock_issue_items.put({
        id: uuid(), issue_id: id, item_id: it.item_id, qty: it.qty,
      });
      await applyLocalMovement({
        itemId: it.item_id, warehouseId: issue.warehouse_id,
        type: "manual_issue", qty: it.qty,
        unitCost: bal?.avg_cost ?? null,
      });
    }
    await db.sync_queue.put({
      key: id, op: "issue.create", payload: { ...issue, id },
      created_at: now, status: "pending",
    });
  });
  await refreshPendingCount();
  schedulePush();
  return id;
}

export async function localCreateWastage(w: {
  item_id: string;
  warehouse_id: string;
  qty: number;
  reason?: string;
  wastage_date?: string;
}) {
  const id = uuid();
  const now = new Date().toISOString();
  const bal = await db.stock_balances
    .where("[item_id+warehouse_id]").equals([w.item_id, w.warehouse_id]).first();
  const unitCost = Number(bal?.avg_cost ?? 0);
  await db.transaction("rw", [db.wastage, db.stock_balances, db.sync_queue], async () => {
    await db.wastage.put({
      id, item_id: w.item_id, warehouse_id: w.warehouse_id, qty: w.qty,
      reason: w.reason ?? null, wastage_date: w.wastage_date ?? now.slice(0, 10),
      unit_cost: unitCost, value: Math.round(w.qty * unitCost * 100) / 100,
      created_at: now,
    });
    await applyLocalMovement({
      itemId: w.item_id, warehouseId: w.warehouse_id,
      type: "wastage", qty: w.qty, unitCost,
    });
    await db.sync_queue.put({
      key: id, op: "wastage.create", payload: { ...w, id },
      created_at: now, status: "pending",
    });
  });
  await refreshPendingCount();
  schedulePush();
  return id;
}

export async function localCreateAdjustment(a: {
  item_id: string;
  warehouse_id: string;
  actual_qty: number;
  reason?: string;
}) {
  const id = uuid();
  const now = new Date().toISOString();
  const bal = await db.stock_balances
    .where("[item_id+warehouse_id]").equals([a.item_id, a.warehouse_id]).first();
  const systemQty = Number(bal?.qty ?? 0);
  await db.stock_adjustments.put({
    id, item_id: a.item_id, warehouse_id: a.warehouse_id,
    system_qty: systemQty, actual_qty: a.actual_qty,
    difference: Math.round((a.actual_qty - systemQty) * 10000) / 10000,
    reason: a.reason ?? null, status: "pending", created_at: now,
  });
  await db.sync_queue.put({
    key: id, op: "adjustment.request",
    payload: { ...a, id },
    created_at: now, status: "pending",
  });
  await refreshPendingCount();
  schedulePush();
  return id;
}

export async function localDecideAdjustment(id: string, approve: boolean) {
  const now = new Date().toISOString();
  const adj = await db.stock_adjustments.get(id);
  await db.transaction("rw", [db.stock_adjustments, db.stock_balances, db.sync_queue], async () => {
    await db.stock_adjustments.update(id, {
      status: approve ? "approved" : "rejected", decided_at: now,
    });
    if (approve && adj && Number(adj.difference) !== 0) {
      await applyLocalMovement({
        itemId: adj.item_id, warehouseId: adj.warehouse_id,
        type: "adjustment", qty: Number(adj.difference),
        unitCost: null,
      });
    }
    await db.sync_queue.put({
      key: uuid(), op: "adjustment.decide",
      payload: { id, approve },
      created_at: now, status: "pending",
    });
  });
  await refreshPendingCount();
  schedulePush();
}

export async function localCreateTransfer(t: {
  item_id: string;
  from_warehouse_id: string;
  to_warehouse_id: string;
  qty: number;
  note?: string;
}) {
  const id = uuid();
  const now = new Date().toISOString();
  await db.stock_transfers.put({
    id, item_id: t.item_id, from_warehouse_id: t.from_warehouse_id,
    to_warehouse_id: t.to_warehouse_id, qty: t.qty,
    status: "pending", note: t.note ?? null, created_at: now,
  });
  await db.sync_queue.put({
    key: id, op: "transfer.create", payload: { ...t, id },
    created_at: now, status: "pending",
  });
  await refreshPendingCount();
  schedulePush();
  return id;
}

export async function localCompleteTransfer(id: string) {
  const now = new Date().toISOString();
  const t = await db.stock_transfers.get(id);
  await db.transaction("rw", [db.stock_transfers, db.stock_balances, db.sync_queue], async () => {
    await db.stock_transfers.update(id, { status: "completed", completed_at: now });
    if (t) {
      const src = await db.stock_balances
        .where("[item_id+warehouse_id]").equals([t.item_id, t.from_warehouse_id]).first();
      const cost = Number(src?.avg_cost ?? 0);
      await applyLocalMovement({
        itemId: t.item_id, warehouseId: t.from_warehouse_id,
        type: "transfer_out", qty: t.qty, unitCost: cost,
      });
      await applyLocalMovement({
        itemId: t.item_id, warehouseId: t.to_warehouse_id,
        type: "transfer_in", qty: t.qty, unitCost: cost,
      });
    }
    await db.sync_queue.put({
      key: uuid(), op: "transfer.complete", payload: { id },
      created_at: now, status: "pending",
    });
  });
  await refreshPendingCount();
  schedulePush();
}

export async function localCreateExpense(e: {
  category_id?: string | null;
  amount: number;
  expense_date?: string;
  method?: string;
  description?: string;
}) {
  const id = uuid();
  const now = new Date().toISOString();
  await db.expenses.put({
    id, category_id: e.category_id ?? null, amount: e.amount,
    expense_date: e.expense_date ?? now.slice(0, 10),
    method: e.method ?? "cash", description: e.description ?? null,
    created_at: now,
  });
  await db.sync_queue.put({
    key: id, op: "expense.create", payload: { ...e, id },
    created_at: now, status: "pending",
  });
  await refreshPendingCount();
  schedulePush();
  return id;
}

export async function localCreateItem(item: {
  name: string; name_ur?: string; category_id?: string | null;
  unit_id?: string | null; min_stock?: number;
  storage_location?: string; warehouse_id?: string | null;
  tracks_expiry?: boolean;
}) {
  const id = uuid();
  const now = new Date().toISOString();
  await db.items.put({
    id, name: item.name, name_ur: item.name_ur ?? null,
    category_id: item.category_id ?? null, unit_id: item.unit_id ?? null,
    min_stock: item.min_stock ?? 0, storage_location: item.storage_location ?? null,
    warehouse_id: item.warehouse_id ?? null, tracks_expiry: !!item.tracks_expiry,
    is_active: true, created_at: now,
  });
  await db.sync_queue.put({
    key: id, op: "item.create", payload: { ...item, id },
    created_at: now, status: "pending",
  });
  await refreshPendingCount();
  schedulePush();
  return id;
}

export async function localCreateSupplier(s: {
  name: string; phone?: string; address?: string; notes?: string;
}) {
  const id = uuid();
  const now = new Date().toISOString();
  await db.suppliers.put({
    id, name: s.name, phone: s.phone ?? null, address: s.address ?? null,
    notes: s.notes ?? null, is_active: true, created_at: now,
  });
  await db.sync_queue.put({
    key: id, op: "supplier.create", payload: { ...s, id },
    created_at: now, status: "pending",
  });
  await refreshPendingCount();
  schedulePush();
  return id;
}

export async function localCreateRecipe(r: {
  name: string; name_ur?: string; meal_type?: string;
  base_servings?: number; notes?: string;
  ingredients: { item_id: string; qty: number }[];
}) {
  const id = uuid();
  const now = new Date().toISOString();
  await db.transaction("rw", [db.recipes, db.recipe_ingredients, db.sync_queue], async () => {
    await db.recipes.put({
      id, name: r.name, name_ur: r.name_ur ?? null,
      meal_type: r.meal_type ?? null, base_servings: r.base_servings ?? 1,
      notes: r.notes ?? null, is_active: true,
    });
    for (const ing of r.ingredients) {
      await db.recipe_ingredients.put({
        id: uuid(), recipe_id: id, item_id: ing.item_id, qty: ing.qty,
      });
    }
    await db.sync_queue.put({
      key: id, op: "recipe.create", payload: { ...r, id },
      created_at: now, status: "pending",
    });
  });
  await refreshPendingCount();
  schedulePush();
  return id;
}

export async function localCreateMealPlan(p: {
  recipe_id?: string | null;
  custom_name?: string | null;
  meal_date: string;
  meal_type?: string;
  planned_servings?: number | null;
  warehouse_id?: string | null;
}) {
  const id = uuid();
  const now = new Date().toISOString();
  await db.meal_plans.put({
    id, recipe_id: p.recipe_id ?? null, custom_name: p.custom_name ?? null,
    meal_date: p.meal_date, meal_type: p.meal_type ?? "lunch",
    planned_servings: p.planned_servings ?? null,
    status: "planned", warehouse_id: p.warehouse_id ?? null,
    created_at: now,
  });
  await db.sync_queue.put({
    key: id, op: "meal_plan.create", payload: { ...p, id },
    created_at: now, status: "pending",
  });
  await refreshPendingCount();
  schedulePush();
  return id;
}

export async function localIssueMeal(m: {
  name: string;
  meal_date: string;
  meal_type?: string;
  planned_servings?: number | null;
  recipe_id?: string | null;
  meal_plan_id?: string | null;
  warehouse_id?: string | null;
  cook_name?: string;
  cooking_expense?: number;
  ingredients: { item_id: string; qty: number; unit_cost?: number }[];
}) {
  const id = uuid();
  const now = new Date().toISOString();
  const wh = m.warehouse_id ?? (await defaultWarehouseId());
  let ingredientCost = 0;
  await db.transaction("rw", [db.meals, db.meal_consumptions, db.stock_balances, db.sync_queue], async () => {
    await db.meals.put({
      id, name: m.name, meal_date: m.meal_date,
      meal_type: m.meal_type ?? "lunch",
      planned_servings: m.planned_servings ?? null,
      recipe_id: m.recipe_id ?? null, meal_plan_id: m.meal_plan_id ?? null,
      warehouse_id: wh, cook_name: m.cook_name ?? null,
      cooking_expense: m.cooking_expense ?? 0,
      ingredient_cost: 0, total_cost: 0,
      status: "preparing", created_at: now,
    });
    for (const ing of m.ingredients) {
      const bal = await db.stock_balances
        .where("[item_id+warehouse_id]").equals([ing.item_id, wh!]).first();
      const unitCost = ing.unit_cost ?? Number(bal?.avg_cost ?? 0);
      await db.meal_consumptions.put({
        id: uuid(), meal_id: id, item_id: ing.item_id,
        qty: ing.qty, unit_cost: unitCost,
      });
      await applyLocalMovement({
        itemId: ing.item_id, warehouseId: wh!,
        type: "meal_issue", qty: ing.qty, unitCost,
      });
      ingredientCost += ing.qty * unitCost;
    }
    const total = Math.round((ingredientCost + (m.cooking_expense ?? 0)) * 100) / 100;
    await db.meals.update(id, {
      ingredient_cost: Math.round(ingredientCost * 100) / 100,
      total_cost: total,
    });
    await db.sync_queue.put({
      key: id, op: "meal.issue", payload: { ...m, id, warehouse_id: wh },
      created_at: now, status: "pending",
    });
  });
  await refreshPendingCount();
  schedulePush();
  return id;
}

export async function localCompleteMeal(
  mealId: string,
  p: {
    actual_servings?: number | null;
    returns?: { item_id: string; qty: number; unit_cost?: number }[];
    waste_qty?: number | null;
    waste_cost?: number | null;
    cooking_expense?: number | null;
  }
) {
  const meal = await db.meals.get(mealId);
  const now = new Date().toISOString();
  if (!meal) return;
  let returnedValue = 0;
  await db.transaction("rw", [db.meals, db.meal_returns, db.stock_balances, db.sync_queue], async () => {
    for (const ret of p.returns ?? []) {
      if (!(ret.qty > 0)) continue;
      const cons = await db.meal_consumptions
        .where("meal_id").equals(mealId)
        .filter((c) => c.item_id === ret.item_id).first();
      const unitCost = ret.unit_cost ?? Number(cons?.unit_cost ?? 0);
      await db.meal_returns.put({
        id: uuid(), meal_id: mealId, item_id: ret.item_id,
        qty: ret.qty, unit_cost: unitCost,
      });
      if (meal.warehouse_id) {
        await applyLocalMovement({
          itemId: ret.item_id, warehouseId: meal.warehouse_id,
          type: "return", qty: ret.qty, unitCost,
        });
      }
      returnedValue += ret.qty * unitCost;
    }
    const ingredientCost = Math.max(
      0, Math.round((Number(meal.ingredient_cost) - returnedValue) * 100) / 100
    );
    const cooking = p.cooking_expense ?? meal.cooking_expense ?? 0;
    const total = Math.round((ingredientCost + cooking) * 100) / 100;
    await db.meals.update(mealId, {
      status: "completed",
      actual_servings: p.actual_servings ?? meal.actual_servings ?? null,
      cooking_expense: cooking,
      ingredient_cost: ingredientCost,
      total_cost: total,
      waste_qty: p.waste_qty ?? meal.waste_qty ?? null,
      waste_cost: p.waste_cost ?? meal.waste_cost ?? null,
      completed_at: now,
    });
    await db.sync_queue.put({
      key: uuid(), op: "meal.complete",
      payload: { id: mealId, payload: p },
      created_at: now, status: "pending",
    });
  });
  await refreshPendingCount();
  schedulePush();
}

async function defaultWarehouseId(): Promise<string | null> {
  const w = (await db.warehouses.toArray()).find((x) => x.is_active !== false);
  return w?.id ?? null;
}

// expose for tests/debug
export { API_URL };
