import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';

// API base URL resolution order:
//  1. EXPO_PUBLIC_API_URL env var (set in .env or eas.json)
//  2. app.json extra.apiUrl
//  3. platform default: Android emulator -> 10.0.2.2, else localhost
const envUrl = process.env.EXPO_PUBLIC_API_URL;
const extraUrl = (Constants.expoConfig?.extra as any)?.apiUrl as string | undefined;
export const API_BASE: string = (
  envUrl ||
  extraUrl ||
  (Platform.OS === 'android' ? 'http://10.0.2.2:4000' : 'http://localhost:4000')
).replace(/\/+$/, '');

export const API_PREFIX = `${API_BASE}/api`;

const TOKEN_KEY = 'mm_token';
const USER_KEY = 'mm_user';
const ORG_KEY = 'mm_org';
const DEVICE_KEY = 'mm_device_id';
const LAST_SYNC_KEY = 'mm_last_sync';

export async function saveSession(token: string, user: any, org: any) {
  await SecureStore.setItemAsync(TOKEN_KEY, token);
  await AsyncStorage.setItem(USER_KEY, JSON.stringify(user ?? null));
  await AsyncStorage.setItem(ORG_KEY, JSON.stringify(org ?? null));
}
export async function loadSession(): Promise<{ token: string | null; user: any; org: any }> {
  const token = await SecureStore.getItemAsync(TOKEN_KEY).catch(() => null);
  const user = await AsyncStorage.getItem(USER_KEY).then(v => (v ? JSON.parse(v) : null)).catch(() => null);
  const org = await AsyncStorage.getItem(ORG_KEY).then(v => (v ? JSON.parse(v) : null)).catch(() => null);
  return { token, user, org };
}
export async function clearSession() {
  await SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => {});
  await AsyncStorage.multiRemove([USER_KEY, ORG_KEY]).catch(() => {});
}

export async function getDeviceId(): Promise<string> {
  let id = await AsyncStorage.getItem(DEVICE_KEY);
  if (!id) {
    const { randomUUID } = await import('expo-crypto');
    id = randomUUID();
    await AsyncStorage.setItem(DEVICE_KEY, id);
  }
  return id;
}
export async function getLastSync(): Promise<string> {
  return (await AsyncStorage.getItem(LAST_SYNC_KEY)) ?? '1970-01-01T00:00:00.000Z';
}
export async function setLastSync(iso: string) {
  await AsyncStorage.setItem(LAST_SYNC_KEY, iso);
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

let authToken: string | null = null;
export function setAuthToken(t: string | null) { authToken = t; }
export function getAuthToken() { return authToken; }

async function request(method: string, path: string, body?: any): Promise<any> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (authToken) headers['Authorization'] = `Bearer ${authToken}`;
  let res: Response;
  try {
    res = await fetch(`${API_PREFIX}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (e: any) {
    throw new ApiError(0, 'Cannot reach server — check connection');
  }
  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    const msg = (data && (data.error || data.message)) || `HTTP ${res.status}`;
    throw new ApiError(res.status, typeof msg === 'string' ? msg : JSON.stringify(msg));
  }
  return data;
}

export const api = {
  get: (path: string) => request('GET', path),
  post: (path: string, body?: any) => request('POST', path, body),
  put: (path: string, body?: any) => request('PUT', path, body),
  patch: (path: string, body?: any) => request('PATCH', path, body),
};

export const login = (username: string, password: string) =>
  api.post('/auth/login', { username, password });
