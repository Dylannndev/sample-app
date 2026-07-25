import type { FastifyPluginAsync } from 'fastify';
import { isHealthy } from '../state/healthState';

export const healthRoutes: FastifyPluginAsync = async (app) => {
  app.get('/health', async (_request, reply) => {
    if (!isHealthy()) {
      return reply.code(503).send({ status: 'unhealthy' });
    }
    return reply.code(200).send({ status: 'ok' });
  });
};
