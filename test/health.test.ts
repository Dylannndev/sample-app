import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app';

let app: FastifyInstance | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe('GET /health', () => {
  it('returns 200 ok when healthy by default', async () => {
    app = buildApp();
    const response = await app.inject({ method: 'GET', url: '/health' });
    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body)).toEqual({ status: 'ok' });
  });

  it('returns 503 after being toggled unhealthy via /admin/health', async () => {
    app = buildApp();
    const adminToken = process.env.ADMIN_TOKEN as string;

    const toggle = await app.inject({
      method: 'POST',
      url: '/admin/health',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { healthy: false },
    });
    expect(toggle.statusCode).toBe(200);

    const health = await app.inject({ method: 'GET', url: '/health' });
    expect(health.statusCode).toBe(503);
    expect(JSON.parse(health.body)).toEqual({ status: 'unhealthy' });
  });
});

describe('FORCE_UNHEALTHY at boot', () => {
  const originalValue = process.env.FORCE_UNHEALTHY;

  beforeEach(() => {
    // src/config/env.ts validates process.env at import time, so the only
    // way to exercise a different boot configuration in the same test
    // process is to reset the module registry and re-import with a
    // different process.env — this gives us a fully independent
    // config/healthState/app instance for this describe block.
    vi.resetModules();
    process.env.FORCE_UNHEALTHY = 'true';
  });

  afterEach(() => {
    if (originalValue === undefined) {
      delete process.env.FORCE_UNHEALTHY;
    } else {
      process.env.FORCE_UNHEALTHY = originalValue;
    }
    vi.resetModules();
  });

  it('boots unhealthy when FORCE_UNHEALTHY=true, with no toggle needed', async () => {
    const { buildApp: buildForcedApp } = await import('../src/app');
    app = buildForcedApp();

    const response = await app.inject({ method: 'GET', url: '/health' });
    expect(response.statusCode).toBe(503);
  });
});
