'use client';
import type { StudioIssue } from '@tipme/contracts';
import { noteLockedAnswer } from './browser-lock.ts';
import { PREVIEW_REQUIRED, previewRefused } from './preview-expired.ts';
import { hintFromAnswer, writeSignedInHint } from './signed-in-hint.ts';

/** Calls the API as the signed-in recipient: the session cookie travels, never readable here. */
const API_ORIGIN =
  process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:4000';

/** A path on the API, for images the browser asks for with the session cookie. */
export const apiUrl = (path: string) => `${API_ORIGIN}${path}`;

export type SessionResult<T> =
  | {
      ok: true;
      status: number;
      data: T;
      /** The answer's `meta`, when it has one (a framed cover upload: `{ framed: true }`). */
      meta?: Record<string, unknown>;
    }
  | {
      ok: false;
      status: number;
      code: string;
      fields?: string[];
      /** A fixed reason code, on the few refusals that have one. */
      reason?: string;
      /** The API's fixed words for this code. */
      message?: string;
      /** STUDIO_DESIGN_CHECK_FAILED: the server's design check issues. */
      issues?: StudioIssue[];
      /** FEE_WAIVER_CONFIRM_REQUIRED: the live monthly cost estimate to show and confirm. */
      costEstimateMinor?: string;
      /** LIVE_KEY_HELD: when live keys can be made again (developer dashboard, step 6b). */
      availableFrom?: string;
      /** SIGN_IN_LOCKED or TOO_MANY_CODES from a code request: seconds until one can be asked for. */
      retryAfterSeconds?: number;
      /** WITHDRAWAL_PIN_WRONG: tries left before withdrawals lock (ADR-0017). */
      triesLeft?: number;
    };

interface ApiFetchInit {
  method?: string;
  body?: unknown;
  /** A file sent as it is (a photo upload, PR-013), with its own content type. */
  file?: Blob;
  headers?: Record<string, string>;
  /**
   * Gives up after this long, as a network failure; the outcome of a write is then unknown. Without
   * one, a read gives up after READ_LIMIT_MS and a write waits.
   */
  timeoutMs?: number;
  /** Cancels the call (a newer keystroke replaces a check); it then ends as a network failure. */
  signal?: AbortSignal;
}

const READ_RETRY_MS = 400;

/**
 * How long a read with no time limit of its own waits for an answer (28 Dec 2026): a server that took
 * the request and never answered left "Loading your dashboard" up for good, with no Try again. The
 * same as a panel's (panel-read.ts). Never a write: giving up would hide whether it happened.
 */
const READ_LIMIT_MS = 15_000;

/**
 * One quiet second try for a read the API couldn't serve for a moment: its own "temporarily
 * unavailable", or the edge's empty 503 when no copy is ready. Never a write (its outcome is not
 * ours to guess) and never another 503, such as a payment partner being down.
 */
export function readWorthRetrying(
  method: string,
  result: SessionResult<unknown>,
): boolean {
  return (
    method === 'GET' &&
    !result.ok &&
    result.status === 503 &&
    (result.code === 'DEPENDENCY_UNAVAILABLE' ||
      result.code === 'INTERNAL_ERROR')
  );
}

/** The longest a refused read waits for its one retry; a longer Retry-After gets no retry. */
const RATE_LIMIT_WAIT_CAP_MS = 5_000;
/** The wait when a 429 carries no readable Retry-After. */
const RATE_LIMIT_WAIT_DEFAULT_MS = 2_000;
/** The shortest wait, even for Retry-After: 0, so a refused read never comes straight back. */
const RATE_LIMIT_WAIT_FLOOR_MS = 250;
/** Up to this much is added to a 429 wait, so a page's refused reads don't all return at once. */
const RATE_LIMIT_JITTER_MS = 300;
/** A retry is only worth sending with at least this long left to answer in, after its wait. */
const RETRY_MIN_TIME_LEFT_MS = 1_000;

