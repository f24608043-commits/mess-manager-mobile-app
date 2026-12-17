"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { useRouter, usePathname } from "next/navigation";
import { getStoredUser, getStoredOrg, getToken, clearSession } from "./api";
import { startSyncEngine } from "./sync";
import type { User, Org } from "./types";

interface Session {
  user: User | null;
  org: Org | null;
  ready: boolean;
  logout: () => void;
}

const Ctx = createContext<Session>({
  user: null,
  org: null,
  ready: false,
  logout: () => {},
});

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [org, setOrg] = useState<Org | null>(null);
  const [ready, setReady] = useState(false);
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (pathname === "/login") {
      setReady(true);
      return;
    }
    const token = getToken();
    if (!token) {
      router.replace("/login");
      setReady(true);
      return;
    }
    setUser(getStoredUser<User>());
    setOrg(getStoredOrg<Org>());
    setReady(true);
    startSyncEngine();
  }, [pathname, router]);

  const logout = () => {
    clearSession();
    router.replace("/login");
  };

  return (
    <Ctx.Provider value={{ user, org, ready, logout }}>{children}</Ctx.Provider>
  );
}

export function useSession() {
  return useContext(Ctx);
}
