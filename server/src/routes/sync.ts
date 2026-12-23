import type { FastifyInstance } from 'fastify';
import { authenticate, requireRoles, query, one } from '../auth.js';
import { tx, pool } from '../db.js';
import { broadcastToMess } from '../index.js';
import {
  createPurchase, recordSupplierPayment,
} from '../services/purchases.js';
import {
  createIssue, createWastage, requestAdjustment, decideAdjustment,
  createTransfer, completeTransfer,
} from '../services/inventory.js';
import { issueMeal, completeMeal } from '../services/meals.js';
import { audit } from '../auth.js';

/**
 * Offline sync protocol:
 *  POST /api/sync/push  { device_id, ops: [{ key, op, payload }] }
 *  GET  /api/sync/pull?since=<iso8601>
 *
 * Every op carries a client-generated idempotency key. Replays are safe:
 * domain services check for existing ids, and sync_queue enforces
 * (device_id, idempotency_key) uniqueness.
 */

type OpHandler = (
  c: any, orgId: string, userId: string | null, payload: any
) => Promise<any>;

async function defaultWarehouse(orgId: string) {
  const w = await one<{ id: string }>(
    `select id from warehouses where org_id=$1 and is_active order by created_at limit 1`, [orgId]);
  return w?.id ?? null;
}

/** Must be called with the tx client — pool-level queries inside a tx deadlock on embedded Postgres. */
async function defaultWarehouseTx(q: any, orgId: string) {
  const r = await q.query(
    `select id from warehouses where org_id=$1 and is_active order by created_at limit 1`, [orgId]);
  return r.rows[0]?.id ?? null;
}

