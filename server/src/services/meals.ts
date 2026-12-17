import type { Queryable } from '../db.js';
import { applyMovement, returnToBatches } from '../lib/stock.js';
import { audit } from '../auth.js';

// ---------- Recipe math ----------

export async function recipeIngredients(q: Queryable, recipeId: string) {
  const r = await q.query(
    `select ri.item_id, ri.qty, i.name, i.name_ur, i.unit_id, u.code as unit_code, u.name as unit_name
     from recipe_ingredients ri
     join items i on i.id = ri.item_id
     left join units u on u.id = i.unit_id
     where ri.recipe_id=$1`, [recipeId]);
  return r.rows;
}

/**
 * Calculate required ingredients for a recipe at a given serving count.
 * Required qty = (servings / base_servings) * standard qty  (spec §10.F)
 * Costs use the item's current weighted-average cost — a snapshot at issue time
 * is stored on meal_consumptions so later price changes never rewrite history.
 */
export async function calcMeal(
  q: Queryable, orgId: string,
  p: { recipe_id: string; servings: number; warehouse_id?: string | null }
) {
  const recipe = await q.query(
    `select * from recipes where id=$1 and org_id=$2`, [p.recipe_id, orgId]);
  if (!recipe.rowCount) throw new Error('recipe_not_found');
  const rec = recipe.rows[0];
  const scale = Number(p.servings) / Number(rec.base_servings || 1);
  if (!(Number(p.servings) > 0)) throw new Error('invalid_servings');

  const ings = await recipeIngredients(q, p.recipe_id);
  const lines = [];
  let totalCost = 0;
  let allAvailable = true;

  for (const ing of ings) {
    const required = Math.round(Number(ing.qty) * scale * 10000) / 10000;
    const bal = p.warehouse_id
      ? await q.query(
          `select qty, avg_cost from stock_balances where item_id=$1 and warehouse_id=$2`,
          [ing.item_id, p.warehouse_id])
      : await q.query(
          `select coalesce(sum(qty),0) qty, coalesce(sum(qty*avg_cost)/nullif(sum(qty),0),0) avg_cost
           from stock_balances where item_id=$1`, [ing.item_id]);
    const b = bal.rows[0] ?? { qty: 0, avg_cost: 0 };
    const available = Number(b.qty);
    const unitCost = Number(b.avg_cost);
    const cost = Math.round(required * unitCost * 100) / 100;
    totalCost += cost;
    const enough = available + 1e-9 >= required;
    if (!enough) allAvailable = false;
    lines.push({
      item_id: ing.item_id, name: ing.name, name_ur: ing.name_ur,
      unit_code: ing.unit_code, unit_name: ing.unit_name,
      required, available, unit_cost: unitCost, cost, enough,
      short_by: enough ? 0 : Math.round((required - available) * 10000) / 10000,
    });
  }

  return {
    recipe: { id: rec.id, name: rec.name, name_ur: rec.name_ur, meal_type: rec.meal_type, base_servings: rec.base_servings },
    servings: Number(p.servings), scale: Math.round(scale * 10000) / 10000,
    ingredients: lines,
    estimated_cost: Math.round(totalCost * 100) / 100,
    cost_per_person: Number(p.servings) > 0 ? Math.round((totalCost / Number(p.servings)) * 100) / 100 : 0,
    all_available: allAvailable,
  };
}

// ---------- Issue ingredients (deduct stock) ----------

export interface MealIssueInput {
  id: string;
  meal_plan_id?: string | null;
  recipe_id?: string | null;
  name: string;
  meal_date: string;
  meal_type?: string;
  planned_servings?: number | null;
  cook_name?: string | null;
  cooking_expense?: number;
  warehouse_id: string;
  /** explicit ingredient list; if omitted and recipe_id given, computed from recipe */
  ingredients?: { item_id: string; qty: number; unit_cost?: number }[];
  idempotency_key?: string;
}

async function avgCostOf(q: Queryable, itemId: string, warehouseId: string) {
  const r = await q.query(
    `select avg_cost from stock_balances where item_id=$1 and warehouse_id=$2`,
    [itemId, warehouseId]);
  return Number(r.rows[0]?.avg_cost ?? 0);
}

