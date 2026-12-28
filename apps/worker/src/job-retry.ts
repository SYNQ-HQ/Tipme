import {
  JOB_NAMES,
  PLATFORM_REFUSAL_EVENT,
  WITHDRAWAL_FREEZE_OPENED_EVENT,
  WITHDRAWALS_SWITCH_EVENT,
} from '@tipme/contracts';
import {
  databaseFailureOf,
  OperationError,
  isDatabaseAvailabilityFailure,
} from '@tipme/database';
import { UnrecoverableError } from 'bullmq';
import { DOMAIN_EVENT_NAMES } from './handlers/domain-events.js';

/**
 * Outbox jobs get more tries, about a minute in all: enough for a deploy's busy moment. The relay
 * marks a row published once queued, so a job that gives up is not sent again.
 */
export const RELAY_JOB_RETRIES = {
  attempts: 6,
  backoff: { type: 'exponential', delay: 2000 },
} as const;

/**
 * Messages safe to handle twice whatever stopped the first try. A domain event's notice, email,
 * issue, moment and count are each kept once by their own key, and its staff post comes last and
 * never throws. The other three only post one line to staff, which may at worst be said again.
 * Not a payout start: that one waits for its own sweep, which reads before anything moves.
 */
const SAFE_TWICE: ReadonlySet<string> = new Set([
  ...DOMAIN_EVENT_NAMES,
  WITHDRAWALS_SWITCH_EVENT,
  WITHDRAWAL_FREEZE_OPENED_EVENT,
  PLATFORM_REFUSAL_EVENT,
]);

/**
 * What a failed job throws to the queue. The database being unavailable earns any job another try:
 * every handler is safe to repeat after one (a payout start only reads once a start was attempted).
 * Another failure earns one only where a repeat is proven safe. The trace probe tests the queue's
 * own retries.
 */
export function jobFailure(jobName: string, error: unknown): unknown {
  if (
    jobName === JOB_NAMES.traceProbe ||
    SAFE_TWICE.has(jobName) ||
    isDatabaseAvailabilityFailure(error) ||
    // Refused before anything changed, and at a small pool without waiting at all.
    (error instanceof OperationError && error.code === 'STAFF_ADMIN_BUSY')
  )
    return error;
  if (error instanceof UnrecoverableError) return error;
  return new UnrecoverableError(
    error instanceof Error ? error.name : 'unknown',
  );
}

/** Fixed words and codes for a log line: never the driver's message. */
export function databaseFailureFields(error: unknown) {
  const failure = databaseFailureOf(error);
  if (!failure) return {};
  return {
    db_failure: failure.kind,
    ...(failure.sqlState ? { sql_state: failure.sqlState } : {}),
    ...(failure.errno ? { errno: failure.errno } : {}),
  };
}
