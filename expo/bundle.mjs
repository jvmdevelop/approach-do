import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.dirname(fileURLToPath(import.meta.url));
const app = path.join(root, "../app");
const out = path.join(root, "web");
const dist = path.join(out, "dist");
const gateway = (process.env.GATEWAY || "https://mydoc-gateway.onrender.com").replace(/\/$/, "");
if (!/^https?:\/\//.test(gateway)) throw new Error(`GATEWAY must be a URL: ${gateway}`);

execFileSync(
  "pnpm",
  ["exec", "vite", "build", "--outDir", dist, "--emptyOutDir", "--assetsInlineLimit", "100000000"],
  { cwd: app, stdio: "inherit", env: { ...process.env, VITE_GATEWAY_URL: gateway } },
);

const read = (url) => readFileSync(path.join(dist, url), "utf8");
let scripts = 0;
const html = read("index.html")
  .replace(/<link rel="icon"[^>]*>/, "")
  .replace(/<link rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/g, (_, url) => `<style>${read(url)}</style>`)
  .replace(/<script type="module"[^>]*src="([^"]+)"[^>]*><\/script>/g, (_, url) => {
    scripts += 1;
    return `<script type="module">${read(url).replace(/<\/script/gi, "<\\/script")}</script>`;
  });
if (scripts !== 1 || /<link[^>]+href="\/|url\(\/assets/.test(html)) throw new Error("app bundle has files left outside the page");

mkdirSync(out, { recursive: true });
writeFileSync(path.join(out, "page.html"), html);
writeFileSync(
  path.join(out, "bundle.ts"),
  `export const gateway: string = ${JSON.stringify(gateway)};\nexport const html: string = ${JSON.stringify(html)};\n`,
);
console.log(`web/bundle.ts: ${Math.round(html.length / 1024)} KB, ${gateway}`);
