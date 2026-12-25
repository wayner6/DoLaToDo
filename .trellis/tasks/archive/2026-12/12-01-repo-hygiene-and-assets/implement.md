# Implementation Plan: Monorepo Hygiene, CI Coverage, and Desktop Asset Isolation

## Ordered Checklist

1. [ ] 清理 `apps/mobile/package.json` 中的 `"dolatodo": "file:../.."` 并更新 `apps/mobile/package-lock.json`。
2. [ ] 更新根 `package.json`（`workspaces` 与 `agent:*` 脚本）和 `apps/agent-bridge/package.json`（包名改为 `@dolatodo/agent-bridge`），刷新根 `package-lock.json`。
3. [ ] 更新 `.github/workflows/ci.yml` 增加 `agent-bridge` job；更新 `scripts/bump-version.mjs` 纳入 `apps/agent-bridge/package.json`。
4. [ ] 使用 `git mv` 将 14 个 `packages/assets/backgrounds/*.svg` 移动到 `packages/assets/backgrounds/desktop/`。
5. [ ] 在 `apps/desktop/vite.config.ts` 实现 `desktopAssetsPlugin()`（`publicDir: false`），并更新 `tests/backgrounds.test.ts` 的桌面 SVG 路径校验。
6. [ ] 删除 `apps/desktop/src-tauri/icons/android/` 与 `apps/desktop/src-tauri/icons/ios/`（提前检查 `tauri.conf.json` 确认无引用）。
7. [ ] 运行全量验证命令，确认桌面端 `dist/backgrounds/` 仅含 14 个 `.svg` 文件且 `dist/logo.png` 存在。

## Validation Commands

```bash
npx tsc --noEmit
npm test
npm run build
npm run agent:typecheck
npm run agent:test
npm run agent:build
npm run mobile:typecheck
cargo check --manifest-path apps/desktop/src-tauri/Cargo.toml
```

额外产物断言：
- 检查 `apps/desktop/dist/logo.png` 存在。
- 检查 `apps/desktop/dist/backgrounds/` 下无 `mobile/`、无 `exports/`，恰好 14 个 `.svg`。

## Rollback Points

- 本子任务不涉及业务逻辑或数据结构变更；如任一步出现构建问题，直接回退对应文件即可。
