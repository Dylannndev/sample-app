import 'fastify';

declare module 'fastify' {
  interface FastifyRequest {
    // Populated only inside the /webhooks/:source route's own content-type
    // parser scope (see routes/webhooks.ts). Exact bytes as received,
    // required for HMAC verification to match.
    rawBody?: Buffer;
  }
}
