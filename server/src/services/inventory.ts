import type { Queryable } from '../db.js';
import { applyMovement, returnToBatches } from '../lib/stock.js';
import { audit } from '../auth.js';

async function balanceOf(q: Queryable, itemId: string, warehouseId: string) {
  const r = await q.query(
    `select qty, avg_cost from stock_balances where item_id=$1 and warehouse_id=$2`,
    [itemId, warehouseId]);
  return r.rows[0] ? { qty: Number(r.rows[0].qty), avgCost: Number(r.rows[0].avg_cost) } : { qty: 0, avgCost: 0 };
}

// ---------- Manual issues ----------

export async function createIssue(
  q: Queryable, orgId: string, userId: string | null,
  p: {
    id: string; warehouse_id: string; purpose: string; recipient?: string;
    issued_at?: string; note?: string; idempotency_key?: string;
    items: { item_id: string; qty: number }[];
  }
) {
  const dup = await q.query(`select id from stock_issues where id=$1`, [p.id]);
  if (dup.rowCount) return { id: p.id, duplicate: true };
  if (!p.items?.length) throw new Error('issue_has_no_items');

  await q.query(
    `insert into stock_issues(id,org_id,warehouse_id,purpose,recipient,issued_by,issued_at,note,idempotency_key)
     values($1,$2,$3,$4,$5,$6,coalesce($7::timestamptz,now()),$8,$9)`,
    [p.id, orgId, p.warehouse_id, p.purpose, p.recipient ?? null, userId,
     p.issued_at ?? null, p.note ?? null, p.idempotency_key ?? null]);

  for (const it of p.items) {
    const mv = await applyMovement(q, {
      id: crypto.randomUUID(), orgId, itemId: it.item_id, warehouseId: p.warehouse_id,
      type: 'manual_issue', qty: Number(it.qty), refType: 'issue', refId: p.id,
      note: p.purpose, userId, occurredAt: p.issued_at,
    });
    await q.query(
      `insert into stock_issue_items(issue_id,item_id,qty,stock_movement_id) values($1,$2,$3,$4)`,
      [p.id, it.item_id, Number(it.qty), mv.movementId]);
  }
  await audit(q, orgId, userId, 'issue.create', 'stock_issue', p.id, p);
  return { id: p.id, duplicate: false };
}

// ---------- Wastage ----------

export async function createWastage(
  q: Queryable, orgId: string, userId: string | null,
  p: {
    id: string; item_id: string; warehouse_id: string; qty: number;
    reason?: string; wastage_date?: string; idempotency_key?: string;
  }
) {
  const dup = await q.query(`select id from wastage where id=$1`, [p.id]);
  if (dup.rowCount) return { id: p.id, duplicate: true };
  const qty = Number(p.qty);
  if (!(qty > 0)) throw new Error('invalid_quantity');

  const bal = await balanceOf(q, p.item_id, p.warehouse_id);
  const unitCost = bal.avgCost;
  const value = Math.round(qty * unitCost * 100) / 100;

  const mv = await applyMovement(q, {
    id: crypto.randomUUID(), orgId, itemId: p.item_id, warehouseId: p.warehouse_id,
    type: 'wastage', qty, unitCost, refType: 'wastage', refId: p.id,
    note: p.reason ?? null, userId, occurredAt: p.wastage_date,
  });

  await q.query(
    `insert into wastage(id,org_id,item_id,warehouse_id,qty,reason,wastage_date,unit_cost,value,stock_movement_id,idempotency_key,created_by)
     values($1,$2,$3,$4,$5,$6,coalesce($7::date,current_date),$8,$9,$10,$11,$12)`,
    [p.id, orgId, p.item_id, p.warehouse_id, qty, p.reason ?? null,
     p.wastage_date ?? null, unitCost, value, mv.movementId, p.idempotency_key ?? null, userId]);
  await audit(q, orgId, userId, 'wastage.create', 'wastage', p.id, p);
  return { id: p.id, duplicate: false, value };
}

// ---------- Stock adjustments (physical verification) ----------

