# Technical Design: Monorepo Hygiene, CI Coverage, and Desktop Asset Isolation

## 1. Desktop Asset Whitelist Plugin (`apps/desktop/vite.config.ts`)

将 `publicDir` 设为 `false`，新增内联 Vite 插件 `desktopAssetsPlugin()`：
- **输入目录**：
  - `assetsRoot = resolve(__dirname, "../../packages/assets")`
  - `desktopBgDir = resolve(assetsRoot, "backgrounds/desktop")`
- **Dev / Preview 服务（`configureServer` & `configurePreviewServer`）**：
  - 拦截 `GET /logo.png` → 返回 `packages/assets/logo.png`（`image/png`）。
  - 拦截 `GET /backgrounds/<name>.svg`（校验文件名无路径穿越且匹配 `/^[a-z0-9-]+\.svg$/i`）→ 返回 `packages/assets/backgrounds/desktop/<name>.svg`（`image/svg+xml`）。
- **Build 产物（`closeBundle` 或 `generateBundle`）**：
  - 将 `packages/assets/logo.png` 拷贝至 `dist/logo.png`。
  - 仅遍历 `packages/assets/backgrounds/desktop/*.svg`，拷贝至 `dist/backgrounds/<name>.svg`。
- **结果**：`presetUrl(id)` 仍返回 `/backgrounds/${id}.svg`，桌面端组件 `/logo.png` 与 CSS 零改动；移动端 `exports/*.webp` 和 `mobile/*.svg` 永远不会进入 `apps/desktop/dist/`。

## 2. Asset Directory Symmetry

```text
packages/assets/
├── logo.png                      # 不变（README / desktop / mobile 共用）
└── backgrounds/
    ├── desktop/*.svg             # git mv 从 backgrounds/*.svg 迁入
    ├── mobile/*.svg              # 不变（gen-backgrounds.mjs 源）
    └── exports/*.webp            # 不变（mobile 消费）
```

需同步检查 `tests/backgrounds.test.ts:45`：将 `assetPath(`${preset.id}.svg`)` 更新为 `assetPath("desktop", `${preset.id}.svg`)`。

## 3. Tauri Icons Cleanup

- 删除 `apps/desktop/src-tauri/icons/android/` 与 `apps/desktop/src-tauri/icons/ios/`。
- `apps/desktop/src-tauri/tauri.conf.json` 仅引用桌面图标（`icons/32x32.png`、`128x128.png`、`128x128@2x.png`、`icon.icns`、`icon.ico`），`scripts/gen-mobile-icons.mjs` 仅读取 `icons/icon.png`，两者均不受影响。

## 4. Package / Workspace / CI / Bump Alignment

- `package.json`：`workspaces: ["packages/core", "apps/desktop", "apps/agent-bridge"]`；`agent:build` / `agent:test` / `agent:typecheck` 改用 `npm --workspace @dolatodo/agent-bridge ...`。
- `apps/agent-bridge/package.json`：`name: "@dolatodo/agent-bridge"`。
- `apps/mobile/package.json`：移除 `"dolatodo": "file:../.."`，并用 `npm --prefix apps/mobile install --package-lock-only`（或 clean lock update）同步 `apps/mobile/package-lock.json`。
- `.github/workflows/ci.yml`：新增 `agent-bridge` job（或并在 `frontend` job 后运行 `agent:typecheck`、`agent:test`、`agent:build`）；独立 job 可与 desktop/mobile 并行执行、报错定位更清晰。
- `scripts/bump-version.mjs`：`jsonTargets` 增补 `"apps/agent-bridge/package.json"`。
