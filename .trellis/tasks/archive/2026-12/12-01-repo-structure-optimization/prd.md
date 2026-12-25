# Optimize Project Directory and Monorepo Structure (Parent Task)

## Goal

全面优化 DoLaToDo 的 Monorepo 目录结构、构建产物卫生、CI/发版覆盖、桌面端分层、共享内核分组、TypeScript 配置与测试编排（用户确认范围：**选项 C 全量优化**），在**零产品功能改动、零数据模型/同步协议变更**的前提下，让仓库结构清晰、各端分层对称、工程检查无盲区。

## Confirmed Repository Facts & Constraints

- **Workspace 隔离铁律**（`.trellis/spec/frontend/directory-structure.md:70`）：`apps/mobile`（Expo 58 / React 19.3.0）必须保持独立 `node_modules` 与 `apps/mobile/package-lock.json`，禁止合并入根 `workspaces`（桌面端 React 18.3.1）。
- **异常根依赖**：`apps/mobile/package.json:36` 存在误安装的 `"dolatodo": "file:../.."`，与第 14 行 `"@dolatodo/core": "file:../../packages/core"` 并存。
- **Workspace 与包命名不对齐**：`package.json:7-11` 通配 `packages/*` 会扫到无 `package.json` 的 `packages/assets`；`apps/agent-bridge/package.json:2` 包名为 `@dolatodo/agent`（全仓无任何代码 import，且目前无外部用户使用），根 `agent:*` 脚本也未使用 `--workspace`。
- **资源打包冗余**：`apps/desktop/vite.config.ts:13` 将整个 `packages/assets` 设为 `publicDir`，导致 `apps/desktop/dist/backgrounds/` 混入移动端竖屏 SVG（`mobile/*.svg`）和 14 张 1800×3200 WebP（`exports/*.webp`，约 537 KB）；`apps/desktop/src-tauri/icons/` 仍残留 Tauri 默认生成的 `android/` 与 `ios/` 图标目录。
- **CI 与发版脚本盲区**：`.github/workflows/ci.yml` 未执行 `agent-bridge` 的 typecheck/test/build；`scripts/bump-version.mjs:23-29` 漏掉了 `apps/agent-bridge/package.json`。
- **共享内核消费方式**：全仓无任何深层导入 `@dolatodo/core/*`，所有端均只从 `@dolatodo/core`（`packages/core/src/index.ts`）导入。
- **桌面端分层不对称**：`apps/desktop/src/` 中 `useAvatar.ts` 在 `components/`，`useI18n.ts` 与 `api.ts`/`tauriAdapter.ts`/`syncClient.ts`/`themes.ts`/`sound.ts` 混在 `lib/`，`components/` 20 个文件平铺；而 `apps/mobile/src/` 已规范分为 `adapter/`、`components/`、`hooks/`、`notifications/`、`store/`、`sync/`、`theme/`、`utils/`。
- **测试归属与 TS 耦合**：根 `tests/` 混放了 11 个 core 单测、3 个 desktop store 单测（导入 `../apps/desktop/src/store/useStore`）和 1 个资产测试；`apps/agent-bridge/test/` 独立运行，根 `npm test` 不会执行它；根 `tsconfig.json:23` 硬编码桌面端 `include` 与 `DOM`/`react-jsx`，四份 `tsconfig.json` 重复维护 `paths`。

## Child Task Map

| Order | Child Task | Scope Summary | Dependencies |
|---|---|---|---|
| 1 | `12-01-repo-hygiene-and-assets` | 清理 mobile 异常依赖、对齐 workspaces/包名与脚本、CI 与 `bump-version.mjs` 补齐 `agent-bridge`、桌面端背景资源隔离与 Tauri 无用移动图标清理 | 无（最先执行） |
| 2 | `12-01-core-domain-layout` | 将 `packages/core/src/` 按 `domain/`、`store/`、`sync/`、`theme/`、`i18n/` 五个子域分组并保持 `index.ts` 导出 100% 兼容 | 无强依赖，建议在 Task 1 之后 |
| 3 | `12-01-desktop-src-restructure` | 将 `apps/desktop/src/` 拆出 `adapter/`、`hooks/`、`sync/`、`theme/`、`utils/` 并将 `components/` 按语义分组 | 建议在 Task 1、2 之后 |
| 4 | `12-01-tsconfig-and-test-unification` | 抽离 `tsconfig.base.json`、按所属包整理测试目录并在根 `vitest.config.ts` 用 `test.projects` 统一编排、同步更新 `.trellis/spec/` 文档 | 依赖 Task 1、2、3 全部完成 |

## Out of Scope

- 将 `apps/mobile` 合并入根 npm `workspaces` 或升级桌面端 React 到 19。
- 任何业务功能变更、UI 视觉修改、持久化 `DB` Schema 或 WebDAV/E2EE 同步协议修改。
- 修改预设壁纸 ID、尺寸或删除 `packages/assets/logo.png` 原路径（`README.md` 与移动端依赖该路径）。

## Cross-Child Acceptance Criteria

- [ ] 四个子任务全部完成并通过各自验收与代码检查。
- [ ] `npm test` 一条命令覆盖 `core`、`desktop`、`agent-bridge`、`assets` 全部单元测试且全绿。
- [ ] 全端类型检查全绿：`npx tsc --noEmit`（桌面/根）、`npm run mobile:typecheck`、`npm run agent:typecheck` 及 `packages/core` 独立 `tsc --noEmit`。
- [ ] 构建产物验证：`npm run build` 产出的 `apps/desktop/dist/backgrounds/` 仅含 14 个 `.svg` 文件，不含 `mobile/` 与 `exports/`；`apps/desktop/dist/logo.png` 存在；`npm run agent:build` 通过；`cargo check --manifest-path apps/desktop/src-tauri/Cargo.toml` 通过。
- [ ] `apps/mobile/package.json` 不含 `"dolatodo"` 依赖且锁文件有效。
- [ ] `.trellis/spec/frontend/{index,directory-structure,backgrounds}.md` 已与最新仓库结构 100% 同步。
