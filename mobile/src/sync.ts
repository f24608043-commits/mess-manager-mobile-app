// ============================================================================
// Sync Service - Offline-First Data Synchronization
// ============================================================================
// Handles bidirectional sync between local SQLite and remote Supabase
// Uses server_seq for reliable ordering, push-then-pull pattern
// SQLite outbox with automatic change tracking via triggers

import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { supabase } from './supabaseClient';
import { getDb, rebuildStockBalances } from './db';
import { getPendingSyncOps, markSynced, cleanupSyncOutbox, dropSyncTriggers, initSyncOutbox } from './syncOutbox';
import { randomUUID } from 'expo-crypto';

const LAST_SYNC_KEY = '@last_sync';
const SERVER_SEQ_KEY = '@server_seq';
const ID_MAPPING_KEY = '@id_mapping'; // Maps SQLite IDs to Supabase UUIDs
const IS_SOURCE_DEVICE_KEY = '@is_source_device'; // Flag for first device
const SYNC_INTERVAL_MS = 30000; // Sync every 30 seconds

/**
 * Sync tables ordered by foreign key dependencies (parents before children)
 */
const SYNC_TABLES = [
  // Level 1 - No dependencies
  'categories',
  'units',
  'warehouses',
  // Level 2 - Depends on Level 1
  'items',
  // Level 3 - Depends on Level 2
  'recipes',
  'recipe_ingredients',
  // Level 4 - Meal planning
  'weekly_menu_templates',
  'weekly_menu_template_meals',
  'weekly_menu_template_dishes',
  'meal_plans',
  'meal_plan_dishes',
  'meal_plan_overrides',
  // Level 5 - Stock operations
  'receipts',
  'receipt_items',
  'stock_issues',
  'stock_issue_items',
  'stock_movements',
  'wastage',
  'stock_adjustments',
  'stock_transfers',
  // Level 6 - Meals
  'meals',
  'meal_dishes',
  'meal_consumptions',
  'meal_returns',
  // Level 7 - Notes
  'notes',
];

/**
 * Current sync status for UI display
 */
interface SyncStatus {
  isOnline: boolean;
  lastSyncTime: string | null;
  pendingChanges: number;
  lastError: string | null;
}

/**
 * Sync Service Class
 * Manages offline queue, network monitoring, and bidirectional sync
 */
class SyncService {
  private isOnline: boolean = true;
  private messCode: string = '';
  private lastError: string | null = null;
  private statusListeners: Set<(status: SyncStatus) => void> = new Set();
  private syncInterval: any = null;
  private isFirstSync: boolean = true;
  private dataChangeListeners: Set<() => void> = new Set();

  constructor() {
    this.setupNetworkListener();
  }

  /**
   * Set the mess code for this device
   */
  setMessCode(code: string) {
    this.messCode = code;
    if (code) {
      this.startPeriodicSync();
    } else {
      this.stopPeriodicSync();
    }
  }

  /**
   * Monitor network status and auto-sync when coming back online
   */
  private setupNetworkListener() {
    NetInfo.addEventListener(state => {
      const wasOnline = this.isOnline;
      this.isOnline = state.isConnected ?? false;

      if (this.isOnline && !wasOnline && this.messCode) {
        this.manualSync();
      }
      this.notifyStatus();
    });
  }

  /**
   * Start periodic sync every 30 seconds when online
   */
  private startPeriodicSync() {
    if (this.syncInterval) {
      clearInterval(this.syncInterval);
    }
    
    if (this.messCode) {
      this.syncInterval = setInterval(() => {
        if (this.isOnline) {
          this.manualSync();
        }
      }, SYNC_INTERVAL_MS);
    }
  }

  /**
   * Stop periodic sync
   */
  private stopPeriodicSync() {
    if (this.syncInterval) {
      clearInterval(this.syncInterval);
      this.syncInterval = null;
    }
  }

  /**
   * Manual sync triggered by user or automatically
   * Push-then-pull pattern with server_seq ordering
   */
  async manualSync(): Promise<void> {
    if (!this.messCode) {
      console.log('Sync service: No mess code set, skipping sync');
      return;
    }

    this.lastError = null;
    console.log('Sync service: Starting sync for mess code', this.messCode);

    try {
      // Push local changes first
      await this.pushLocalChanges();
      
      // Then pull remote changes
      await this.pullRemoteChanges();
      
      // Cleanup old synced operations
      await cleanupSyncOutbox();
      
      // Save last sync time
      await AsyncStorage.setItem(LAST_SYNC_KEY, new Date().toISOString());
      
      this.isFirstSync = false;
      this.notifyStatus();
    } catch (e) {
      const errorMsg = e instanceof Error ? e.message : String(e);
      console.error('Sync service: Sync failed', errorMsg);
      this.lastError = errorMsg;
      this.notifyStatus();
    }
  }

