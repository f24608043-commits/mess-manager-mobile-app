import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { supabase } from './supabaseClient';

const SYNC_QUEUE_KEY = '@sync_queue';
const API_URL = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:3000';

interface SyncOperation {
  operation: 'create' | 'update' | 'delete';
  table: string;
  data: any;
  mess_code: string;
  timestamp: number;
}

class SyncService {
  private isOnline: boolean = true;
  private messCode: string = 'default-mess';
  private subscriptions: any[] = [];

  constructor() {
    this.setupNetworkListener();
  }

  setMessCode(code: string) {
    this.messCode = code;
    this.setupRealtimeSubscriptions();
  }

  private setupNetworkListener() {
    NetInfo.addEventListener(state => {
      const wasOnline = this.isOnline;
      this.isOnline = state.isConnected ?? false;
      
      if (this.isOnline && !wasOnline) {
        // Just came online
        this.syncPendingChanges();
      }
    });
  }

  private setupRealtimeSubscriptions() {
    // Remove existing subscriptions
    this.subscriptions.forEach(sub => sub.unsubscribe());
    this.subscriptions = [];

    if (this.messCode === 'default-mess') return;

    // Subscribe to all relevant tables for this mess_code
    const tables = ['items', 'stock_movements', 'meal_plans', 'meal_plan_dishes', 'recipes', 'recipe_ingredients', 'categories', 'units', 'warehouses'];
    
    tables.forEach(table => {
      const subscription = supabase
        .channel(`mess_${this.messCode}_${table}`)
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: table,
            filter: `mess_code=eq.${this.messCode}`
          },
          (payload) => {
            console.log('Realtime update:', table, payload);
            this.handleRealtimeUpdate(payload);
          }
        )
        .subscribe();
      
      this.subscriptions.push(subscription);
    });

    console.log(`Sync service: Subscribed to ${tables.length} tables for mess ${this.messCode}`);
  }

  private async handleRealtimeUpdate(payload: any) {
    const { eventType, new: newRecord, old: oldRecord, table } = payload;
    
    // Import sync handlers
    const { handleRemoteUpdate } = await import('./syncHandlers');
    
    const eventMap: Record<string, string> = {
      INSERT: 'create',
      UPDATE: 'update',
      DELETE: 'delete'
    };

    const operation = eventMap[eventType];
    if (operation) {
      handleRemoteUpdate(`${table}:${operation}`, newRecord || oldRecord);
    }
  }

  async queueChange(operation: 'create' | 'update' | 'delete', table: string, data: any) {
    const syncOp: SyncOperation = {
      operation,
      table,
      data,
      mess_code: this.messCode,
      timestamp: Date.now()
    };

    const queue = await this.getQueue();
    queue.push(syncOp);
    await this.saveQueue(queue);

    if (this.isOnline) {
      this.syncPendingChanges();
    }
  }

  private async getQueue(): Promise<SyncOperation[]> {
    try {
      const queueJson = await AsyncStorage.getItem(SYNC_QUEUE_KEY);
      return queueJson ? JSON.parse(queueJson) : [];
    } catch (e) {
      console.error('Failed to get sync queue', e);
      return [];
    }
  }

  private async saveQueue(queue: SyncOperation[]): Promise<void> {
    try {
      await AsyncStorage.setItem(SYNC_QUEUE_KEY, JSON.stringify(queue));
    } catch (e) {
      console.error('Failed to save sync queue', e);
    }
  }

  async syncPendingChanges() {
    if (!this.isOnline) return;

    const queue = await this.getQueue();
    if (queue.length === 0) return;

    console.log(`Syncing ${queue.length} pending changes`);

    for (let i = 0; i < queue.length; i++) {
      const op = queue[i];
      
      try {
        const response = await fetch(`${API_URL}/api/sync`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(op)
        });

        if (response.ok) {
          // Successfully synced, remove from queue
          queue.splice(i, 1);
          i--;
        } else {
          console.error('Sync failed for operation', op);
          break;
        }
      } catch (e) {
        console.error('Sync error', e);
        break;
      }
    }

    await this.saveQueue(queue);
  }

  getOnlineStatus(): boolean {
    return this.isOnline;
  }

  disconnect() {
    this.subscriptions.forEach(sub => sub.unsubscribe());
    this.subscriptions = [];
  }
}

export const syncService = new SyncService();
