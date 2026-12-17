import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { api, login as apiLogin, loadSession, saveSession, clearSession, setAuthToken } from './api';
import { initDb, metaSet } from './db';
import { pushThenPull } from './sync';

interface Session {
  token: string | null;
  user: any;
  org: any;
  ready: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const Ctx = createContext<Session>({
  token: null, user: null, org: null, ready: false,
  login: async () => {}, logout: async () => {}, refreshUser: async () => {},
});
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<any>(null);
  const [org, setOrg] = useState<any>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        await initDb();
        const s = await loadSession();
        if (s.token) {
          setAuthToken(s.token);
          setUser(s.user); setOrg(s.org); setToken(s.token);
          try {
            const me = await api.get('/auth/me');
            if (me?.user) { setUser(me.user); setOrg(me.org ?? s.org); await saveSession(s.token, me.user, me.org ?? s.org); }
          } catch { /* offline — use cached session */ }
          void pushThenPull().catch(() => {});
        }
      } finally {
        setReady(true);
      }
    })();
  }, []);

  const login = useCallback(async (username: string, password: string) => {
    const res = await apiLogin(username, password);
    setAuthToken(res.token);
    setToken(res.token); setUser(res.user); setOrg(res.org);
    await saveSession(res.token, res.user, res.org);
    if (res.org?.id) await metaSet('org_id', res.org.id).catch(() => {});
    void pushThenPull().catch(() => {});
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const me = await api.get('/auth/me');
      if (me?.user) { setUser(me.user); setOrg(me.org); await saveSession(token!, me.user, me.org); }
    } catch {}
  }, [token]);

  const logout = useCallback(async () => {
    setAuthToken(null);
    setToken(null); setUser(null); setOrg(null);
    await clearSession();
  }, []);

  return (
    <Ctx.Provider value={{ token, user, org, ready, login, logout, refreshUser }}>
      {children}
    </Ctx.Provider>
  );
}
