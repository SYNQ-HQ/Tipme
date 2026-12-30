import {
  deliverPhoneAlerts,
  sweepPhoneAlerts,
  type Database,
} from '@tipme/database';
import type { Logger } from '@tipme/observability';
import { databaseFailureFields } from './job-retry.js';
import type { PhoneSenders } from './push/settings.js';

const SWEEP_MS = 60 * 60_000;

/**
 * Sends what waits for people's phones (ADR-0020), every two seconds, and once an hour forgets phones
 * that are signed out. A pass that fails is logged by name and tried again; the alerts wait in Postgres.
 */
export function startPhoneAlerts(options: {
  db: Database;
  senders: PhoneSenders;
  logger: Logger;
  intervalMs?: number;
}): { stop(): Promise<void> } {
  const { db, senders, logger, intervalMs = 2_000 } = options;
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  let running: Promise<void> = Promise.resolve();
  let sweptAt = 0;

  const tick = async (): Promise<void> => {
    try {
      const now = new Date();
      if (now.getTime() - sweptAt >= SWEEP_MS) {
        await sweepPhoneAlerts(db, now);
        sweptAt = now.getTime();
      }
      await deliverPhoneAlerts(db, {
        now,
        // No key for that company on this server: another try would find none either.
        send: async (alert) =>
          (await senders[alert.platform]?.send(alert)) ?? 'refused',
        warn: (entry) => logger.warn(entry),
      });
    } catch (error) {
      logger.warn({
        event: 'phone_alerts.pass_failed',
        error: error instanceof Error ? error.name : 'unknown',
        ...databaseFailureFields(error),
      });
    }
    if (!stopped) timer = setTimeout(() => (running = tick()), intervalMs);
  };
  running = tick();

  return {
    async stop() {
      stopped = true;
      clearTimeout(timer);
      await running;
      senders.ios?.close();
      senders.android?.close();
    },
  };
}
