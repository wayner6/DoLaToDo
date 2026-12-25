# Technical Design: Unify tsconfig Base, Test Layout, and Trellis Specs

## 1. TypeScript Configuration Hierarchy

```text
tsconfig.base.json                   # 通用严格编译选项（无 DOM / 无 react-jsx / 无 include）
├── packages/core/tsconfig.json      # extends ../../tsconfig.base.json; lib: ["ES2021"]; include: ["src", "tests"]
├── apps/desktop/tsconfig.json       # extends ../../tsconfig.base.json; lib: ["ES2021","DOM","DOM.Iterable"]; jsx: "react-jsx"; paths -> core; include: ["src", "tests", "../../packages/core/src"]
├── apps/agent-bridge/tsconfig.json  # extends ../../tsconfig.base.json; target/lib: ES2022; types: ["node"]; paths -> core; include: ["src", "tests"]
└── tsconfig.json                    # 根入口（兼容 CI `npx tsc --noEmit`）：extends ./tsconfig.base.json，覆盖 core + desktop + 根 tests
```

说明：
- `apps/mobile/tsconfig.json` 保持 `"extends": "expo/tsconfig.base"`（Expo CLI 强约束，不强行改为继承 `tsconfig.base.json`）。
- 根 `.github/workflows/ci.yml` 中的 `npx tsc --noEmit` 保持继续可用，同时可追加 `npx tsc --noEmit -p packages/core/tsconfig.json` 验证 core 绝不意外依赖 DOM API。

## 2. Test Ownership & Vitest 3.2 Projects

```text
packages/core/tests/          # 11 个纯 core 测试（env: node）
apps/desktop/tests/           # 3 个 desktop store 测试（env: node, 相对引用 ../src/...）
apps/agent-bridge/tests/      # 8 个 agent-bridge 测试 + helpers.ts（env: node）
tests/                        # 跨包资产测试 backgrounds.test.ts（env: node）
```

根 `vitest.config.ts`（Vitest 3.2.7 原生支持 `test.projects`）：
```ts
import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

const coreSrc = resolve(__dirname, "packages/core/src");

export default defineConfig({
  test: {
    projects: [
      {
        resolve: { alias: { "@dolatodo/core": coreSrc } },
        test: {
          name: "core",
          environment: "node",
          include: ["packages/core/tests/**/*.test.ts"],
        },
      },
      {
        resolve: { alias: { "@dolatodo/core": coreSrc } },
        test: {
          name: "desktop",
          environment: "node",
          include: ["apps/desktop/tests/**/*.test.ts"],
        },
      },
      {
        resolve: { alias: { "@dolatodo/core": coreSrc } },
        test: {
          name: "assets",
          environment: "node",
          include: ["tests/**/*.test.ts"],
        },
      },
      "apps/agent-bridge/vitest.config.ts",
    ],
  },
});
```

同时更新 `apps/agent-bridge/vitest.config.ts` 中的 `include` 为 `["tests/**/*.test.ts"]` 并设置 `name: "agent-bridge"`，这样根 `npm test` 与 `npm run agent:test` 共享同一份配置定义，零重复。

## 3. Spec Documentation Sync

同步更新：
- `.trellis/spec/frontend/directory-structure.md`
- `.trellis/spec/frontend/backgrounds.md`
- `.trellis/spec/frontend/index.md`

重点确保所有文件路径、包名、资产管道说明、测试命令、CI 行为均与仓库实际状态一致。
