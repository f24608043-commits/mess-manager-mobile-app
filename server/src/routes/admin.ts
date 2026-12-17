import type { FastifyInstance } from 'fastify';
import { authenticate, requireRoles, query, one } from '../auth.js';
import { pool } from '../db.js';
import { audit } from '../auth.js';

export async function adminRoutes(app: FastifyInstance) {
  // ---------- notifications ----------
  app.get('/api/notifications', { preHandler: authenticate }, async (req) => {
    return query(
      `select * from notifications
       where org_id=$1 and (user_id=$2 or user_id is null)
       order by created_at desc limit 100`, [req.user.org_id, req.user.id]);
  });

  app.post('/api/notifications/:id/read', { preHandler: authenticate }, async (req) => {
    const { id } = req.params as any;
    await query(`update notifications set read=true where id=$1 and org_id=$2`, [id, req.user.org_id]);
    return { ok: true };
  });

  app.post('/api/notifications/generate', { preHandler: [authenticate, requireRoles('admin')] }, async (req) => {
    // Generate low-stock + unpaid-bill notifications for the org.
    const orgId = req.user.org_id;
    const low = await query(
      `select i.id, i.name, i.name_ur, coalesce(b.qty,0) qty, i.min_stock
       from items i
       left join (select item_id, sum(qty) qty from stock_balances group by item_id) b
         on b.item_id=i.id
       where i.org_id=$1 and i.is_active and coalesce(b.qty,0) <= i.min_stock`, [orgId]);
    const unpaid = await query(
      `select s.id, s.name, sum(p.total - p.amount_paid) balance
       from purchases p join suppliers s on s.id=p.supplier_id
       where p.org_id=$1 and p.status in ('unpaid','partial')
       group by s.id, s.name having sum(p.total - p.amount_paid) > 0`, [orgId]);
    let created = 0;
    for (const item of low) {
      const exists = await one(
        `select id from notifications where org_id=$1 and type='low_stock' and title like $2 and created_at > now() - interval '1 day'`,
        [orgId, `%${item.name}%`]);
      if (!exists) {
        await query(
          `insert into notifications(org_id,type,title,body) values($1,'low_stock',$2,$3)`,
          [orgId, `Low stock: ${item.name}`, `Only ${item.qty} remaining (min ${item.min_stock})`]);
        created++;
      }
    }
    for (const s of unpaid) {
      const exists = await one(
        `select id from notifications where org_id=$1 and type='unpaid_bill' and title like $2 and created_at > now() - interval '1 day'`,
        [orgId, `%${s.name}%`]);
      if (!exists) {
        await query(
          `insert into notifications(org_id,type,title,body) values($1,'unpaid_bill',$2,$3)`,
          [orgId, `Payment due: ${s.name}`, `Outstanding balance Rs. ${Number(s.balance).toLocaleString()}`]);
        created++;
      }
    }
    return { created };
  });

  // ---------- audit log ----------
  app.get('/api/audit-logs', { preHandler: [authenticate, requireRoles('admin', 'auditor')] }, async (req) => {
    const { entity, user_id, from, to, limit } = req.query as any;
    return query(
      `select a.*, u.display_name as user_name, u.username
       from audit_logs a left join users u on u.id=a.user_id
       where a.org_id=$1
         and ($2::text is null or a.entity=$2)
         and ($3::uuid is null or a.user_id=$3)
         and ($4::date is null or a.created_at::date >= $4)
         and ($5::date is null or a.created_at::date <= $5)
       order by a.created_at desc limit $6`,
      [req.user.org_id, entity ?? null, user_id ?? null, from ?? null, to ?? null,
       Math.min(Number(limit ?? 200), 1000)]);
  });

  // ---------- organization settings ----------
  app.get('/api/settings', { preHandler: authenticate }, async (req) => {
    return one(`select id,name,currency,locale,settings,created_at from organizations where id=$1`,
      [req.user.org_id]);
  });

  app.put('/api/settings', { preHandler: [authenticate, requireRoles('admin')] }, async (req) => {
    const b = req.body as any;
    const rows = await query(
      `update organizations set
         name=coalesce($2,name), currency=coalesce($3,currency),
         locale=coalesce($4,locale), settings=coalesce($5,settings)
       where id=$1 returning id,name,currency,locale,settings`,
      [req.user.org_id, b.name ?? null, b.currency ?? null, b.locale ?? null,
       b.settings ? JSON.stringify(b.settings) : null]);
    await audit(pool, req.user.org_id, req.user.id, 'settings.update', 'organization', req.user.org_id, b);
    return rows[0];
  });
}
