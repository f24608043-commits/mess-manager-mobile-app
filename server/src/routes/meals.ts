import type { FastifyInstance } from 'fastify';
import { authenticate, requireRoles, query, one } from '../auth.js';
import { tx, pool } from '../db.js';
import { calcMeal, issueMeal, completeMeal, recipeIngredients } from '../services/meals.js';
import { audit } from '../auth.js';

export async function mealRoutes(app: FastifyInstance) {
  // ---------- recipes ----------
  app.get('/api/recipes', { preHandler: authenticate }, async (req) => {
    const { q: search, meal_type } = req.query as any;
    const recipes = await query(
      `select * from recipes where org_id=$1 and is_active
         and ($2::text is null or name ilike '%'||$2||'%' or name_ur ilike '%'||$2||'%')
         and ($3::text is null or meal_type=$3)
       order by name`, [req.user.org_id, search ?? null, meal_type ?? null]);
    const ings = await query(
      `select ri.*, i.name as item_name, i.name_ur as item_name_ur, u.code as unit_code
       from recipe_ingredients ri
       join recipes r on r.id=ri.recipe_id and r.org_id=$1
       join items i on i.id=ri.item_id
       left join units u on u.id=i.unit_id`, [req.user.org_id]);
    return recipes.map((r: any) => ({
      ...r,
      ingredients: ings.filter((i: any) => i.recipe_id === r.id),
    }));
  });

  app.post('/api/recipes', { preHandler: [authenticate, requireRoles('admin', 'storekeeper', 'cook')] }, async (req, reply) => {
    const b = req.body as any;
    if (!b.name) return reply.code(400).send({ error: 'name_required' });
    const result = await tx(async c => {
      const r = await c.query(
        `insert into recipes(org_id,name,name_ur,meal_type,base_servings,notes)
         values($1,$2,$3,$4,$5,$6) returning *`,
        [req.user.org_id, b.name, b.name_ur ?? null, b.meal_type ?? null,
         Number(b.base_servings ?? 1), b.notes ?? null]);
      const recipe = r.rows[0];
      for (const ing of b.ingredients ?? []) {
        await c.query(
          `insert into recipe_ingredients(recipe_id,item_id,qty) values($1,$2,$3)`,
          [recipe.id, ing.item_id, Number(ing.qty)]);
      }
      return recipe;
    });
    await audit(pool, req.user.org_id, req.user.id, 'recipe.create', 'recipe', result.id, { name: b.name });
    return reply.code(201).send(result);
  });

  app.patch('/api/recipes/:id', { preHandler: [authenticate, requireRoles('admin', 'storekeeper', 'cook')] }, async (req, reply) => {
    const { id } = req.params as any;
    const b = req.body as any;
    const recipe = await one(`select * from recipes where id=$1 and org_id=$2`, [id, req.user.org_id]);
    if (!recipe) return reply.code(404).send({ error: 'not_found' });
    await tx(async c => {
      const sets: string[] = [];
      const params: any[] = [id];
      for (const col of ['name', 'name_ur', 'meal_type', 'base_servings', 'notes', 'is_active'] as const) {
        if (b[col] !== undefined) { params.push(b[col]); sets.push(`${col}=$${params.length}`); }
      }
      if (sets.length) {
        await c.query(`update recipes set ${sets.join(',')} where id=$1`, params);
      }
      if (Array.isArray(b.ingredients)) {
        await c.query(`delete from recipe_ingredients where recipe_id=$1`, [id]);
        for (const ing of b.ingredients) {
          await c.query(
            `insert into recipe_ingredients(recipe_id,item_id,qty) values($1,$2,$3)`,
            [id, ing.item_id, Number(ing.qty)]);
        }
      }
    });
    return { id, updated: true };
  });

  // ---------- meal calculator (no stock deduction) ----------
  app.post('/api/meals/calculate', { preHandler: authenticate }, async (req, reply) => {
    const b = req.body as any;
    try {
      return await calcMeal(pool, req.user.org_id, b);
    } catch (e: any) {
      return reply.code(400).send({ error: e.message });
    }
  });

  // ---------- meal plans ----------
  app.get('/api/meal-plans', { preHandler: authenticate }, async (req) => {
    const { from, to } = req.query as any;
    return query(
      `select mp.*, r.name as recipe_name, r.name_ur as recipe_name_ur, r.meal_type as recipe_meal_type,
         w.name as warehouse_name
       from meal_plans mp
       left join recipes r on r.id=mp.recipe_id
       left join warehouses w on w.id=mp.warehouse_id
       where mp.org_id=$1
         and ($2::date is null or mp.meal_date >= $2)
         and ($3::date is null or mp.meal_date <= $3)
       order by mp.meal_date, mp.meal_type`,
      [req.user.org_id, from ?? null, to ?? null]);
  });

  app.post('/api/meal-plans', { preHandler: [authenticate, requireRoles('admin', 'cook')] }, async (req, reply) => {
    const b = req.body as any;
    const rows = await query(
      `insert into meal_plans(org_id,recipe_id,custom_name,meal_date,meal_type,planned_servings,warehouse_id,created_by)
       values($1,$2,$3,$4,$5,$6,$7,$8) returning *`,
      [req.user.org_id, b.recipe_id ?? null, b.custom_name ?? null, b.meal_date,
       b.meal_type ?? 'lunch', b.planned_servings ?? null, b.warehouse_id ?? null, req.user.id]);
    return reply.code(201).send(rows[0]);
  });

  app.patch('/api/meal-plans/:id', { preHandler: authenticate }, async (req, reply) => {
    const { id } = req.params as any;
    const b = req.body as any;
    const rows = await query(
      `update meal_plans set status=$3 where id=$1 and org_id=$2 returning *`,
      [id, req.user.org_id, b.status ?? 'planned']);
    if (!rows.length) return reply.code(404).send({ error: 'not_found' });
    return rows[0];
  });

  // ---------- issue ingredients → creates meal + deducts stock ----------
  app.post('/api/meals', { preHandler: [authenticate, requireRoles('admin', 'cook', 'storekeeper')] }, async (req, reply) => {
    const b = req.body as any;
    try {
      // resolve default warehouse if not provided
      if (!b.warehouse_id) {
        const w = await one<{ id: string }>(
          `select id from warehouses where org_id=$1 and is_active order by created_at limit 1`,
          [req.user.org_id]);
        if (!w) return reply.code(400).send({ error: 'no_warehouse_configured' });
        b.warehouse_id = w.id;
      }
      const result = await tx(c => issueMeal(c, req.user.org_id, req.user.id, {
        ...b, id: b.id ?? crypto.randomUUID(),
      }));
      return reply.code(result.duplicate ? 200 : 201).send(result);
    } catch (e: any) {
      return reply.code(400).send({ error: e.message ?? 'meal_issue_failed' });
    }
  });

  // ---------- complete meal ----------
  app.post('/api/meals/:id/complete', { preHandler: [authenticate, requireRoles('admin', 'cook')] }, async (req, reply) => {
    const { id } = req.params as any;
    try {
      const result = await tx(c => completeMeal(c, req.user.org_id, req.user.id, id, req.body as any));
      return result;
    } catch (e: any) {
      return reply.code(e.message === 'not_found' ? 404 : 400).send({ error: e.message });
    }
  });

  app.get('/api/meals', { preHandler: authenticate }, async (req) => {
    const { from, to, status, limit } = req.query as any;
    const meals = await query(
      `select m.*, r.name as recipe_name,
         cu.display_name as cook_name_user, done.display_name as completed_by_name
       from meals m
       left join recipes r on r.id=m.recipe_id
       left join users cu on cu.id=m.created_by
       left join users done on done.id=m.completed_by
       where m.org_id=$1
         and ($2::date is null or m.meal_date >= $2)
         and ($3::date is null or m.meal_date <= $3)
         and ($4::text is null or m.status=$4)
       order by m.meal_date desc, m.created_at desc
       limit $5`,
      [req.user.org_id, from ?? null, to ?? null, status ?? null,
       Math.min(Number(limit ?? 200), 1000)]);
    const consumptions = await query(
      `select mc.*, i.name as item_name, i.name_ur as item_name_ur, u.code as unit_code
       from meal_consumptions mc
       join items i on i.id=mc.item_id
       left join units u on u.id=i.unit_id
       where mc.meal_id = any($1::uuid[])`, [meals.map((m: any) => m.id)]);
    const returns = await query(
      `select mr.*, i.name as item_name, i.name_ur as item_name_ur, u.code as unit_code
       from meal_returns mr
       join items i on i.id=mr.item_id
       left join units u on u.id=i.unit_id
       where mr.meal_id = any($1::uuid[])`, [meals.map((m: any) => m.id)]);
    return meals.map((m: any) => ({
      ...m,
      ingredients: consumptions.filter((c: any) => c.meal_id === m.id),
      returns: returns.filter((r: any) => r.meal_id === m.id),
    }));
  });

  app.get('/api/meals/:id', { preHandler: authenticate }, async (req, reply) => {
    const { id } = req.params as any;
    const meal = await one(
      `select m.*, r.name as recipe_name from meals m left join recipes r on r.id=m.recipe_id
       where m.id=$1 and m.org_id=$2`, [id, req.user.org_id]);
    if (!meal) return reply.code(404).send({ error: 'not_found' });
    const ingredients = await query(
      `select mc.*, i.name as item_name, i.name_ur as item_name_ur, u.code as unit_code
       from meal_consumptions mc join items i on i.id=mc.item_id
       left join units u on u.id=i.unit_id where mc.meal_id=$1`, [id]);
    const returns = await query(
      `select mr.*, i.name as item_name, i.name_ur as item_name_ur, u.code as unit_code
       from meal_returns mr join items i on i.id=mr.item_id
       left join units u on u.id=i.unit_id where mr.meal_id=$1`, [id]);
    return { meal, ingredients, returns };
  });
}
