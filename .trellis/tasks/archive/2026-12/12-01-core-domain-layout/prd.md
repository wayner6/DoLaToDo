# Reorganize packages/core into Domain Subdirectories

## Goal

将 `packages/core/src/` 中平铺的 16 个模块按职责归入 `domain/`、`store/`、`sync/`、`theme/`、`i18n/` 五个子域目录，使核心包边界一目了然，同时保持 `@dolatodo/core`（`src/index.ts`）对外导出 100% 兼容。

## Dependencies

- 建议在 `12-01-repo-hygiene-and-assets` 完成后执行。

## Requirements

1. 使用 `git mv` 将 `packages/core/src/` 按以下 5 个子域重组：
   - `domain/`：`model.ts`, `views.ts`, `search.ts`, `recurrence.ts`, `dates.ts`, `emoji.ts`, `notifications.ts`
   - `store/`：`store.ts`, `adapter.ts`, `widgetSnapshot.ts`
   - `sync/`：`syncClient.ts`, `merge.ts`, `cryptoSpec.ts`, `graphImport.ts`
   - `theme/`：`themes.ts`
   - `i18n/`：保持现有 `index.ts`, `locale.ts`, `types.ts`, `en.ts`, `zh-CN.ts` 不变
2. 更新 `packages/core/src/index.ts` 及包内跨子域的相对 import 路径。
3. 保持 `@dolatodo/core` 全部对外导出的函数、常量、类型名与签名完全不变；检查无循环依赖恶化或行为改变。

## Out of Scope

- 不修改任何核心算法、数据结构、函数签名或测试断言语义。
- 不修改 `apps/desktop/src`、`apps/mobile/src`、`apps/agent-bridge/src` 的导入语句（全仓均只从 `@dolatodo/core` barrel 导入）。

## Acceptance Criteria

- [ ] `packages/core/src/` 根层级仅保留 `index.ts` 与 `domain/`、`store/`、`sync/`、`theme/`、`i18n/` 五个目录。
- [ ] `npx tsc --noEmit -p packages/core/tsconfig.json`、`npx tsc --noEmit`、`npm run mobile:typecheck`、`npm run agent:typecheck` 全部通过。
- [ ] `npm test`、`npm run agent:test`、`npm run build`、`npm run agent:build` 全部通过。
