import { defineConfig } from 'vitest/config';

/** Tests unitaires de services (DB/Redis mockés, aucune connexion réelle). */
export default defineConfig({
  test: {
    include: ['tests/services/unit/**/*.test.ts'],
    environment: 'node',
    testTimeout: 20_000,
    // Exigées par la validation du module `config` au chargement ; aucune connexion n'est ouverte.
    env: {
      ENV: 'dev',
      DATABASE_URL: 'postgresql://test:test@127.0.0.1:1/test',
      REDIS_URL: 'redis://127.0.0.1:1',
      RIOT_API_KEY: 'test-key',
    },
  },
});
