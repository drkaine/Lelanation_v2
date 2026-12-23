import { defineConfig } from 'vitest/config';

/** Tests du limiteur Lua sur un vrai Redis (REDIS_TEST_URL, défaut localhost:6380). Hors gate. */
export default defineConfig({
  test: {
    include: ['tests/rate-limiter.test.ts'],
    environment: 'node',
  },
});
