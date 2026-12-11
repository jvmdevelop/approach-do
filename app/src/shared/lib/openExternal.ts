import { openUrl } from "@tauri-apps/plugin-opener";
import { isTauri } from "../api/transport";
import { isExpo, postToShell } from "./nativeShell";

export function openExternal(url: string) {
  if (!/^https?:\/\//i.test(url)) return;
  if (isTauri) void openUrl(url);
  else if (isExpo) postToShell({ type: "open", url });
  else window.open(url, "_blank", "noopener,noreferrer");
}
