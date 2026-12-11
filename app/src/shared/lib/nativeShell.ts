import type { Reminder } from "./reminders";

type Message = { type: "open"; url: string } | { type: "reminders"; reminders: Reminder[] };

type ShellWindow = Window & {
  ReactNativeWebView?: { postMessage: (message: string) => void };
  __MYDOC_LANGUAGE__?: string;
};

const shell = window as ShellWindow;

export const isExpo = shell.ReactNativeWebView !== undefined;

export const deviceLanguage = shell.__MYDOC_LANGUAGE__ ?? navigator.language;

export function postToShell(message: Message) {
  shell.ReactNativeWebView?.postMessage(JSON.stringify(message));
}
