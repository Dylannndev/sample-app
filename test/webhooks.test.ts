import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app';
import { signPayload } from './helpers/sign';

const SECRET = process.env.WEBHOOK_SECRET as string;
const VALID_EVENT = { id: 'evt_1', type: 'test.event', data: { foo: 'bar' } };

function rawBody(event: unknown = VALID_EVENT): string {
  return JSON.stringify(event);
}

let app: FastifyInstance | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe('POST /webhooks/:source', () => {
  it('accepts a validly signed, schema-valid event', async () => {
    app = buildApp();
    const body = rawBody();
    const { timestampHeader, signatureHeader } = signPayload(SECRET, body);

    const response = await app.inject({
      method: 'POST',
      url: '/webhooks/test-source',
      headers: {
        'content-type': 'application/json',
        'x-timestamp': timestampHeader,
        'x-signature-256': signatureHeader,
      },
      payload: body,
    });

    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body)).toMatchObject({
      received: true,
      source: 'test-source',
      eventId: 'evt_1',
    });
  });

  it('rejects a tampered body (signature no longer matches)', async () => {
    app = buildApp();
    const body = rawBody();
    const { timestampHeader, signatureHeader } = signPayload(SECRET, body);
    const tamperedBody = rawBody({ ...VALID_EVENT, id: 'evt_evil' });

    const response = await app.inject({
      method: 'POST',
      url: '/webhooks/test-source',
      headers: {
        'content-type': 'application/json',
        'x-timestamp': timestampHeader,
        'x-signature-256': signatureHeader,
      },
      payload: tamperedBody,
    });

    expect(response.statusCode).toBe(401);
  });

  it('rejects a request missing the signature header', async () => {
    app = buildApp();
    const body = rawBody();
    const { timestampHeader } = signPayload(SECRET, body);

    const response = await app.inject({
      method: 'POST',
      url: '/webhooks/test-source',
      headers: { 'content-type': 'application/json', 'x-timestamp': timestampHeader },
      payload: body,
    });

    expect(response.statusCode).toBe(401);
  });

  it('rejects a request missing the timestamp header', async () => {
    app = buildApp();
    const body = rawBody();
    const { signatureHeader } = signPayload(SECRET, body);

    const response = await app.inject({
      method: 'POST',
      url: '/webhooks/test-source',
      headers: { 'content-type': 'application/json', 'x-signature-256': signatureHeader },
      payload: body,
    });

    expect(response.statusCode).toBe(401);
  });

  it('rejects a malformed signature format', async () => {
    app = buildApp();
    const body = rawBody();
    const { timestampHeader } = signPayload(SECRET, body);

    const response = await app.inject({
      method: 'POST',
      url: '/webhooks/test-source',
      headers: {
        'content-type': 'application/json',
        'x-timestamp': timestampHeader,
        'x-signature-256': 'not-a-real-signature',
      },
      payload: body,
    });

    expect(response.statusCode).toBe(401);
  });

  it('rejects a timestamp outside the replay window', async () => {
    app = buildApp();
    const body = rawBody();
    const staleTimestamp = Math.floor(Date.now() / 1000) - 10_000; // default window is 300s
    const { timestampHeader, signatureHeader } = signPayload(SECRET, body, staleTimestamp);

    const response = await app.inject({
      method: 'POST',
      url: '/webhooks/test-source',
      headers: {
        'content-type': 'application/json',
        'x-timestamp': timestampHeader,
        'x-signature-256': signatureHeader,
      },
      payload: body,
    });

    expect(response.statusCode).toBe(401);
  });

  it('rejects a non-numeric timestamp', async () => {
    app = buildApp();
    const body = rawBody();
    const { timestampHeader, signatureHeader } = signPayload(SECRET, body, 'not-a-number');

    const response = await app.inject({
      method: 'POST',
      url: '/webhooks/test-source',
      headers: {
        'content-type': 'application/json',
        'x-timestamp': timestampHeader,
        'x-signature-256': signatureHeader,
      },
      payload: body,
    });

    expect(response.statusCode).toBe(401);
  });

  it('rejects a schema-invalid event even with a valid signature', async () => {
    app = buildApp();
    const body = JSON.stringify({ notAnId: true });
    const { timestampHeader, signatureHeader } = signPayload(SECRET, body);

    const response = await app.inject({
      method: 'POST',
      url: '/webhooks/test-source',
      headers: {
        'content-type': 'application/json',
        'x-timestamp': timestampHeader,
        'x-signature-256': signatureHeader,
      },
      payload: body,
    });

    expect(response.statusCode).toBe(400);
  });

  it('rejects a source not in the allowlist', async () => {
    app = buildApp();
    const body = rawBody();
    const { timestampHeader, signatureHeader } = signPayload(SECRET, body);

    const response = await app.inject({
      method: 'POST',
      url: '/webhooks/unknown-provider',
      headers: {
        'content-type': 'application/json',
        'x-timestamp': timestampHeader,
        'x-signature-256': signatureHeader,
      },
      payload: body,
    });

    expect(response.statusCode).toBe(404);
  });

  it('rejects a payload larger than the configured body limit', async () => {
    app = buildApp();
    const hugeBody = JSON.stringify({
      id: 'evt_1',
      type: 'test.event',
      data: { blob: 'x'.repeat(300_000) },
    });

    const response = await app.inject({
      method: 'POST',
      url: '/webhooks/test-source',
      headers: {
        'content-type': 'application/json',
        'x-timestamp': String(Math.floor(Date.now() / 1000)),
        'x-signature-256': `sha256=${'0'.repeat(64)}`,
      },
      payload: hugeBody,
    });

    expect(response.statusCode).toBe(413);
  });
});
