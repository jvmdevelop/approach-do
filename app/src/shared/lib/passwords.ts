import { invoke } from "@tauri-apps/api/core";
import { isDemoMode, isTauri } from "../api/transport";

export type SaveOutcome = "saved" | "cancelled" | "unavailable";

const STORAGE_KEY = "mydoc.savedLogins";

export function canSavePassword() {
  return isTauri && !isDemoMode() && /Android/i.test(navigator.userAgent);
}

function savedLogins(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

export async function savePassword(login: string, password: string): Promise<SaveOutcome> {
  if (!canSavePassword()) return "unavailable";
  try {
    const outcome = await invoke<SaveOutcome>("save_password", { login, password });
    if (outcome === "saved") localStorage.setItem(STORAGE_KEY, JSON.stringify([...new Set([...savedLogins(), login])]));
    return outcome;
  } catch {
    return "unavailable";
  }
}

export function offerPassword(login: string, password: string) {
  if (!savedLogins().includes(login)) void savePassword(login, password);
}
