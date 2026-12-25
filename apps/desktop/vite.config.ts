import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const pkg = JSON.parse(
  readFileSync(new URL("./package.json", import.meta.url), "utf8"),
) as { version: string };

const ASSETS_ROOT = resolve(__dirname, "../../packages/assets");
const LOGO_FILE = resolve(ASSETS_ROOT, "logo.png");
const DESKTOP_BG_DIR = resolve(ASSETS_ROOT, "backgrounds/desktop");
const SAFE_SVG_NAME = /^[a-z0-9-]+\.svg$/i;

function desktopAssetsMiddleware(
  req: IncomingMessage,
  res: ServerResponse,
  next: () => void,
) {
  const pathname = (req.url ?? "").split("?")[0];
  if (pathname === "/logo.png" && existsSync(LOGO_FILE)) {
    res.setHeader("Content-Type", "image/png");
    res.end(readFileSync(LOGO_FILE));
    return;
  }
  if (pathname.startsWith("/backgrounds/")) {
    const fileName = pathname.slice("/backgrounds/".length);
    if (SAFE_SVG_NAME.test(fileName)) {
      const target = resolve(DESKTOP_BG_DIR, fileName);
      if (existsSync(target)) {
        res.setHeader("Content-Type", "image/svg+xml");
        res.end(readFileSync(target));
        return;
      }
    }
  }
  next();
}

function desktopAssetsPlugin(): Plugin {
  let outDir = resolve(__dirname, "dist");
  return {
    name: "dolatodo-desktop-assets",
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    configureServer(server) {
      server.middlewares.use(desktopAssetsMiddleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(desktopAssetsMiddleware);
    },
    closeBundle() {
      mkdirSync(outDir, { recursive: true });
      copyFileSync(LOGO_FILE, resolve(outDir, "logo.png"));

      const bgOutDir = resolve(outDir, "backgrounds");
      mkdirSync(bgOutDir, { recursive: true });
      for (const name of readdirSync(DESKTOP_BG_DIR)) {
        if (name.endsWith(".svg")) {
          copyFileSync(resolve(DESKTOP_BG_DIR, name), resolve(bgOutDir, name));
        }
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), desktopAssetsPlugin()],
  publicDir: false,
  resolve: {
    alias: {
      "@dolatodo/core": resolve(__dirname, "../../packages/core/src"),
    },
  },
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**"] },
  },
  build: { target: "chrome110" },
});