/**
 * How long a read refused by a rate limit (429) waits before its one retry: the API's Retry-After
 * (seconds, or an HTTP date), at least 250 ms, or 2 s when there is none to read. Null, no retry,
 * when it asks for more than 5 s: the API's windows are fixed to the minute, so a longer wait can't
 * end inside the cap, and an early retry would only use up the next allowance.
 */
export function rateLimitWaitMs(retryAfter: string | null): number | null {
  const value = retryAfter?.trim() ?? '';
  let ms: number | null = null;
  if (/^\d+$/.test(value)) ms = Number(value) * 1000;
  else if (value && !/^[-+]?\d/.test(value)) {
    const at = Date.parse(value);
    if (Number.isFinite(at)) ms = Math.max(0, at - Date.now());
  }
  if (ms === null) return RATE_LIMIT_WAIT_DEFAULT_MS;
  if (ms > RATE_LIMIT_WAIT_CAP_MS) return null;
  return Math.max(ms, RATE_LIMIT_WAIT_FLOOR_MS);
}

/** Waits `ms`; false at once if `signal` cancels first (or already has). */
function pause(ms: number, signal: AbortSignal | undefined): Promise<boolean> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve(false);
    const done = () => {
      signal?.removeEventListener('abort', cancelled);
      resolve(true);
    };
    const timer = setTimeout(done, ms);
    const cancelled = () => {
      clearTimeout(timer);
      resolve(false);
    };
    signal?.addEventListener('abort', cancelled, { once: true });
  });
}

/**
 * Every signed-in call goes through here, so the dashboard's panels (usePanel) and the pages that
 * read on their own (Withdraw's balance and bank) all get the same quiet second try of a read.
 * With `timeoutMs`, it bounds the whole call, the retry and its wait included.
 */
export async function apiFetch<T>(
  path: string,
  init: ApiFetchInit = {},
): Promise<SessionResult<T>> {
  const method = init.method ?? 'GET';
  const deadline = init.timeoutMs ? Date.now() + init.timeoutMs : undefined;
  const {
    result: first,
    retryAfter,
    rateLimited,
  } = await sendOnce<T>(path, init);
  const wait = retryWaitMs(method, first, rateLimited, retryAfter);
  if (wait === null) return first;
  let retry = init;
  if (deadline !== undefined) {
    const left = deadline - Date.now();
    if (left < wait + RETRY_MIN_TIME_LEFT_MS) return first;
    retry = { ...init, timeoutMs: left - wait };
  }
  if (!(await pause(wait, init.signal)))
    return { ok: false, status: 0, code: 'NETWORK' };
  return (await sendOnce<T>(path, retry)).result;
}

/** How long to wait before the one retry of a failed read, or null for no retry. */
function retryWaitMs(
  method: string,
  first: SessionResult<unknown>,
  rateLimited: boolean,
  retryAfter: string | null,
): number | null {
  // A read refused by a rate limit (18 Dec 2026): wait as the API asks, then once more. Never a
  // write: whether to repeat it is the caller's choice, as with the 503 retry below.
  if (method === 'GET' && rateLimited) {
    const wait = rateLimitWaitMs(retryAfter);
    return wait === null ? null : wait + Math.random() * RATE_LIMIT_JITTER_MS;
  }
  // Jittered, so a page's several reads don't all come back in the same instant.
  if (readWorthRetrying(method, first))
    return READ_RETRY_MS + Math.random() * READ_RETRY_MS;
  return null;
}

interface Sent<T> {
  result: SessionResult<T>;
  /** The answer's Retry-After header, read only for a 429. */
  retryAfter: string | null;
  /** A 429 from the rate limiter: code RATE_LIMITED, or no body to say otherwise. */
  rateLimited: boolean;
}

