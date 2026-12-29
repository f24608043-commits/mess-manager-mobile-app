import * as db from './db';
import { randomUUID } from 'expo-crypto';

export async function handleRemoteUpdate(event: string, data: any) {
  switch (event) {
    case 'item:create':
    case 'item:update':
      await handleItemUpdate(data);
      break;
    case 'item:delete':
      await handleItemDelete(data);
      break;
    case 'receipt:create':
    case 'receipt:update':
      await handleReceiptUpdate(data);
      break;
    case 'receipt:delete':
      await handleReceiptDelete(data);
      break;
    case 'issue:create':
    case 'issue:update':
      await handleIssueUpdate(data);
      break;
    case 'issue:delete':
      await handleIssueDelete(data);
      break;
    case 'meal:create':
    case 'meal:update':
      await handleMealUpdate(data);
      break;
    case 'meal:delete':
      await handleMealDelete(data);
      break;
    case 'note:create':
    case 'note:update':
      await handleNoteUpdate(data);
      break;
    case 'note:delete':
      await handleNoteDelete(data);
      break;
    case 'weekly_menu_template:create':
    case 'weekly_menu_template:update':
      await handleWeeklyTemplateUpdate(data);
      break;
    case 'weekly_menu_template:delete':
      await handleWeeklyTemplateDelete(data);
      break;
    case 'weekly_menu_template_meal:create':
    case 'weekly_menu_template_meal:update':
      await handleWeeklyTemplateMealUpdate(data);
      break;
    case 'weekly_menu_template_meal:delete':
      await handleWeeklyTemplateMealDelete(data);
      break;
    case 'weekly_menu_template_dish:create':
    case 'weekly_menu_template_dish:update':
      await handleWeeklyTemplateDishUpdate(data);
      break;
    case 'weekly_menu_template_dish:delete':
      await handleWeeklyTemplateDishDelete(data);
      break;
    case 'meal_plan_override:create':
    case 'meal_plan_override:update':
      await handleMealPlanOverrideUpdate(data);
      break;
    case 'meal_plan_override:delete':
      await handleMealPlanOverrideDelete(data);
      break;
    default:
      console.log('Unknown sync event:', event);
  }
}

async function handleItemUpdate(data: any) {
  const existing = await db.get<any>('select id from items where id=?', [data.id]);
  if (existing) {
    await db.exec(`
      update items set name=?, name_ur=?, category_id=?, unit_id=?, min_stock=?,
      preferred_stock=?, storage_location=?, expiry_date=?, notes=?,
      pack_factor=?, pack_label=?, image_uri=?, is_active=?, updated_at=datetime('now') where id=?
    `, [data.name, data.name_ur, data.category_id, data.unit_id, data.min_stock,
       data.preferred_stock, data.storage_location, data.expiry_date, data.notes,
       data.pack_factor, data.pack_label, data.image_uri, data.is_active, data.id]);
  } else {
    await db.exec(`
      insert into items (id, name, name_ur, category_id, unit_id, min_stock, preferred_stock,
      storage_location, expiry_date, notes, pack_factor, pack_label, image_uri, is_active, created_at, updated_at)
      values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
    `, [data.id, data.name, data.name_ur, data.category_id, data.unit_id, data.min_stock,
       data.preferred_stock, data.storage_location, data.expiry_date, data.notes,
       data.pack_factor, data.pack_label, data.image_uri, data.is_active]);
  }
}

async function handleItemDelete(data: any) {
  await db.exec('delete from items where id=?', [data.id]);
}

async function handleReceiptUpdate(data: any) {
  const existing = await db.get<any>('select id from receipts where id=?', [data.id]);
  if (existing) {
    // For simplicity, delete and recreate
    await db.exec('delete from receipt_items where receipt_id=?', [data.id]);
    await db.exec('delete from stock_movements where ref_type=? and ref_id=?', ['receipt', data.id]);
    
    await db.exec(`
      update receipts set receipt_no=?, received_from=?, receipt_type=?,
      received_at=?, notes=?, updated_at=datetime('now') where id=?
    `, [data.receipt_no, data.received_from, data.receipt_type, data.received_at, data.notes, data.id]);
    
    for (const item of data.items || []) {
      await db.exec('insert into receipt_items(id,receipt_id,item_id,qty) values(?,?,?,?)',
        [randomUUID(), data.id, item.item_id, item.qty]);
      await db.insertMovement({
        item_id: item.item_id,
        warehouse_id: item.warehouse_id || 'wh-main',
        type: 'receive',
        qty: item.qty,
        ref_type: 'receipt',
        ref_id: data.id,
        occurred_at: data.received_at
      });
    }
  } else {
    await db.exec(`
      insert into receipts(id,receipt_no,received_from,receipt_type,received_at,notes,created_at,updated_at)
      values (?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
    `, [data.id, data.receipt_no, data.received_from, data.receipt_type, data.received_at, data.notes]);
    
    for (const item of data.items || []) {
      await db.exec('insert into receipt_items(id,receipt_id,item_id,qty) values(?,?,?,?)',
        [randomUUID(), data.id, item.item_id, item.qty]);
      await db.insertMovement({
        item_id: item.item_id,
        warehouse_id: item.warehouse_id || 'wh-main',
        type: 'receive',
        qty: item.qty,
        ref_type: 'receipt',
        ref_id: data.id,
        occurred_at: data.received_at
      });
    }
  }
}

