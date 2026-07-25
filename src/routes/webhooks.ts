import type { FastifyPluginAsync } from 'fastify';
import { config } from '../config/env';
import { verifyWebhookSignature } from '../security/hmac';
import { webhookEventSchema } from '../schemas/webhookEvent';

const allowedSources = new Set(config.ALLOWED_WEBHOOK_SOURCES);

export const webhooksRoutes: FastifyPluginAsync = async (app) => {
  // Registered inside this plugin's own encapsulated scope, so it applies
  // ONLY to routes defined in this file — /health, /, and the admin routes
  // keep Fastify's default JSON parser untouched. HMAC verification needs
  // the exact bytes that were signed; re-serializing an already-parsed JSON
  // object would almost never byte-match the original body (key order,
  // whitespace, number formatting), so the signature would never verify.
  app.addContentTypeParser(
    'application/json',
    { parseAs: 'buffer' },
    (request, body, done) => {
      request.rawBody = body as Buffer;
      try {
        done(null, JSON.parse((body as Buffer).toString('utf8')));
      } catch (err) {
        done(err as Error, undefined);
      }
    },
  );

  app.post<{ Params: { source: string } }>('/webhooks/:source', async (request, reply) => {
    const { source } = request.params;

    if (!allowedSources.has(source)) {
      return reply.code(404).send({ error: 'Not Found' });
    }

    if (!request.rawBody) {
      // Body failed to parse as JSON at all (addContentTypeParser's `done`
      // would have errored first in that case) — defensive fallback only.
      return reply.code(400).send({ error: 'Invalid request body' });
    }

    const signatureResult = verifyWebhookSignature(
      request.rawBody,
      request.headers['x-timestamp'],
      request.headers['x-signature-256'],
      config.WEBHOOK_SECRET,
      config.REPLAY_WINDOW_SECONDS,
    );

    if (!signatureResult.ok) {
      // Log the internal reason for operators; never return it to the
      // caller — telling an attacker *why* a forged signature failed
      // (bad timestamp vs bad hash vs missing header) helps them iterate.
      request.log.warn({ source, reason: signatureResult.reason }, 'webhook signature rejected');
      return reply.code(401).send({ error: 'Unauthorized' });
    }

    const parsed = webhookEventSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'Invalid payload',
        details: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      });
    }

    request.log.info(
      { source, eventId: parsed.data.id, eventType: parsed.data.type },
      'webhook accepted',
    );

    return reply.code(200).send({ received: true, source, eventId: parsed.data.id });
  });
};
