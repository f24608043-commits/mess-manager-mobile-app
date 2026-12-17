import type { FastifyInstance } from 'fastify';
import { authenticate, requireRoles, query, one } from '../auth.js';
import { tx, pool } from '../db.js';
import { audit } from '../auth.js';

export async function financeRoutes(app: FastifyInstance) {
  // ---------- expenses ----------
  app.post('/api/expenses', { preHandler: [authenticate, requireRoles('admin', 'accountant', 'storekeeper')] }, async (req, reply) => {
    const b = req.body as any;
    if (!(Number(b.amount) > 0)) return reply.code(400).send({ error: 'invalid_amount' });
    const result = await tx(async c => {
      const dup = await c.query(`select id from expenses where id=$1`, [b.id ?? crypto.randomUUID()]);
      const id = b.id ?? crypto.randomUUID();
      if (dup.rowCount) return { id, duplicate: true };
      await c.query(
        `insert into expenses(id,org_id,category_id,amount,expense_date,method,description,receipt_url,idempotency_key,created_by)
         values($1,$2,$3,$4,coalesce($5::date,current_date),$6,$7,$8,$9,$10)`,
        [id, req.user.org_id, b.category_id ?? null, Number(b.amount), b.expense_date ?? null,
         b.method ?? 'cash', b.description ?? null, b.receipt_url ?? null,
         b.idempotency_key ?? null, req.user.id]);
      return { id, duplicate: false };
    });
    await audit(pool, req.user.org_id, req.user.id, 'expense.create', 'expense', result.id, b);
    return reply.code(result.duplicate ? 200 : 201).send(result);
  });

  app.get('/api/expenses', { preHandler: authenticate }, async (req) => {
    const { from, to, category_id, limit } = req.query as any;
    return query(
      `select e.*, c.name as category_name, c.name_ur as category_name_ur,
         u.display_name as created_by_name
       from expenses e
       left join categories c on c.id=e.category_id
       left join users u on u.id=e.created_by
       where e.org_id=$1
         and ($2::date is null or e.expense_date >= $2)
         and ($3::date is null or e.expense_date <= $3)
         and ($4::uuid is null or e.category_id=$4)
       order by e.expense_date desc, e.created_at desc
       limit $5`,
      [req.user.org_id, from ?? null, to ?? null, category_id ?? null,
       Math.min(Number(limit ?? 300), 1000)]);
  });

  app.get('/api/expenses/summary', { preHandler: authenticate }, async (req) => {
    const { from, to } = req.query as any;
    const byCategory = await query(
      `select coalesce(c.name,'Uncategorised') as category, sum(e.amount) as total, count(*) as count
       from expenses e left join categories c on c.id=e.category_id
       where e.org_id=$1
         and ($2::date is null or e.expense_date >= $2)
         and ($3::date is null or e.expense_date <= $3)
       group by c.name order by total desc`, [req.user.org_id, from ?? null, to ?? null]);
    const total = await one<{ total: number }>(
      `select coalesce(sum(amount),0) as total from expenses
       where org_id=$1 and ($2::date is null or expense_date >= $2) and ($3::date is null or expense_date <= $3)`,
      [req.user.org_id, from ?? null, to ?? null]);
    return { total: Number(total?.total ?? 0), by_category: byCategory };
  });

  // ---------- budgets ----------
  app.get('/api/budgets', { preHandler: authenticate }, async (req) => {
    return query(`select * from budgets where org_id=$1 order by month desc`, [req.user.org_id]);
  });

  app.put('/api/budgets/:month', { preHandler: [authenticate, requireRoles('admin', 'accountant')] }, async (req, reply) => {
    const { month } = req.params as any; // YYYY-MM
    const { amount } = req.body as any;
    const rows = await query(
      `insert into budgets(org_id, month, amount) values($1, ($2 || '-01')::date, $3)
       on conflict (org_id, month) do update set amount=$3
       returning *`, [req.user.org_id, month, Number(amount)]);
    await audit(pool, req.user.org_id, req.user.id, 'budget.set', 'budget', rows[0].id, { month, amount });
    return rows[0];
  });

  app.get('/api/budgets/status', { preHandler: authenticate }, async (req) => {
    const month = ((req.query as any).month as string) || new Date().toISOString().slice(0, 7);
    const budget = await one(
      `select * from budgets where org_id=$1 and month=$2::date`, [req.user.org_id, `${month}-01`]);
    const spent = await one<{ total: number }>(
      `select coalesce(sum(amount),0) as total from expenses
       where org_id=$1 and date_trunc('month', expense_date) = $2::date`, [req.user.org_id, `${month}-01`]);
    const purchases = await one<{ total: number }>(
      `select coalesce(sum(total),0) as total from purchases
       where org_id=$1 and status<>'cancelled' and date_trunc('month', purchase_date) = $2::date`,
      [req.user.org_id, `${month}-01`]);
    const amount = Number(budget?.amount ?? 0);
    const expenseTotal = Number(spent?.total ?? 0);
    const purchaseTotal = Number(purchases?.total ?? 0);
    return {
      month, budget: amount,
      expenses: expenseTotal,
      purchases: purchaseTotal,
      total_spent: expenseTotal + purchaseTotal,
      remaining: amount - expenseTotal - purchaseTotal,
      pct_used: amount > 0 ? Math.round(((expenseTotal + purchaseTotal) / amount) * 1000) / 10 : null,
    };
  });
}
