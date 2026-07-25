import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { config } from '../config/env';
import { requireAdminToken } from '../security/adminAuth';
import { setUnhealthy } from '../state/healthState';

const workBodySchema = z.object({
  durationMs: z.number().int().positive(),
});

const adminHealthBodySchema = z.object({
  healthy: z.boolean(),
});

// Encapsulated plugin: the admin preHandler hook below is registered on
// this plugin's own `app` instance, not the top-level app, so it can only
// ever gate routes defined inside this file. There is no shared top-level
// hook that a future public route could accidentally be registered outside
// of — the "never public" requirement is structural, not just a comment.
export const adminRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', requireAdminToken);

  app.post('/work', async (request, reply) => {
    const parsed = workBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid payload' });
    }

    const { durationMs } = parsed.data;
    if (durationMs > config.WORK_MAX_DURATION_MS) {
      return reply.code(400).send({
        error: `durationMs exceeds maximum of ${config.WORK_MAX_DURATION_MS}`,
      });
    }

    const start = Date.now();
    const end = start + durationMs;
    // Real CPU work, not setTimeout/sleep — the whole point of this
    // endpoint is to synchronously occupy the event loop so it shows up as
    // genuine CPU pressure for autoscaling/alarm testing. This intentionally
    // blocks other in-flight requests on this task while it runs; that's
    // the expected/desired game-day behavior, not a bug.
    let x = 0;
    while (Date.now() < end) {
      x += Math.sqrt(x + 1);
    }

    request.log.warn({ durationMs }, 'CPU burn triggered via /work');
    return reply.code(200).send({ burnedMs: Date.now() - start, sink: x > -1 });
  });

  app.post('/crash', async (request, reply) => {
    request.log.warn('process crash triggered via /crash');
    reply.raw.once('finish', () => {
      // Exit only after the response has flushed so the operator who
      // triggered this gets an HTTP acknowledgment instead of a dropped
      // connection. Non-zero code signals an abnormal exit for game days.
      process.exit(1);
    });
    return reply.code(200).send({ crashing: true });
  });

  app.post('/admin/health', async (request, reply) => {
    const parsed = adminHealthBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid payload' });
    }

    setUnhealthy(!parsed.data.healthy);
    request.log.warn({ healthy: parsed.data.healthy }, 'health state toggled via /admin/health');
    return reply.code(200).send({ healthy: parsed.data.healthy });
  });
};
