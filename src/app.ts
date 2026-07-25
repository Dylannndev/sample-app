import Fastify, { LogController, type FastifyInstance } from 'fastify';
import rateLimit from '@fastify/rate-limit';
import { config } from './config/env';
import { rootRoutes } from './routes/root';
import { healthRoutes } from './routes/health';
import { webhooksRoutes } from './routes/webhooks';
import { adminRoutes } from './routes/admin';

export function buildApp(): FastifyInstance {
  const app = Fastify({
    // We emit exactly one structured log line per request ourselves (see
    // the onResponse hook below) instead of Fastify's default two-line
    // request-received/request-completed pair, to match the spec's "one
    // line per request" requirement precisely. `logController` is the
    // current (non-deprecated) way to do this as of Fastify 5.10 — the
    // older top-level `disableRequestLogging` option still works but logs
    // a deprecation warning on every boot and is removed in fastify@6.
    logController: new LogController({ disableRequestLogging: true }),
    bodyLimit: config.BODY_LIMIT_BYTES,
    logger: {
      level: config.LOG_LEVEL,
      // Defense-in-depth: the app never intentionally logs these values,
      // but if some future change logs `request.headers` wholesale, this
      // still strips the admin token and signature header before they hit
      // stdout.
      redact: {
        paths: ['req.headers.authorization', 'req.headers["x-signature-256"]'],
        censor: '[redacted]',
      },
      ...(config.NODE_ENV === 'development'
        ? { transport: { target: 'pino-pretty' } }
        : {}),
    },
  });

  app.addHook('onResponse', (request, reply, done) => {
    // request.log is a per-request child logger that already binds reqId
    // in its base bindings — adding it again here would just duplicate the
    // key in the emitted JSON line.
    request.log.info(
      {
        method: request.method,
        route: request.routeOptions?.url ?? request.url,
        statusCode: reply.statusCode,
        durationMs: Math.round(reply.elapsedTime),
      },
      'request completed',
    );
    done();
  });

  // In-memory only — see README "Known limitations": this does not
  // coordinate across multiple ECS Fargate tasks, so it's not a real rate
  // limit once the service is scaled beyond one task.
  app.register(rateLimit, {
    max: config.RATE_LIMIT_MAX,
    timeWindow: config.RATE_LIMIT_WINDOW_MS,
  });

  app.register(rootRoutes);
  app.register(healthRoutes);
  app.register(webhooksRoutes);
  app.register(adminRoutes);

  return app;
}
