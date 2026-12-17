import React, { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react';
import NetInfo from '@react-native-community/netinfo';
import { randomUUID } from 'expo-crypto';
import { api, getDeviceId, getLastSync, setLastSync } from './api';
import {
  exec, all, get, upsertRows, upsertRecipeIngredients, metaSet, notifyDbChange,
  purgeConfirmedLocalMovements, reconcilePulledChildren, PULL_TABLES,
} from './db';

// ---------- queue ----------

export type SyncStatus = 'offline' | 'online' | 'syncing' | 'failed';

export async function pendingCount(): Promise<number> {
  const r = await get<{ n: number }>(`select count(*) n from sync_queue where status='pending'`);
  return Number(r?.n ?? 0);
}
export async function failedCount(): Promise<number> {
  const r = await get<{ n: number }>(`select count(*) n from sync_queue where status='failed'`);
  return Number(r?.n ?? 0);
}

/** Enqueue a write. `op` must be one of the server op names; `payload` is the op payload. */
export async function enqueue(op: string, payload: any) {
  const key = randomUUID();
  await exec(
    `insert into sync_queue(key,op,payload_json,status,attempts,last_error,created_at)
     values(?,?,?,'pending',0,null,?)`,
    [key, op, JSON.stringify(payload), new Date().toISOString()]);
  notifyDbChange();
  scheduleSync();
}

// ---------- sync engine ----------

let syncing = false;
let dirty = false;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function emit() { listeners.forEach(l => l()); }

/** Subscribe to sync lifecycle events (start/finish). Returns unsubscribe. */
export function onSyncEvent(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function scheduleSync(delayMs = 800) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => { void pushThenPull().catch(() => {}); }, delayMs);
}

export async function pushThenPull(): Promise<void> {
  if (syncing) { dirty = true; return; }
  syncing = true;
  emit();
  try {
    const deviceId = await getDeviceId();
    // push pending ops in batches of <=100
    for (;;) {
      const ops = await all<any>(
        `select key, op, payload_json, attempts from sync_queue
         where status in ('pending','failed') and attempts < 3 order by created_at limit 100`);
      if (!ops.length) break;
      const body = {
        device_id: deviceId,
        ops: ops.map(o => ({ key: o.key, op: o.op, payload: JSON.parse(o.payload_json) })),
      };
      let results: any[] = [];
      try {
        const res = await api.post('/sync/push', body);
        results = res?.results ?? [];
      } catch (e: any) {
        // network/server unreachable: do NOT burn retry attempts — ops stay pending
        throw e;
      }
      const attemptMap = new Map(ops.map(o => [o.key, Number(o.attempts ?? 0)]));
      for (const r of results) {
        if (r.status === 'applied' || r.status === 'duplicate') {
          await exec(`delete from sync_queue where key=?`, [r.key]);
        } else {
          const attempts = (attemptMap.get(r.key) ?? 0) + 1;
          await exec(`update sync_queue set attempts=?, last_error=?, status=? where key=?`,
            [attempts, String(r.error ?? 'failed'), attempts >= 3 ? 'failed' : 'pending', r.key]);
        }
      }
      if (ops.length < 100) break;
    }
    // pull changes since last sync
    const since = await getLastSync();
    const res = await api.get(`/sync/pull?since=${encodeURIComponent(since)}`);
    const data = res?.data ?? {};
    await reconcilePulledChildren(data);
    for (const t of PULL_TABLES) {
      if (Array.isArray(data[t])) await upsertRows(t, data[t]);
    }
    // recipe ingredients are not part of sync/pull — refresh via REST
    try {
      const recipes = await api.get('/recipes');
      for (const r of recipes ?? []) {
        if (Array.isArray(r.ingredients)) await upsertRecipeIngredients(r.id, r.ingredients);
      }
    } catch { /* offline or older server — keep local data */ }
    await purgeConfirmedLocalMovements();
    if (res?.synced_at) {
      await setLastSync(res.synced_at);
      await metaSet('last_sync_at', res.synced_at);
    }
    notifyDbChange();
  } finally {
    syncing = false;
    emit();
    if (dirty) { dirty = false; scheduleSync(200); }
  }
}

// ---------- React context ----------

interface SyncCtx {
  online: boolean;
  syncing: boolean;
  pending: number;
  failed: number;
  statusLabel: string;
  refresh: () => Promise<void>;
}

const Ctx = createContext<SyncCtx>({
  online: true, syncing: false, pending: 0, failed: 0,
  statusLabel: '', refresh: async () => {},
});
export const useSync = () => useContext(Ctx);

export function SyncProvider({ children }: { children: React.ReactNode }) {
  const [online, setOnline] = useState(true);
  const [syncingNow, setSyncingNow] = useState(false);
  const [pending, setPending] = useState(0);
  const [failed, setFailed] = useState(0);

  const refresh = useCallback(async () => {
    setPending(await pendingCount());
    setFailed(await failedCount());
  }, []);

  useEffect(() => {
    const unsub = NetInfo.addEventListener(state => {
      const isOnline = !!state.isConnected && state.isInternetReachable !== false;
      setOnline(isOnline);
      if (isOnline) { void refresh(); void pushThenPull().catch(() => {}); }
    });
    const l = () => { setSyncingNow(syncing); void refresh(); };
    listeners.add(l);
    void refresh();
    const iv = setInterval(() => { void refresh(); if (online) void pushThenPull().catch(() => {}); }, 30000);
    return () => { unsub(); listeners.delete(l); if (iv) clearInterval(iv); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const statusLabel = !online ? 'Offline — changes will sync later'
    : syncingNow ? 'Syncing…'
    : failed > 0 ? `${failed} change(s) need attention`
    : pending > 0 ? `${pending} change(s) waiting to sync`
    : 'All changes synced';

  return (
    <Ctx.Provider value={{ online, syncing: syncingNow, pending, failed, statusLabel, refresh }}>
      {children}
    </Ctx.Provider>
  );
}
