import { timingSafeEqual } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { config } from '../config/env';

const BEARER_PATTERN = /^Bearer (.+)$/;

/**
 * preHandler for admin-only routes (/work, /crash, /admin/health). Registered
 * as a hook local to the admin routes' encapsulated plugin, never on the
 * top-level app instance — so there is no shared hook a future public route
 * could accidentally end up outside of.
 */
export async function requireAdminToken(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  const header = request.headers.authorization;
  const match = typeof header === 'string' ? BEARER_PATTERN.exec(header) : null;

  if (!match) {
    reply.code(401).send({ error: 'Unauthorized' });
    return;
  }

  const provided = Buffer.from(match[1] as string, 'utf8');
  const expected = Buffer.from(config.ADMIN_TOKEN, 'utf8');

  const isValid =
    provided.length === expected.length && timingSafeEqual(provided, expected);

  if (!isValid) {
    reply.code(401).send({ error: 'Unauthorized' });
  }
}
