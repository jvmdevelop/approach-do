import { createContext, useCallback, useContext, useMemo, useState, type PropsWithChildren } from "react";
import type { Clinic } from "../../../shared/api/types";
import { clearCache } from "../../../shared/lib/useResource";

export type Role = "patient" | "doctor";

export type Session = {
  role: Role;
  clinic: Clinic;
  personId: number;
  name: string;
  branchId: number | null;
};

type SessionContextValue = {
  session: Session | null;
  signIn: (session: Session, remember: boolean) => void;
  signOut: () => void;
  setBranch: (branchId: number) => void;
};

const STORAGE_KEY = "mydoc.session";
const SessionContext = createContext<SessionContextValue | null>(null);

function isSession(value: unknown): value is Session {
  const v = value as Session;
  return Boolean(v) && (v.role === "patient" || v.role === "doctor") && typeof v.personId === "number" && typeof v.clinic?.id === "string";
}

function restore(): Session | null {
  for (const storage of [localStorage, sessionStorage]) {
    try {
      const value = JSON.parse(storage.getItem(STORAGE_KEY) ?? "null");
      if (isSession(value)) return value;
    } catch {
      storage.removeItem(STORAGE_KEY);
    }
  }
  return null;
}

function persist(session: Session | null, remember = localStorage.getItem(STORAGE_KEY) !== null) {
  localStorage.removeItem(STORAGE_KEY);
  sessionStorage.removeItem(STORAGE_KEY);
  if (session) (remember ? localStorage : sessionStorage).setItem(STORAGE_KEY, JSON.stringify(session));
}

export function SessionProvider({ children }: PropsWithChildren) {
  const [session, setSession] = useState<Session | null>(restore);

  const signIn = useCallback((next: Session, remember: boolean) => {
    clearCache();
    persist(next, remember);
    setSession(next);
  }, []);

  const signOut = useCallback(() => {
    clearCache();
    persist(null);
    setSession(null);
  }, []);

  const setBranch = useCallback((branchId: number) => {
    setSession((current) => {
      if (!current) return current;
      const next = { ...current, branchId };
      persist(next);
      return next;
    });
  }, []);

  const value = useMemo(() => ({ session, signIn, signOut, setBranch }), [session, signIn, signOut, setBranch]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const value = useContext(SessionContext);
  if (!value) throw new Error("useSession outside SessionProvider");
  return value;
}

export function useActiveSession() {
  const value = useSession();
  if (!value.session) throw new Error("No active session");
  return { ...value, session: value.session };
}
