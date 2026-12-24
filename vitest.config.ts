import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  test: {
    environment: "jsdom",
    // CI has a Redis for the end-to-end tests; unit tests must not touch it.
    env: { REDIS_URL: "" },
    // Tests that reload modules or hash passwords are slow on a busy machine.
    testTimeout: 15_000,
    hookTimeout: 15_000,
    setupFiles: ["./test/setup.ts"],
    // A floor just under today's figures, so a drop in coverage is noticed.
    coverage: {
      include: ["lib/**"],
      thresholds: { statements: 72, branches: 67, functions: 68, lines: 73 },
    },
    include: ["__tests__/**/*.{test,spec}.{ts,tsx}"],
    exclude: [
      "**/node_modules/**",
      "**/.next/**",
      "**/e2e/**",
      "**/playwright-report/**",
      "**/test-results/**",
      "**/coverage/**",
    ],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "."),
    },
  },
});
