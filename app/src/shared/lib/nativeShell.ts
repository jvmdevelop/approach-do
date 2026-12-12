import type { Reminder } from "./reminders";

type Message = { type: "open"; url: string } | { type: "reminders"; reminders: Reminder[] };

export type ShellRequest =
  | { type: "vault"; op: "get" | "delete"; key: string }
  | { type: "vault"; op: "set"; key: string; value: string }
  | { type: "biometric"; op: "kind" }
  | { type: "biometric"; op: "check"; reason: string; cancel: string }
  | { type: "document"; html: string; title: string };

type Reply = { ok: true; value?: unknown } | { ok: false; error?: string };

type ShellWindow = Window & {
  ReactNativeWebView?: { postMessage: (message: string) => void };
  __MYDOC_LANGUAGE__?: string;
  __MYDOC_REPLY__?: (id: number, reply: Reply) => void;
};

const shell = window as ShellWindow;
const REPLY_TIMEOUT_MS = 120_000;
const pending = new Map<number, (reply: Reply) => void>();
let nextId = 1;

export const isExpo = shell.ReactNativeWebView !== undefined;

export const deviceLanguage = shell.__MYDOC_LANGUAGE__ ?? navigator.language;

shell.__MYDOC_REPLY__ = (id, reply) => {
  pending.get(id)?.(reply);
  pending.delete(id);
};

export function postToShell(message: Message) {
  shell.ReactNativeWebView?.postMessage(JSON.stringify(message));
}

export function askShell<T>(request: ShellRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    if (!shell.ReactNativeWebView) {
      reject(new Error("no shell"));
      return;
    }
    const id = nextId++;
    const timer = window.setTimeout(() => {
      if (pending.delete(id)) reject(new Error("shell timeout"));
    }, REPLY_TIMEOUT_MS);
    pending.set(id, (reply) => {
      window.clearTimeout(timer);
      if (reply.ok) resolve(reply.value as T);
      else reject(new Error(reply.error ?? "shell error"));
    });
    shell.ReactNativeWebView.postMessage(JSON.stringify({ ...request, id }));
  });
}
