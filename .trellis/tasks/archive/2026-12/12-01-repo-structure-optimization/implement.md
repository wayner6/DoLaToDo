# Implementation Plan: Optimize Project Directory and Monorepo Structure (Parent)

## Execution Order

按以下顺序依次启动、实现、检查、提交并归档 4 个子任务（不要直接 start 本父任务，除非最后做跨子任务集成复核）：

1. **`12-01-repo-hygiene-and-assets`**
   - 清理 `apps/mobile/package.json` 异常依赖、修正根 `workspaces` 与 `@dolatodo/agent-bridge` 命名、CI 与 `bump-version.mjs` 补齐 `agent-bridge`、隔离桌面端壁纸资产与删除 Tauri 残留移动图标。
2. **`12-01-core-domain-layout`**
   - 使用 `git mv` 将 `packages/core/src/` 重组为 `domain/`、`store/`、`sync/`、`theme/`、`i18n/` 并验证全端零破坏。
3. **`12-01-desktop-src-restructure`**
   - 使用 `git mv` 将 `apps/desktop/src/` 对齐移动端分层（`adapter/`、`hooks/`、`sync/`、`theme/`、`utils/` + `components/{layout,task,dialogs,settings,ui}`）。
4. **`12-01-tsconfig-and-test-unification`**
   - 抽离 `tsconfig.base.json`，按包拆分 `tests/` 并配置 Vitest 3.2 `test.projects`，最后统一更新 `.trellis/spec/frontend/` 文档。

## Cross-Child Final Verification Gate

全部 4 个子任务完成后执行一次全量回归：

```bash
npm test
npm run build
npm run agent:typecheck
npm run agent:test
npm run agent:build
npm run mobile:typecheck
npx tsc --noEmit -p packages/core/tsconfig.json
npx tsc --noEmit -p apps/desktop/tsconfig.json
cargo check --manifest-path apps/desktop/src-tauri/Cargo.toml
```

并检查：
- `apps/desktop/dist/logo.png` 存在。
- `apps/desktop/dist/backgrounds/` 下恰好只有 14 个 `.svg` 文件，无 `mobile/` 与 `exports/` 目录。
- `git status` 干净，`.trellis/spec/` 文档与仓库实际路径一致。
