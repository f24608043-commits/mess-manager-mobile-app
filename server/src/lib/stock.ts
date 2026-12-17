import type { Queryable } from '../db.js';

/**
 * stock_movements is the authoritative inventory ledger.
 * stock_balances is a transactional projection maintained here only.
 * All quantities are in the item's base unit (usually kg / L / pcs).
 */

export type MovementType =
  | 'purchase_receive' | 'meal_issue' | 'manual_issue' | 'return'
  | 'wastage' | 'adjustment' | 'transfer_out' | 'transfer_in' | 'opening';

const SIGN: Record<MovementType, 1 | -1> = {
  purchase_receive: 1,
  opening: 1,
  return: 1,
  transfer_in: 1,
  meal_issue: -1,
  manual_issue: -1,
  wastage: -1,
  transfer_out: -1,
  adjustment: 1, // sign carried in qty for adjustments
};

export interface MovementInput {
  id: string;               // client-generated UUID — idempotency key
  orgId: string;
  itemId: string;
  warehouseId: string;
  type: MovementType;
  qty: number;              // positive except 'adjustment' which may be signed
  unitCost?: number | null;
  refType?: string | null;
  refId?: string | null;
  note?: string | null;
  userId?: string | null;
  occurredAt?: string;
  /** for adjustment: absolute new qty handled by caller; here qty is signed delta */
}

export interface MovementResult {
  movementId: string;
  balanceQty: number;
  avgCost: number;
  duplicate: boolean;
}

/**
 * Apply one stock movement inside an existing transaction.
 * Idempotent: if a movement with the same id already exists, returns duplicate=true.
 * Throws if the movement would drive stock negative.
 */
export async function applyMovement(q: Queryable, m: MovementInput): Promise<MovementResult> {
  const existing = await q.query(
    `select id from stock_movements where org_id=$1 and id=$2`, [m.orgId, m.id]);
  if (existing.rowCount) {
    const bal = await q.query(
      `select qty, avg_cost from stock_balances where item_id=$1 and warehouse_id=$2`,
      [m.itemId, m.warehouseId]);
    return {
      movementId: m.id,
      balanceQty: Number(bal.rows[0]?.qty ?? 0),
      avgCost: Number(bal.rows[0]?.avg_cost ?? 0),
      duplicate: true,
    };
  }

  const qty = Math.abs(Number(m.qty));
  if (!Number.isFinite(qty) || qty < 0) throw new Error('invalid_quantity');

  let delta: number;
  if (m.type === 'adjustment') {
    delta = Number(m.qty); // signed
  } else {
    delta = SIGN[m.type] * qty;
  }

  // Lock the balance row (or create it) to serialize concurrent updates.
  await q.query(
    `insert into stock_balances(item_id, warehouse_id, qty, avg_cost)
     values($1,$2,0,0) on conflict (item_id, warehouse_id) do nothing`,
    [m.itemId, m.warehouseId]);
  const balRes = await q.query(
    `select qty, avg_cost from stock_balances
     where item_id=$1 and warehouse_id=$2 for update`,
    [m.itemId, m.warehouseId]);
  const bal = balRes.rows[0];
  const oldQty = Number(bal.qty);
  const oldAvg = Number(bal.avg_cost);
  const newQty = oldQty + delta;

  if (newQty < -1e-9) {
    throw new Error(`insufficient_stock: available ${oldQty}, requested ${Math.abs(delta)}`);
  }

  // Weighted average cost: only inbound movements with a known cost change avg.
  let newAvg = oldAvg;
  if (delta > 0 && m.unitCost != null && newQty > 0) {
    newAvg = (oldQty * oldAvg + delta * Number(m.unitCost)) / newQty;
  } else if (newQty <= 0) {
    newAvg = 0;
  }
  newAvg = Math.round(newAvg * 10000) / 10000;

  await q.query(
    `insert into stock_movements
       (id, org_id, item_id, warehouse_id, type, qty, unit_cost, ref_type, ref_id, note, user_id, occurred_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11, coalesce($12::timestamptz, now()))`,
    [m.id, m.orgId, m.itemId, m.warehouseId, m.type,
     delta, // signed quantity: +in / −out; 'adjustment' carries its own sign
     m.unitCost ?? null, m.refType ?? null, m.refId ?? null, m.note ?? null,
     m.userId ?? null, m.occurredAt ?? null]);

  await q.query(
    `update stock_balances set qty=$3, avg_cost=$4, updated_at=now()
     where item_id=$1 and warehouse_id=$2`,
    [m.itemId, m.warehouseId, Math.max(newQty, 0), newAvg]);

  return { movementId: m.id, balanceQty: Math.max(newQty, 0), avgCost: newAvg, duplicate: false };
}

/** Add returned qty back into open batches (FEFO: earliest expiry first). */
export async function returnToBatches(
  q: Queryable,
  orgId: string,
  itemId: string,
  warehouseId: string,
  qty: number,
  unitCost: number
): Promise<void> {
  let remaining = qty;
  const batches = await q.query(
    `select id, qty_received, qty_remaining from stock_batches
     where item_id=$1 and warehouse_id=$2 and qty_remaining < qty_received
     order by expiry_date nulls last, received_at`,
    [itemId, warehouseId]);
  for (const b of batches.rows) {
    if (remaining <= 0) break;
    const room = Number(b.qty_received) - Number(b.qty_remaining);
    const add = Math.min(room, remaining);
    await q.query(
      `update stock_batches set qty_remaining = qty_remaining + $2 where id=$1`,
      [b.id, add]);
    remaining -= add;
  }
  if (remaining > 1e-9) {
    // No open batch room — record as a new batch so stock stays traceable.
    await q.query(
      `insert into stock_batches(org_id,item_id,warehouse_id,qty_received,qty_remaining,unit_cost)
       values($1,$2,$3,$4,$4,$5)`,
      [orgId, itemId, warehouseId, remaining, unitCost]);
  }
}
