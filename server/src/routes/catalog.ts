import type { FastifyInstance } from 'fastify';
import { authenticate, requireRoles, query, one, audit } from '../auth.js';
import { tx, pool } from '../db.js';

export async function catalogRoutes(app: FastifyInstance) {
  // ---------- categories ----------
  app.get('/api/categories', { preHandler: authenticate }, async (req) => {
    const { type } = req.query as any;
    return query(
      `select * from categories where org_id=$1 and ($2::text is null or type=$2) order by type,name`,
      [req.user.org_id, type ?? null]);
  });
  app.post('/api/categories', { preHandler: [authenticate, requireRoles('admin', 'storekeeper')] }, async (req, reply) => {
    const b = req.body as any;
    try {
      const rows = await query(
        `insert into categories(org_id,type,name,name_ur,parent_id) values($1,$2,$3,$4,$5)
         returning *`, [req.user.org_id, b.type ?? 'item', b.name, b.name_ur ?? null, b.parent_id ?? null]);
      return reply.code(201).send(rows[0]);
    } catch (e: any) {
      if (e.code === '23505') return reply.code(409).send({ error: 'category_exists' });
      throw e;
    }
  });

  // ---------- units ----------
  app.get('/api/units', { preHandler: authenticate }, async (req) => {
    return query(
      `select * from units where org_id is null or org_id=$1 order by code`, [req.user.org_id]);
  });
  app.post('/api/units', { preHandler: [authenticate, requireRoles('admin')] }, async (req, reply) => {
    const b = req.body as any;
    const rows = await query(
      `insert into units(org_id,code,name,name_ur,base_unit,conversion_factor) values($1,$2,$3,$4,$5,$6) returning *`,
      [req.user.org_id, b.code, b.name, b.name_ur ?? null, b.base_unit ?? null, b.conversion_factor ?? null]);
    return reply.code(201).send(rows[0]);
  });

  // ---------- warehouses ----------
  app.get('/api/warehouses', { preHandler: authenticate }, async (req) => {
    return query(`select * from warehouses where org_id=$1 order by created_at`, [req.user.org_id]);
  });
  app.post('/api/warehouses', { preHandler: [authenticate, requireRoles('admin')] }, async (req, reply) => {
    const b = req.body as any;
    const rows = await query(
      `insert into warehouses(org_id,name,name_ur,type) values($1,$2,$3,$4) returning *`,
      [req.user.org_id, b.name, b.name_ur ?? null, b.type ?? 'store']);
    return reply.code(201).send(rows[0]);
  });

  // ---------- items ----------
  app.get('/api/items', { preHandler: authenticate }, async (req) => {
    const { q: search, category_id, warehouse_id, low, include_inactive } = req.query as any;
    return query(
      `select i.*,
         c.name as category_name, c.name_ur as category_name_ur,
         u.code as unit_code, u.name as unit_name, u.name_ur as unit_name_ur,
         coalesce(sb.qty,0) as qty,
         coalesce(sb.avg_cost,0) as avg_cost,
         coalesce(sb.qty,0)*coalesce(sb.avg_cost,0) as stock_value
       from items i
       left join categories c on c.id=i.category_id
       left join units u on u.id=i.unit_id
       left join (
         select item_id, sum(qty) qty,
           case when sum(qty) > 0 then sum(qty*avg_cost)/sum(qty) else 0 end avg_cost
         from stock_balances
         where ($4::uuid is null or warehouse_id=$4)
         group by item_id
       ) sb on sb.item_id=i.id
       where i.org_id=$1
         and ($5::boolean or i.is_active)
         and ($2::uuid is null or i.category_id=$2)
         and ($3::text is null or i.name ilike '%'||$3||'%' or i.name_ur ilike '%'||$3||'%')
       order by i.name`,
      [req.user.org_id, category_id ?? null, search ?? null, warehouse_id ?? null,
       include_inactive === 'true']);
  });

  app.post('/api/items', { preHandler: [authenticate, requireRoles('admin', 'storekeeper')] }, async (req, reply) => {
    const b = req.body as any;
    if (!b.name) return reply.code(400).send({ error: 'name_required' });
    const rows = await query(
      `insert into items(org_id,name,name_ur,category_id,unit_id,min_stock,storage_location,warehouse_id,image_url,tracks_expiry)
       values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning *`,
      [req.user.org_id, b.name, b.name_ur ?? null, b.category_id ?? null, b.unit_id ?? null,
       Number(b.min_stock ?? 0), b.storage_location ?? null, b.warehouse_id ?? null,
       b.image_url ?? null, !!b.tracks_expiry]);
    await audit(pool, req.user.org_id, req.user.id, 'item.create', 'item', rows[0].id, { name: b.name });
    return reply.code(201).send(rows[0]);
  });

  app.get('/api/items/:id', { preHandler: authenticate }, async (req, reply) => {
    const { id } = req.params as any;
    const item = await one(
      `select i.*,
         c.name as category_name, c.name_ur as category_name_ur,
         u.code as unit_code, u.name as unit_name, u.name_ur as unit_name_ur
       from items i
       left join categories c on c.id=i.category_id
       left join units u on u.id=i.unit_id
       where i.id=$1 and i.org_id=$2`, [id, req.user.org_id]);
    if (!item) return reply.code(404).send({ error: 'not_found' });
    const balances = await query(
      `select sb.*, w.name as warehouse_name from stock_balances sb
       join warehouses w on w.id=sb.warehouse_id
       where sb.item_id=$1`, [id]);
    const movements = await query(
      `select sm.*, w.name as warehouse_name, u.display_name as user_name
       from stock_movements sm
       left join warehouses w on w.id=sm.warehouse_id
       left join users u on u.id=sm.user_id
       where sm.item_id=$1 order by sm.occurred_at desc limit 50`, [id]);
    return { item, balances, movements };
  });

  app.patch('/api/items/:id', { preHandler: [authenticate, requireRoles('admin', 'storekeeper')] }, async (req, reply) => {
    const { id } = req.params as any;
    const b = req.body as any;
    const cols = ['name', 'name_ur', 'category_id', 'unit_id', 'min_stock', 'storage_location',
      'warehouse_id', 'image_url', 'tracks_expiry', 'is_active'] as const;
    const sets: string[] = [];
    const params: any[] = [id, req.user.org_id];
    for (const c of cols) {
      if (b[c] !== undefined) { params.push(b[c]); sets.push(`${c}=$${params.length}`); }
    }
    if (!sets.length) return reply.code(400).send({ error: 'nothing_to_update' });
    const rows = await query(
      `update items set ${sets.join(',')} where id=$1 and org_id=$2 returning *`, params);
    if (!rows.length) return reply.code(404).send({ error: 'not_found' });
    return rows[0];
  });

  // ---------- stock overview ----------
  app.get('/api/stock/balances', { preHandler: authenticate }, async (req) => {
    const { warehouse_id } = req.query as any;
    return query(
      `select sb.item_id, sb.warehouse_id, sb.qty, sb.avg_cost, sb.updated_at,
         w.name as warehouse_name,
         i.name, i.name_ur, i.min_stock, i.image_url,
         u.code as unit_code, u.name as unit_name, u.name_ur as unit_name_ur,
         c.name as category_name,
         sb.qty*sb.avg_cost as stock_value
       from stock_balances sb
       join items i on i.id=sb.item_id and i.org_id=$1 and i.is_active
       join warehouses w on w.id=sb.warehouse_id
       left join units u on u.id=i.unit_id
       left join categories c on c.id=i.category_id
       where ($2::uuid is null or sb.warehouse_id=$2)
       order by i.name`, [req.user.org_id, warehouse_id ?? null]);
  });

  app.get('/api/stock/movements', { preHandler: authenticate }, async (req) => {
    const { item_id, warehouse_id, type, from, to, limit } = req.query as any;
    return query(
      `select sm.*, i.name as item_name, i.name_ur as item_name_ur,
         w.name as warehouse_name, u.display_name as user_name,
         u2.code as unit_code
       from stock_movements sm
       join items i on i.id=sm.item_id
       join warehouses w on w.id=sm.warehouse_id
       left join users u on u.id=sm.user_id
       left join units u2 on u2.id=i.unit_id
       where sm.org_id=$1
         and ($2::uuid is null or sm.item_id=$2)
         and ($3::uuid is null or sm.warehouse_id=$3)
         and ($4::text is null or sm.type=$4)
         and ($5::date is null or sm.occurred_at >= $5::date)
         and ($6::date is null or sm.occurred_at < ($6::date + interval '1 day'))
       order by sm.occurred_at desc limit $7`,
      [req.user.org_id, item_id ?? null, warehouse_id ?? null, type ?? null,
       from ?? null, to ?? null, Math.min(Number(limit ?? 200), 1000)]);
  });

  app.get('/api/stock/low', { preHandler: authenticate }, async (req) => {
    return query(
      `select i.id, i.name, i.name_ur, i.min_stock, i.image_url,
         u.code as unit_code, u.name as unit_name,
         coalesce(sum(sb.qty),0) as qty,
         case when coalesce(sum(sb.qty),0) <= 0 then 'out'
              when coalesce(sum(sb.qty),0) <= i.min_stock then 'low' else 'ok' end as status
       from items i
       left join units u on u.id=i.unit_id
       left join stock_balances sb on sb.item_id=i.id
       where i.org_id=$1 and i.is_active
       group by i.id, u.code, u.name
       having coalesce(sum(sb.qty),0) <= i.min_stock
       order by qty asc`, [req.user.org_id]);
  });

  app.get('/api/stock/valuation', { preHandler: authenticate }, async (req) => {
    const rows = await query(
      `select coalesce(sum(qty*avg_cost),0) as total_value, count(distinct item_id) as item_count
       from stock_balances sb join items i on i.id=sb.item_id
       where i.org_id=$1`, [req.user.org_id]);
    return rows[0];
  });

  app.get('/api/stock/shopping-list', { preHandler: authenticate }, async (req) => {
    // Suggested buy qty = max(min_stock*2 - qty, min_stock - qty, 0), priced at latest purchase rate.
    return query(
      `with bal as (
         select item_id, sum(qty) qty from stock_balances group by item_id
       ), last_price as (
         select distinct on (pi.item_id) pi.item_id, pi.unit_price
         from purchase_items pi join purchases p on p.id=pi.purchase_id
         where p.org_id=$1 order by pi.item_id, p.purchase_date desc, p.created_at desc
       )
       select i.id, i.name, i.name_ur, i.min_stock,
         coalesce(b.qty,0) as qty,
         greatest(ceil(i.min_stock*2 - coalesce(b.qty,0)), ceil(i.min_stock - coalesce(b.qty,0)), 0) as buy_qty,
         lp.unit_price as last_price,
         greatest(ceil(i.min_stock*2 - coalesce(b.qty,0)), ceil(i.min_stock - coalesce(b.qty,0)), 0)
           * coalesce(lp.unit_price,0) as est_cost,
         u.code as unit_code, u.name as unit_name
       from items i
       left join bal b on b.item_id=i.id
       left join last_price lp on lp.item_id=i.id
       left join units u on u.id=i.unit_id
       where i.org_id=$1 and i.is_active and i.min_stock > 0
         and coalesce(b.qty,0) <= i.min_stock
       order by est_cost desc`, [req.user.org_id]);
  });
}
