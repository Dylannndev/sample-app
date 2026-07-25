import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(8080),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),

  // Required, no defaults: an app that started without these would be
  // silently unable to authenticate webhooks or admin requests. Fail fast
  // instead of running in a broken/insecure state.
  WEBHOOK_SECRET: z.string().min(16, 'WEBHOOK_SECRET must be at least 16 characters'),
  ADMIN_TOKEN: z.string().min(16, 'ADMIN_TOKEN must be at least 16 characters'),

  // Comma-separated allowlist, e.g. "github,stripe,twilio". Required (no
  // default) so an operator can't accidentally deploy with an empty or
  // unintended allowlist.
  ALLOWED_WEBHOOK_SOURCES: z
    .string()
    .min(1, 'ALLOWED_WEBHOOK_SOURCES must list at least one source')
    .transform((value) =>
      value
        .split(',')
        .map((source) => source.trim())
        .filter((source) => source.length > 0),
    )
    .refine((sources) => sources.length > 0, {
      message: 'ALLOWED_WEBHOOK_SOURCES must list at least one source',
    }),

  REPLAY_WINDOW_SECONDS: z.coerce.number().int().positive().default(300),
  BODY_LIMIT_BYTES: z.coerce.number().int().positive().default(262_144), // 256 KB
  WORK_MAX_DURATION_MS: z.coerce.number().int().positive().default(30_000),
  SHUTDOWN_GRACE_PERIOD_MS: z.coerce.number().int().positive().default(10_000),

  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(100),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),

  // Lets an operator deploy a deliberately-broken image and watch ECS's
  // automatic rollback kick in when the health check fails at boot.
  FORCE_UNHEALTHY: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),

  COMMIT_SHA: z.string().default('unknown'),
});

function loadConfig() {
  const result = envSchema.safeParse(process.env);

  if (!result.success) {
    // Print only field paths + messages, never process.env itself — some
    // unrelated var could carry a secret even though this schema doesn't
    // echo WEBHOOK_SECRET/ADMIN_TOKEN back out.
    console.error('Invalid environment configuration:');
    for (const issue of result.error.issues) {
      console.error(`  - ${issue.path.join('.') || '(root)'}: ${issue.message}`);
    }
    process.exit(1);
  }

  return result.data;
}

// Parsed at import time so any module that imports `config` triggers
// validation before the app can serve a single request in an insecure state.
export const config = loadConfig();
export type AppConfig = typeof config;