async function sendOnce<T>(path: string, init: ApiFetchInit): Promise<Sent<T>> {
  const limit =
    (init.method ?? 'GET') === 'GET' && !init.timeoutMs
      ? AbortSignal.timeout(READ_LIMIT_MS)
      : undefined;
  const abort =
    init.timeoutMs || init.signal || limit ? new AbortController() : undefined;
  const timer =
    abort && init.timeoutMs
      ? setTimeout(() => abort.abort(), init.timeoutMs)
      : undefined;
  // The caller's own cancel ends the call the same way as the time limit.
  const forward = () => abort?.abort();
  for (const ends of [init.signal, limit]) {
    if (ends?.aborted) forward();
    ends?.addEventListener('abort', forward, { once: true });
  }
  try {
    return await sendWith<T>(path, init, abort);
  } finally {
    // An answered call no longer needs its time limit (and must not keep a timer alive).
    clearTimeout(timer);
    init.signal?.removeEventListener('abort', forward);
    limit?.removeEventListener('abort', forward);
  }
}

async function sendWith<T>(
  path: string,
  init: ApiFetchInit,
  abort: AbortController | undefined,
): Promise<Sent<T>> {
  let response: Response;
  try {
    response = await fetchOnce(path, init, abort);
  } catch {
    return {
      result: { ok: false, status: 0, code: 'NETWORK' },
      retryAfter: null,
      rateLimited: false,
    };
  }
  const { result, coded } = await readAnswer<T>(path, response);
  const refused = response.status === 429;
  return {
    result,
    retryAfter: refused ? response.headers.get('retry-after') : null,
    rateLimited:
      refused && (!coded || (!result.ok && result.code === 'RATE_LIMITED')),
  };
}

function fetchOnce(
  path: string,
  init: ApiFetchInit,
  abort: AbortController | undefined,
): Promise<Response> {
  const method = init.method ?? 'GET';
  return fetch(`${API_ORIGIN}${path}`, {
    method,
    ...(abort ? { signal: abort.signal } : {}),
    credentials: 'include',
    cache: 'no-store',
    headers: {
      ...(method === 'GET'
        ? {}
        : {
            'content-type': init.file?.type || 'application/json',
            'x-tipme-csrf': '1',
          }),
      ...init.headers,
    },
    ...(init.file
      ? { body: init.file }
      : init.body === undefined
        ? {}
        : { body: JSON.stringify(init.body) }),
  });
}

/** The answer as a result; `coded`: the body named an error code. */
async function readAnswer<T>(
  path: string,
  response: Response,
): Promise<{ result: SessionResult<T>; coded: boolean }> {
  const body =
    response.status === 204
      ? null
      : ((await response.json().catch(() => null)) as {
          data?: T;
          meta?: unknown;
          error?: {
            code?: string;
            fields?: string[];
            reason?: string;
            message?: string;
            issues?: StudioIssue[];
            costEstimateMinor?: string;
            availableFrom?: string;
            retryAfterSeconds?: number;
            triesLeft?: number;
          };
        } | null);
  // Staging: the preview ticket ran out. The page goes to the password page; this is not a
  // sign-out, so the hint is untouched and the caller hears "couldn't reach TipMe" (status 0).
  if (previewRefused(response.status, body))
    return {
      result: { ok: false, status: 0, code: PREVIEW_REQUIRED },
      coded: true,
    };
  noteLockedAnswer(response.status, body?.error?.code);
  const signedIn = hintFromAnswer(path, response.status);
  if (signedIn !== undefined) writeSignedInHint(signedIn);
  if (response.status === 204)
    return {
      result: { ok: true, status: 204, data: undefined as T },
      coded: false,
    };
  if (response.ok && body && 'data' in body)
    return {
      coded: false,
      result: {
        ok: true,
        status: response.status,
        data: body.data as T,
        ...(body.meta && typeof body.meta === 'object'
          ? { meta: body.meta as Record<string, unknown> }
          : {}),
      },
    };
  return {
    coded: typeof body?.error?.code === 'string',
    result: {
      ok: false,
      status: response.status,
      code: body?.error?.code ?? 'INTERNAL_ERROR',
      ...(body?.error?.fields ? { fields: body.error.fields } : {}),
      ...(body?.error?.reason ? { reason: body.error.reason } : {}),
      ...(body?.error?.message ? { message: body.error.message } : {}),
      ...(Array.isArray(body?.error?.issues)
        ? { issues: body.error.issues }
        : {}),
      ...(typeof body?.error?.costEstimateMinor === 'string'
        ? { costEstimateMinor: body.error.costEstimateMinor }
        : {}),
      ...(typeof body?.error?.availableFrom === 'string'
        ? { availableFrom: body.error.availableFrom }
        : {}),
      ...(typeof body?.error?.retryAfterSeconds === 'number'
        ? { retryAfterSeconds: body.error.retryAfterSeconds }
        : {}),
      ...(typeof body?.error?.triesLeft === 'number'
        ? { triesLeft: body.error.triesLeft }
        : {}),
    },
  };
}

