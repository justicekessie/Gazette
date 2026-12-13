import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  // Next compiles JSX itself (tsconfig "preserve"); tests use the automatic runtime (bill report PDF).
  esbuild: { jsx: "automatic" },
  resolve: { alias: { "@": path.resolve(__dirname, "src"), "server-only": path.resolve(__dirname, "node_modules/server-only/empty.js") } },
  test: {
    environment: "node",
    globalSetup: ["./tests/global-setup.ts"],
    setupFiles: ["./tests/setup-env.ts"],
    env: { APP_SECRET: "test-secret-test-secret-test-secret", IDENTITY_PROVIDER: "mock", NODE_ENV: "test" },
    fileParallelism: false,
    testTimeout: 20000,
  },
});
