import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

const coreSrc = resolve(__dirname, "packages/core/src");
const mobileStubs = resolve(__dirname, "apps/mobile/tests/stubs");

export default defineConfig({
  test: {
    coverage: {
      provider: "v8",
      reporter: ["text", "html", "json-summary"],
      reportsDirectory: "coverage",
      include: [
        "packages/core/src/**/*.ts",
        "apps/desktop/src/store/**/*.ts",
        "apps/desktop/src/agent/**/*.ts",
      ],
      exclude: [
        "**/*.d.ts",
        "**/types.ts",
        "**/index.ts",
      ],
      thresholds: {
        "packages/core/src/domain/**/*.ts": {
          lines: 80,
          statements: 80,
          branches: 75,
          functions: 75,
        },
        "packages/core/src/sync/**/*.ts": {
          lines: 90,
          statements: 90,
          branches: 75,
          functions: 90,
        },
        "packages/core/src/logging/**/*.ts": {
          lines: 80,
          statements: 80,
          branches: 75,
          functions: 80,
        },
      },
    },
    projects: [
      {
        resolve: {
          alias: {
            "@dolatodo/core": coreSrc,
          },
        },
        test: {
          name: "core",
          environment: "node",
          include: ["packages/core/tests/**/*.test.ts"],
        },
      },
      {
        resolve: {
          alias: {
            "@dolatodo/core": coreSrc,
          },
        },
        test: {
          name: "desktop",
          environment: "node",
          include: ["apps/desktop/tests/**/*.test.ts"],
        },
      },
      {
        // 根目录的 CI 任务不安装 Expo，原生模块全部换成内存替身
        esbuild: { tsconfigRaw: "{}" },
        resolve: {
          alias: {
            "@dolatodo/core": coreSrc,
            "expo-file-system/legacy": resolve(mobileStubs, "expo-file-system.ts"),
            "expo-file-system": resolve(mobileStubs, "expo-update.ts"),
            "expo/fetch": resolve(mobileStubs, "expo-update.ts"),
            expo: resolve(mobileStubs, "expo-update.ts"),
            "expo-secure-store": resolve(mobileStubs, "native.ts"),
            "expo-sharing": resolve(mobileStubs, "native.ts"),
            "react-native": resolve(mobileStubs, "native.ts"),
          },
        },
        test: {
          name: "mobile",
          environment: "node",
          include: ["apps/mobile/tests/**/*.test.ts"],
        },
      },
      {
        esbuild: {
          // Cross-platform tests (e.g. tests/crypto-golden.test.ts) import pure-TS
          // helpers from apps/mobile without installing Expo in root-only CI jobs.
          tsconfigRaw: "{}",
        },
        resolve: {
          alias: {
            "@dolatodo/core": coreSrc,
          },
        },
        test: {
          name: "assets",
          environment: "node",
          include: ["tests/**/*.test.ts"],
        },
      },
    ],
  },
});
