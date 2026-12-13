import { createContext, useCallback, useContext, useEffect, useMemo, useState, type PropsWithChildren } from "react";
import type { AuthResult, SessionUser } from "../../../shared/api/types";
import { api } from "../../../shared/api/gateway";
import { setAuthToken, setUnauthorizedHandler } from "../../../shared/api/transport";
import { setReminders } from "../../../shared/lib/reminders";
import { clearCache } from "../../../shared/lib/useResource";
import { clearLock } from "../../../shared/lib/appLock";

export type Role = SessionUser["role"];

export type Session = SessionUser & { token: string };

type SessionContextValue = {
  session: Session | null;
  signIn: (result: AuthResult, remember: boolean) => void;
  signOut: () => void;
  offerPin: boolean;
  dismissPinOffer: () => void;
  setBranch: (branchId: number) => void;
};

const STORAGE_KEY = "mydoc.session";
const SessionContext = createContext<SessionContextValue | null>(null);

function isSession(value: unknown): value is Session {
  const v = value as Session;
  return (
    Boolean(v) &&
    (v.role === "patient" || v.role === "doctor" || v.role === "manager") &&
    typeof v.personId === "number" &&
    typeof v.clinic?.id === "string" &&
    typeof v.token === "string"
  );
}

function restore(): Session | null {
  for (const storage of [localStorage, sessionStorage]) {
    try {
      const value = JSON.parse(storage.getItem(STORAGE_KEY) ?? "null");
      if (isSession(value)) {
        setAuthToken(value.token);
        return value;
      }
      storage.removeItem(STORAGE_KEY);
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
  const [offerPin, setOfferPin] = useState(false);
  const dismissPinOffer = useCallback(() => setOfferPin(false), []);

  const reset = useCallback(() => {
    clearCache();
    setAuthToken(null);
    persist(null);
    setReminders([]);
    void clearLock();
    setOfferPin(false);
    setSession(null);
  }, []);

  const signIn = useCallback((result: AuthResult, remember: boolean) => {
    clearCache();
    const next: Session = { ...result.user, token: result.token };
    setAuthToken(next.token);
    persist(next, remember);
    setOfferPin(remember);
    setSession(next);
  }, []);

  const signOut = useCallback(() => {
    void api
      .logout()
      .catch(() => undefined)
      .finally(reset);
  }, [reset]);

  const setBranch = useCallback((branchId: number) => {
    setSession((current) => {
      if (!current) return current;
      const next = { ...current, branchId };
      persist(next);
      return next;
    });
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(reset);
    return () => setUnauthorizedHandler(null);
  }, [reset]);

  const value = useMemo(
    () => ({ session, signIn, signOut, offerPin, dismissPinOffer, setBranch }),
    [session, signIn, signOut, offerPin, dismissPinOffer, setBranch],
  );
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
