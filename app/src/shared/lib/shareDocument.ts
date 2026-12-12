import { invoke } from "@tauri-apps/api/core";
import { isTauri } from "../api/transport";
import { askShell, isExpo } from "./nativeShell";

const isAndroidTauri = isTauri && /Android/i.test(navigator.userAgent);

function printInFrame(html: string) {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;width:0;height:0;border:0;right:0;bottom:0";
  frame.srcdoc = html;
  frame.onload = () => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    window.setTimeout(() => frame.remove(), 60_000);
  };
  document.body.appendChild(frame);
}

export async function shareDocument(html: string, title: string) {
  if (isExpo) return Boolean(await askShell<boolean>({ type: "document", html, title }));
  if (isAndroidTauri) return invoke<boolean>("print_html", { html, title });
  printInFrame(html);
  return true;
}
