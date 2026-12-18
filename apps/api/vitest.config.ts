import { defineConfig } from "vitest/config";

// API tests share one MariaDB test database (docker: `npm run db:test`), so test files run one after another.
export default defineConfig({
  test: {
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 30_000,
    env: {
      TEST_DATABASE_URL: process.env.TEST_DATABASE_URL ?? "mysql://ventra:ventra_test@127.0.0.1:3307/ventra_test",
    },
  },
});
