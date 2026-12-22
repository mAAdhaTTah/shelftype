import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/e2e/*.e2e.ts"],
    globalSetup: "./tests/e2e/support/start.ts",
    setupFiles: ["./tests/e2e/support/fixtures.ts"],
    fileParallelism: false,
    testTimeout: 120_000,
    hookTimeout: 90_000,
    reporters: ["verbose"],
  },
});
