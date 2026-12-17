import type { FastifyInstance } from 'fastify';
import { authenticate, requireRoles, query, one } from '../auth.js';
import { tx, pool } from '../db.js';
import { createPurchase, recordSupplierPayment } from '../services/purchases.js';
import { audit } from '../auth.js';

async function defaultWarehouse(orgId: string) {
  const w = await one<{ id: string }>(
    `select id from warehouses where org_id=$1 and is_active order by created_at limit 1`, [orgId]);
  return w?.id ?? null;
}

export async function supplierRoutes(app: FastifyInstance) {
  app.get('/api/suppliers', { preHandler: authenticate }, async (req) => {
    const { q: search } = req.query as any;
    return query(
      `select s.*,
         coalesce((select sum(p.total) from purchases p where p.supplier_id=s.id and p.status<>'cancelled'),0) as total_purchased,
         coalesce((select sum(sp.amount) from supplier_payments sp where sp.supplier_id=s.id),0) as total_paid,
         coalesce((select sum(p.total) from purchases p where p.supplier_id=s.id and p.status<>'cancelled'),0)
           - coalesce((select sum(sp.amount) from supplier_payments sp where sp.supplier_id=s.id),0) as balance
       from suppliers s
       where s.org_id=$1 and s.is_active
         and ($2::text is null or s.name ilike '%'||$2||'%')
       order by s.name`, [req.user.org_id, search ?? null]);
  });

  app.post('/api/suppliers', { preHandler: [authenticate, requireRoles('admin', 'storekeeper', 'accountant')] }, async (req, reply) => {
    const b = req.body as any;
    if (!b.name) return reply.code(400).send({ error: 'name_required' });
    const rows = await query(
      `insert into suppliers(org_id,name,phone,address,notes) values($1,$2,$3,$4,$5) returning *`,
      [req.user.org_id, b.name, b.phone ?? null, b.address ?? null, b.notes ?? null]);
    return reply.code(201).send(rows[0]);
  });

  app.get('/api/suppliers/:id', { preHandler: authenticate }, async (req, reply) => {
    const { id } = req.params as any;
    const supplier = await one(`select * from suppliers where id=$1 and org_id=$2`, [id, req.user.org_id]);
    if (!supplier) return reply.code(404).send({ error: 'not_found' });
    const purchases = await query(
      `select p.*, count(pi.id) as item_count
       from purchases p left join purchase_items pi on pi.purchase_id=p.id
       where p.supplier_id=$1 group by p.id order by p.purchase_date desc, p.created_at desc limit 100`, [id]);
    const payments = await query(
      `select * from supplier_payments where supplier_id=$1 order by paid_at desc limit 100`, [id]);
    const priceHistory = await query(
      `select pi.item_id, i.name as item_name, pi.unit_price, p.purchase_date, s.name as supplier_name
       from purchase_items pi
       join purchases p on p.id=pi.purchase_id
       join items i on i.id=pi.item_id
       left join suppliers s on s.id=p.supplier_id
       where p.supplier_id=$1 order by p.purchase_date desc limit 200`, [id]);
    return { supplier, purchases, payments, price_history: priceHistory };
  });

  // ---------- purchases ----------
  app.post('/api/purchases', { preHandler: [authenticate, requireRoles('admin', 'storekeeper')] }, async (req, reply) => {
    const b = req.body as any;
    try {
      const wh = await defaultWarehouse(req.user.org_id);
      const result = await tx(c => createPurchase(c, req.user.org_id, req.user.id, wh, {
        ...b,
        id: b.id ?? crypto.randomUUID(),
        idempotency_key: b.idempotency_key ?? `purchase:${b.id ?? crypto.randomUUID()}`,
      }));
      return reply.code(result.duplicate ? 200 : 201).send(result);
    } catch (e: any) {
      if (e.message === 'insufficient_stock') return reply.code(409).send({ error: e.message });
      return reply.code(400).send({ error: e.message ?? 'purchase_failed' });
    }
  });

  app.get('/api/purchases', { preHandler: authenticate }, async (req) => {
    const { supplier_id, status, from, to, limit } = req.query as any;
    return query(
      `select p.*, s.name as supplier_name,
         (p.total - p.amount_paid) as balance,
         (select count(*) from purchase_items pi where pi.purchase_id=p.id) as item_count
       from purchases p left join suppliers s on s.id=p.supplier_id
       where p.org_id=$1
         and ($2::uuid is null or p.supplier_id=$2)
         and ($3::text is null or p.status=$3)
         and ($4::date is null or p.purchase_date >= $4)
         and ($5::date is null or p.purchase_date <= $5)
       order by p.purchase_date desc, p.created_at desc
       limit $6`,
      [req.user.org_id, supplier_id ?? null, status ?? null, from ?? null, to ?? null,
       Math.min(Number(limit ?? 100), 500)]);
  });

  app.get('/api/purchases/:id', { preHandler: authenticate }, async (req, reply) => {
    const { id } = req.params as any;
    const purchase = await one(
      `select p.*, s.name as supplier_name, s.phone as supplier_phone
       from purchases p left join suppliers s on s.id=p.supplier_id
       where p.id=$1 and p.org_id=$2`, [id, req.user.org_id]);
    if (!purchase) return reply.code(404).send({ error: 'not_found' });
    const items = await query(
      `select pi.*, i.name as item_name, i.name_ur as item_name_ur,
         u.code as unit_code, u.name as unit_name
       from purchase_items pi
       join items i on i.id=pi.item_id
       left join units u on u.id=pi.unit_id
       where pi.purchase_id=$1`, [id]);
    const payments = await query(
      `select * from supplier_payments where purchase_id=$1 order by paid_at`, [id]);
    return { purchase, items, payments };
  });

  // ---------- supplier payments ----------
  app.post('/api/supplier-payments', { preHandler: [authenticate, requireRoles('admin', 'accountant')] }, async (req, reply) => {
    const b = req.body as any;
    try {
      const result = await tx(c => recordSupplierPayment(c, req.user.org_id, req.user.id, {
        ...b, id: b.id ?? crypto.randomUUID(),
      }));
      return reply.code(result.duplicate ? 200 : 201).send(result);
    } catch (e: any) {
      return reply.code(400).send({ error: e.message ?? 'payment_failed' });
    }
  });

  app.get('/api/supplier-payments', { preHandler: authenticate }, async (req) => {
    const { supplier_id, from, to } = req.query as any;
    return query(
      `select sp.*, s.name as supplier_name
       from supplier_payments sp join suppliers s on s.id=sp.supplier_id
       where sp.org_id=$1
         and ($2::uuid is null or sp.supplier_id=$2)
         and ($3::date is null or sp.paid_at::date >= $3)
         and ($4::date is null or sp.paid_at::date <= $4)
       order by sp.paid_at desc limit 300`,
      [req.user.org_id, supplier_id ?? null, from ?? null, to ?? null]);
  });
}
