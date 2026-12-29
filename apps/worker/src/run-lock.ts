import { randomUUID } from 'node:crypto';

/** The two Redis commands the lock needs (an ioredis client has both). */
export interface LockClient {
  set(
    key: string,
    value: string,
    mode: 'PX',
    ttlMs: number,
    nx: 'NX',
  ): Promise<'OK' | null>;
  eval(
    script: string,
    keys: number,
    key: string,
    token: string,
    ...rest: string[]
  ): Promise<unknown>;
}

// Delete the key only while it still holds this run's token: a run that outlived its lock must not
// free the lock of the run that took over.
const RELEASE = `if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end`;
const KEEP = `if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('pexpire', KEYS[1], ARGV[2]) else return 0 end`;

/**
 * Runs `work` unless a run with the same key is already going, in which case it does nothing and
 * says so. A scheduled job fires on a timer whether or not the last one has finished; this is how
 * a slow run makes the next one wait its turn (skipped, not queued). `ttlMs` frees the lock if the
 * process dies mid-run, so it must be longer than a run can take and shorter than the interval.
 *
 * A run whose length can't be known sets `keepForMs`: the lock is renewed while it works, so `ttlMs`
 * can stay short, and is left to lapse after `keepForMs`, so a run that hangs can't hold it for good.
 */
export async function runUnlessRunning<T>(
  client: LockClient,
  options: { key: string; ttlMs: number; keepForMs?: number },
  work: () => Promise<T>,
): Promise<{ ran: true; value: T } | { ran: false }> {
  const token = randomUUID();
  const got = await client.set(options.key, token, 'PX', options.ttlMs, 'NX');
  if (got !== 'OK') return { ran: false };
  const { keepForMs } = options;
  const until = Date.now() + (keepForMs ?? 0);
  const keeper =
    keepForMs === undefined
      ? undefined
      : setInterval(() => {
          if (Date.now() >= until) return clearInterval(keeper);
          // Two chances to renew before it lapses, so one failed try loses nothing.
          void client
            .eval(KEEP, 1, options.key, token, String(options.ttlMs))
            .catch(() => undefined);
        }, options.ttlMs / 2);
  keeper?.unref();
  try {
    return { ran: true, value: await work() };
  } finally {
    clearInterval(keeper);
    // A release that fails just leaves the lock to expire.
    await client.eval(RELEASE, 1, options.key, token).catch(() => undefined);
  }
}
