// Offline-first sync: push the SQLite outbox to Supabase, then pull by server_seq.
import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { randomUUID } from 'expo-crypto';
import { Platform } from 'react-native';
import { supabase } from './supabaseClient';
import { getDb, rebuildStockBalances, dropSyncTriggers, initSyncOutbox, getSyncState, updateSyncState, clearSyncState, logSyncDiagnostic, getRecentSyncDiagnostics, clearOldSyncDiagnostics } from './db';
import { getPendingSyncOps, markSynced, cleanupSyncOutbox, clearPendingSyncOps, getPendingSyncOpsDetails, repairStuckOperations } from './syncOutbox';
import { getUploadColumns, repairPayload, isValidUploadColumn } from './sync/syncSchema';

const LAST_SYNC_KEY = '@last_sync';
const SERVER_SEQ_KEY = '@server_seq';
const IS_SOURCE_DEVICE_KEY = '@is_source_device';
const DEVICE_ID_KEY = '@device_id';
const SYNC_INTERVAL_MS = 30000;
const PAGE = 500;

// Parents before children
const SYNC_TABLES = [
  'categories', 'units', 'warehouses', 'items', 'recipes', 'recipe_ingredients',
  'weekly_menu_templates', 'weekly_menu_template_meals', 'weekly_menu_template_dishes',
  'meal_plans', 'meal_plan_dishes', 'meal_plan_overrides',
  'receipts', 'receipt_items', 'stock_issues', 'stock_issue_items', 'stock_movements',
  'wastage', 'stock_adjustments', 'stock_transfers',
  'meals', 'meal_dishes', 'meal_consumptions', 'meal_returns', 'notes',
];

const STOCK_TABLES = [
  'stock_movements', 'receipts', 'receipt_items', 'stock_issues', 'stock_issue_items',
  'wastage', 'stock_adjustments', 'stock_transfers', 'meal_consumptions', 'meal_returns',
];

// Legacy exclusion list - now replaced by syncSchema registry
// Kept for reference but no longer used in pushLocalChanges
const EXCLUDE_FROM_UPLOAD: Record<string, string[]> = {
  categories: ['org_id', 'parent_id'],
  units: ['org_id'],
  warehouses: ['org_id', 'type'],
  items: ['warehouse_id', 'current_quantity', 'min_threshold'],
  recipes: ['org_id'],
};

// No column renames - Supabase schema matches SQLite exactly
const cloudName = (table: string, col: string) => col;
const localName = (table: string, col: string) => col;

interface SyncStatus {
  isOnline: boolean;
  lastSyncTime: string | null;
  pendingChanges: number;
  lastError: string | null;
}

class SyncService {
  private isOnline = true;
  private messCode = '';
  private lastError: string | null = null;
  private running: Promise<void> | null = null;
  private syncInterval: any = null;
  private printedSchema = false;
  private statusListeners = new Set<(status: SyncStatus) => void>();
  private dataChangeListeners = new Set<() => void>();
  private deviceId: string = '';
  private syncLock = false; // Explicit lock for sync operations

  constructor() {
    NetInfo.addEventListener(state => {
      const wasOnline = this.isOnline;
      this.isOnline = state.isConnected ?? false;
      if (this.isOnline && !wasOnline) this.syncQuietly();
      this.notifyStatus();
    });
    this.initDeviceId();
  }

  private async initDeviceId(): Promise<void> {
    let id = await AsyncStorage.getItem(DEVICE_ID_KEY);
    if (!id) {
      id = await randomUUID();
      await AsyncStorage.setItem(DEVICE_ID_KEY, id);
    }
    this.deviceId = id;
  }

  private async getDeviceId(): Promise<string> {
    if (!this.deviceId) await this.initDeviceId();
    return this.deviceId;
  }

  setMessCode(code: string) {
    this.messCode = code;
    this.stopPeriodicSync();
    this.stopHeartbeat();
    if (code) {
      // Update sync with active mess code
      updateSyncState({ active_mess_code: code }).catch(e => console.error('Failed to update sync state:', e));
      // Sync immediately when mess code is set
      this.syncQuietly();
      // Then sync every 30 seconds
      this.syncInterval = setInterval(() => this.syncQuietly(), SYNC_INTERVAL_MS);
      // Start heartbeat for device tracking
      this.startHeartbeat();
    }
  }

