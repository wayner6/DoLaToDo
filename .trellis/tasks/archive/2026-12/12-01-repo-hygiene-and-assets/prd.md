# Monorepo Hygiene, CI Coverage, and Desktop Asset Isolation

## Goal

消除仓库构建产物冗余、清理移动端异常依赖、对齐 workspace 与包命名，并补齐 `agent-bridge` 在 CI 与发版脚本中的覆盖盲区。

## Dependencies

- 无前置依赖（父任务 `12-01-repo-structure-optimization` 的第 1 个子任务）。

## Requirements

1. **清理移动端异常依赖**：从 `apps/mobile/package.json:36` 移除 `"dolatodo": "file:../.."`，同步更新 `apps/mobile/package-lock.json`，确保移动端类型检查与 Metro 配置不受影响。
2. **对齐根 Workspace 与包命名**：
   - 将根 `package.json:7-11` 的 `workspaces` 从 `["packages/*", "apps/desktop", "apps/agent-bridge"]` 改为 `["packages/core", "apps/desktop", "apps/agent-bridge"]`。
   - 将 `apps/agent-bridge/package.json:2` 的包名从 `"@dolatodo/agent"` 改为 `"@dolatodo/agent-bridge"`。
   - 将根 `package.json:25-27` 的 `agent:build` / `agent:test` / `agent:typecheck` 统一改为 `npm --workspace @dolatodo/agent-bridge ...` 并同步根 `package-lock.json`。
3. **补全 CI 与发版脚本覆盖**：
   - 在 `.github/workflows/ci.yml` 增加 `agent-bridge` 检查（或独立 job），执行 `npm run agent:typecheck`、`npm run agent:test`、`npm run agent:build`。
   - 在 `scripts/bump-version.mjs:23-29` 的 `jsonTargets` 中加入 `"apps/agent-bridge/package.json"`。
4. **桌面端静态资源隔离与无用图标清理**：
   - 使用 `git mv` 将 `packages/assets/backgrounds/*.svg`（14 张横屏 SVG）移至 `packages/assets/backgrounds/desktop/*.svg`，形成 `desktop/`、`mobile/`、`exports/` 三目录清晰布局；保留 `packages/assets/logo.png` 原路径。
   - 改造 `apps/desktop/vite.config.ts`，不再把整个 `packages/assets` 设为 `publicDir`，改为显式只托管和打包 `logo.png` 与 `backgrounds/desktop/*.svg`（运行时 URL 仍保持 `/logo.png` 和 `/backgrounds/<id>.svg`）。
   - 更新 `tests/backgrounds.test.ts` 对应横屏 SVG 路径断言。
   - 删除 `apps/desktop/src-tauri/icons/android/` 与 `apps/desktop/src-tauri/icons/ios/` 无用残留图标目录（确认 `tauri.conf.json` 与 `scripts/gen-mobile-icons.mjs` 均不依赖它们）。

## Out of Scope

- 将 `apps/mobile` 纳入根 `workspaces`。
- 修改 `packages/core/src` 或 `apps/desktop/src` 业务代码目录结构（分属子任务 2、3）。

## Acceptance Criteria

- [ ] `apps/mobile/package.json` 不再包含 `"dolatodo"`；`npm run mobile:typecheck` 通过。
- [ ] 根 `package.json` 的 `workspaces` 为 `["packages/core", "apps/desktop", "apps/agent-bridge"]`，`apps/agent-bridge/package.json` 包名为 `@dolatodo/agent-bridge`，根 `agent:*` 脚本全部通过。
- [ ] `.github/workflows/ci.yml` 包含 `agent-bridge` 的 typecheck / test / build 步骤；`scripts/bump-version.mjs` 包含 `apps/agent-bridge/package.json`。
- [ ] `npm run build` 后，`apps/desktop/dist/logo.png` 存在，`apps/desktop/dist/backgrounds/` 下仅含 14 个 `.svg` 文件，不包含 `mobile/` 与 `exports/`。
- [ ] `apps/desktop/src-tauri/icons/android` 与 `ios` 已删除，`cargo check --manifest-path apps/desktop/src-tauri/Cargo.toml` 通过。
- [ ] `npm test` 与 `npx tsc --noEmit` 全绿。
