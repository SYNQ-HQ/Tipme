import type { JobSchedulerTemplateOptions } from 'bullmq';

/**
 * The weekly, monthly and nightly jobs fire at one minute. A worker that was down at that minute
 * never gets that run: on start the schedule moves on to its next date. So each run that is fully
 * done leaves a mark for its period, and a worker that starts queues the runs with no mark.
 */
export interface PeriodJob {
  /** Its name, as scheduled. */
  job: string;
  every: 'week' | 'month' | 'night';
  /** When it is due, in Lagos: on Monday, on the 1st, or each night. */
  hour: number;
}

/** A missed run to queue now, or to leave because it is too late to be of use. */
export interface MissedRun {
  job: string;
  period: string;
  delayMs: number;
  tooLate: boolean;
}

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
// Lagos is UTC+1 all year.
const LAGOS_MS = HOUR_MS;
/** News of last week is still news until Thursday 07:00; of last month, until the 8th. */
const TOO_LATE_MS = { week: 3 * DAY_MS, month: 7 * DAY_MS, night: DAY_MS };
/** Weekly and monthly runs send mail, so a late one waits for the day: 07:00 to 21:00. */
const DAY_STARTS = 7;
const DAY_ENDS = 21;

/** The newest time each job was due, as the name of its period, and what to do about it now. */
export function latestRun(
  { job, every, hour: dueHour }: PeriodJob,
  now: Date,
): MissedRun | null {
  // Read with the UTC getters, this is the Lagos clock.
  const local = new Date(now.getTime() + LAGOS_MS);
  const midnight = Date.UTC(
    local.getUTCFullYear(),
    local.getUTCMonth(),
    local.getUTCDate(),
  );
  const firstDay =
    every === 'week'
      ? midnight - ((local.getUTCDay() + 6) % 7) * DAY_MS
      : every === 'month'
        ? Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1)
        : midnight;
  const late = local.getTime() - (firstDay + dueHour * HOUR_MS);
  // Not due yet in this period: the schedule itself will run it.
  if (late < 0) return null;
  const hour = local.getUTCHours();
  const sleeping = every !== 'night' && (hour < DAY_STARTS || hour >= DAY_ENDS);
  const morning =
    midnight + (hour >= DAY_ENDS ? DAY_MS : 0) + DAY_STARTS * HOUR_MS;
  return {
    job,
    period: new Date(firstDay).toISOString().slice(0, 10),
    delayMs: sleeping ? morning - local.getTime() : 0,
    tooLate: late >= TOO_LATE_MS[every],
  };
}

/** The mark a finished run leaves, one per job and period. */
export const doneKey = (prefix: string, job: string, period: string) =>
  `${prefix}:period-done:${job}:${period}`;
/** Longer than a month, so the monthly mark is still there when it is asked for. */
export const DONE_TTL_SECONDS = 40 * 24 * 3600;

/**
 * A run cut in half by a restart leaves its lock for up to 2 minutes, and a run that finds the lock
 * held steps aside. So the missed runs start once that lock has lapsed.
 */
const AFTER_START_MS = 3 * 60_000;

const CATCH_UP = 'catch-up.';
/** BullMQ refuses a job ID it already holds, so two workers starting together queue one run. */
export const isCatchUp = (jobId: string | undefined) =>
  jobId?.startsWith(CATCH_UP) ?? false;

interface CatchUpQueue {
  add(
    name: string,
    data: object,
    opts: { jobId: string; delay: number } & JobSchedulerTemplateOptions,
  ): Promise<unknown>;
}

/** Queues the missed runs, trying again until Redis answers or the worker stops. */
export function catchUpMissedRuns(options: {
  queue: CatchUpQueue;
  marks: { exists(key: string): Promise<number> };
  prefix: string;
  jobs: readonly PeriodJob[];
  now: () => Date;
  logger: { info(fields: object): void; warn(fields: object): void };
  afterMs?: number | undefined;
  retryMs?: number;
  maxRetryMs?: number;
}): { ready: Promise<void>; stop(): void } {
  const { queue, marks, prefix, jobs, now, logger } = options;
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  const queueMissed = async (): Promise<void> => {
    for (const periodJob of jobs) {
      const missed = latestRun(periodJob, now());
      if (!missed) continue;
      const { job, period, delayMs, tooLate } = missed;
      if ((await marks.exists(doneKey(prefix, job, period))) === 1) continue;
      if (tooLate) {
        logger.info({ event: 'schedule.too_late', schedule: job, period });
        continue;
      }
      await queue.add(
        job,
        {},
        {
          jobId: `${CATCH_UP}${job}.${period}`,
          delay: Math.max(delayMs, options.afterMs ?? AFTER_START_MS),
          removeOnComplete: true,
          // Not kept: a kept ID would stop the next start from trying again. The failure is logged.
          removeOnFail: true,
        },
      );
      logger.info({ event: 'schedule.catch_up', schedule: job, period });
    }
  };
  const ready = new Promise<void>((resolve) => {
    let delay = options.retryMs ?? 1000;
    const attempt = (): void => {
      if (stopped) return resolve();
      queueMissed().then(resolve, () => {
        logger.warn({ event: 'schedule.catch_up_retry' });
        timer = setTimeout(attempt, delay);
        delay = Math.min(delay * 2, options.maxRetryMs ?? 30_000);
      });
    };
    attempt();
  });
  return {
    ready,
    stop() {
      stopped = true;
      clearTimeout(timer);
    },
  };
}
