// ============================================================================
// Sync Outbox - SQLite triggers for automatic change tracking
// ============================================================================

import * as SQLite from 'expo-sqlite';
import { getDb } from './db';

/**
 * Drop all sync triggers (used before recreating or during pull)
 */
export async function dropSyncTriggers() {
  const db = getDb();
  const tables = [
    'categories', 'units', 'warehouses', 'items', 'recipes', 'recipe_ingredients',
    'meal_plans', 'meal_plan_dishes', 'weekly_menu_templates',
    'weekly_menu_template_meals', 'weekly_menu_template_dishes',
    'meal_plan_overrides', 'stock_movements', 'receipts', 'stock_issues',
    'meals', 'receipt_items', 'stock_issue_items', 'meal_dishes',
    'meal_consumptions', 'meal_returns', 'wastage', 'stock_adjustments',
    'stock_transfers', 'notes'
  ];

  for (const table of tables) {
    await db.execAsync(`DROP TRIGGER IF EXISTS sync_outbox_${table}_insert`);
    await db.execAsync(`DROP TRIGGER IF EXISTS sync_outbox_${table}_update`);
    await db.execAsync(`DROP TRIGGER IF EXISTS sync_outbox_${table}_delete`);
  }
}

/**
 * Create the sync_outbox table and triggers for all synced tables
 * This ensures every insert/update/delete is automatically queued for sync
 */
export async function initSyncOutbox() {
  const db = getDb();

  // Create outbox table
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS sync_outbox (
      id TEXT PRIMARY KEY,
      table_name TEXT NOT NULL,
      operation TEXT NOT NULL,
      record_id TEXT NOT NULL,
      mess_code TEXT NOT NULL,
      data TEXT,
      created_at TEXT NOT NULL,
      synced_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_sync_outbox_synced ON sync_outbox(synced_at);
  `);

  // Drop existing triggers first (idempotent)
  await dropSyncTriggers();

  // Create trigger function for outbox
  await db.execAsync(`
    CREATE TRIGGER IF NOT EXISTS sync_outbox_insert AFTER INSERT ON items
    BEGIN
      INSERT INTO sync_outbox (id, table_name, operation, record_id, mess_code, data, created_at)
      VALUES (lower(hex(randomblob(16))), 'items', 'create', NEW.id, 
        (SELECT value FROM app_settings WHERE key='mess_code'), 
        json_object('id', NEW.id, 'name', NEW.name, 'category_id', NEW.category_id, 'unit_id', NEW.unit_id),
        datetime('now'));
    END;
  `);

  await db.execAsync(`
    CREATE TRIGGER IF NOT EXISTS sync_outbox_update AFTER UPDATE ON items
    BEGIN
      INSERT INTO sync_outbox (id, table_name, operation, record_id, mess_code, data, created_at)
      VALUES (lower(hex(randomblob(16))), 'items', 'update', NEW.id,
        (SELECT value FROM app_settings WHERE key='mess_code'),
        json_object('id', NEW.id, 'name', NEW.name, 'category_id', NEW.category_id, 'unit_id', NEW.unit_id),
        datetime('now'));
    END;
  `);

  await db.execAsync(`
    CREATE TRIGGER IF NOT EXISTS sync_outbox_delete AFTER DELETE ON items
    BEGIN
      INSERT INTO sync_outbox (id, table_name, operation, record_id, mess_code, data, created_at)
      VALUES (lower(hex(randomblob(16))), 'items', 'delete', OLD.id,
        (SELECT value FROM app_settings WHERE key='mess_code'),
        json_object('id', OLD.id),
        datetime('now'));
    END;
  `);

  // Add triggers for other key tables
  const tables = [
    'categories', 'units', 'warehouses', 'recipes', 'recipe_ingredients',
    'meal_plans', 'meal_plan_dishes', 'weekly_menu_templates',
    'weekly_menu_template_meals', 'weekly_menu_template_dishes',
    'meal_plan_overrides', 'stock_movements', 'receipts', 'stock_issues',
    'meals', 'receipt_items', 'stock_issue_items', 'meal_dishes',
    'meal_consumptions', 'meal_returns', 'wastage', 'stock_adjustments',
    'stock_transfers', 'notes'
  ];

  for (const table of tables) {
    // Get table columns
    const cols = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${table})`);
    const colNames = cols.map(c => c.name).filter(n => n !== 'created_at' && n !== 'updated_at');

    // Insert trigger
    await db.execAsync(`
      CREATE TRIGGER IF NOT EXISTS sync_outbox_${table}_insert AFTER INSERT ON ${table}
      BEGIN
        INSERT INTO sync_outbox (id, table_name, operation, record_id, mess_code, data, created_at)
        VALUES (lower(hex(randomblob(16))), '${table}', 'create', NEW.id,
          (SELECT value FROM app_settings WHERE key='mess_code'),
          json_object(${colNames.map(c => `'${c}', NEW.${c}`).join(', ')}),
          datetime('now'));
      END;
    `);

    // Update trigger
    await db.execAsync(`
      CREATE TRIGGER IF NOT EXISTS sync_outbox_${table}_update AFTER UPDATE ON ${table}
      BEGIN
        INSERT INTO sync_outbox (id, table_name, operation, record_id, mess_code, data, created_at)
        VALUES (lower(hex(randomblob(16))), '${table}', 'update', NEW.id,
          (SELECT value FROM app_settings WHERE key='mess_code'),
          json_object(${colNames.map(c => `'${c}', NEW.${c}`).join(', ')}),
          datetime('now'));
      END;
    `);

    // Delete trigger
    await db.execAsync(`
      CREATE TRIGGER IF NOT EXISTS sync_outbox_${table}_delete AFTER DELETE ON ${table}
      BEGIN
        INSERT INTO sync_outbox (id, table_name, operation, record_id, mess_code, data, created_at)
        VALUES (lower(hex(randomblob(16))), '${table}', 'delete', OLD.id,
          (SELECT value FROM app_settings WHERE key='mess_code'),
          json_object('id', OLD.id),
          datetime('now'));
      END;
    `);
  }
}

/**
 * Get pending sync operations from outbox
 */
export async function getPendingSyncOps(messCode: string) {
  const db = getDb();
  return await db.getAllAsync<{
    id: string;
    table_name: string;
    operation: string;
    record_id: string;
    data: string;
  }>(
    `SELECT id, table_name, operation, record_id, data FROM sync_outbox 
     WHERE mess_code = ? AND synced_at IS NULL 
     ORDER BY created_at ASC`,
    [messCode]
  );
}

/**
 * Mark sync operation as synced
 */
export async function markSynced(opId: string) {
  const db = getDb();
  await db.runAsync(`UPDATE sync_outbox SET synced_at = datetime('now') WHERE id = ?`, [opId]);
}

/**
 * Clear synced operations older than 7 days
 */
export async function cleanupSyncOutbox() {
  const db = getDb();
  const sql = `DELETE FROM sync_outbox WHERE synced_at IS NOT NULL AND datetime(synced_at) < datetime('now', '-7 days')`;
  await db.execAsync(sql);
}