  // Background syncs record the error instead of leaving an unhandled rejection
  private syncQuietly() {
    if (this.messCode && this.isOnline) {
      this.manualSync().catch(e => {
        const msg = e instanceof Error ? e.message : String(e);
        console.log('Background sync failed:', msg);
        this.lastError = msg;
        this.notifyStatus();
      });
    }
  }

  private stopPeriodicSync() {
    if (this.syncInterval) clearInterval(this.syncInterval);
    this.syncInterval = null;
  }

  // Only one sync runs at a time
  manualSync(): Promise<void> {
    if (!this.messCode) {
      console.log('Sync: skipped - no mess code set');
      return Promise.resolve();
    }
    if (!this.isOnline) {
      console.log('Sync: skipped - offline');
      this.lastError = 'Device is offline';
      this.notifyStatus();
      return Promise.resolve();
    }
    if (this.syncLock) {
      console.log('Sync: skipped - sync lock is held');
      return Promise.resolve();
    }
    if (!this.running) {
      this.syncLock = true;
      console.log('Sync: starting manual sync, lock acquired');
      this.running = this.runSync().finally(() => { 
        this.running = null; 
        this.syncLock = false;
        console.log('Sync: lock released');
      });
    } else {
      console.log('Sync: already running, returning existing promise');
    }
    return this.running;
  }