async function handleReceiptDelete(data: any) {
  await db.exec('delete from receipt_items where receipt_id=?', [data.id]);
  await db.exec('delete from stock_movements where ref_type=? and ref_id=?', ['receipt', data.id]);
  await db.exec('delete from receipts where id=?', [data.id]);
}

async function handleIssueUpdate(data: any) {
  const existing = await db.get<any>('select id from stock_issues where id=?', [data.id]);
  if (existing) {
    await db.exec('delete from stock_issue_items where issue_id=?', [data.id]);
    await db.exec('delete from stock_movements where ref_type=? and ref_id=?', ['issue', data.id]);
    
    await db.exec(`
      update stock_issues set warehouse_id=?, purpose=?, issued_to=?, issued_by=?,
      issued_at=?, note=?, updated_at=datetime('now') where id=?
    `, [data.warehouse_id, data.purpose, data.issued_to, data.issued_by, data.issued_at, data.note, data.id]);
    
    for (const item of data.items || []) {
      await db.exec('insert into stock_issue_items(id,issue_id,item_id,qty) values(?,?,?,?)',
        [randomUUID(), data.id, item.item_id, item.qty]);
      await db.insertMovement({
        item_id: item.item_id,
        warehouse_id: data.warehouse_id || 'wh-main',
        type: 'issue',
        qty: item.qty,
        ref_type: 'issue',
        ref_id: data.id,
        occurred_at: data.issued_at
      });
    }
  } else {
    await db.exec(`
      insert into stock_issues(id,warehouse_id,purpose,issued_to,issued_by,issued_at,note,created_at,updated_at)
      values (?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
    `, [data.id, data.warehouse_id, data.purpose, data.issued_to, data.issued_by, data.issued_at, data.note]);
    
    for (const item of data.items || []) {
      await db.exec('insert into stock_issue_items(id,issue_id,item_id,qty) values(?,?,?,?)',
        [randomUUID(), data.id, item.item_id, item.qty]);
      await db.insertMovement({
        item_id: item.item_id,
        warehouse_id: data.warehouse_id || 'wh-main',
        type: 'issue',
        qty: item.qty,
        ref_type: 'issue',
        ref_id: data.id,
        occurred_at: data.issued_at
      });
    }
  }
}

async function handleIssueDelete(data: any) {
  await db.exec('delete from stock_issue_items where issue_id=?', [data.id]);
  await db.exec('delete from stock_movements where ref_type=? and ref_id=?', ['issue', data.id]);
  await db.exec('delete from stock_issues where id=?', [data.id]);
}

async function handleMealUpdate(data: any) {
  const existing = await db.get<any>('select id from meals where id=?', [data.id]);
  if (existing) {
    await db.exec(`
      update meals set meal_plan_id=?, name=?, meal_date=?, meal_type=?, planned_servings=?,
      actual_servings=?, status=?, cook_name=?, notes=?, updated_at=datetime('now') where id=?
    `, [data.meal_plan_id, data.name, data.meal_date, data.meal_type, data.planned_servings,
       data.actual_servings, data.status, data.cook_name, data.notes, data.id]);
  } else {
    await db.exec(`
      insert into meals(id,meal_plan_id,name,meal_date,meal_type,planned_servings,actual_servings,status,cook_name,notes,created_at,updated_at)
      values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
    `, [data.id, data.meal_plan_id, data.name, data.meal_date, data.meal_type, data.planned_servings,
       data.actual_servings, data.status, data.cook_name, data.notes]);
  }
}

async function handleMealDelete(data: any) {
  await db.exec('delete from meals where id=?', [data.id]);
}

