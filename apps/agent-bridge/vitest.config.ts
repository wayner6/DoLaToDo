import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const coreSrc = fileURLToPath(new URL("../../packages/core/src", import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@dolatodo/core": coreSrc,
    },
  },
  test: {
    name: "agent-bridge",
    environment: "node",
    include: ["tests/**/*.test.ts"],
  },
});
