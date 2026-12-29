// ============================================================================
// Sync Outbox - Query functions for sync operations
// ============================================================================

import { getDb } from './db';
import { repairPayload } from './sync/syncSchema';

/**
 * Get pending sync operations from outbox
 */
export async function getPendingSyncOps(messCode: string) {
  try {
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
  } catch (e) {
    console.log('Sync outbox: Database not initialized, returning empty ops');
    return [];
  }
}

/**
 * Mark sync operation as synced
 */
export async function markSynced(opId: string) {
  try {
    const db = getDb();
    await db.runAsync(`UPDATE sync_outbox SET synced_at = datetime('now') WHERE id = ?`, [opId]);
  } catch (e) {
    console.log('Sync outbox: Database not initialized, skipping markSynced');
  }
}

/**
 * Clear synced operations older than 7 days
 */
export async function cleanupSyncOutbox() {
  try {
    const db = getDb();
    const sql = `DELETE FROM sync_outbox WHERE synced_at IS NOT NULL AND datetime(synced_at) < datetime('now', '-7 days')`;
    await db.execAsync(sql);
  } catch (e) {
    console.log('Sync outbox: Database not initialized, skipping cleanup');
  }
}

/**
 * Clear all pending sync operations (for recovery from stuck sync)
 */
export async function clearPendingSyncOps(messCode: string) {
  try {
    const db = getDb();
    const result = await db.runAsync(`DELETE FROM sync_outbox WHERE mess_code = ? AND synced_at IS NULL`, [messCode]);
    console.log(`Sync outbox: cleared ${result.changes} pending operations for mess ${messCode}`);
    return result.changes;
  } catch (e) {
    console.log('Sync outbox: Database not initialized, skipping clear');
    return 0;
  }
}

/**
 * Get detailed info about pending sync operations for debugging
 */
export async function getPendingSyncOpsDetails(messCode: string) {
  try {
    const db = getDb();
    const ops = await db.getAllAsync<{
      id: string;
      table_name: string;
      operation: string;
      record_id: string;
      data: string;
      created_at: string;
    }>(
      `SELECT id, table_name, operation, record_id, data, created_at FROM sync_outbox 
       WHERE mess_code = ? AND synced_at IS NULL 
       ORDER BY created_at ASC`,
      [messCode]
    );
    
    // Group by table and count
    const byTable: Record<string, number> = {};
    ops.forEach(op => {
      byTable[op.table_name] = (byTable[op.table_name] || 0) + 1;
    });
    
    // Sample first few operations to see data structure
    const samples = ops.slice(0, 5).map(op => ({
      table: op.table_name,
      operation: op.operation,
      record_id: op.record_id,
      data_keys: op.data ? Object.keys(JSON.parse(op.data)) : [],
    }));
    
    return {
      total: ops.length,
      byTable,
      samples,
    };
  } catch (e) {
    console.log('Sync outbox: Database not initialized, returning empty');
    return { total: 0, byTable: {}, samples: [] };
  }
}

/**
 * Repair stuck operations by updating their payloads to match current schema
 * Returns number of operations repaired
 */
export async function repairStuckOperations(messCode: string): Promise<number> {
  try {
    const db = getDb();
    const ops = await db.getAllAsync<{
      id: string;
      table_name: string;
      data: string;
    }>(
      `SELECT id, table_name, data FROM sync_outbox 
       WHERE mess_code = ? AND synced_at IS NULL`,
      [messCode]
    );
    
    let repaired = 0;
    for (const op of ops) {
      try {
        const parsed = JSON.parse(op.data);
        const repairedPayload = repairPayload(op.table_name, parsed);
        const repairedJson = JSON.stringify(repairedPayload);
        
        // Only update if payload changed
        if (repairedJson !== op.data) {
          await db.runAsync(
            `UPDATE sync_outbox SET data = ? WHERE id = ?`,
            [repairedJson, op.id]
          );
          repaired++;
          console.log(`Sync outbox: repaired operation ${op.id} for table ${op.table_name}`);
        }
      } catch (e) {
        console.error(`Sync outbox: failed to repair operation ${op.id}:`, e);
      }
    }
    
    console.log(`Sync outbox: repaired ${repaired} of ${ops.length} operations`);
    return repaired;
  } catch (e) {
    console.log('Sync outbox: Database not initialized, skipping repair');
    return 0;
  }
}