  private async runSync(): Promise<void> {
    if (!this.isOnline) {
      console.log('Sync: aborted - offline');
      return;
    }
    if (!this.messCode) {
      console.log('Sync: aborted - no mess code');
      return;
    }
    
    this.lastError = null;
    const startTime = Date.now();
    const timestamp = new Date().toISOString();
    const runId = randomUUID();
    const deviceId = await this.getDeviceId();
    
    console.log(`Sync: starting at ${timestamp}, messCode=${this.messCode}, runId=${runId}`);
    
    // Record sync attempt
    await updateSyncState({
      last_attempted_sync_at: timestamp,
      last_sync_error: null,
    });
    
    // Log sync start
    await logSyncDiagnostic({
      run_id: runId,
      mess_code: this.messCode,
      device_id: deviceId,
      stage: 'SYNC_START',
      status: 'STARTED',
      details: `Starting sync at ${timestamp}`,
    });
    
    try {
      await logSyncDiagnostic({
        run_id: runId,
        mess_code: this.messCode,
        device_id: deviceId,
        stage: 'PUSH_STARTED',
        status: 'STARTED',
        details: 'Starting to push local changes',
      });
      
      await this.pushLocalChanges();
      
      await logSyncDiagnostic({
        run_id: runId,
        mess_code: this.messCode,
        device_id: deviceId,
        stage: 'PUSH_COMPLETED',
        status: 'COMPLETED',
        details: 'Local changes pushed successfully',
      });
      
      await logSyncDiagnostic({
        run_id: runId,
        mess_code: this.messCode,
        device_id: deviceId,
        stage: 'PULL_STARTED',
        status: 'STARTED',
        details: 'Starting to pull remote changes',
      });
      
      await this.pullRemoteChanges();
      
      await logSyncDiagnostic({
        run_id: runId,
        mess_code: this.messCode,
        device_id: deviceId,
        stage: 'PULL_COMPLETED',
        status: 'COMPLETED',
        details: 'Remote changes pulled successfully',
      });
      
      await cleanupSyncOutbox();
      await this.updateDeviceSyncTime();
      
      // Only update Last Sync timestamp after successful completion
      await updateSyncState({
        last_successful_sync_at: timestamp,
        last_sync_error: null,
      });
      
      await logSyncDiagnostic({
        run_id: runId,
        mess_code: this.messCode,
        device_id: deviceId,
        stage: 'SYNC_COMPLETED',
        status: 'COMPLETED',
        details: `Sync completed successfully in ${Date.now() - startTime}ms`,
      });
      
      console.log(`Sync: completed successfully in ${Date.now() - startTime}ms, timestamp=${timestamp}`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      this.lastError = msg;
      console.log(`Sync: failed after ${Date.now() - startTime}ms - ${msg}`);
      
      // Record error but preserve previous successful timestamp
      await updateSyncState({
        last_sync_error: msg,
      });
      
      await logSyncDiagnostic({
        run_id: runId,
        mess_code: this.messCode,
        device_id: deviceId,
        stage: 'SYNC_FAILED',
        status: 'FAILED',
        error_message: msg,
        details: `Sync failed after ${Date.now() - startTime}ms`,
      });
      
      if (/schema cache|does not exist/i.test(msg)) await this.printSchemaSql();
      throw e;
    } finally {
      this.notifyStatus();
    }
  }

  // Builds Supabase SQL for EVERY synced table from the local schema
  async printSchemaSql(): Promise<void> {
    if (this.printedSchema) return;
    this.printedSchema = true;
    const db = getDb();
    const sql: string[] = [
      'create sequence if not exists sync_seq;',
      `create or replace function stamp_sync_seq() returns trigger
language plpgsql security definer set search_path = public as $$
begin new.server_seq := nextval('sync_seq'); return new; end $$;`,
    ];

    for (const table of SYNC_TABLES) {
      const info = await db.getAllAsync<{ name: string; type: string }>(
        `PRAGMA table_info(${table})`);
      if (!info.length) continue;

      sql.push(`create table if not exists public.${table} (id uuid primary key);`);
      const adds = info.filter(c => c.name !== 'id' && c.name !== 'mess_code').map(c => {
        const type = /INT/i.test(c.type) ? 'bigint'
          : /REAL|FLOA|DOUB|NUM|DEC/i.test(c.type) ? 'double precision' : 'text';
        return `add column if not exists "${cloudName(table, c.name)}" ${type}`;
      });
      adds.push(
        'add column if not exists mess_code text',
        'add column if not exists deleted_at timestamptz',
        'add column if not exists server_seq bigint');
      sql.push(`alter table public.${table}\n  ${adds.join(',\n  ')};`);

      // Add a server_seq trigger only if the table doesn't already have one
      sql.push(`do $$ begin
if not exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
  where t.tgrelid = 'public.${table}'::regclass and not t.tgisinternal
  and p.prosrc ilike '%server_seq%') then
  create trigger sync_stamp before insert or update on public.${table}
  for each row execute function stamp_sync_seq();
end if; end $$;`);
      sql.push(`update public.${table} set mess_code = mess_code where server_seq is null;`);
    }
    sql.push("notify pgrst, 'reload schema';");
    console.log(`\n----- COPY INTO SUPABASE SQL EDITOR -----\n${sql.join('\n')}\n----- END -----`);
  }

  private async pushLocalChanges(): Promise<void> {
    let totalPushed = 0;
    let totalDeleted = 0;
    
    // Push in SYNC_TABLES order (parents before children)
    for (const table of SYNC_TABLES) {
      let lastFirstId = '';
      for (;;) {
        const ops: any[] = await getPendingSyncOps(this.messCode);
        const tableOps = ops.filter(op => op.table_name === table);
        if (!tableOps.length || (ops.length && ops[0].id === lastFirstId)) break;
        lastFirstId = ops[0].id;
        console.log(`Sync: pushing ${tableOps.length} changes for ${table}`);
        
        // Batch creates/updates together, deletes separately
        const createOps = tableOps.filter(op => op.operation === 'create' || op.operation === 'update');
        const deleteOps = tableOps.filter(op => op.operation === 'delete');
        
        if (createOps.length > 0) {
          await this.pushBatchOperations(table, createOps);
          // Only mark synced after successful upload
          for (const op of createOps) await markSynced(op.id);
          totalPushed += createOps.length;
          console.log(`Sync: pushed ${createOps.length} records to ${table}`);
        }
        
        if (deleteOps.length > 0) {
          for (const op of deleteOps) {
            await this.pushOperation(op);
            await markSynced(op.id);
          }
          totalDeleted += deleteOps.length;
          console.log(`Sync: deleted ${deleteOps.length} records from ${table}`);
        }
      }
    }
    
    if (totalPushed > 0 || totalDeleted > 0) {
      console.log(`Sync: push complete - ${totalPushed} uploaded, ${totalDeleted} deleted`);
    }
  }

  private async pushBatchOperations(table: string, ops: any[]): Promise<void> {
    const batchSize = 100;
    const validColumns = getUploadColumns(table);
    
    for (let i = 0; i < ops.length; i += batchSize) {
      const batch = ops.slice(i, i + batchSize);
      const records = batch.map(op => {
        const parsed = JSON.parse(op.data);
        // Repair payload against current schema (removes obsolete fields)
        const repaired = repairPayload(table, parsed);
        // Map column names for Supabase, using only valid upload columns
        const mapped: any = {};
        for (const [k, v] of Object.entries(repaired)) {
          if (validColumns.includes(k)) {
            mapped[cloudName(table, k)] = v;
          }
        }
        mapped.mess_code = this.messCode;
        return mapped;
      });
      
      const { error } = await supabase.from(table).upsert(records, { onConflict: 'id' });
      if (error) {
        throw new Error(`Supabase batch upsert failed for ${table}: ${error.message}`);
      }
    }
  }

  private async pushOperation(op: any): Promise<void> {
    const { table_name: table, operation, record_id, data } = op;
    let result;

    if (operation === 'delete') {
      result = await supabase.from(table)
        .update({ deleted_at: new Date().toISOString() }).eq('id', record_id);
    } else {
      const parsed = data ? JSON.parse(data) : {};
      // Repair payload against current schema (removes obsolete fields)
      const repaired = repairPayload(table, parsed);
      const validColumns = getUploadColumns(table);
      
      const row: any = {};
      for (const [col, value] of Object.entries(repaired)) {
        if (validColumns.includes(col)) {
          row[cloudName(table, col)] = value;
        }
      }
      delete row.server_seq;
      row.mess_code = this.messCode;
      result = operation === 'create'
        ? await supabase.from(table).upsert(row, { onConflict: 'id' })
        : await supabase.from(table).update(row).eq('id', record_id);
    }

    if (result.error) {
      throw new Error(`Push ${table} failed: ${result.error.message}`);
    }
  }

  private async pullRemoteChanges(): Promise<void> {
    const cursors = await this.getServerSeqs();
    let changed = false;
    let stockChanged = false;
    let totalPulled = 0;
    let totalDeleted = 0;

    console.log(`Sync: starting pull, cursors: ${JSON.stringify(cursors)}`);

    for (const table of SYNC_TABLES) {
      let tableCount = 0;
      let tableDeleted = 0;
      for (;;) {
        // Deleted rows are included so deletions reach this device
        const { data, error } = await supabase.from(table).select('*')
          .eq('mess_code', this.messCode)
          .gt('server_seq', cursors[table] ?? -1)
          .order('server_seq', { ascending: true })
          .limit(PAGE);
        if (error) throw new Error(`Pull ${table} failed: ${error.message}`);
        if (!data?.length) break;

        const deletedCount = data.filter(r => r.deleted_at).length;
        tableCount += data.length;
        tableDeleted += deletedCount;
        
        console.log(`Sync: applying ${data.length} changes to ${table} (${deletedCount} deleted)`);
        await this.applyRemoteChanges(table, data);
        cursors[table] = data[data.length - 1].server_seq;
        await AsyncStorage.setItem(SERVER_SEQ_KEY, JSON.stringify(cursors));
        changed = true;
        if (STOCK_TABLES.includes(table)) stockChanged = true;
        if (data.length < PAGE) break;
      }
      
      if (tableCount > 0) {
        console.log(`Sync: pulled ${tableCount} records from ${table} (${tableDeleted} deleted)`);
        totalPulled += tableCount;
        totalDeleted += tableDeleted;
      } else {
        console.log(`Sync: no new records for ${table}`);
      }
    }

    if (stockChanged) await rebuildStockBalances();
    if (changed) {
      this.dataChangeListeners.forEach(cb => cb());
      console.log(`Sync: pull complete - ${totalPulled} downloaded, ${totalDeleted} deleted`);
    } else {
      console.log(`Sync: pull complete - no new changes`);
    }
  }

  private async applyRemoteChanges(table: string, records: any[]): Promise<void> {
    const db = getDb();
    const info = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${table})`);
    const localColumns = info.map(c => c.name);

    await dropSyncTriggers(); // so remote rows are not queued again
    try {
      let appliedCount = 0;
      let deletedCount = 0;
      
      for (const record of records) {
        if (record.deleted_at) {
          await db.runAsync(`DELETE FROM ${table} WHERE id = ?`, [record.id]);
          deletedCount++;
          continue;
        }
        
        // Build column list: only columns that exist in local SQLite table
        const cols: string[] = [];
        const values: any[] = [];
        
        for (const localCol of localColumns) {
          // Skip sync metadata columns that don't exist in Supabase
          if (localCol === 'server_seq') continue;
          
          // Get value from record (either by local name or cloud name - they're the same now)
          const value = record[localCol];
          if (value !== undefined) {
            cols.push(localCol);
            values.push(typeof value === 'boolean' ? Number(value) : value);
          }
        }
        
        if (cols.length === 0 || !cols.includes('id')) {
          console.log(`Sync: skipping record for ${table} - no valid columns`);
          continue;
        }
        
        const updates = cols.filter(c => c !== 'id')
          .map(c => `"${c}" = excluded."${c}"`).join(', ');
        
        await db.runAsync(
          `INSERT INTO ${table} (${cols.map(c => `"${c}"`).join(', ')})
           VALUES (${cols.map(() => '?').join(', ')})
           ON CONFLICT(id) DO ${updates ? `UPDATE SET ${updates}` : 'NOTHING'}`,
          values);
        appliedCount++;
      }
      
      console.log(`Sync: applied ${appliedCount} records to ${table}, deleted ${deletedCount}`);
    } finally {
      await initSyncOutbox();
    }
  }

  private async getServerSeqs(): Promise<Record<string, number>> {
    const json = await AsyncStorage.getItem(SERVER_SEQ_KEY);
    return json ? JSON.parse(json) : {};
  }

  private async updateDeviceSyncTime(): Promise<void> {
    if (!this.messCode) return;
    const deviceId = await this.getDeviceId();
    const deviceName = Platform.OS + ' Device';
    const now = new Date().toISOString();
    
    try {
      await supabase.from('mess_devices').upsert({
        mess_code: this.messCode,
        device_id: deviceId,
        device_name: deviceName,
        last_sync_at: now,
        last_seen_at: now,
      }, { onConflict: 'mess_code,device_id' });
      console.log(`Device sync time updated for ${deviceId}`);
    } catch (e) {
      console.log('Failed to update device sync time:', e);
    }
  }

  // Heartbeat to update device activity while app is active
  private heartbeatInterval: number | null = null;
  private startHeartbeat() {
    this.stopHeartbeat();
    this.heartbeatInterval = setInterval(() => {
      if (this.messCode) {
        this.updateDeviceHeartbeat().catch(e => console.log('Heartbeat failed:', e));
      }
    }, 45000); // 45 seconds
  }

  private stopHeartbeat() {
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = null;
    }
  }

  private async updateDeviceHeartbeat(): Promise<void> {
    if (!this.messCode) {
      console.log('Heartbeat: skipped - no mess code');
      return;
    }
    const deviceId = await this.getDeviceId();
    
    try {
      console.log(`Heartbeat: updating device ${deviceId} for mess ${this.messCode}`);
      const { error } = await supabase.from('mess_devices')
        .update({ last_seen_at: new Date().toISOString() })
        .eq('mess_code', this.messCode)
        .eq('device_id', deviceId);
      if (error) {
        console.log('Heartbeat: Supabase error:', error);
      } else {
        console.log('Heartbeat: updated successfully');
      }
    } catch (e) {
      console.log('Heartbeat: failed:', e);
    }
  }

  async registerDevice(): Promise<void> {
    if (!this.messCode) return;
    const deviceId = await this.getDeviceId();
    const deviceName = Platform.OS + ' Device';
    
    try {
      await supabase.from('mess_devices').upsert({
        mess_code: this.messCode,
        device_id: deviceId,
        device_name: deviceName,
        created_at: new Date().toISOString(),
        last_sync_at: new Date().toISOString(),
      }, { onConflict: 'mess_code,device_id' });
    } catch (e) {
      console.log('Failed to register device:', e);
    }
  }

  async getMessDevices(): Promise<any[]> {
    if (!this.messCode) return [];
    try {
      const { data, error } = await supabase
        .from('mess_devices')
        .select('*')
        .eq('mess_code', this.messCode)
        .order('last_seen_at', { ascending: false, nullsFirst: false });
      if (error) throw error;
      
      // Mark devices as online if last_seen_at is within 2 minutes
      const now = Date.now();
      const devices = (data || []).map(d => ({
        ...d,
        is_online: d.last_seen_at ? (now - new Date(d.last_seen_at).getTime()) < 120000 : false,
      }));
      
      return devices;
    } catch (e) {
      console.log('Failed to get mess devices:', e);
      return [];
    }
  }

  async leaveMess(): Promise<void> {
    this.stopPeriodicSync();
    this.stopHeartbeat();
    await this.running?.catch(() => {});
    this.messCode = '';
    await getDb().execAsync('DELETE FROM sync_outbox');
    await clearSyncState();
    await AsyncStorage.multiRemove([LAST_SYNC_KEY, SERVER_SEQ_KEY, IS_SOURCE_DEVICE_KEY]);
    this.lastError = null;
    this.notifyStatus();
  }

  async resetSyncCursors(): Promise<void> {
    await AsyncStorage.removeItem(SERVER_SEQ_KEY);
    console.log('Sync: reset server_seq cursors');
  }

  async markAsSourceDevice(): Promise<void> {
    await AsyncStorage.setItem(IS_SOURCE_DEVICE_KEY, 'true');
    console.log('Sync: marked as source device');
  }

  async markAsJoiningDevice(): Promise<void> {
    await AsyncStorage.setItem(IS_SOURCE_DEVICE_KEY, 'false');
    await this.resetSyncCursors(); // Reset cursors to download all data from start
    await getDb().execAsync('DELETE FROM sync_outbox');
    console.log('Sync: marked as joining device, cursors reset');
  }

  async addAllExistingToOutbox(): Promise<void> {
    const db = getDb();
    await db.execAsync('DELETE FROM sync_outbox'); // avoid queuing twice
    for (const table of SYNC_TABLES) {
      const records = await db.getAllAsync<any>(`SELECT * FROM ${table}`);
      for (const record of records) {
        await db.runAsync(
          `INSERT INTO sync_outbox (id, table_name, operation, record_id, mess_code, data, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [randomUUID(), table, 'create', record.id, this.messCode,
            JSON.stringify(record), new Date().toISOString()]);
      }
    }
  }

  async validateMessCode(code: string): Promise<boolean> {
    const { data, error } = await supabase
      .from('categories').select('mess_code').eq('mess_code', code).limit(1);
    if (error) throw new Error(`Failed to validate mess code: ${error.message}`);
    if (!data?.length) throw new Error(`Mess code "${code}" not found.`);
    return true;
  }

  async clearSyncedData(): Promise<void> {
    const db = getDb();
    await dropSyncTriggers();
    try {
      // Children first, so foreign keys don't block the delete
      for (const table of [...SYNC_TABLES].reverse()) {
        await db.execAsync(`DELETE FROM ${table}`);
      }
      await rebuildStockBalances();
      console.log('Sync: cleared all local data');
    } finally {
      await initSyncOutbox();
      console.log('Sync: re-enabled sync triggers');
    }
  }

  getStatus(): SyncStatus {
    return { isOnline: this.isOnline, lastSyncTime: null, pendingChanges: 0, lastError: this.lastError };
  }

  async getDetailedStatus(): Promise<SyncStatus> {
    const pending = await getPendingSyncOps(this.messCode);
    const syncState = await getSyncState();
    const lastSync = syncState?.last_successful_sync_at || null;
    console.log(`Sync: getDetailedStatus - lastSync=${lastSync}, pending=${pending.length}, isOnline=${this.isOnline}`);
    return {
      isOnline: this.isOnline,
      lastSyncTime: lastSync,
      pendingChanges: pending.length,
      lastError: this.lastError,
    };
  }

  async clearStuckOperations(): Promise<number> {
    if (!this.messCode) return 0;
    console.log(`Sync: clearing stuck operations for mess ${this.messCode}`);
    const cleared = await clearPendingSyncOps(this.messCode);
    this.lastError = null;
    this.notifyStatus();
    return cleared;
  }

  async inspectPendingOperations(): Promise<any> {
    if (!this.messCode) return { total: 0, byTable: {}, samples: [] };
    console.log(`Sync: inspecting pending operations for mess ${this.messCode}`);
    const details = await getPendingSyncOpsDetails(this.messCode);
    console.log(`Sync: pending ops details - total=${details.total}, byTable=`, details.byTable);
    console.log(`Sync: sample operations=`, details.samples);
    return details;
  }

  async repairStuckOperations(): Promise<number> {
    if (!this.messCode) return 0;
    console.log(`Sync: repairing stuck operations for mess ${this.messCode}`);
    const repaired = await repairStuckOperations(this.messCode);
    this.lastError = null;
    this.notifyStatus();
    return repaired;
  }

  onStatusChange(callback: (status: SyncStatus) => void): () => void {
    this.statusListeners.add(callback);
    this.getDetailedStatus().then(callback).catch(() => {});
    return () => { this.statusListeners.delete(callback); };
  }

  private notifyStatus() {
    this.getDetailedStatus()
      .then(status => this.statusListeners.forEach(cb => cb(status)))
      .catch(() => {});
  }

  onDataChange(callback: () => void): () => void {
    this.dataChangeListeners.add(callback);
    return () => { this.dataChangeListeners.delete(callback); };
  }

  getOnlineStatus(): boolean {
    return this.isOnline;
  }
}

export const syncService = new SyncService();
