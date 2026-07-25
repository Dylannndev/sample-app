import { buildApp } from './app';
import { config } from './config/env';

const app = buildApp();

async function start(): Promise<void> {
  try {
    // 0.0.0.0, not the default 127.0.0.1/localhost: inside a container,
    // "localhost" only accepts connections from within the container's own
    // network namespace, which the ECS/ALB health check is not part of —
    // binding to localhost would make the service unreachable.
    await app.listen({ port: config.PORT, host: '0.0.0.0' });
  } catch (err) {
    app.log.error(err, 'failed to start server');
    process.exit(1);
  }
}

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  app.log.info({ signal }, 'received shutdown signal, closing gracefully');

  // If close() hangs (e.g. a stuck in-flight request), force-exit after the
  // grace period rather than letting ECS SIGKILL us with no chance to log
  // why. Deliberately not unref'd: this timer must be able to fire even if
  // it's the only thing left on the event loop.
  const forceExitTimer = setTimeout(() => {
    app.log.error('graceful shutdown timed out, forcing exit');
    process.exit(1);
  }, config.SHUTDOWN_GRACE_PERIOD_MS);

  try {
    // Stops accepting new connections and waits for in-flight requests to
    // finish before resolving. Without this, every rolling deploy (task
    // stop -> SIGTERM) would drop whatever requests were in flight.
    await app.close();
    clearTimeout(forceExitTimer);
    process.exit(0);
  } catch (err) {
    app.log.error(err, 'error during graceful shutdown');
    clearTimeout(forceExitTimer);
    process.exit(1);
  }
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

void start();