/** A short, human label for the devices list ("Chrome on Android"). */
export function deviceLabel(): string {
  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /Firefox\//.test(ua)
      ? 'Firefox'
      : /Chrome\//.test(ua)
        ? 'Chrome'
        : /Safari\//.test(ua)
          ? 'Safari'
          : 'Browser';
  const os = /Android/.test(ua)
    ? 'Android'
    : /iPhone|iPad/.test(ua)
      ? 'iOS'
      : /Mac OS X/.test(ua)
        ? 'macOS'
        : /Windows/.test(ua)
          ? 'Windows'
          : /Linux/.test(ua)
            ? 'Linux'
            : 'a device';
  return `${browser} on ${os}`;
}

/** An error answer's fixed code, read the same way for every file call. */
async function refusalOf(
  response: Response,
): Promise<{ ok: false; status: number; code: string }> {
  const body = (await response.json().catch(() => null)) as {
    error?: { code?: string };
  } | null;
  if (previewRefused(response.status, body))
    return { ok: false, status: 0, code: PREVIEW_REQUIRED };
  noteLockedAnswer(response.status, body?.error?.code);
  return {
    ok: false,
    status: response.status,
    code: body?.error?.code ?? 'INTERNAL_ERROR',
  };
}

/** A file the API answered with, or why it didn't. */
export type FileResult =
  | { ok: true; blob: Blob; contentType: string }
  | { ok: false; status: number; code: string };

/**
 * Reads a file from the API as the signed-in user (a verification document). The bytes stay in
 * memory; the caller decides the type it trusts, never this call.
 */
export async function apiFetchFile(
  path: string,
  init: { method?: 'GET' | 'POST'; body?: unknown } = {},
): Promise<FileResult> {
  const method = init.method ?? 'GET';
  let response: Response;
  try {
    response = await fetch(`${API_ORIGIN}${path}`, {
      method,
      credentials: 'include',
      cache: 'no-store',
      ...(method === 'POST'
        ? {
            headers: {
              'content-type': 'application/json',
              'x-tipme-csrf': '1',
            },
            ...(init.body === undefined
              ? {}
              : { body: JSON.stringify(init.body) }),
          }
        : {}),
    });
  } catch {
    return { ok: false, status: 0, code: 'NETWORK' };
  }
  if (!response.ok) return refusalOf(response);
  try {
    return {
      ok: true,
      blob: await response.blob(),
      contentType: response.headers.get('content-type') ?? '',
    };
  } catch {
    return { ok: false, status: 0, code: 'NETWORK' };
  }
}

/** Downloads a file the signed-in recipient owns (the session cookie travels, as above). */
export async function apiDownload(
  path: string,
  filename: string,
): Promise<{ ok: boolean; status?: number; code?: string }> {
  let response: Response;
  try {
    response = await fetch(`${API_ORIGIN}${path}`, {
      credentials: 'include',
      cache: 'no-store',
    });
  } catch {
    return { ok: false, status: 0, code: 'NETWORK' };
  }
  // The code, so a caller can tell "needs a fresh code" from a failed export.
  if (!response.ok) return refusalOf(response);
  let file: Blob;
  try {
    file = await response.blob();
  } catch {
    // The connection went part way through the file.
    return { ok: false, status: 0, code: 'NETWORK' };
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  return { ok: true };
}
