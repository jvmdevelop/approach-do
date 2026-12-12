import { invoke } from "@tauri-apps/api/core";
import { isTauri } from "../api/transport";
import { askShell, isExpo } from "./nativeShell";

export type BiometricKind = "face" | "fingerprint" | "biometric";
export type VaultPlace = "keychain" | "keystore" | "browser";

export const isIos = /iPhone|iPad|iPod/i.test(navigator.userAgent);
const isAndroidTauri = isTauri && /Android/i.test(navigator.userAgent);
const LOCAL_PREFIX = "mydoc.vault.";

export const vaultPlace: VaultPlace = isExpo
  ? isIos
    ? "keychain"
    : "keystore"
  : isAndroidTauri
    ? "keystore"
    : "browser";

export async function vaultGet(key: string): Promise<string | null> {
  if (isExpo) return (await askShell<string | null>({ type: "vault", op: "get", key })) ?? null;
  if (isAndroidTauri) return (await invoke<string | null>("vault_get", { key })) ?? null;
  return localStorage.getItem(LOCAL_PREFIX + key);
}

export async function vaultSet(key: string, value: string) {
  if (isExpo) await askShell({ type: "vault", op: "set", key, value });
  else if (isAndroidTauri) await invoke("vault_set", { key, value });
  else localStorage.setItem(LOCAL_PREFIX + key, value);
}

export async function vaultDelete(key: string) {
  if (isExpo) await askShell({ type: "vault", op: "delete", key });
  else if (isAndroidTauri) await invoke("vault_delete", { key });
  else localStorage.removeItem(LOCAL_PREFIX + key);
}

let kindRequest: Promise<BiometricKind | null> | null = null;

export function biometricKind(): Promise<BiometricKind | null> {
  kindRequest ??= (async () => {
    try {
      if (isExpo) return (await askShell<BiometricKind | null>({ type: "biometric", op: "kind" })) ?? null;
      if (isAndroidTauri) return (await invoke<BiometricKind | null>("biometric_kind")) ?? null;
    } catch {
      return null;
    }
    return null;
  })();
  return kindRequest;
}

export async function biometricCheck(reason: string, cancel: string): Promise<boolean> {
  try {
    if (isExpo) return Boolean(await askShell<boolean>({ type: "biometric", op: "check", reason, cancel }));
    if (isAndroidTauri) return await invoke<boolean>("biometric_check", { reason, cancel });
  } catch {
    return false;
  }
  return false;
}
