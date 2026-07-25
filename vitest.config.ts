import { defineConfig } from 'vitest/config';

// Test env vars are injected here (not via a real .env file) so the zod
// validation in src/config/env.ts — which runs at import time — always
// sees a valid configuration before any test file loads.
export default defineConfig({
  test: {
    environment: 'node',
    env: {
      NODE_ENV: 'test',
      WEBHOOK_SECRET: 'test-webhook-secret-please-ignore',
      ADMIN_TOKEN: 'test-admin-token-please-ignore',
      ALLOWED_WEBHOOK_SOURCES: 'test-source,github,stripe',
      LOG_LEVEL: 'silent',
    },
  },
});