export async function issueMeal(
  q: Queryable, orgId: string, userId: string | null, p: MealIssueInput
) {
  const dup = await q.query(`select id from meals where id=$1`, [p.id]);
  if (dup.rowCount) return { id: p.id, duplicate: true };
  if (!p.name?.trim()) throw new Error('meal_name_required');
  if (!p.ingredients?.length && p.recipe_id) {
    const calc = await calcMeal(q, orgId, {
      recipe_id: p.recipe_id, servings: p.planned_servings ?? 1, warehouse_id: p.warehouse_id,
    });
    p.ingredients = calc.ingredients.map(i => ({ item_id: i.item_id, qty: i.required }));
  }
  if (!p.ingredients?.length) throw new Error('meal_has_no_ingredients');

  await q.query(
    `insert into meals(id,org_id,meal_plan_id,recipe_id,name,meal_date,meal_type,planned_servings,
       cook_name,cooking_expense,warehouse_id,status,created_by,idempotency_key)
     values($1,$2,$3,$4,$5,$6,coalesce($7,'lunch'),$8,$9,$10,$13,'preparing',$11,$12)`,
    [p.id, orgId, p.meal_plan_id ?? null, p.recipe_id ?? null, p.name.trim(), p.meal_date,
     p.meal_type ?? 'lunch', p.planned_servings ?? null, p.cook_name ?? null,
     Number(p.cooking_expense ?? 0), userId, p.idempotency_key ?? null, p.warehouse_id]);

  let ingredientCost = 0;
  for (const ing of p.ingredients!) {
    const qty = Number(ing.qty);
    if (!(qty > 0)) continue;
    const unitCost = ing.unit_cost ?? await avgCostOf(q, ing.item_id, p.warehouse_id);
    const mv = await applyMovement(q, {
      id: crypto.randomUUID(), orgId, itemId: ing.item_id, warehouseId: p.warehouse_id,
      type: 'meal_issue', qty, unitCost, refType: 'meal', refId: p.id,
      note: p.name, userId, occurredAt: `${p.meal_date}T00:00:00Z`,
    });
    await q.query(
      `insert into meal_consumptions(meal_id,item_id,qty,unit_cost,stock_movement_id)
       values($1,$2,$3,$4,$5)`,
      [p.id, ing.item_id, qty, unitCost, mv.movementId]);
    ingredientCost += qty * unitCost;
  }
  ingredientCost = Math.round(ingredientCost * 100) / 100;
  const cooking = Number(p.cooking_expense ?? 0);
  const total = Math.round((ingredientCost + cooking) * 100) / 100;
  await q.query(
    `update meals set ingredient_cost=$2, total_cost=$3 where id=$1`, [p.id, ingredientCost, total]);
  if (p.meal_plan_id) {
    await q.query(`update meal_plans set status='preparing' where id=$1 and org_id=$2`,
      [p.meal_plan_id, orgId]);
  }
  await audit(q, orgId, userId, 'meal.issue', 'meal', p.id, { name: p.name, ingredient_cost: ingredientCost });
  return { id: p.id, duplicate: false, ingredient_cost: ingredientCost, total_cost: total };
}

// ---------- Complete meal ----------

export async function completeMeal(
  q: Queryable, orgId: string, userId: string | null, mealId: string,
  p: {
    actual_servings?: number | null;
    returns?: { item_id: string; qty: number; unit_cost?: number }[];
    waste_qty?: number | null;
    waste_cost?: number | null;
    cooking_expense?: number | null;
    status?: string;
  }
) {
  const m = await q.query(`select * from meals where id=$1 and org_id=$2 for update`, [mealId, orgId]);
  const meal = m.rows[0];
  if (!meal) throw new Error('not_found');
  if (meal.status === 'completed' && !p.returns?.length) {
    return { id: mealId, status: 'completed', duplicate: true };
  }

  // Return unused ingredients to stock.
  let returnedValue = 0;
  for (const ret of p.returns ?? []) {
    const qty = Number(ret.qty);
    if (!(qty > 0)) continue;
    const wh = meal.warehouse_id ?? await defaultWh(q, orgId);
    let unitCost = ret.unit_cost != null ? Number(ret.unit_cost) : NaN;
    if (!Number.isFinite(unitCost)) {
      const cons = await q.query(
        `select unit_cost from meal_consumptions where meal_id=$1 and item_id=$2 order by id limit 1`,
        [mealId, ret.item_id]);
      unitCost = cons.rows[0] ? Number(cons.rows[0].unit_cost) : await avgCostOf(q, ret.item_id, wh);
    }
    const mv = await applyMovement(q, {
      id: crypto.randomUUID(), orgId, itemId: ret.item_id,
      warehouseId: wh,
      type: 'return', qty, unitCost, refType: 'meal_return', refId: mealId, userId,
    });
    await returnToBatches(q, orgId, ret.item_id, wh, qty, unitCost);
    await q.query(
      `insert into meal_returns(meal_id,item_id,qty,unit_cost,stock_movement_id)
       values($1,$2,$3,$4,$5)`, [mealId, ret.item_id, qty, unitCost, mv.movementId]);
    returnedValue += qty * unitCost;
  }
  returnedValue = Math.round(returnedValue * 100) / 100;

  const ingredientCost = Math.max(0, Math.round((Number(meal.ingredient_cost) - returnedValue) * 100) / 100);
  const cooking = p.cooking_expense != null ? Number(p.cooking_expense) : Number(meal.cooking_expense);
  const total = Math.round((ingredientCost + cooking) * 100) / 100;
  const served = p.actual_servings ?? meal.actual_servings;

  await q.query(
    `update meals set status='completed', actual_servings=$2, cooking_expense=$3,
       ingredient_cost=$4, total_cost=$5, waste_qty=$6, waste_cost=$7,
       completed_by=$8, completed_at=now() where id=$1`,
    [mealId, served ?? null, cooking, ingredientCost, total,
     p.waste_qty ?? meal.waste_qty, p.waste_cost ?? meal.waste_cost, userId]);
  await q.query(`update meal_plans set status='completed' where id=$1`, [meal.meal_plan_id]);
  await audit(q, orgId, userId, 'meal.complete', 'meal', mealId,
    { actual_servings: served, total_cost: total, returned_value: returnedValue });
  return {
    id: mealId, status: 'completed', duplicate: false,
    ingredient_cost: ingredientCost, total_cost: total,
    cost_per_person: served ? Math.round((total / Number(served)) * 100) / 100 : null,
  };
}

async function defaultWh(q: Queryable, orgId: string): Promise<string> {
  const r = await q.query(
    `select id from warehouses where org_id=$1 and is_active order by created_at limit 1`, [orgId]);
  if (!r.rowCount) throw new Error('no_warehouse');
  return r.rows[0].id;
}
