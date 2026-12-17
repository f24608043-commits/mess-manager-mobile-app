import type { Queryable } from '../db.js';
import { applyMovement } from '../lib/stock.js';
import { audit } from '../auth.js';

export interface PurchaseItemInput {
  item_id: string;
  qty: number;
  unit_price: number;
  unit_id?: string | null;
  expiry_date?: string | null;
}

export interface CreatePurchaseInput {
  id: string;
  invoice_no: string;
  supplier_id?: string | null;
  purchase_date?: string;
  transport?: number;
  discount?: number;
  amount_paid?: number;
  payment_method?: string;
  notes?: string;
  receipt_url?: string;
  idempotency_key?: string;
  warehouse_id?: string | null;
  items: PurchaseItemInput[];
}

export async function createPurchase(
  q: Queryable, orgId: string, userId: string | null, whDefault: string | null,
  p: CreatePurchaseInput
) {
  if (!p.items?.length) throw new Error('purchase_has_no_items');
  if (!p.invoice_no?.trim()) throw new Error('invoice_no_required');

  const dup = await q.query(`select id from purchases where org_id=$1 and id=$2`, [orgId, p.id]);
  if (dup.rowCount) return { id: p.id, duplicate: true };

  const subtotal = p.items.reduce((s, i) => s + Number(i.qty) * Number(i.unit_price), 0);
  const transport = Number(p.transport ?? 0);
  const discount = Number(p.discount ?? 0);
  const total = Math.round((subtotal + transport - discount) * 100) / 100;
  const amountPaid = Math.min(Math.max(Number(p.amount_paid ?? 0), 0), total);
  const status = amountPaid >= total ? 'paid' : amountPaid > 0 ? 'partial' : 'unpaid';
  const warehouseId = p.warehouse_id ?? whDefault;
  if (!warehouseId) throw new Error('warehouse_required');

  await q.query(
    `insert into purchases
      (id, org_id, invoice_no, supplier_id, purchase_date, subtotal, transport, discount,
       total, amount_paid, status, notes, receipt_url, idempotency_key, created_by)
     values ($1,$2,$3,$4,coalesce($5::date,current_date),$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
    [p.id, orgId, p.invoice_no.trim(), p.supplier_id ?? null, p.purchase_date ?? null,
     Math.round(subtotal * 100) / 100, transport, discount, total, amountPaid, status,
     p.notes ?? null, p.receipt_url ?? null, p.idempotency_key ?? null, userId]);

  for (const it of p.items) {
    const qty = Number(it.qty);
    const price = Number(it.unit_price);
    if (!(qty > 0) || !(price >= 0)) throw new Error('invalid_item_qty_or_price');
    const lineTotal = Math.round(qty * price * 100) / 100;

    const b = await q.query(
      `insert into stock_batches(org_id,item_id,warehouse_id,purchase_id,qty_received,qty_remaining,unit_cost,expiry_date)
       values($1,$2,$3,$4,$5,$5,$6,$7) returning id`,
      [orgId, it.item_id, warehouseId, p.id, qty, price, it.expiry_date ?? null]);
    const batchId = b.rows[0].id;

    await q.query(
      `insert into purchase_items(purchase_id,item_id,qty,unit_id,unit_price,total,batch_id)
       values($1,$2,$3,$4,$5,$6,$7)`,
      [p.id, it.item_id, qty, it.unit_id ?? null, price, lineTotal, batchId]);

    await applyMovement(q, {
      id: crypto.randomUUID(), orgId, itemId: it.item_id, warehouseId,
      type: 'purchase_receive', qty, unitCost: price,
      refType: 'purchase', refId: p.id, userId,
      occurredAt: p.purchase_date ? `${p.purchase_date}T00:00:00Z` : undefined,
    });
  }

  if (amountPaid > 0 && p.supplier_id) {
    await q.query(
      `insert into supplier_payments(id,org_id,supplier_id,purchase_id,amount,method,note,idempotency_key,created_by)
       values($1,$2,$3,$4,$5,$6,'against invoice',$7,$8)`,
      [crypto.randomUUID(), orgId, p.supplier_id, p.id, amountPaid,
       p.payment_method ?? 'cash', `purchase:${p.id}:initial`, userId]);
  }

  await audit(q, orgId, userId, 'purchase.create', 'purchase', p.id, { invoice_no: p.invoice_no, total });
  return { id: p.id, duplicate: false, total, status };
}

export async function recordSupplierPayment(
  q: Queryable, orgId: string, userId: string | null,
  pay: {
    id: string; supplier_id: string; purchase_id?: string | null;
    amount: number; method?: string; paid_at?: string; note?: string;
    idempotency_key?: string;
  }
) {
  const dup = await q.query(`select id from supplier_payments where id=$1`, [pay.id]);
  if (dup.rowCount) return { id: pay.id, duplicate: true };
  const amount = Number(pay.amount);
  if (!(amount > 0)) throw new Error('invalid_amount');

  await q.query(
    `insert into supplier_payments(id,org_id,supplier_id,purchase_id,amount,method,paid_at,note,idempotency_key,created_by)
     values($1,$2,$3,$4,$5,$6,coalesce($7::timestamptz,now()),$8,$9,$10)`,
    [pay.id, orgId, pay.supplier_id, pay.purchase_id ?? null, amount,
     pay.method ?? 'cash', pay.paid_at ?? null, pay.note ?? null,
     pay.idempotency_key ?? null, userId]);

  if (pay.purchase_id) {
    const pur = await q.query(
      `update purchases set amount_paid = amount_paid + $2 where id=$1 and org_id=$3 returning total, amount_paid`,
      [pay.purchase_id, amount, orgId]);
    const row = pur.rows[0];
    if (row) {
      const status = Number(row.amount_paid) >= Number(row.total) ? 'paid'
        : Number(row.amount_paid) > 0 ? 'partial' : 'unpaid';
      await q.query(`update purchases set status=$2 where id=$1`, [pay.purchase_id, status]);
    }
  }
  await audit(q, orgId, userId, 'payment.create', 'supplier_payment', pay.id, pay);
  return { id: pay.id, duplicate: false };
}