  /**
   * Push local changes from SQLite outbox to Supabase
   */
  private async pushLocalChanges(): Promise<void> {
    if (!this.isOnline) return;

    const pendingOps = await getPendingSyncOps(this.messCode);
    if (pendingOps.length === 0) {
      console.log('Sync service: No pending changes to push');
      return;
    }

    console.log(`Sync service: Pushing ${pendingOps.length} pending changes`);

    for (const op of pendingOps) {
      try {
        await this.pushOperation(op);
        await markSynced(op.id);
      } catch (e) {
        const errorMsg = e instanceof Error ? e.message : String(e);
        console.error('Sync service: Failed to push operation', op, errorMsg);
        this.lastError = errorMsg;
        throw e; // Stop on first error
      }
    }
  }

  /**
   * Push a single operation to Supabase
   * Handles ID mapping from SQLite TEXT IDs to Supabase UUIDs
   */
  private async pushOperation(op: any): Promise<void> {
    const { table_name, operation, record_id, data } = op;
    const parsedData = data ? JSON.parse(data) : {};
    const idMapping = await this.getIdMapping();

    // Convert SQLite IDs to UUIDs
    const convertedData = await this.convertIdsToUUIDs(parsedData, idMapping);

    switch (operation) {
      case 'create':
        // Add mess_code if not present
        if (!convertedData.mess_code) {
          convertedData.mess_code = this.messCode;
        }
        // Generate UUID for new record
        if (!convertedData.id || !this.isValidUUID(convertedData.id)) {
          convertedData.id = await randomUUID();
        }
        // Save mapping
        idMapping[`${table_name}:${record_id}`] = convertedData.id;
        await this.saveIdMapping(idMapping);
        
        await supabase.from(table_name).insert(convertedData);
        break;
      
      case 'update':
        const uuidId = idMapping[`${table_name}:${record_id}`] || record_id;
        await supabase.from(table_name).update(convertedData).eq('id', uuidId);
        break;
      
      case 'delete':
        const deleteUuidId = idMapping[`${table_name}:${record_id}`] || record_id;
        // Soft delete by setting deleted_at
        await supabase.from(table_name).update({ deleted_at: new Date().toISOString() }).eq('id', deleteUuidId);
        break;
    }
  }

  /**
   * Convert SQLite IDs to UUIDs in data object
   */
  private async convertIdsToUUIDs(data: any, idMapping: Record<string, string>): Promise<any> {
    const converted = { ...data };
    
    // Foreign key columns that reference other tables
    const fkColumns = {
      'category_id': 'categories',
      'unit_id': 'units',
      'warehouse_id': 'warehouses',
      'item_id': 'items',
      'recipe_id': 'recipes',
      'meal_plan_id': 'meal_plans',
      'template_id': 'weekly_menu_templates',
      'template_meal_id': 'weekly_menu_template_meals',
      'receipt_id': 'receipts',
      'issue_id': 'stock_issues',
      'meal_id': 'meals',
    };

    for (const [col, table] of Object.entries(fkColumns)) {
      if (converted[col] && !this.isValidUUID(converted[col])) {
        const mappingKey = `${table}:${converted[col]}`;
        if (idMapping[mappingKey]) {
          converted[col] = idMapping[mappingKey];
        }
      }
    }

    return converted;
  }

  /**
   * Convert UUIDs back to SQLite IDs when pulling from Supabase
   */
  private async convertUUIDsToIds(data: any, idMapping: Record<string, string>): Promise<any> {
    const converted = { ...data };
    
    // Reverse mapping: UUID -> SQLite ID
    const reverseMapping: Record<string, string> = {};
    for (const [key, uuid] of Object.entries(idMapping)) {
      reverseMapping[uuid] = key.split(':')[1];
    }

    // Convert foreign keys back
    const fkColumns = ['category_id', 'unit_id', 'warehouse_id', 'item_id', 'recipe_id', 
                       'meal_plan_id', 'template_id', 'template_meal_id', 'receipt_id', 'issue_id', 'meal_id'];

    for (const col of fkColumns) {
      if (converted[col] && this.isValidUUID(converted[col])) {
        if (reverseMapping[converted[col]]) {
          converted[col] = reverseMapping[converted[col]];
        }
      }
    }

    // Convert primary ID back
    if (converted.id && this.isValidUUID(converted.id)) {
      // Find which table this UUID belongs to
      for (const [key, sqliteId] of Object.entries(idMapping)) {
        if (idMapping[key] === converted.id) {
          converted.id = key.split(':')[1];
          break;
        }
      }
    }

    return converted;
  }

