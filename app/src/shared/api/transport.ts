import { invoke } from "@tauri-apps/api/core";
import { ApiFailure } from "./types";
import { mockRequest } from "./mock";

export const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const webGatewayUrl = (import.meta.env.VITE_GATEWAY_URL as string | undefined)?.replace(/\/$/, "") ?? "";

let demo = !isTauri && !webGatewayUrl;
let gatewayUrl = webGatewayUrl;
let authToken: string | null = null;
let onUnauthorized: (() => void) | null = null;

export function isDemoMode() {
  return demo;
}

export function gatewayLink(path: string) {
  return !demo && gatewayUrl ? `${gatewayUrl}${path}` : null;
}

export function setAuthToken(token: string | null) {
  authToken = token;
}

export function setUnauthorizedHandler(handler: (() => void) | null) {
  onUnauthorized = handler;
}

export async function initTransport() {
  if (!isTauri) return;
  try {
    gatewayUrl = (await invoke<string | null>("gateway_url")) ?? "";
    demo = !gatewayUrl;
  } catch {
    demo = true;
  }
}

type Method = "GET" | "POST" | "DELETE";
type Raw = { status: number; body: unknown };

async function send(method: Method, path: string, body: unknown): Promise<Raw> {
  if (demo) return mockRequest(method, path, body, authToken);
  if (isTauri)
    return invoke<Raw>("gateway_request", { request: { method, path, body: body ?? null, token: authToken } });
  const response = await fetch(`${webGatewayUrl}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

export async function request<T>(method: Method, path: string, body?: unknown): Promise<T> {
  let raw: Raw;
  try {
    raw = await send(method, path, body);
  } catch (error) {
    throw new ApiFailure(typeof error === "string" ? error : "gateway_unreachable");
  }
  if (raw.status >= 200 && raw.status < 300) return raw.body as T;
  const payload = (raw.body ?? {}) as { error?: string; details?: string | null };
  if (raw.status === 401 && authToken && payload.error === "unauthorized") onUnauthorized?.();
  throw new ApiFailure(payload.error ?? `http_${raw.status}`, payload.details ?? null, raw.status);
}
