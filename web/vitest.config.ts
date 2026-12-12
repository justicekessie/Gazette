import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: {
    environment: "node",
    globalSetup: ["./tests/global-setup.ts"],
    setupFiles: ["./tests/setup-env.ts"],
    env: { APP_SECRET: "test-secret-test-secret-test-secret", IDENTITY_PROVIDER: "mock", NODE_ENV: "test" },
    fileParallelism: false,
    testTimeout: 20000,
  },
});