  /**
   * Check if string is a valid UUID
   */
  private isValidUUID(str: string): boolean {
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    return uuidRegex.test(str);
  }

  /**
   * Get ID mapping from AsyncStorage
   */
  private async getIdMapping(): Promise<Record<string, string>> {
    try {
      const mappingJson = await AsyncStorage.getItem(ID_MAPPING_KEY);
      return mappingJson ? JSON.parse(mappingJson) : {};
    } catch (e) {
      console.error('Sync service: Failed to get ID mapping', e);
      return {};
    }
  }

  /**
   * Save ID mapping to AsyncStorage
   */
  private async saveIdMapping(mapping: Record<string, string>): Promise<void> {
    try {
      await AsyncStorage.setItem(ID_MAPPING_KEY, JSON.stringify(mapping));
    } catch (e) {
      console.error('Sync service: Failed to save ID mapping', e);
    }
  }

  /**
   * Pull remote changes from Supabase using server_seq
   */
  private async pullRemoteChanges(): Promise<void> {
    const db = getDb();
    const idMapping = await this.getIdMapping();
    
    // Get last server_seq for each table
    const serverSeqs = await this.getServerSeqs();
    
    console.log('Sync service: Pulling remote changes with server_seq', serverSeqs);

    for (const table of SYNC_TABLES) {
      const lastSeq = serverSeqs[table] || 0;
      
      try {
        // Pull records with server_seq > lastSeq, filtered by mess_code
        const { data, error } = await supabase
          .from(table)
          .select('*')
          .gt('server_seq', lastSeq)
          .eq('mess_code', this.messCode)
          .is('deleted_at', null)
          .order('server_seq', { ascending: true })
          .limit(100);

        if (error) {
          console.error(`Sync service: Error pulling ${table}:`, error);
          continue;
        }

        if (data && data.length > 0) {
          console.log(`Sync service: Pulled ${data.length} changes from ${table}`);
          await this.applyRemoteChanges(table, data, idMapping);
          
          // Rebuild stock_balances after pulling stock_movements
          if (table === 'stock_movements') {
            await rebuildStockBalances();
          }
          
          // Notify listeners that data changed
          this.notifyDataChange();
          
          // Update server_seq cursor
          const maxSeq = Math.max(...data.map(r => r.server_seq || 0));
          serverSeqs[table] = maxSeq;
        }
      } catch (e) {
        console.error(`Sync service: Exception pulling ${table}:`, e);
      }
    }

    // Save updated server_seq cursors
    await this.saveServerSeqs(serverSeqs);
  }

  /**
   * Apply remote changes to local SQLite
   * Does not trigger outbox entries (applying remote changes)
   */
  private async applyRemoteChanges(table: string, records: any[], idMapping: Record<string, string>): Promise<void> {
    const db = getDb();
    
    // Drop triggers to avoid adding to outbox
    await dropSyncTriggers();

    for (const record of records) {
      // Convert UUIDs back to SQLite IDs
      const convertedRecord = await this.convertUUIDsToIds(record, idMapping);
      const id = convertedRecord.id;
      
      // Check if record exists locally
      const existing = await db.getFirstAsync(`SELECT id FROM ${table} WHERE id = ?`, [id]);
      
      if (existing) {
        // Update existing record
        const columns = Object.keys(convertedRecord).filter(k => k !== 'server_seq');
        const values = columns.map(c => convertedRecord[c]);
        const setClause = columns.map(c => `${c} = ?`).join(', ');
        
        await db.runAsync(`UPDATE ${table} SET ${setClause} WHERE id = ?`, [...values, id]);
      } else {
        // Insert new record
        const columns = Object.keys(convertedRecord).filter(k => k !== 'server_seq');
        const values = columns.map(c => convertedRecord[c]);
        const placeholders = columns.map(() => '?').join(', ');
        
        await db.runAsync(`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders})`, values);
        
        // Save ID mapping for new record
        if (record.id && this.isValidUUID(record.id)) {
          idMapping[`${table}:${id}`] = record.id;
          await this.saveIdMapping(idMapping);
        }
      }
    }

    // Re-enable triggers
    await initSyncOutbox();
  }

