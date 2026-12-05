import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.spec.ts', 'test/**/*.spec.ts'],
    // Integration tests share one Postgres and Redis, so files run one at a time.
    fileParallelism: false,
  },
});
