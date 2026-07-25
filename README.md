# sample-app

Webhook receiver microservice. Its job is to be **deployed, operated, and
deliberately broken** on the internal AWS platform (Terraform / GitOps / ECS
Fargate / CloudWatch, in a separate repository) so that deploy, rollback,
autoscaling, and game-day mechanics can be exercised against something real.

It follows the same pattern as the receiving side of Stripe/GitHub/Twilio
webhooks: verify the signature, validate the shape, log it, respond. It does
**not** persist anything, call any external service, or run any background
work.

Out of scope by design: database/persistence, queues/workers/cron, user
auth/sessions/JWT, any GUI, a Prometheus-style metrics endpoint
(observability is handled by the platform via CloudWatch), CI/CD config, and
infrastructure code — all of those live outside this repo.

## Environment variables

All variables are validated with zod at startup — the process exits
immediately with a clear error if a required variable is missing or
malformed, rather than starting in an insecure or broken state.

| Variable | Required | Default | Description |
|---|---|---|---|
| `NODE_ENV` | no | `development` | `development`, `production`, or `test`. |
| `PORT` | no | `8080` | Port to listen on (always binds `0.0.0.0`). |
| `LOG_LEVEL` | no | `info` | pino log level. |
| `WEBHOOK_SECRET` | **yes** | — | Shared secret for HMAC-SHA256 webhook signature verification. Min 16 chars. |
| `ADMIN_TOKEN` | **yes** | — | Bearer token for `/work`, `/crash`, `/admin/health`. Min 16 chars. |
| `ALLOWED_WEBHOOK_SOURCES` | **yes** | — | Comma-separated allowlist for the `:source` path param, e.g. `github,stripe`. |
| `REPLAY_WINDOW_SECONDS` | no | `300` | Max allowed difference between `X-Timestamp` and server time. |
| `BODY_LIMIT_BYTES` | no | `262144` (256 KB) | Max request body size; larger requests get `413`. |
| `WORK_MAX_DURATION_MS` | no | `30000` | Upper bound accepted by `POST /work`. |
| `SHUTDOWN_GRACE_PERIOD_MS` | no | `10000` | How long graceful shutdown waits for in-flight requests before forcing exit. |
| `RATE_LIMIT_MAX` | no | `100` | Max requests per window (in-memory, per task — see Known limitations). |
| `RATE_LIMIT_WINDOW_MS` | no | `60000` | Rate limit window, ms. |
| `FORCE_UNHEALTHY` | no | `false` | Set `true` to make `GET /health` return `503` from boot — used to test automatic rollback of a broken deploy. |
| `COMMIT_SHA` | no | `unknown` | Surfaced on `GET /` to confirm what's actually deployed. Normally injected by CI/CD. |

See `.env.example` for a ready-to-copy template.

## Endpoints

| Method | Path | Auth | Description | Status codes |
|---|---|---|---|---|
| `POST` | `/webhooks/:source` | HMAC signature | Verifies signature + replay window, validates event schema, logs it. | `200`, `400`, `401`, `404`, `413` |
| `GET` | `/health` | none | ECS health check. | `200`, `503` |
| `GET` | `/` | none | Version, commit SHA, environment, uptime, Node version. | `200` |
| `POST` | `/work` | Bearer (`ADMIN_TOKEN`) | Burns real CPU for `durationMs` (capped by `WORK_MAX_DURATION_MS`). For triggering autoscaling/alarms. | `200`, `400`, `401` |
| `POST` | `/crash` | Bearer (`ADMIN_TOKEN`) | Kills the process (`process.exit(1)`) after responding. For game days. | `200`, `401` |
| `POST` | `/admin/health` | Bearer (`ADMIN_TOKEN`) | Toggles runtime health state read by `/health`. | `200`, `400`, `401` |

`/work` and `/crash` are intentionally never reachable without the admin
token — a public endpoint that burns CPU or kills the process is a
denial-of-service vulnerability.

## Webhook security model

- **Signature**: `X-Signature-256: sha256=<hex>`, computed as
  `HMAC-SHA256(WEBHOOK_SECRET, "${timestamp}.${rawBody}")`. Comparison uses
  `crypto.timingSafeEqual`, not `===` — a naive comparison short-circuits on
  the first differing byte, letting an attacker infer the correct signature
  one byte at a time from response timing.
- **Raw body**: the signature is computed over the exact bytes received, so
  the route captures the raw request body via a scoped
  `addContentTypeParser` (only active for `/webhooks/:source`, not the rest
  of the app) instead of Fastify's default JSON parser — re-serializing an
  already-parsed object would almost never byte-match the original body.
- **Replay protection**: `X-Timestamp` must be within
  `REPLAY_WINDOW_SECONDS` of the server's clock, and is bound into the
  signed string itself — a captured valid request can't be replayed
  indefinitely, and an attacker can't forge a fresh timestamp without
  forging a new signature too.
- **Size limit**: Fastify's `bodyLimit` (`BODY_LIMIT_BYTES`) rejects
  oversized bodies with `413` before they're processed.
- **Schema validation**: after the signature passes, the JSON body is
  validated with zod; failures return `400` with field-level detail (never
  the secret, token, or full signature header).
- **Rate limiting**: applied via `@fastify/rate-limit`.

### Known limitations

- **Rate limiting is in-memory**, scoped to a single process. It is *not*
  effective once this service runs as more than one ECS task — each task
  enforces its own independent counter, so the effective limit scales with
  task count instead of being a real global limit.
- **`/admin/health` toggles state on whichever task received the request.**
  With more than one task running, only that task's health flips; the
  others keep reporting their own state. This service is designed to run as
  a single Fargate task, so this is expected, not a bug.

## Run locally

```bash
npm install
cp .env.example .env   # then fill in WEBHOOK_SECRET / ADMIN_TOKEN / ALLOWED_WEBHOOK_SOURCES
npm run dev
```

The server listens on `http://0.0.0.0:8080` by default.

## Run tests

```bash
npm test
```

Tests cover the security-critical paths: valid/invalid/missing signatures,
replay window enforcement, schema validation, admin auth gating, and the
health toggle (including `FORCE_UNHEALTHY` at boot).

## Docker

```bash
docker build -t sample-app .
docker run --rm -p 8080:8080 --env-file .env sample-app
```

The image is a multi-stage build on a pinned `node:alpine` tag, runs as a
non-root user, and ships only `dist/` plus production dependencies. `CMD` is
in exec form (`["node", "dist/server.js"]`), not `npm start` — in shell
form, `npm` becomes PID 1 and does not forward `SIGTERM` to Node, which
would silently break graceful shutdown on every rolling deploy.

## Send a test webhook

With the server running locally:

```bash
WEBHOOK_SECRET=<same value as in your .env> ./scripts/send-test-webhook.sh
```

Or against any reachable instance:

```bash
WEBHOOK_SECRET=<...> ./scripts/send-test-webhook.sh http://<host>:8080/webhooks/<source>
```

`<source>` must be one of the values in `ALLOWED_WEBHOOK_SOURCES`.

## Game-day usage notes

- `POST /work` with `{"durationMs": 5000}` (Bearer token required) blocks
  the event loop doing real CPU work for ~5s — use it to push CPU
  utilization for autoscaling/alarm testing.
- `POST /crash` (Bearer token required) exits the process non-zero after
  responding, simulating a task crash for game days.
- `FORCE_UNHEALTHY=true` at boot, or `POST /admin/health {"healthy": false}`
  at runtime, makes `/health` return `503` so ECS's health check — and
  automatic rollback on a failed deploy — can be exercised deliberately.
