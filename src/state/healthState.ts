import { config } from '../config/env';

// Module-level mutable state shared in-process between GET /health and
// POST /admin/health. This is NOT a violation of the service's "100%
// stateless" requirement — that requirement is about business/webhook data
// (no DB, no persistence of events). A single boolean reflecting this
// process's own runtime health is process state, not business state, and
// Node caches this module once per process, so both routes see the same
// flag. Each ECS task has its own process and therefore its own flag —
// toggling it on one task does not affect other tasks (documented in the
// README as a known limitation of running more than one task).
let unhealthy = config.FORCE_UNHEALTHY;

export function isHealthy(): boolean {
  return !unhealthy;
}

export function setUnhealthy(value: boolean): void {
  unhealthy = value;
}
