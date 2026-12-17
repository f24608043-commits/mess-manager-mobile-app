import type { FastifyInstance } from 'fastify';
import { authenticate, query, one } from '../auth.js';

function periodRange(period: string): { from: string; to: string } {
  const now = new Date();
  const to = now.toISOString().slice(0, 10);
  let from: Date;
  if (period === 'weekly') from = new Date(now.getTime() - 6 * 86400000);
  else if (period === 'monthly') from = new Date(now.getFullYear(), now.getMonth(), 1);
  else from = now; // daily = today
  return { from: from.toISOString().slice(0, 10), to };
}

export async function reportRoutes(app: FastifyInstance) {
  // ---------- dashboard ----------
  app.get('/api/dashboard', { preHandler: authenticate }, async (req) => {
    const orgId = req.user.org_id;
    const { period = 'daily' } = req.query as any;
    const { from, to } = periodRange(period);
    const today = new Date().toISOString().slice(0, 10);

    const [stock, counts, mealsToday, periodMeals, periodExpenses, pending, lowStock] = await Promise.all([
      one<{ v: number; c: number }>(
        `select coalesce(sum(sb.qty*sb.avg_cost),0) v, count(distinct sb.item_id) c
         from stock_balances sb join items i on i.id=sb.item_id
         where i.org_id=$1 and i.is_active`, [orgId]),
      one<{ items: number; low: number }>(
        `select count(*)::int items,
           count(*) filter (where coalesce(q,0) <= i.min_stock)::int low
         from items i
         left join (select item_id, sum(qty) q from stock_balances group by item_id) b
           on b.item_id=i.id
         where i.org_id=$1 and i.is_active`, [orgId]),
      query(
        `select m.*, r.name as recipe_name from meals m
         left join recipes r on r.id=m.recipe_id
         where m.org_id=$1 and m.meal_date=$2 order by m.meal_type`, [orgId, today]),
      one<{ cost: number; servings: number }>(
        `select coalesce(sum(total_cost),0) cost, coalesce(sum(coalesce(actual_servings,planned_servings)),0) servings
         from meals where org_id=$1 and meal_date between $2 and $3 and status='completed'`,
        [orgId, from, to]),
      one<{ total: number }>(
        `select coalesce(sum(amount),0) total from expenses
         where org_id=$1 and expense_date between $2 and $3`, [orgId, from, to]),
      one<{ pending: number }>(
        `select coalesce(sum(total - amount_paid),0) pending from purchases
         where org_id=$1 and status in ('unpaid','partial')`, [orgId]),
      query(
        `select i.id, i.name, i.name_ur, i.min_stock, u.code as unit_code, u.name as unit_name,
           coalesce(b.qty,0) qty
         from items i
         left join units u on u.id=i.unit_id
         left join (select item_id, sum(qty) qty from stock_balances group by item_id) b
           on b.item_id=i.id
         where i.org_id=$1 and i.is_active and coalesce(b.qty,0) <= i.min_stock
         order by qty asc limit 5`, [orgId]),
    ]);

    const servedToday = await one<{ s: number }>(
      `select coalesce(sum(coalesce(actual_servings,planned_servings)),0) s
       from meals where org_id=$1 and meal_date=$2 and status='completed'`, [orgId, today]);

    const purchasesPeriod = await one<{ total: number }>(
      `select coalesce(sum(total),0) total from purchases
       where org_id=$1 and status<>'cancelled' and purchase_date between $2 and $3`, [orgId, from, to]);

    return {
      period, from, to,
      stock_value: Number(stock?.v ?? 0),
      item_count: Number(counts?.items ?? 0),
      low_stock_count: Number(counts?.low ?? 0),
      meal_cost_period: Number(periodMeals?.cost ?? 0),
      servings_period: Number(periodMeals?.servings ?? 0),
      expenses_period: Number(periodExpenses?.total ?? 0),
      purchases_period: Number(purchasesPeriod?.total ?? 0),
      pending_payments: Number(pending?.pending ?? 0),
      people_served_today: Number(servedToday?.s ?? 0),
      todays_meals: mealsToday,
      stock_alerts: lowStock,
    };
  });

  // ---------- daily stock register ----------
  app.get('/api/reports/daily-register', { preHandler: authenticate }, async (req) => {
    const { date } = req.query as any;
    const day = date ?? new Date().toISOString().slice(0, 10);
    const rows = await query(
      `with mv as (
         select sm.item_id, sm.qty, sm.type, sm.occurred_at
         from stock_movements sm join items i on i.id=sm.item_id
         where i.org_id=$1
       ), agg as (
         select item_id,
           sum(qty) filter (where occurred_at < ($2::date + interval '1 day')) as closing,
           sum(qty) filter (where occurred_at >= $2::date and occurred_at < ($2::date + interval '1 day')) as net_day,
           sum(qty) filter (where occurred_at >= $2::date and occurred_at < ($2::date + interval '1 day') and qty > 0) as received,
           -sum(qty) filter (where occurred_at >= $2::date and occurred_at < ($2::date + interval '1 day') and qty < 0) as issued
         from mv group by item_id
       )
       select a.*, i.name, i.name_ur, u.code as unit_code, u.name as unit_name
       from agg a
       join items i on i.id=a.item_id
       left join units u on u.id=i.unit_id
       where a.closing <> 0 or a.net_day <> 0
       order by i.name`, [req.user.org_id, day]);
    return rows.map((r: any) => ({
      ...r,
      opening: Math.round((Number(r.closing) - Number(r.net_day)) * 10000) / 10000,
      closing: Math.round(Number(r.closing) * 10000) / 10000,
      received: Math.round(Number(r.received ?? 0) * 10000) / 10000,
      issued: Math.round(Number(r.issued ?? 0) * 10000) / 10000,
    }));
  });

  // ---------- monthly meal analytics ----------
  app.get('/api/reports/meal-analytics', { preHandler: authenticate }, async (req) => {
    const month = ((req.query as any).month as string) || new Date().toISOString().slice(0, 7);
    const start = `${month}-01`;
    const end = new Date(new Date(start).getFullYear(), new Date(start).getMonth() + 1, 0)
      .toISOString().slice(0, 10);

    const totals = await one<{ servings: number; cost: number; meals: number }>(
      `select coalesce(sum(coalesce(actual_servings,planned_servings)),0) servings,
         coalesce(sum(total_cost),0) cost, count(*)::int meals
       from meals where org_id=$1 and status='completed' and meal_date between $2 and $3`,
      [req.user.org_id, start, end]);

    const weekly = await query(
      `select ceil(extract(day from meal_date)/7.0)::int as week,
         sum(total_cost) as cost, sum(coalesce(actual_servings,planned_servings)) as servings
       from meals where org_id=$1 and status='completed' and meal_date between $2 and $3
       group by 1 order by 1`, [req.user.org_id, start, end]);

    const byType = await query(
      `select meal_type, sum(total_cost) as cost, count(*)::int meals,
         sum(coalesce(actual_servings,planned_servings)) as servings
       from meals where org_id=$1 and status='completed' and meal_date between $2 and $3
       group by meal_type order by cost desc`, [req.user.org_id, start, end]);

    const topMeals = await query(
      `select name, meal_type, sum(total_cost) as cost, sum(coalesce(actual_servings,planned_servings)) as servings,
         sum(total_cost)/nullif(sum(coalesce(actual_servings,planned_servings)),0) as cost_per_person
       from meals where org_id=$1 and status='completed' and meal_date between $2 and $3
       group by name, meal_type order by cost desc limit 10`, [req.user.org_id, start, end]);

    const servings = Number(totals?.servings ?? 0);
    const cost = Number(totals?.cost ?? 0);
    return {
      month, start, end,
      total_servings: servings,
      total_cost: cost,
      meal_count: Number(totals?.meals ?? 0),
      avg_cost_per_serving: servings > 0 ? Math.round((cost / servings) * 100) / 100 : 0,
      weekly, by_type: byType, top_meals: topMeals,
    };
  });

  // ---------- monthly expense report ----------
  app.get('/api/reports/expenses', { preHandler: authenticate }, async (req) => {
    const month = ((req.query as any).month as string) || new Date().toISOString().slice(0, 7);
    const start = `${month}-01`;
    const end = new Date(new Date(start).getFullYear(), new Date(start).getMonth() + 1, 0)
      .toISOString().slice(0, 10);
    const byCategory = await query(
      `select coalesce(c.name,'Uncategorised') category, sum(e.amount) total, count(*)::int count
       from expenses e left join categories c on c.id=e.category_id
       where e.org_id=$1 and e.expense_date between $2 and $3
       group by c.name order by total desc`, [req.user.org_id, start, end]);
    const purchases = await query(
      `select date_trunc('day', purchase_date)::date as day, sum(total) as total, count(*)::int count
       from purchases where org_id=$1 and status<>'cancelled' and purchase_date between $2 and $3
       group by 1 order by 1`, [req.user.org_id, start, end]);
    const meals = await query(
      `select date_trunc('day', meal_date)::date as day, sum(total_cost) as total, count(*)::int count
       from meals where org_id=$1 and status='completed' and meal_date between $2 and $3
       group by 1 order by 1`, [req.user.org_id, start, end]);
    return { month, by_category: byCategory, purchases, meals };
  });

  // ---------- supplier balances ----------
  app.get('/api/reports/supplier-balances', { preHandler: authenticate }, async (req) => {
    return query(
      `select s.id, s.name, s.phone,
         coalesce(p.total,0) as purchased,
         coalesce(pay.paid,0) as paid,
         coalesce(p.total,0) - coalesce(pay.paid,0) as balance
       from suppliers s
       left join (select supplier_id, sum(total) total from purchases
                  where org_id=$1 and status<>'cancelled' group by supplier_id) p on p.supplier_id=s.id
       left join (select supplier_id, sum(amount) paid from supplier_payments
                  where org_id=$1 group by supplier_id) pay on pay.supplier_id=s.id
       where s.org_id=$1 and s.is_active
       order by balance desc`, [req.user.org_id]);
  });

  // ---------- wastage report ----------
  app.get('/api/reports/wastage', { preHandler: authenticate }, async (req) => {
    const { from, to } = req.query as any;
    const rows = await query(
      `select w.*, i.name as item_name, i.name_ur as item_name_ur, u.code as unit_code,
         wh.name as warehouse_name
       from wastage w
       join items i on i.id=w.item_id
       left join units u on u.id=i.unit_id
       join warehouses wh on wh.id=w.warehouse_id
       where w.org_id=$1
         and ($2::date is null or w.wastage_date >= $2)
         and ($3::date is null or w.wastage_date <= $3)
       order by w.wastage_date desc`, [req.user.org_id, from ?? null, to ?? null]);
    const total = rows.reduce((s: number, r: any) => s + Number(r.value ?? 0), 0);
    return { rows, total_value: Math.round(total * 100) / 100 };
  });

  // ---------- price history / trends for an item ----------
  app.get('/api/reports/price-history/:itemId', { preHandler: authenticate }, async (req) => {
    const { itemId } = req.params as any;
    const points = await query(
      `select p.purchase_date, pi.unit_price, s.name as supplier_name, p.invoice_no
       from purchase_items pi
       join purchases p on p.id=pi.purchase_id
       left join suppliers s on s.id=p.supplier_id
       where pi.item_id=$1 and p.org_id=$2 and p.status<>'cancelled'
       order by p.purchase_date`, [itemId, req.user.org_id]);
    const latestBySupplier = await query(
      `select distinct on (s.id) s.id as supplier_id, s.name as supplier_name, pi.unit_price, p.purchase_date
       from purchase_items pi
       join purchases p on p.id=pi.purchase_id
       join suppliers s on s.id=p.supplier_id
       where pi.item_id=$1 and p.org_id=$2 and p.status<>'cancelled'
       order by s.id, p.purchase_date desc`, [itemId, req.user.org_id]);
    return { points, latest_by_supplier: latestBySupplier };
  });

  // ---------- stock audit report ----------
  app.get('/api/reports/stock-audit', { preHandler: authenticate }, async (req) => {
    const { status, from, to } = req.query as any;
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
       where a.org_id=$1
         and ($2::text is null or a.status=$2)
         and ($3::date is null or a.created_at::date >= $3)
         and ($4::date is null or a.created_at::date <= $4)
       order by a.created_at desc limit 500`,
      [req.user.org_id, status ?? null, from ?? null, to ?? null]);
  });

  // ---------- purchase report ----------
  app.get('/api/reports/purchases', { preHandler: authenticate }, async (req) => {
    const { from, to } = req.query as any;
    const rows = await query(
      `select p.purchase_date, p.invoice_no, s.name as supplier_name, p.total, p.amount_paid,
         p.total - p.amount_paid as balance, p.status,
         (select count(*) from purchase_items pi where pi.purchase_id=p.id) as item_count
       from purchases p left join suppliers s on s.id=p.supplier_id
       where p.org_id=$1 and p.status<>'cancelled'
         and ($2::date is null or p.purchase_date >= $2)
         and ($3::date is null or p.purchase_date <= $3)
       order by p.purchase_date desc`, [req.user.org_id, from ?? null, to ?? null]);
    return {
      rows,
      total: rows.reduce((s: number, r: any) => s + Number(r.total), 0),
    };
  });
}
