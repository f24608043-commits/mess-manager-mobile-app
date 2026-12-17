import type { FastifyInstance } from 'fastify';
import { authenticate, requireRoles, query, one } from '../auth.js';
import { tx } from '../db.js';
import {
  createIssue, createWastage, requestAdjustment, decideAdjustment,
  createTransfer, completeTransfer,
} from '../services/inventory.js';

export async function opsRoutes(app: FastifyInstance) {
  // ---------- manual stock issues ----------
  app.post('/api/issues', { preHandler: [authenticate, requireRoles('admin', 'storekeeper')] }, async (req, reply) => {
    const b = req.body as any;
    try {
      const result = await tx(c => createIssue(c, req.user.org_id, req.user.id, {
        ...b, id: b.id ?? crypto.randomUUID(),
      }));
      return reply.code(result.duplicate ? 200 : 201).send(result);
    } catch (e: any) {
      return reply.code(400).send({ error: e.message ?? 'issue_failed' });
    }
  });

  app.get('/api/issues', { preHandler: authenticate }, async (req) => {
    const { from, to, limit } = req.query as any;
    const issues = await query(
      `select * from stock_issues where org_id=$1
         and ($2::date is null or issued_at::date >= $2)
         and ($3::date is null or issued_at::date <= $3)
       order by issued_at desc limit $4`,
      [req.user.org_id, from ?? null, to ?? null, Math.min(Number(limit ?? 100), 500)]);
    const items = await query(
      `select sii.*, i.name as item_name, i.name_ur as item_name_ur, u.code as unit_code
       from stock_issue_items sii
       join items i on i.id=sii.item_id
       left join units u on u.id=i.unit_id
       where sii.issue_id = any($1::uuid[])`, [issues.map((i: any) => i.id)]);
    return issues.map((i: any) => ({ ...i, items: items.filter((x: any) => x.issue_id === i.id) }));
  });

  // ---------- wastage ----------
  app.post('/api/wastage', { preHandler: [authenticate, requireRoles('admin', 'storekeeper')] }, async (req, reply) => {
    const b = req.body as any;
    try {
      const result = await tx(c => createWastage(c, req.user.org_id, req.user.id, {
        ...b, id: b.id ?? crypto.randomUUID(),
      }));
      return reply.code(result.duplicate ? 200 : 201).send(result);
    } catch (e: any) {
      return reply.code(400).send({ error: e.message ?? 'wastage_failed' });
    }
  });

  app.get('/api/wastage', { preHandler: authenticate }, async (req) => {
    const { from, to } = req.query as any;
    return query(
      `select w.*, i.name as item_name, i.name_ur as item_name_ur, u.code as unit_code,
         wh.name as warehouse_name, usr.display_name as created_by_name
       from wastage w
       join items i on i.id=w.item_id
       left join units u on u.id=i.unit_id
       join warehouses wh on wh.id=w.warehouse_id
       left join users usr on usr.id=w.created_by
       where w.org_id=$1
         and ($2::date is null or w.wastage_date >= $2)
         and ($3::date is null or w.wastage_date <= $3)
       order by w.wastage_date desc limit 300`,
      [req.user.org_id, from ?? null, to ?? null]);
  });

  // ---------- stock adjustments (physical verification) ----------
  app.post('/api/adjustments', { preHandler: [authenticate, requireRoles('admin', 'storekeeper')] }, async (req, reply) => {
    const b = req.body as any;
    try {
      const result = await tx(c => requestAdjustment(c, req.user.org_id, req.user.id, {
        ...b, id: b.id ?? crypto.randomUUID(),
      }));
      return reply.code(result.duplicate ? 200 : 201).send(result);
    } catch (e: any) {
      return reply.code(400).send({ error: e.message ?? 'adjustment_failed' });
    }
  });

  app.get('/api/adjustments', { preHandler: authenticate }, async (req) => {
    const { status } = req.query as any;
    return query(
      `select a.*, i.name as item_name, i.name_ur as item_name_ur, u.code as unit_code,
         w.name as warehouse_name,
         ru.display_name as requested_by_name, au.display_name as approved_by_name
       from stock_adjustments a
       join items i on i.id=a.item_id
       left join units u on u.id=i.unit_id
       join warehouses w on w.id=a.warehouse_id
       left join users ru on ru.id=a.requested_by
       left join users au on au.id=a.approved_by
       where a.org_id=$1 and ($2::text is null or a.status=$2)
       order by a.created_at desc limit 300`,
      [req.user.org_id, status ?? null]);
  });

  app.post('/api/adjustments/:id/decision', { preHandler: [authenticate, requireRoles('admin')] }, async (req, reply) => {
    const { id } = req.params as any;
    const { approve } = req.body as any;
    try {
      const result = await tx(c => decideAdjustment(c, req.user.org_id, req.user.id, id, !!approve));
      return result;
    } catch (e: any) {
      return reply.code(e.message === 'not_found' ? 404 : 400).send({ error: e.message });
    }
  });

  // ---------- transfers ----------
  app.post('/api/transfers', { preHandler: [authenticate, requireRoles('admin', 'storekeeper')] }, async (req, reply) => {
    const b = req.body as any;
    try {
      const result = await tx(c => createTransfer(c, req.user.org_id, req.user.id, {
        ...b, id: b.id ?? crypto.randomUUID(),
      }));
      return reply.code(result.duplicate ? 200 : 201).send(result);
    } catch (e: any) {
      return reply.code(400).send({ error: e.message ?? 'transfer_failed' });
    }
  });

  app.get('/api/transfers', { preHandler: authenticate }, async (req) => {
    return query(
      `select t.*, i.name as item_name, i.name_ur as item_name_ur,
         wf.name as from_warehouse_name, wt.name as to_warehouse_name
       from stock_transfers t
       join items i on i.id=t.item_id
       join warehouses wf on wf.id=t.from_warehouse_id
       join warehouses wt on wt.id=t.to_warehouse_id
       where t.org_id=$1 order by t.created_at desc limit 200`, [req.user.org_id]);
  });

  app.post('/api/transfers/:id/complete', { preHandler: [authenticate, requireRoles('admin', 'storekeeper')] }, async (req, reply) => {
    const { id } = req.params as any;
    try {
      const result = await tx(c => completeTransfer(c, req.user.org_id, req.user.id, id));
      return result;
    } catch (e: any) {
      return reply.code(e.message === 'not_found' ? 404 : 400).send({ error: e.message });
    }
  });
}
