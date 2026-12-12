import { useSyncExternalStore } from "react";
import { vaultDelete, vaultGet, vaultSet } from "./vault";

export type LockSettings = { biometric: boolean };
export type PinCheck = "ok" | "wrong" | "blocked";

export const PIN_LENGTH = 4;
export const MAX_ATTEMPTS = 5;

const SETTINGS_KEY = "mydoc.lock";
const FAILS_KEY = "mydoc.lock.fails";
const SECRET_KEY = "pin";
const ITERATIONS = 150_000;

const listeners = new Set<() => void>();
let cached: { raw: string | null; value: LockSettings | null } = { raw: null, value: null };

function read(): LockSettings | null {
  const raw = localStorage.getItem(SETTINGS_KEY);
  if (raw === cached.raw) return cached.value;
  let value: LockSettings | null = null;
  try {
    const parsed = JSON.parse(raw ?? "null");
    if (parsed && typeof parsed.biometric === "boolean") value = { biometric: parsed.biometric };
  } catch {
    value = null;
  }
  cached = { raw, value };
  return value;
}

function write(value: LockSettings | null) {
  if (value) localStorage.setItem(SETTINGS_KEY, JSON.stringify(value));
  else localStorage.removeItem(SETTINGS_KEY);
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useLockSettings() {
  return useSyncExternalStore(subscribe, read);
}

export function lockSettings() {
  return read();
}

function toBase64(bytes: ArrayBuffer | Uint8Array) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}

async function derive(pin: string, salt: string) {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode(salt), iterations: ITERATIONS },
    material,
    256,
  );
  return toBase64(bits);
}

export async function setPin(pin: string) {
  const salt = toBase64(crypto.getRandomValues(new Uint8Array(16)));
  const hash = await derive(pin, salt);
  await vaultSet(SECRET_KEY, JSON.stringify({ salt, hash }));
  localStorage.removeItem(FAILS_KEY);
  write({ biometric: read()?.biometric ?? false });
}

export function isWeakPin(pin: string) {
  const digits = [...pin].map(Number);
  const steps = new Set(digits.slice(1).map((digit, i) => digit - digits[i]));
  return steps.size === 1 && [0, 1, -1].includes([...steps][0]);
}

export function setBiometric(biometric: boolean) {
  if (read()) write({ biometric });
}

export function attemptsLeft() {
  return Math.max(MAX_ATTEMPTS - Number(localStorage.getItem(FAILS_KEY) ?? 0), 0);
}

export async function checkPin(pin: string): Promise<PinCheck> {
  const stored = JSON.parse((await vaultGet(SECRET_KEY)) ?? "null") as { salt: string; hash: string } | null;
  if (!stored) return "blocked";
  if ((await derive(pin, stored.salt)) === stored.hash) {
    localStorage.removeItem(FAILS_KEY);
    return "ok";
  }
  const fails = MAX_ATTEMPTS - attemptsLeft() + 1;
  localStorage.setItem(FAILS_KEY, String(fails));
  return fails >= MAX_ATTEMPTS ? "blocked" : "wrong";
}

export function passedBiometric() {
  localStorage.removeItem(FAILS_KEY);
}

export async function clearLock() {
  localStorage.removeItem(FAILS_KEY);
  write(null);
  await vaultDelete(SECRET_KEY).catch(() => undefined);
}
