import { z } from 'zod';

// Minimal generic envelope: this service is a practice target rather than a
// real provider integration, so the exact business shape doesn't matter —
// what matters is demonstrating "verify signature, then validate schema" in
// the right order. `.passthrough()` tolerates extra provider-specific
// fields instead of rejecting events over fields we don't care about.
export const webhookEventSchema = z
  .object({
    id: z.string().min(1),
    type: z.string().min(1),
    occurredAt: z.string().datetime().optional(),
    data: z.record(z.unknown()).optional(),
  })
  .passthrough();

export type WebhookEvent = z.infer<typeof webhookEventSchema>;
