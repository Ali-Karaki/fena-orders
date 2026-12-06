import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.spec.ts', 'test/**/*.spec.ts'],
    globalSetup: ['test/support/global-setup.ts'],
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgres://orders:orders@localhost:15432/orders_test',
      // Redis database 1, so tests never touch the queues of a running dev worker.
      REDIS_URL: process.env.TEST_REDIS_URL ?? 'redis://localhost:16379/1',
    },
    // Integration tests share one Postgres and Redis, so files run one at a time.
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
});
