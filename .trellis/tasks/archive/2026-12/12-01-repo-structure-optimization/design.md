# Technical Design: Optimize Project Directory and Monorepo Structure

## Architecture & Boundaries

本次优化是一次纯结构性重构，保持运行时行为、数据契约、IPC 命令与公开包出口不变，围绕以下 4 条边界推进：

1. **Workspace & Package Naming Boundary**
   - 根 `package.json` `workspaces` 改为 `["packages/core", "apps/desktop", "apps/agent-bridge"]`，不再用 `packages/*` 扫入非 npm 包的 `packages/assets`。
   - 四大包名统一为 `@dolatodo/{core,desktop,mobile,agent-bridge}`；根 `agent:*` 脚本统一使用 `npm --workspace @dolatodo/agent-bridge ...`。
   - `apps/mobile` 继续保持独立 `node_modules` 与 `package-lock.json`，移除 `"dolatodo": "file:../.."` 异常自引用。

2. **Asset Pipeline Boundary**
   - `packages/assets/logo.png` 保持原路径（兼容 `README.md`、`README.zh-CN.md`、`apps/mobile/src/theme/backgrounds.ts`）。
   - `packages/assets/backgrounds/` 规范化为三目录对称布局：
     - `desktop/*.svg`（14 张横屏 1920×1200 矢量图，桌面端用）
     - `mobile/*.svg`（14 张竖屏 1080×1920 矢量源图，脚本生成用）
     - `exports/*.webp`（14 张竖屏 1800×3200 WebP，移动端用）
   - `apps/desktop/vite.config.ts` 将 `publicDir: false`，通过轻量自定义 Vite 插件（开发服务器中间件 + `generateBundle`/`closeBundle` 拷贝）按显式白名单提供 `/logo.png` 和 `/backgrounds/<id>.svg`，从机制上杜绝 `mobile/`、`exports/` 或临时文件进入桌面端构建产物。

3. **Source Layering Boundary**
   - **`packages/core/src/`**：按 5 个子域组织（`domain/`、`store/`、`sync/`、`theme/`、`i18n/`），`src/index.ts` 作为唯一公共出口，保持全部已导出符号与类型名 100% 不变。
   - **`apps/desktop/src/`**：向 `apps/mobile/src/` 看齐，将 `lib/` 拆分为 `adapter/`、`hooks/`、`sync/`、`theme/`、`utils/`；将 `components/` 拆分为 `layout/`、`task/`、`dialogs/`、`settings/`、`ui/`。

4. **TypeScript & Test Orchestration Boundary**
   - 新增根 `tsconfig.base.json` 承载通用编译选项（`strict`、`moduleResolution: "bundler"`、`isolatedModules`、`noEmit` 等）；各子包 `tsconfig.json` 继承它并仅声明自身 `lib` / `jsx` / `types` / `paths` / `include`（移动端继续继承 `expo/tsconfig.base`）。
   - 测试按归属放回各自包内并统一目录名为 `tests/`：
     - `packages/core/tests/`（11 个纯 core 测试）
     - `apps/desktop/tests/`（3 个桌面 store 测试）
     - `apps/agent-bridge/tests/`（8 个 agent-bridge 测试 + `helpers.ts`）
     - `tests/`（跨包资产与构建卫生测试 `backgrounds.test.ts`）
   - 根 `vitest.config.ts` 利用 Vitest 3.2 原生 `test.projects` 统一编排上述全部测试项目，使根 `npm test` 覆盖全仓单测，同时保留各子包独立运行能力。

## Trade-offs & Compatibility

- **为什么用 Vite 显式白名单插件而非把 `logo.png` 复制两份？** 保证 `packages/assets/logo.png` 是单一事实来源，README、桌面端、移动端共用同一文件，且构建产物严格可控。
- **为什么用 `git mv` 执行全部目录迁移？** 最大限度保留 Git rename tracking 与历史追溯能力。
- **为什么将测试拆回各包而不是全留在根 `tests/`？** 让每个包边界清晰（desktop 测试不再伪装成 core 测试），同时通过 Vitest 3.2 `test.projects` 保持单命令全量测试的便利性。

## Rollback Strategy

- 四个子任务各自独立提交（按子任务顺序执行），任一子任务出现异常可通过 `git revert` 单个子任务提交批次安全回滚，互不牵连。
- 所有改动均不涉及数据库格式或用户本地数据迁移，无不可逆状态变更。
