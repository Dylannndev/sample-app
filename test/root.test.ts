import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app';

let app: FastifyInstance | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe('GET /', () => {
  it('returns version, commit, environment, uptime, and node version', async () => {
    app = buildApp();
    const response = await app.inject({ method: 'GET', url: '/' });

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(body).toMatchObject({
      version: expect.any(String),
      commit: expect.any(String),
      environment: 'test',
      uptimeSeconds: expect.any(Number),
      nodeVersion: process.version,
    });
  });
});
