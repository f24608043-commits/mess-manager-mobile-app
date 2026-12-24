import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';

const SYNC_QUEUE_KEY = '@sync_queue';
const SERVER_URL = process.env.EXPO_PUBLIC_SERVER_URL || 'https://mess-app-server-mess-060819ec.up.railway.app';

interface SyncOperation {
  operation: 'create' | 'update' | 'delete';
  table: string;
  data: any;
  timestamp: number;
}

interface WebSocketMessage {
  event: string;
  data: any;
}

class SyncService {
  private ws: WebSocket | null = null;
  private isOnline: boolean = true;
  private isConnecting: boolean = false;
  private messId: string = 'default-mess'; // This should be set from user settings
  private reconnectTimer: any = null;
  private serverUrl: string = process.env.EXPO_PUBLIC_SERVER_URL || 'http://localhost:4000';

  constructor() {
    this.setupNetworkListener();
  }

  setMessId(id: string) {
    this.messId = id;
    if (this.isOnline) {
      this.connect();
    }
  }

  private setupNetworkListener() {
    NetInfo.addEventListener(state => {
      const wasOnline = this.isOnline;
      this.isOnline = state.isConnected ?? false;
      
      if (this.isOnline && !wasOnline) {
        // Just came online
        this.connect();
        this.syncPendingChanges();
      } else if (!this.isOnline && wasOnline) {
        // Just went offline
        this.disconnect();
      }
    });
  }

  connect() {
    if (this.isConnecting || this.ws) return;
    if (!this.messId || this.messId === 'default-mess') {
      console.log('Sync service: No valid mess ID, skipping connection');
      return;
    }
    
    this.isConnecting = true;
    
    try {
      const wsUrl = `${SERVER_URL.replace('http', 'ws')}/ws?mess_id=${encodeURIComponent(this.messId)}`;
      console.log('Sync service: Connecting to', wsUrl);
      this.ws = new WebSocket(wsUrl);
      
      this.ws.onopen = () => {
        console.log('Sync service connected');
        this.isConnecting = false;
      };
      
      this.ws.onmessage = (event) => {
        try {
          const message: WebSocketMessage = JSON.parse(event.data);
          this.handleRemoteUpdate(message);
        } catch (e) {
          // Silently ignore parse errors
        }
      };
      
      this.ws.onerror = (error) => {
        // Silently ignore WebSocket errors to avoid UI noise
        this.isConnecting = false;
      };
      
      this.ws.onclose = () => {
        this.ws = null;
        this.isConnecting = false;
        
        // Reconnect after 10 seconds if still online
        if (this.isOnline && !this.reconnectTimer) {
          this.reconnectTimer = setTimeout(() => {
            this.reconnectTimer = null;
            this.connect();
          }, 10000);
        }
      };
    } catch (e) {
      this.isConnecting = false;
    }
  }

  disconnect() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }

  private async handleRemoteUpdate(message: WebSocketMessage) {
    // Import dynamically to avoid circular dependency
    const { handleRemoteUpdate } = await import('./syncHandlers');
    handleRemoteUpdate(message.event, message.data);
  }

  async queueChange(operation: 'create' | 'update' | 'delete', table: string, data: any) {
    const syncOp: SyncOperation = {
      operation,
      table,
      data,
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
        const response = await fetch(`${SERVER_URL}/api/sync`, {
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
          break; // Stop on error, retry next time
        }
      } catch (e) {
        console.error('Sync error', e);
        break; // Stop on error, retry next time
      }
    }

    await this.saveQueue(queue);
  }

  getOnlineStatus(): boolean {
    return this.isOnline;
  }
}

export const syncService = new SyncService();