  /**
   * Get last server_seq for each table from AsyncStorage
   */
  private async getServerSeqs(): Promise<Record<string, number>> {
    try {
      const seqsJson = await AsyncStorage.getItem(SERVER_SEQ_KEY);
      return seqsJson ? JSON.parse(seqsJson) : {};
    } catch (e) {
      console.error('Sync service: Failed to get server_seqs', e);
      return {};
    }
  }

  /**
   * Save server_seq cursors to AsyncStorage
   */
  private async saveServerSeqs(seqs: Record<string, number>): Promise<void> {
    try {
      await AsyncStorage.setItem(SERVER_SEQ_KEY, JSON.stringify(seqs));
    } catch (e) {
      console.error('Sync service: Failed to save server_seqs', e);
    }
  }

  /**
   * On first sync, upload all existing local data (only for source device)
   */
  async uploadExistingData(): Promise<void> {
    if (!this.messCode) return;

    // Check if this is the source device
    const isSource = await AsyncStorage.getItem(IS_SOURCE_DEVICE_KEY);
    if (isSource !== 'true') {
      console.log('Sync service: Not source device, skipping upload');
      return;
    }

    console.log('Sync service: First sync - uploading existing data');
    const db = getDb();

    for (const table of SYNC_TABLES) {
      try {
        const records = await db.getAllAsync<any>(`SELECT * FROM ${table}`);
        
        for (const record of records) {
          // Add mess_code if not present
          if (!record.mess_code) {
            record.mess_code = this.messCode;
          }
          
          await supabase.from(table).insert(record as any);
        }
        
        console.log(`Sync service: Uploaded ${records.length} records from ${table}`);
      } catch (e) {
        console.error(`Sync service: Failed to upload ${table}`, e);
      }
    }
  }

  /**
   * Mark this device as the source device (uploads data on first sync)
   */
  async markAsSourceDevice(): Promise<void> {
    await AsyncStorage.setItem(IS_SOURCE_DEVICE_KEY, 'true');
    console.log('Sync service: Marked as source device');
  }

  /**
   * Mark this device as a joining device (does not upload, pulls from cloud)
   */
  async markAsJoiningDevice(): Promise<void> {
    await AsyncStorage.setItem(IS_SOURCE_DEVICE_KEY, 'false');
    console.log('Sync service: Marked as joining device');
  }

  /**
   * Get basic sync status (synchronous)
   */
  getStatus(): SyncStatus {
    return {
      isOnline: this.isOnline,
      lastSyncTime: null,
      pendingChanges: 0,
      lastError: this.lastError,
    };
  }

  /**
   * Get detailed sync status (asynchronous)
   */
  async getDetailedStatus(): Promise<SyncStatus> {
    const pendingOps = await getPendingSyncOps(this.messCode);
    const lastSync = await AsyncStorage.getItem(LAST_SYNC_KEY);
    return {
      isOnline: this.isOnline,
      lastSyncTime: lastSync,
      pendingChanges: pendingOps.length,
      lastError: this.lastError,
    };
  }

  /**
   * Subscribe to sync status changes
   */
  onStatusChange(callback: (status: SyncStatus) => void): () => void {
    this.statusListeners.add(callback);
    this.getDetailedStatus().then(callback);
    return () => this.statusListeners.delete(callback);
  }

  /**
   * Notify all status listeners
   */
  private notifyStatus() {
    this.getDetailedStatus().then(status => {
      this.statusListeners.forEach(cb => cb(status));
    });
  }

  /**
   * Notify data change listeners (for screen refresh)
   */
  private notifyDataChange() {
    this.dataChangeListeners.forEach(cb => cb());
  }

  /**
   * Subscribe to data changes (for screen refresh)
   */
  onDataChange(callback: () => void): () => void {
    this.dataChangeListeners.add(callback);
    return () => this.dataChangeListeners.delete(callback);
  }

  /**
   * Get current online status
   */
  getOnlineStatus(): boolean {
    return this.isOnline;
  }
}

// Export singleton instance
export const syncService = new SyncService();
