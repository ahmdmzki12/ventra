import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "../api/client";
import type { User } from "../api/types";

interface Session {
  user: User | null;
  booted: boolean;
  setUser(u: User | null): void;
  refresh(): Promise<User | null>;
  logout(): Promise<void>;
}

const Ctx = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [booted, setBooted] = useState(false);

  const refresh = useCallback(async () => {
    let u: User | null = null;
    try {
      u = (await api<{ user: User | null }>("/auth/session")).user;
    } catch {
      u = null;
    }
    setUser(u);
    setBooted(true);
    return u;
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const logout = useCallback(async () => {
    try {
      await api("/auth/logout", { method: "POST" });
    } catch {
      /* already signed out */
    }
    setUser(null);
  }, []);

  useEffect(() => {
    document.body.classList.toggle("guest", !!user?.is_guest);
  }, [user]);

  const value = useMemo(() => ({ user, booted, setUser, refresh, logout }), [user, booted, refresh, logout]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): Session {
  const s = useContext(Ctx);
  if (!s) throw new Error("useSession outside SessionProvider");
  return s;
}

/** Where a signed-in account belongs: verify email first, then onboarding (new accounts), then home. */
export const homeFor = (u: User) => (!u.email_verified ? "/verify-email" : u.onboarded ? "/dashboard" : "/onboarding");