const OPS: Record<string, OpHandler> = {
  'purchase.create': async (c, org, uid, p) =>
    createPurchase(c, org, uid, await defaultWarehouseTx(c, org), p),
  'payment.create': (c, org, uid, p) => recordSupplierPayment(c, org, uid, p),
  'issue.create': (c, org, uid, p) => createIssue(c, org, uid, p),
  'wastage.create': (c, org, uid, p) => createWastage(c, org, uid, p),
  'adjustment.request': (c, org, uid, p) => requestAdjustment(c, org, uid, p),
  'adjustment.decide': (c, org, uid, p) =>
    decideAdjustment(c, org, uid, p.id ?? p.adjustment_id, !!p.approve),
  'transfer.create': (c, org, uid, p) => createTransfer(c, org, uid, p),
  'transfer.complete': (c, org, uid, p) => completeTransfer(c, org, uid, p.id ?? p.transfer_id),
  'meal.issue': async (c, org, uid, p) => {
    if (!p.warehouse_id) p.warehouse_id = await defaultWarehouseTx(c, org);
    return issueMeal(c, org, uid, p);
  },
  'meal.complete': (c, org, uid, p) => completeMeal(c, org, uid, p.id ?? p.meal_id, p.payload ?? p),
  'expense.create': async (c, org, uid, p) => {
    const id = p.id ?? crypto.randomUUID();
    const dup = await c.query(`select id from expenses where id=$1`, [id]);
    if (dup.rowCount) return { id, duplicate: true };
    await c.query(
      `insert into expenses(id,org_id,category_id,amount,expense_date,method,description,receipt_url,idempotency_key,created_by)
       values($1,$2,$3,$4,coalesce($5::date,current_date),$6,$7,$8,$9,$10)`,
      [id, org, p.category_id ?? null, Number(p.amount), p.expense_date ?? null,
       p.method ?? 'cash', p.description ?? null, p.receipt_url ?? null,
       p.idempotency_key ?? null, uid]);
    return { id, duplicate: false };
  },
  'item.create': async (c, org, uid, p) => {
    const id = p.id ?? crypto.randomUUID();
    const dup = await c.query(`select id from items where id=$1`, [id]);
    if (dup.rowCount) return { id, duplicate: true };
    await c.query(
      `insert into items(id,org_id,name,name_ur,category_id,unit_id,min_stock,storage_location,warehouse_id,image_url,tracks_expiry)
       values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [id, org, p.name, p.name_ur ?? null, p.category_id ?? null, p.unit_id ?? null,
       Number(p.min_stock ?? 0), p.storage_location ?? null, p.warehouse_id ?? null,
       p.image_url ?? null, !!p.tracks_expiry]);
    return { id, duplicate: false };
  },
  'supplier.create': async (c, org, uid, p) => {
    const id = p.id ?? crypto.randomUUID();
    const dup = await c.query(`select id from suppliers where id=$1`, [id]);
    if (dup.rowCount) return { id, duplicate: true };
    await c.query(
      `insert into suppliers(id,org_id,name,phone,address,notes) values($1,$2,$3,$4,$5,$6)`,
      [id, org, p.name, p.phone ?? null, p.address ?? null, p.notes ?? null]);
    return { id, duplicate: false };
  },
  'recipe.create': async (c, org, uid, p) => {
    const id = p.id ?? crypto.randomUUID();
    const dup = await c.query(`select id from recipes where id=$1`, [id]);
    if (dup.rowCount) return { id, duplicate: true };
    await c.query(
      `insert into recipes(id,org_id,name,name_ur,meal_type,base_servings,notes)
       values($1,$2,$3,$4,$5,$6,$7)`,
      [id, org, p.name, p.name_ur ?? null, p.meal_type ?? null,
       Number(p.base_servings ?? 1), p.notes ?? null]);
    for (const ing of p.ingredients ?? []) {
      await c.query(`insert into recipe_ingredients(recipe_id,item_id,qty) values($1,$2,$3)`,
        [id, ing.item_id, Number(ing.qty)]);
    }
    return { id, duplicate: false };
  },
  'budget.set': async (c, org, uid, p) => {
    await c.query(
      `insert into budgets(org_id,month,amount) values($1,($2||'-01')::date,$3)
       on conflict (org_id,month) do update set amount=$3`,
      [org, p.month, Number(p.amount)]);
    return { ok: true };
  },
  'item.update': async (c, org, uid, p) => {
    const cols = ['name', 'name_ur', 'category_id', 'unit_id', 'min_stock',
      'storage_location', 'warehouse_id', 'image_url', 'tracks_expiry', 'is_active'] as const;
    const sets: string[] = [];
    const params: any[] = [p.id, org];
    for (const col of cols) {
      if (p[col] !== undefined) { params.push(p[col]); sets.push(`${col}=$${params.length}`); }
    }
    if (!sets.length) return { id: p.id, duplicate: true };
    await c.query(`update items set ${sets.join(',')} where id=$1 and org_id=$2`, params);
    return { id: p.id, updated: true };
  },
  'recipe.update': async (c, org, uid, p) => {
    const sets: string[] = [];
    const params: any[] = [p.id, org];
    for (const col of ['name', 'name_ur', 'meal_type', 'base_servings', 'notes', 'is_active'] as const) {
      if (p[col] !== undefined) { params.push(p[col]); sets.push(`${col}=$${params.length}`); }
    }
    if (sets.length) {
      await c.query(`update recipes set ${sets.join(',')} where id=$1 and org_id=$2`, params);
    }
    if (Array.isArray(p.ingredients)) {
      await c.query(`delete from recipe_ingredients where recipe_id=$1`, [p.id]);
      for (const ing of p.ingredients) {
        await c.query(`insert into recipe_ingredients(recipe_id,item_id,qty) values($1,$2,$3)`,
          [p.id, ing.item_id, Number(ing.qty)]);
      }
    }
    return { id: p.id, updated: true };
  },
  'meal_plan.create': async (c, org, uid, p) => {
    const id = p.id ?? crypto.randomUUID();
    const dup = await c.query(`select id from meal_plans where id=$1`, [id]);
    if (dup.rowCount) return { id, duplicate: true };
    await c.query(
      `insert into meal_plans(id,org_id,recipe_id,custom_name,meal_date,meal_type,planned_servings,warehouse_id,created_by)
       values($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [id, org, p.recipe_id ?? null, p.custom_name ?? null, p.meal_date,
       p.meal_type ?? 'lunch', p.planned_servings ?? null, p.warehouse_id ?? null, uid]);
    return { id, duplicate: false };
  },
};

export async function syncRoutes(app: FastifyInstance) {
  // Simple sync endpoint for mobile app (no auth required for now)
  app.post('/api/sync', async (req, reply) => {
    const { operation, table, data } = req.body as any;
    
    if (!operation || !table || !data) {
      return reply.code(400).send({ error: 'missing_fields' });
    }

    // Broadcast to all connected WebSocket clients for this mess
    const messId = data.mess_id || 'default-mess';
    const event = `${table}:${operation}`;
    
    broadcastToMess(messId, event, data);
    
    return { ok: true, event, data };
  });

  app.post('/api/sync/push', { preHandler: authenticate }, async (req, reply) => {
    const { device_id, ops } = req.body as any;
    if (!device_id || !Array.isArray(ops)) {
      return reply.code(400).send({ error: 'device_id_and_ops_required' });
    }
    const results: any[] = [];

    for (const op of ops.slice(0, 200)) { // bound batch size
      const key = op.key ?? op.idempotency_key;
      const name = op.op;
      const handler = OPS[name];
      if (!key || !handler) {
        results.push({ key, op: name, status: 'failed', error: 'unknown_op_or_missing_key' });
        continue;
      }
      // Already applied for this device?
      const seen = await one(
        `select status from sync_queue where device_id=$1 and idempotency_key=$2`,
        [device_id, key]);
      if (seen?.status === 'applied') {
        results.push({ key, op: name, status: 'duplicate' });
        continue;
      }

      try {
        const outcome = await tx(async c => {
          const out = await handler(c, req.user.org_id, req.user.id, op.payload ?? op);
          await c.query(
            `insert into sync_queue(org_id,device_id,op,payload,idempotency_key,status,applied_at)
             values($1,$2,$3,$4,$5,'applied',now())
             on conflict (device_id, idempotency_key) do update set status='applied', applied_at=now()`,
            [req.user.org_id, device_id, name, JSON.stringify(op.payload ?? op), key]);
          return out;
        });
        results.push({ key, op: name, status: 'applied', result: outcome });
      } catch (e: any) {
        await pool.query(
          `insert into sync_queue(org_id,device_id,op,payload,idempotency_key,status,error)
           values($1,$2,$3,$4,$5,'failed',$6)
           on conflict (device_id, idempotency_key) do update set status='failed', error=$6`,
          [req.user.org_id, device_id, name, JSON.stringify(op.payload ?? op), key, String(e.message)]);
        results.push({ key, op: name, status: 'failed', error: e.message });
      }
    }
    return { results };
  });

  app.get('/api/sync/pull', { preHandler: authenticate }, async (req) => {
    const since = ((req.query as any).since as string) || '1970-01-01';
    const org = req.user.org_id;
    const s = `${since}`;

    // Mutable tables filter on greatest change time so updates (meal completion,
    // payment status, approvals, edits) are picked up, not just inserts.
    const chg = (col: string) => `coalesce(${col}, created_at) >= $2`;

    const [items, categories, units, warehouses, suppliers, recipes, recipeIngredients, balances,
      movements, batches, purchases, purchaseItems, payments, meals, consumptions, mealReturns,
      issues, issueItems, wastage, adjustments, transfers, expenses, budgets,
      plans, users, notifications, auditLogs] = await Promise.all([
      query(`select * from items where org_id=$1 and ${chg('updated_at')}`, [org, s]),
      query(`select * from categories where org_id=$1`, [org]),
      query(`select * from units where org_id is null or org_id=$1`, [org]),
      query(`select * from warehouses where org_id=$1`, [org]),
      query(`select * from suppliers where org_id=$1 and ${chg('updated_at')}`, [org, s]),
      query(`select * from recipes where org_id=$1 and ${chg('updated_at')}`, [org, s]),
      query(
        `select ri.* from recipe_ingredients ri
         join recipes r on r.id=ri.recipe_id
         where r.org_id=$1 and (ri.created_at >= $2 or coalesce(r.updated_at, r.created_at) >= $2)`,
        [org, s]),
      query(
        `select sb.* from stock_balances sb join items i on i.id=sb.item_id where i.org_id=$1`, [org]),
      query(`select * from stock_movements where org_id=$1 and occurred_at >= $2`, [org, s]),
      query(`select * from stock_batches where org_id=$1 and received_at >= $2`, [org, s]),
      query(`select * from purchases where org_id=$1 and ${chg('updated_at')}`, [org, s]),
      query(
        `select pi.* from purchase_items pi join purchases p on p.id=pi.purchase_id
         where p.org_id=$1 and coalesce(p.updated_at, p.created_at) >= $2`, [org, s]),
      query(`select * from supplier_payments where org_id=$1 and created_at >= $2`, [org, s]),
      query(`select * from meals where org_id=$1 and ${chg('updated_at')}`, [org, s]),
      query(
        `select mc.* from meal_consumptions mc join meals m on m.id=mc.meal_id
         where m.org_id=$1 and coalesce(m.updated_at, m.created_at) >= $2`, [org, s]),
      query(
        `select mr.* from meal_returns mr
         where mr.created_at >= $2
           and exists (select 1 from meals m where m.id=mr.meal_id and m.org_id=$1)`,
        [org, s]),
      query(`select * from stock_issues where org_id=$1 and ${chg('updated_at')}`, [org, s]),
      query(
        `select sii.* from stock_issue_items sii join stock_issues si on si.id=sii.issue_id
         where si.org_id=$1 and coalesce(si.updated_at, si.created_at) >= $2`, [org, s]),
      query(`select * from wastage where org_id=$1 and created_at >= $2`, [org, s]),
      query(`select * from stock_adjustments where org_id=$1 and ${chg('updated_at')}`, [org, s]),
      query(`select * from stock_transfers where org_id=$1 and ${chg('updated_at')}`, [org, s]),
      query(`select * from expenses where org_id=$1 and created_at >= $2`, [org, s]),
      query(`select * from budgets where org_id=$1`, [org]),
      query(`select * from meal_plans where org_id=$1 and ${chg('updated_at')}`, [org, s]),
      query(`select id, username, display_name, role, is_active, updated_at from users where org_id=$1 and ${chg('updated_at')}`, [org, s]),
      query(
        `select * from notifications where org_id=$1 and (user_id=$2 or user_id is null)`,
        [org, req.user.id]),
      query(`select * from audit_logs where org_id=$1 and created_at >= $2 order by created_at desc limit 1000`, [org, s]),
    ]);

    return {
      synced_at: new Date().toISOString(),
      since: s,
      data: {
        items, categories, units, warehouses, suppliers, recipes,
        recipe_ingredients: recipeIngredients,
        stock_balances: balances, stock_movements: movements, stock_batches: batches,
        purchases, purchase_items: purchaseItems, supplier_payments: payments,
        meals, meal_consumptions: consumptions, meal_returns: mealReturns,
        stock_issues: issues, stock_issue_items: issueItems,
        wastage, stock_adjustments: adjustments, stock_transfers: transfers,
        expenses, budgets, meal_plans: plans, users, notifications,
        audit_logs: auditLogs,
      },
    };
  });
}
