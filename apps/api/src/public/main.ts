import 'reflect-metadata';
import { ConfigError } from '@tipme/observability';
import { loadApiConfig } from '../config.js';
import { ReadinessService } from '../health/readiness.service.js';
import { createShutdown } from '../shutdown.js';
import { createPublicApp } from './public-app.factory.js';

// The public developer API's process (deploy: the `public-api` container, the same image as the
// API). It reads the API's own settings, so both are configured in one place.
try {
  const config = loadApiConfig(process.env);
  const app = await createPublicApp(config);
  await app.listen(config.PORT, config.HOST);
  const stop = createShutdown(
    app,
    app.get(ReadinessService),
    config.SHUTDOWN_DRAIN_MS,
  );
  const stopAndReport = (): void => {
    stop().catch((error: unknown) => {
      console.error(
        error instanceof Error
          ? `shutdown failed: ${error.name}: ${error.message}`
          : 'shutdown failed',
      );
      process.exitCode = 1;
    });
  };
  process.once('SIGTERM', stopAndReport);
  process.once('SIGINT', stopAndReport);
} catch (error) {
  if (!(error instanceof ConfigError)) throw error;
  console.error(error.message);
  process.exitCode = 1;
}
