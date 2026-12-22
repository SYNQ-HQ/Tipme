import type { ApiKeyKind, ApiKeyMode } from '@tipme/contracts';

/**
 * Where the public app counts an account's calls in Redis (fixed windows, rate-limit.ts), in one
 * place, so the dashboard's usage read (step 6a) reads exactly what the guard writes.
 */
export const RATE_MINUTE_MS = 60_000;
export const RATE_DAY_MS = 86_400_000;

export const publicRateBase = (
  queuePrefix: string,
  mode: ApiKeyMode,
  kind: ApiKeyKind,
  userId: string,
): string => `rl:${queuePrefix}:public:${mode}:${kind}:${userId}`;

/** An OAuth app's own window (step 8, decision 13): per app and mode, across its grants. */
export const appRateBase = (
  queuePrefix: string,
  mode: ApiKeyMode,
  appUuid: string,
): string => `rl:${queuePrefix}:public:${mode}:app:${appUuid}`;

export const publicMinuteKey = (base: string, now: number): string =>
  `${base}:m:${Math.floor(now / RATE_MINUTE_MS)}`;

export const publicDayKey = (base: string, now: number): string =>
  `${base}:d:${Math.floor(now / RATE_DAY_MS)}`;
