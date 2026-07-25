import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app';

const ADMIN_TOKEN = process.env.ADMIN_TOKEN as string;

let app: FastifyInstance | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

const protectedRequests = [
  { method: 'POST' as const, url: '/work', payload: { durationMs: 10 } },
  { method: 'POST' as const, url: '/crash', payload: undefined },
  { method: 'POST' as const, url: '/admin/health', payload: { healthy: true } },
];

describe('admin-protected routes require a bearer token', () => {
  it.each(protectedRequests)('$url returns 401 with no Authorization header', async ({ method, url, payload }) => {
    app = buildApp();
    const response = await app.inject({ method, url, payload });
    expect(response.statusCode).toBe(401);
  });

  it.each(protectedRequests)('$url returns 401 with an incorrect token', async ({ method, url, payload }) => {
    app = buildApp();
    const response = await app.inject({
      method,
      url,
      headers: { authorization: 'Bearer definitely-the-wrong-token' },
      payload,
    });
    expect(response.statusCode).toBe(401);
  });
});

describe('POST /work', () => {
  it('burns CPU for roughly the requested duration with a valid token', async () => {
    app = buildApp();
    const response = await app.inject({
      method: 'POST',
      url: '/work',
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { durationMs: 50 },
    });

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(body.burnedMs).toBeGreaterThanOrEqual(45);
  });

  it('rejects durations above the configured maximum', async () => {
    app = buildApp();
    const response = await app.inject({
      method: 'POST',
      url: '/work',
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { durationMs: 999_999 },
    });

    expect(response.statusCode).toBe(400);
  });
});

describe('POST /admin/health', () => {
  it('toggles runtime health state, reflected by GET /health', async () => {
    app = buildApp();
    const toggle = await app.inject({
      method: 'POST',
      url: '/admin/health',
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { healthy: false },
    });
    expect(toggle.statusCode).toBe(200);

    const health = await app.inject({ method: 'GET', url: '/health' });
    expect(health.statusCode).toBe(503);

    // Restore so this test doesn't leak unhealthy state to later tests in
    // this file that assume a healthy default.
    await app.inject({
      method: 'POST',
      url: '/admin/health',
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { healthy: true },
    });
  });

  it('rejects an invalid body shape', async () => {
    app = buildApp();
    const response = await app.inject({
      method: 'POST',
      url: '/admin/health',
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { healthy: 'not-a-boolean' },
    });
    expect(response.statusCode).toBe(400);
  });
});

describe('POST /crash', () => {
  // Only auth gating is exercised via inject() here — actually invoking an
  // authenticated /crash would call process.exit() inside this Vitest
  // worker and kill the test run. A real end-to-end crash check belongs in
  // a separate subprocess-based integration test, which is deliberately
  // out of scope for this throwaway/practice service.
  it('returns 401 without a valid token (does not invoke the crash)', async () => {
    app = buildApp();
    const response = await app.inject({ method: 'POST', url: '/crash' });
    expect(response.statusCode).toBe(401);
  });
});
