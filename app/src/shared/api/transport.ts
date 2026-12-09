import { invoke } from "@tauri-apps/api/core";
import { ApiFailure } from "./types";
import { mockCommand } from "./mock";

export const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export const isDemoMode = !isTauri;

type CommandError = { message?: string; details?: string | null };

export async function command<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  try {
    return isTauri ? await invoke<T>(name, args) : await mockCommand<T>(name, args);
  } catch (error) {
    if (error instanceof ApiFailure) throw error;
    if (typeof error === "string") throw new ApiFailure(error);
    const value = error as CommandError;
    throw new ApiFailure(value?.message ?? String(error), value?.details ?? null);
  }
}