export async function requestAdjustment(
  q: Queryable, orgId: string, userId: string | null,
  p: { id: string; item_id: string; warehouse_id: string; actual_qty: number; reason?: string; idempotency_key?: string }
) {
  const dup = await q.query(`select id from stock_adjustments where id=$1`, [p.id]);
  if (dup.rowCount) return { id: p.id, duplicate: true, status: 'duplicate' };
  const actual = Number(p.actual_qty);
  if (!(actual >= 0)) throw new Error('invalid_quantity');
  const bal = await balanceOf(q, p.item_id, p.warehouse_id);
  const diff = Math.round((actual - bal.qty) * 10000) / 10000;

  await q.query(
    `insert into stock_adjustments(id,org_id,item_id,warehouse_id,system_qty,actual_qty,difference,reason,status,requested_by,idempotency_key)
     values($1,$2,$3,$4,$5,$6,$7,$8,'pending',$9,$10)`,
    [p.id, orgId, p.item_id, p.warehouse_id, bal.qty, actual, diff,
     p.reason ?? null, userId, p.idempotency_key ?? null]);
  await audit(q, orgId, userId, 'adjustment.request', 'stock_adjustment', p.id, p);
  return { id: p.id, duplicate: false, status: 'pending', difference: diff };
}

export async function decideAdjustment(
  q: Queryable, orgId: string, userId: string | null,
  adjustmentId: string, approve: boolean
) {
  const adj = await q.query(
    `select * from stock_adjustments where id=$1 and org_id=$2 for update`,
    [adjustmentId, orgId]);
  const row = adj.rows[0];
  if (!row) throw new Error('not_found');
  if (row.status !== 'pending') return { id: adjustmentId, status: row.status, duplicate: true };

  let movementId: string | null = null;
  if (approve && Number(row.difference) !== 0) {
    const mv = await applyMovement(q, {
      id: crypto.randomUUID(), orgId, itemId: row.item_id, warehouseId: row.warehouse_id,
      type: 'adjustment', qty: Number(row.difference), // signed delta
      unitCost: (await balanceOf(q, row.item_id, row.warehouse_id)).avgCost || undefined,
      refType: 'adjustment', refId: row.id, note: row.reason, userId,
    });
    movementId = mv.movementId;
  }
  await q.query(
    `update stock_adjustments set status=$2, approved_by=$3, decided_at=now(), stock_movement_id=$4 where id=$1`,
    [adjustmentId, approve ? 'approved' : 'rejected', userId, movementId]);
  await audit(q, orgId, userId, approve ? 'adjustment.approve' : 'adjustment.reject',
    'stock_adjustment', adjustmentId, { difference: row.difference });
  return { id: adjustmentId, status: approve ? 'approved' : 'rejected' };
}

// ---------- Transfers between warehouses ----------

export async function createTransfer(
  q: Queryable, orgId: string, userId: string | null,
  p: {
    id: string; item_id: string; from_warehouse_id: string; to_warehouse_id: string;
    qty: number; note?: string; idempotency_key?: string;
  }
) {
  const dup = await q.query(`select id from stock_transfers where id=$1`, [p.id]);
  if (dup.rowCount) return { id: p.id, duplicate: true };
  if (p.from_warehouse_id === p.to_warehouse_id) throw new Error('same_warehouse');
  const qty = Number(p.qty);
  if (!(qty > 0)) throw new Error('invalid_quantity');

  await q.query(
    `insert into stock_transfers(id,org_id,item_id,from_warehouse_id,to_warehouse_id,qty,note,requested_by,idempotency_key)
     values($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [p.id, orgId, p.item_id, p.from_warehouse_id, p.to_warehouse_id, qty,
     p.note ?? null, userId, p.idempotency_key ?? null]);
  return { id: p.id, duplicate: false, status: 'pending' };
}

export async function completeTransfer(
  q: Queryable, orgId: string, userId: string | null, transferId: string
) {
  const t = await q.query(
    `select * from stock_transfers where id=$1 and org_id=$2 for update`, [transferId, orgId]);
  const row = t.rows[0];
  if (!row) throw new Error('not_found');
  if (row.status === 'completed') return { id: transferId, status: 'completed', duplicate: true };

  const src = await balanceOf(q, row.item_id, row.from_warehouse_id);
  const unitCost = src.avgCost;

  const out = await applyMovement(q, {
    id: crypto.randomUUID(), orgId, itemId: row.item_id, warehouseId: row.from_warehouse_id,
    type: 'transfer_out', qty: Number(row.qty), unitCost,
    refType: 'transfer', refId: row.id, userId,
  });
  await applyMovement(q, {
    id: crypto.randomUUID(), orgId, itemId: row.item_id, warehouseId: row.to_warehouse_id,
    type: 'transfer_in', qty: Number(row.qty), unitCost,
    refType: 'transfer', refId: row.id, userId,
  });
  await q.query(
    `update stock_transfers set status='completed', approved_by=$2, completed_at=now() where id=$1`,
    [transferId, userId]);
  await audit(q, orgId, userId, 'transfer.complete', 'stock_transfer', transferId, row);
  return { id: transferId, status: 'completed', remaining: out.balanceQty };
}
