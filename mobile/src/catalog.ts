import { all, get } from './db';
import { num } from './theme';

export interface ItemRow {
  id: string; name: string; name_ur?: string | null; category_id?: string | null;
  unit_id?: string | null; min_stock?: number; storage_location?: string | null;
  warehouse_id?: string | null; tracks_expiry?: number; is_active?: number;
  category_name?: string | null; unit_code?: string | null; unit_name?: string | null;
  qty?: number; total_qty?: number; avg_cost?: number; stock_value?: number;
  status?: 'ok' | 'low' | 'out';
}

export async function listItems(opts: { q?: string; category_id?: string } = {}): Promise<ItemRow[]> {
  const params: any[] = [];
  let where = `where i.is_active = 1`;
  if (opts.q) { where += ` and (i.name like ? or ifnull(i.name_ur,'') like ?)`; params.push(`%${opts.q}%`, `%${opts.q}%`); }
  if (opts.category_id) { where += ` and i.category_id = ?`; params.push(opts.category_id); }
  return all<ItemRow>(
    `select i.*,
       (select coalesce(sum(sb.qty),0) from stock_balances sb where sb.item_id=i.id) as total_qty,
       (select coalesce(sum(sb.qty*sb.avg_cost),0) from stock_balances sb where sb.item_id=i.id) as stock_value,
       c.name as category_name, u.code as unit_code, u.name as unit_name
     from items i
     left join categories c on c.id = i.category_id
     left join units u on u.id = i.unit_id
     ${where} order by i.name`, params);
}

export async function itemBalances(itemId: string) {
  return all<any>(
    `select sb.*, w.name as warehouse_name, u.code as unit_code
     from stock_balances sb
     join warehouses w on w.id = sb.warehouse_id
     left join items i on i.id = sb.item_id
     left join units u on u.id = i.unit_id
     where sb.item_id = ? order by w.name`, [itemId]);
}

export async function itemMovements(itemId: string, limit = 100) {
  return all<any>(
    `select m.*, w.name as warehouse_name from stock_movements m
     left join warehouses w on w.id = m.warehouse_id
     where m.item_id = ? order by m.occurred_at desc limit ?`, [itemId, limit]);
}

export async function listWarehouses(activeOnly = true) {
  return all<any>(`select * from warehouses ${activeOnly ? 'where is_active=1' : ''} order by name`);
}
export async function defaultWarehouseId(): Promise<string | null> {
  const w = await get<any>(`select id from warehouses where is_active=1 order by created_at limit 1`);
  return w?.id ?? null;
}
export async function listCategories(type = 'item') {
  return all<any>(`select * from categories where type=? order by name`, [type]);
}
export async function listUnits() {
  return all<any>(`select * from units order by code`);
}
export async function listSuppliers() {
  return all<any>(`select * from suppliers where is_active=1 order by name`);
}
export async function listRecipes() {
  const recipes = await all<any>(`select * from recipes where is_active=1 order by name`);
  const ings = await all<any>(`select * from recipe_ingredients`);
  return recipes.map(r => ({
    ...r,
    ingredients: ings.filter(i => i.recipe_id === r.id)
      .map(i => ({ ...i, item_name: undefined as any })),
  }));
}
export async function recipeWithItems(recipeId: string) {
  const r = await get<any>(`select * from recipes where id=?`, [recipeId]);
  const ings = await all<any>(`select ri.*, i.name as item_name, i.name_ur as item_name_ur, u.code as unit_code
    from recipe_ingredients ri join items i on i.id=ri.item_id left join units u on u.id=i.unit_id
    where ri.recipe_id=?`, [recipeId]);
  return r ? { ...r, ingredients: ings } : null;
}
export async function stockStatus(item: ItemRow): Promise<'ok' | 'low' | 'out'> {
  const qtyN = num(item.total_qty ?? item.qty ?? 0);
  const min = num(item.min_stock ?? 0);
  if (qtyN <= 0) return 'out';
  if (min > 0 && qtyN <= min) return 'low';
  return 'ok';
}