async function handleNoteUpdate(data: any) {
  const existing = await db.get<any>('select id from notes where id=?', [data.id]);
  if (existing) {
    await db.exec(`
      update notes set title=?, body=?, category=?, priority=?, pinned=?, done=?,
      item_id=?, ref_type=?, ref_id=?, reminder_at=?, photo_uri=?, updated_at=datetime('now') where id=?
    `, [data.title, data.body, data.category, data.priority, data.pinned, data.done,
       data.item_id, data.ref_type, data.ref_id, data.reminder_at, data.photo_uri, data.id]);
  } else {
    await db.exec(`
      insert into notes(id,title,body,category,priority,done,item_id,ref_type,ref_id,reminder_at,photo_uri,created_at,updated_at)
      values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
    `, [data.id, data.title, data.body, data.category, data.priority, data.done,
       data.item_id, data.ref_type, data.ref_id, data.reminder_at, data.photo_uri]);
  }
}

async function handleNoteDelete(data: any) {
  await db.exec('delete from notes where id=?', [data.id]);
}

async function handleWeeklyTemplateUpdate(data: any) {
  const existing = await db.get<any>('select id from weekly_menu_templates where id=?', [data.id]);
  if (existing) {
    await db.exec(`
      update weekly_menu_templates set name=?, is_active=?, updated_at=datetime('now') where id=?
    `, [data.name, data.is_active ?? 1, data.id]);
  } else {
    await db.exec(`
      insert into weekly_menu_templates(id,name,is_active,created_at,updated_at)
      values (?, ?, ?, datetime('now'), datetime('now'))
    `, [data.id, data.name, data.is_active ?? 1]);
  }
}

async function handleWeeklyTemplateDelete(data: any) {
  await db.exec('delete from weekly_menu_templates where id=?', [data.id]);
}

async function handleWeeklyTemplateMealUpdate(data: any) {
  const existing = await db.get<any>('select id from weekly_menu_template_meals where id=?', [data.id]);
  if (existing) {
    await db.exec(`
      update weekly_menu_template_meals set template_id=?, day_of_week=?, meal_type=?, expected_people=?, notes=?, updated_at=datetime('now') where id=?
    `, [data.template_id, data.day_of_week, data.meal_type, data.expected_people, data.notes, data.id]);
  } else {
    await db.exec(`
      insert into weekly_menu_template_meals(id,template_id,day_of_week,meal_type,expected_people,notes,created_at,updated_at)
      values (?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
    `, [data.id, data.template_id, data.day_of_week, data.meal_type, data.expected_people, data.notes]);
  }
}

async function handleWeeklyTemplateMealDelete(data: any) {
  await db.exec('delete from weekly_menu_template_meals where id=?', [data.id]);
}

async function handleWeeklyTemplateDishUpdate(data: any) {
  const existing = await db.get<any>('select id from weekly_menu_template_dishes where id=?', [data.id]);
  if (existing) {
    await db.exec(`
      update weekly_menu_template_dishes set template_meal_id=?, recipe_id=?, custom_name=?, sort_order=?, updated_at=datetime('now') where id=?
    `, [data.template_meal_id, data.recipe_id, data.custom_name, data.sort_order, data.id]);
  } else {
    await db.exec(`
      insert into weekly_menu_template_dishes(id,template_meal_id,recipe_id,custom_name,sort_order,created_at,updated_at)
      values (?, ?, ?, ?, ?, datetime('now'), datetime('now'))
    `, [data.id, data.template_meal_id, data.recipe_id, data.custom_name, data.sort_order]);
  }
}

async function handleWeeklyTemplateDishDelete(data: any) {
  await db.exec('delete from weekly_menu_template_dishes where id=?', [data.id]);
}

async function handleMealPlanOverrideUpdate(data: any) {
  const existing = await db.get<any>('select id from meal_plan_overrides where id=?', [data.id]);
  if (existing) {
    await db.exec(`
      update meal_plan_overrides set mess_code=?, meal_date=?, meal_type=?, is_override=?, notes=?, updated_at=datetime('now') where id=?
    `, [data.mess_code, data.meal_date, data.meal_type, data.is_override, data.notes, data.id]);
  } else {
    await db.exec(`
      insert into meal_plan_overrides(id,mess_code,meal_date,meal_type,is_override,notes,created_at,updated_at)
      values (?, ?, ?, ?, ?, ?, ?, ?)
    `, [data.id, data.mess_code, data.meal_date, data.meal_type, data.is_override, data.notes, data.created_at, data.updated_at]);
  }
}

async function handleMealPlanOverrideDelete(data: any) {
  await db.exec('delete from meal_plan_overrides where id=?', [data.id]);
}
