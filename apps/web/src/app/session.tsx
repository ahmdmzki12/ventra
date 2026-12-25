import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { hasFeatureAccess } from "@ventra/shared";
import { api, onUnauthenticated } from "../api/client";
import type { User } from "../api/types";
import { hasSavedLanguagePreference, useLang, type Lang } from "../lib/i18n";

/**
 * Session rules:
 * - The session cookie has no expiry date, so closing the browser ends it.
 * - Closing every VENTRA tab ends it too, even in browsers that restore cookies on restart: open tabs keep a heartbeat in
 *   localStorage; a tab that starts fresh (no sessionStorage mark, so not a reload or a return from Google) while no
 *   other tab has beaten recently signs the old session out before showing anything.
 * - A session that ended (closed tabs, expired or revoked on the server) lands on the landing page with the
 *   "Sesi Anda Telah Berakhir" notice; signing out on purpose does not show it.
 */
const ALIVE = "ventra_alive"; // localStorage: last heartbeat of any open tab (ms)
const HAD = "ventra_had_session"; // localStorage: this browser had a signed-in session that was not closed by "Keluar"
const TAB = "ventra_tab"; // sessionStorage: this tab already ran the app (survives reloads and redirects, not closing)
const BEAT_MS = 15_000;
// background tabs may run timers only once a minute, so allow a few missed beats before calling the browser "closed"
const CLOSED_AFTER_MS = 150_000;

const store = (s: () => Storage) => ({
  get: (k: string) => {
    try {
      return s().getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string) => {
    try {
      s().setItem(k, v);
    } catch {
      /* storage unavailable */
    }
  },
  del: (k: string) => {
    try {
      s().removeItem(k);
    } catch {
      /* storage unavailable */
    }
  },
});
const local = store(() => localStorage);
const tab = store(() => sessionStorage);

/** Decided once per page load, before anything else writes the heartbeat. */
const freshStart = (() => {
  const reopened = !tab.get(TAB);
  const last = Number(local.get(ALIVE) || 0);
  tab.set(TAB, "1");
  return reopened && Date.now() - last > CLOSED_AFTER_MS;
})();

interface Session {
  user: User | null;
  booted: boolean;
  /** The previous session ended without "Keluar": show the notice. */
  expired: boolean;
  dismissExpired(): void;
  setUser(u: User | null): void;
  refresh(): Promise<User | null>;
  logout(): Promise<void>;
}

const Ctx = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUserState] = useState<User | null>(null);
  const [booted, setBooted] = useState(false);
  const [expired, setExpired] = useState(false);
  const userRef = useRef<User | null>(null);

  const setUser = useCallback((u: User | null) => {
    userRef.current = u;
    setUserState(u);
    if (u) {
      local.set(HAD, "1");
      setExpired(false);
    }
  }, []);

  /** The server no longer accepts this session. */
  const ended = useCallback(() => {
    const had = !!userRef.current || local.get(HAD) === "1";
    local.del(HAD);
    userRef.current = null;
    setUserState(null);
    if (had) setExpired(true);
  }, []);

  const refresh = useCallback(async () => {
    let u: User | null = null;
    try {
      u = (await api<{ user: User | null }>("/auth/session")).user;
    } catch {
      u = null;
    }
    if (u) setUser(u);
    else ended();
    setBooted(true);
    return u;
  }, [setUser, ended]);

  // first load: every VENTRA tab was closed -> end the session that the browser kept, then check the status
  useEffect(() => {
    void (async () => {
      if (freshStart && local.get(HAD) === "1") {
        try {
          await api("/auth/logout", { method: "POST" });
        } catch {
          /* already gone */
        }
      }
      await refresh();
    })();
  }, [refresh]);

  // heartbeat while any tab is open
  useEffect(() => {
    const beat = () => local.set(ALIVE, String(Date.now()));
    beat();
    const t = setInterval(beat, BEAT_MS);
    addEventListener("pagehide", beat);
    return () => {
      clearInterval(t);
      removeEventListener("pagehide", beat);
    };
  }, []);

  // any API call answered 401 while signed in; another tab signed out; a page restored from the back/forward cache
  useEffect(() => {
    const offUnauth = onUnauthenticated(() => {
      if (userRef.current) ended();
    });
    const onStorage = (e: StorageEvent) => {
      if (e.key === HAD && e.newValue === null && userRef.current) {
        userRef.current = null;
        setUserState(null);
      }
    };
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) void refresh();
    };
    addEventListener("storage", onStorage);
    addEventListener("pageshow", onShow);
    return () => {
      offUnauth();
      removeEventListener("storage", onStorage);
      removeEventListener("pageshow", onShow);
    };
  }, [ended, refresh]);

  const logout = useCallback(async () => {
    try {
      await api("/auth/logout", { method: "POST" });
    } catch {
      /* already signed out */
    }
    local.del(HAD);
    userRef.current = null;
    setUserState(null);
    setExpired(false);
  }, []);

  const dismissExpired = useCallback(() => setExpired(false), []);

  useEffect(() => {
    document.body.classList.toggle("guest", !!user?.is_guest);
  }, [user]);

  // An explicit account/device choice wins; without one, the browser language remains the default. Changing the language
  // while signed in saves it on the account (emails and reports use it).
  const { lang, setLang } = useLang();
  const langFor = useRef<string | null>(null);
  const saveLang = useCallback(
    (l: Lang) => {
      api<{ user: User }>("/account/lang", { method: "PUT", json: { lang: l } }).then(
        (r) => userRef.current?.id === r.user.id && setUser(r.user),
        () => {}, // not saved: the device keeps its choice
      );
    },
    [setUser],
  );
  useEffect(() => {
    if (!user || user.is_guest) {
      langFor.current = null;
      return;
    }
    if (langFor.current === user.id) return;
    langFor.current = user.id;
    if (user.lang && user.lang !== lang) setLang(user.lang);
    else if (!user.lang && hasSavedLanguagePreference()) saveLang(lang);
  }, [user]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const u = userRef.current;
    if (u && !u.is_guest && langFor.current === u.id && u.lang !== lang) saveLang(lang);
  }, [lang]); // eslint-disable-line react-hooks/exhaustive-deps

  const value = useMemo(
    () => ({ user, booted, expired, dismissExpired, setUser, refresh, logout }),
    [user, booted, expired, dismissExpired, setUser, refresh, logout],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): Session {
  const s = useContext(Ctx);
  if (!s) throw new Error("useSession outside SessionProvider");
  return s;
}

/** Where a signed-in account belongs: verify email first, then onboarding (new accounts), then home. */
export const homeFor = (u: User) =>
  !u.email_verified
    ? "/verify-email"
    : u.onboarded
      ? hasFeatureAccess(u.goal, "smart_purchase", u.onboarded) && !hasFeatureAccess(u.goal, "business_starter", u.onboarded)
        ? "/dashboard/ads"
        : "/dashboard"
      : "/onboarding";
