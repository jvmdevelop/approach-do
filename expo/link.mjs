import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const root = path.dirname(fileURLToPath(import.meta.url));
const target = path.join(root, "../gateway/expo-link");
const types = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", ttf: "font/ttf", otf: "font/otf", json: "application/json" };

const sha = (data) => createHash("sha256").update(data).digest();
const md5 = (data) => createHash("md5").update(data).digest("hex");
const uuid = (hex) => `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;

const out = mkdtempSync(path.join(tmpdir(), "mydoc-link-"));
try {
  execFileSync("npx", ["expo", "export", "--platform", "ios", "--platform", "android", "--no-bytecode", "--output-dir", out], {
    cwd: root,
    stdio: "inherit",
  });
  const config = JSON.parse(execFileSync("npx", ["expo", "config", "--type", "public", "--json"], { cwd: root, encoding: "utf8" }));
  delete config.updates;
  delete config.owner;
  delete config.extra;
  const meta = JSON.parse(readFileSync(path.join(out, "metadata.json"), "utf8"));

  rmSync(target, { recursive: true, force: true });
  mkdirSync(path.join(target, "files"), { recursive: true });
  const save = (name, data) => {
    const packed = gzipSync(data, { level: 9 });
    const gzip = packed.length < data.length * 0.9;
    writeFileSync(path.join(target, "files", gzip ? `${name}.gz` : name), gzip ? packed : data);
  };

  const platforms = {};
  for (const [platform, files] of Object.entries(meta.fileMetadata)) {
    const bundle = readFileSync(path.join(out, files.bundle));
    const bundleFile = `${platform}-${md5(bundle)}.js`;
    save(bundleFile, bundle);
    const assets = files.assets.map((asset) => {
      const data = readFileSync(path.join(out, asset.path));
      const key = path.basename(asset.path);
      const file = `${key}.${asset.ext}`;
      save(file, data);
      return {
        hash: sha(data).toString("base64url"),
        key,
        contentType: types[asset.ext] ?? "application/octet-stream",
        fileExtension: `.${asset.ext}`,
        file,
      };
    });
    platforms[platform] = {
      id: uuid(sha(Buffer.concat([bundle, Buffer.from(platform)])).toString("hex")),
      launchAsset: {
        hash: sha(bundle).toString("base64url"),
        key: md5(bundle),
        contentType: "application/javascript",
        fileExtension: ".bundle",
        file: bundleFile,
      },
      assets,
    };
  }

  const build = { createdAt: new Date().toISOString(), runtimeVersion: `exposdk:${config.sdkVersion}`, config, platforms };
  writeFileSync(path.join(target, "build.json"), JSON.stringify(build));
  console.log(`gateway/expo-link: runtime ${build.runtimeVersion}, ${Object.keys(platforms).join(", ")}`);
} finally {
  rmSync(out, { recursive: true, force: true });
}
