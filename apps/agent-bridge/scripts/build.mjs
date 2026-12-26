import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const scriptsDir = path.dirname(fileURLToPath(import.meta.url));
const packageRoot = path.resolve(scriptsDir, "..");
const { version } = JSON.parse(readFileSync(path.join(packageRoot, "package.json"), "utf8"));
// --desktop：打进桌面安装包，由软件写到数据目录后用 node 启动。
// 那里没有 package.json，要用 .mjs 才会按 ES 模块运行
const desktop = process.argv.includes("--desktop");

await build({
  entryPoints: {
    cli: path.join(packageRoot, "src", "bin.ts"),
    mcp: path.join(packageRoot, "src", "mcp-bin.ts"),
  },
  outdir: desktop
    ? path.resolve(packageRoot, "../desktop/dist/agent")
    : path.join(packageRoot, "dist"),
  outExtension: desktop ? { ".js": ".mjs" } : {},
  minify: desktop,
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
  banner: { js: "#!/usr/bin/env node" },
  define: { __BRIDGE_VERSION__: JSON.stringify(version) },
  sourcemap: false,
  logLevel: "info",
});
