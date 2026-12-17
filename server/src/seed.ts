import 'dotenv/config';
import { pool, tx } from './db.js';
import { hashPassword } from './auth.js';
import { applyMovement } from './lib/stock.js';

/**
 * Seed demo data. Safe to re-run: skips if an organization already exists
 * unless SEED_FORCE=1.
 */
async function main() {
  const force = process.env.SEED_FORCE === '1';
  const existing = await pool.query(`select id from organizations limit 1`);
  if (existing.rowCount && !force) {
    console.log('database already seeded — set SEED_FORCE=1 to reseed');
    await pool.end();
    return;
  }
  // To reseed from scratch: stop the server and delete server/.pglite-data, then migrate+seed.

  await tx(async c => {
    const org = await c.query(
      `insert into organizations(name, currency, locale, settings)
       values('Demo Central Mess','PKR','en','{"mess_name":"Demo Central Mess"}') returning id`);
    const orgId = org.rows[0].id as string;

    // users
    const users: [string, string, string, string][] = [
      ['admin', 'admin123', 'Admin User', 'admin'],
      ['storekeeper', 'store123', 'Store Keeper', 'storekeeper'],
      ['cook', 'cook123', 'Head Cook', 'cook'],
      ['accountant', 'acc123', 'Accountant', 'accountant'],
    ];
    for (const [username, pw, name, role] of users) {
      await c.query(
        `insert into users(org_id,username,password_hash,display_name,role)
         values($1,$2,$3,$4,$5)`,
        [orgId, username, await hashPassword(pw), name, role]);
    }

    // units (global, org_id null)
    const unitDefs: [string, string, string, string | null, number | null][] = [
      ['kg', 'Kilogram', 'کلوگرام', null, null],
      ['g', 'Gram', 'گرام', 'kg', 0.001],
      ['l', 'Litre', 'لیٹر', null, null],
      ['ml', 'Millilitre', 'ملی لیٹر', 'l', 0.001],
      ['pcs', 'Pieces', 'عدد', null, null],
      ['dozen', 'Dozen', 'درجن', 'pcs', 12],
      ['pkt', 'Packet', 'پیکٹ', null, null],
      ['bag', 'Bag (50kg)', 'بوری', 'kg', 50],
      ['carton', 'Carton', 'کارٹن', null, null],
    ];
    const unitId: Record<string, string> = {};
    for (const [code, name, nameUr, base, factor] of unitDefs) {
      const r = await c.query(
        `insert into units(org_id,code,name,name_ur,base_unit,conversion_factor)
         values(null,$1,$2,$3,$4,$5) returning id`, [code, name, nameUr, base, factor]);
      unitId[code] = r.rows[0].id;
    }

    // categories
    const catDefs: [string, string, string | null][] = [
      ['Grains', 'اناج', null], ['Pulses', 'دالیں', null], ['Spices', 'مصالحے', null],
      ['Oil & Ghee', 'تیل اور گھی', null], ['Vegetables', 'سبزیاں', null],
      ['Groceries', 'گروسری', null], ['Meat & Poultry', 'گوشت اور پولٹری', null],
      ['Dairy', 'دودھ Gatthi', null],
    ];
    const catId: Record<string, string> = {};
    for (const [name, nameUr] of catDefs) {
      const r = await c.query(
        `insert into categories(org_id,type,name,name_ur) values($1,'item',$2,$3) returning id`,
        [orgId, name, nameUr]);
      catId[name] = r.rows[0].id;
    }
    const expCats: [string, string][] = [
      ['Gas', 'گیس'], ['Electricity', 'بجلی'], ['Water', 'پانی'],
      ['Staff Salaries', 'تنخواہیں'], ['Transport', 'نلک conveyance'],
      ['Cleaning', 'صفائی'], ['Maintenance', 'مرمت'], ['Other', 'دیگر'],
    ];
    for (const [name, nameUr] of expCats) {
      await c.query(
        `insert into categories(org_id,type,name,name_ur) values($1,'expense',$2,$3)`,
        [orgId, name, nameUr]);
    }

    // warehouses
    const wh1 = await c.query(
      `insert into warehouses(org_id,name,name_ur,type) values($1,'Main Store','مین اسٹور','store') returning id`, [orgId]);
    const whMain = wh1.rows[0].id as string;
    await c.query(
      `insert into warehouses(org_id,name,name_ur,type) values($1,'Kitchen Store','کچن اسٹور','kitchen')`, [orgId]);

    // suppliers
    const supDefs = [
      ['Ahmed Grocery Traders', '0300-1234567', 'Main Bazaar'],
      ['Central Wholesale', '0321-7654321', 'Industrial Area'],
      ['Fresh Vegetable Market', '0333-5551234', 'Sabzi Mandi'],
      ['City Gas Supplier', '042-1112233', 'Gas Plant'],
    ];
    const supId: Record<string, string> = {};
    for (const [name, phone, address] of supDefs) {
      const r = await c.query(
        `insert into suppliers(org_id,name,phone,address) values($1,$2,$3,$4) returning id`,
        [orgId, name, phone, address]);
      supId[name] = r.rows[0].id;
    }

    // items: [name, nameUr, category, unit, minStock]
    const itemDefs: [string, string, string, string, number, boolean][] = [
      ['Basmati Rice', 'باسمتی چاول', 'Grains', 'kg', 50, false],
      ['Wheat Flour', 'آٹا', 'Grains', 'kg', 40, false],
      ['Cooking Oil', 'ککنگ آئل', 'Oil & Ghee', 'l', 15, false],
      ['Ghee', 'گھی', 'Oil & Ghee', 'kg', 10, false],
      ['Masoor Daal', 'مسور دال', 'Pulses', 'kg', 20, false],
      ['Chana Daal', 'چنا دال', 'Pulses', 'kg', 15, false],
      ['Sugar', 'چینی', 'Groceries', 'kg', 25, false],
      ['Tea', 'چائے پتی', 'Groceries', 'kg', 5, false],
      ['Salt', 'نمک', 'Spices', 'kg', 5, false],
      ['Red Chilli Powder', 'لال مرچ', 'Spices', 'kg', 3, false],
      ['Turmeric', 'ہلدی', 'Spices', 'kg', 3, false],
      ['Garam Masala', 'گرم مصالحہ', 'Spices', 'kg', 2, false],
      ['Chicken', 'چکن', 'Meat & Poultry', 'kg', 30, false],
      ['Onion', 'پیاز', 'Vegetables', 'kg', 20, true],
      ['Tomato', 'ٹماٹر', 'Vegetables', 'kg', 15, true],
      ['Potato', 'آلو', 'Vegetables', 'kg', 20, true],
    ];
    const itemId: Record<string, string> = {};
    for (const [name, nameUr, cat, unit, min, expiry] of itemDefs) {
      const r = await c.query(
        `insert into items(org_id,name,name_ur,category_id,unit_id,min_stock,warehouse_id,tracks_expiry)
         values($1,$2,$3,$4,$5,$6,$7,$8) returning id`,
        [orgId, name, nameUr, catId[cat], unitId[unit], min, whMain, expiry]);
      itemId[name] = r.rows[0].id;
    }

    // opening stock via 'opening' movements (keeps ledger consistent)
    const opening: [string, number, number][] = [
      ['Basmati Rice', 250, 280], ['Wheat Flour', 180, 110], ['Cooking Oil', 8, 520],
      ['Ghee', 12, 980], ['Masoor Daal', 45, 290], ['Chana Daal', 30, 310],
      ['Sugar', 0, 155], ['Tea', 2, 1800], ['Salt', 8, 60],
      ['Red Chilli Powder', 4, 450], ['Turmeric', 4, 500], ['Garam Masala', 3, 900],
      ['Chicken', 10, 650], ['Onion', 25, 80], ['Tomato', 12, 90], ['Potato', 30, 70],
    ];
    for (const [name, qty, cost] of opening) {
      if (qty <= 0) continue;
      await applyMovement(c, {
        id: crypto.randomUUID(), orgId, itemId: itemId[name], warehouseId: whMain,
        type: 'opening', qty, unitCost: cost, refType: 'opening', note: 'Opening stock',
        occurredAt: new Date(Date.now() - 30 * 86400000).toISOString(),
      });
    }

    // recipes: [name, nameUr, mealType, baseServings, [[item, qty]]]
    const recipeDefs: [string, string, string, number, [string, number][]][] = [
      ['Chicken Pulao', 'چکن بریانی', 'lunch', 100, [
        ['Basmati Rice', 12], ['Chicken', 15], ['Cooking Oil', 3],
        ['Onion', 4], ['Tomato', 3], ['Salt', 0.5], ['Garam Masala', 0.5],
      ]],
      ['Daal Chawal', 'دال چاول', 'lunch', 100, [
        ['Basmati Rice', 10], ['Masoor Daal', 4], ['Cooking Oil', 2],
        ['Onion', 2], ['Tomato', 2], ['Salt', 0.4], ['Turmeric', 0.2],
      ]],
      ['Chicken Karahi', 'چکن کڑاہی', 'dinner', 100, [
        ['Chicken', 18], ['Cooking Oil', 3], ['Onion', 5],
        ['Tomato', 4], ['Salt', 0.5], ['Red Chilli Powder', 0.3], ['Garam Masala', 0.4],
      ]],
      ['Paratha & Chana', 'پراٹھہ اور چنا', 'breakfast', 100, [
        ['Wheat Flour', 8], ['Cooking Oil', 4], ['Chana Daal', 5],
        ['Onion', 2], ['Salt', 0.3], ['Turmeric', 0.2],
      ]],
      ['Daal & Roti', 'دال اور روٹی', 'dinner', 100, [
        ['Wheat Flour', 9], ['Masoor Daal', 3.5], ['Cooking Oil', 1.5],
        ['Onion', 1.5], ['Salt', 0.3], ['Turmeric', 0.15],
      ]],
      ['Tea', 'چائے', 'tea', 100, [
        ['Tea', 0.3], ['Sugar', 1.5], ['Milk', 0],
      ]],
    ];
    for (const [name, nameUr, mealType, base, ings] of recipeDefs) {
      const r = await c.query(
        `insert into recipes(org_id,name,name_ur,meal_type,base_servings) values($1,$2,$3,$4,$5) returning id`,
        [orgId, name, nameUr, mealType, base]);
      for (const [itemName, qty] of ings) {
        if (!itemId[itemName] || qty <= 0) continue;
        await c.query(
          `insert into recipe_ingredients(recipe_id,item_id,qty) values($1,$2,$3)`,
          [r.rows[0].id, itemId[itemName], qty]);
      }
    }

    // monthly budget for current month
    const month = new Date().toISOString().slice(0, 7) + '-01';
    await c.query(
      `insert into budgets(org_id,month,amount) values($1,$2::date,500000)`, [orgId, month]);
  });

  console.log('seed complete');
  console.log('login: admin / admin123  (also storekeeper/store123, cook/cook123, accountant/acc123)');
  await pool.end();
}

await main().catch(e => { console.error(e); process.exit(1); });
