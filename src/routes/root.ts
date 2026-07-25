import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyPluginAsync } from 'fastify';
import { config } from '../config/env';

// Read at runtime (not a static `import ... from '../../package.json'`) so
// TypeScript's rootDir="src" isn't violated by pulling a file that lives
// outside src/ into the compiled output. __dirname is src/routes in dev and
// dist/routes at runtime — both are two levels under the project root,
// where package.json is copied in the Docker runtime image. Only
// COMMIT_SHA needs to come from the environment; the package version is
// already tracked in package.json.
const { version } = JSON.parse(
  readFileSync(join(__dirname, '..', '..', 'package.json'), 'utf8'),
) as { version: string };

export const rootRoutes: FastifyPluginAsync = async (app) => {
  app.get('/', async (_request, reply) => {
    return reply.code(200).send({
      version,
      commit: config.COMMIT_SHA,
      environment: config.NODE_ENV,
      uptimeSeconds: Math.floor(process.uptime()),
      nodeVersion: process.version,
    });
  });
};
