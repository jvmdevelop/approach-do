import {
  Schedule,
  cancel,
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from "@tauri-apps/plugin-notification";
import { isDemoMode, isTauri } from "../api/transport";
import { isExpo, postToShell } from "./nativeShell";

export type Reminder = { key: string; at: number; title: string; body: string };

const STORAGE_KEY = "mydoc.reminders";

let queue: Promise<void> = Promise.resolve();

function supported() {
  return isTauri && !isDemoMode() && /Android|iPhone|iPad/i.test(navigator.userAgent);
}

function notificationId(key: string) {
  let hash = 0;
  for (const char of key) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) | 0;
  return Math.abs(hash % 2147483647) || 1;
}

function scheduled(): number[] {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

async function apply(reminders: Reminder[]) {
  const old = scheduled();
  if (old.length) await cancel(old);
  localStorage.removeItem(STORAGE_KEY);
  const future = reminders.filter((reminder) => reminder.at * 1000 > Date.now() + 5000);
  if (!future.length) return;
  if (!(await isPermissionGranted()) && (await requestPermission()) !== "granted") return;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(future.map((reminder) => notificationId(reminder.key))));
  for (const { key, at, title, body } of future) {
    sendNotification({
      id: notificationId(key),
      title,
      body,
      autoCancel: true,
      schedule: Schedule.at(new Date(at * 1000), false, true),
    });
  }
}

export function setReminders(reminders: Reminder[]) {
  if (isExpo && !isDemoMode()) return postToShell({ type: "reminders", reminders });
  if (!supported()) return;
  queue = queue.then(() => apply(reminders)).catch(() => undefined);
}
