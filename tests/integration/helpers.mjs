import { randomUUID } from 'node:crypto';
import http from 'node:http';
import { createRequire } from 'node:module';
import { Writable } from 'node:stream';

export const DATABASE_URL =
  process.env.DATABASE_URL ??
  'postgres://tipme_local:tipme_local_password@127.0.0.1:5432/tipme_local';
export const REDIS_URL = process.env.REDIS_URL ?? 'redis://127.0.0.1:6379';

/** BullMQ resolved from the worker package, for tests that need to place jobs directly. */
export const bullmq = createRequire(
  new URL('../../apps/worker/package.json', import.meta.url),
)('bullmq');

/** ioredis resolved from the worker package (the root has no direct dependency on it). */
export const { Redis } = createRequire(
  new URL('../../apps/worker/package.json', import.meta.url),
)('ioredis');

/** Shared by the in-process API and the test simulator. */
export const WEBHOOK_SECRET = 'integration-webhook-secret-32-characters!';
export const STATUS_TOKEN_SECRET = 'integration-status-token-secret-32-chars';
export const AUTH_CODE_SECRET = 'integration-auth-code-secret-32-characters';
export const WEB = 'http://localhost:3000';
/** Signs CI's changelog requests in every test stack (pass '' in apiEnv to turn the routes off). */
export const CHANGELOG_SECRET = 'integration-changelog-secret-32-characters';
// 32 zero-ish bytes for tests only; production keys come from the environment (ADR-0010).
export const OPS_TOTP_KEY = Buffer.alloc(32, 7).toString('base64');
/** Seals queued mail in the integration stack; tests open it with the same key. */
export const MAIL_SEAL_KEY = Buffer.alloc(32, 7).toString('base64');

export const uniquePrefix = () => `it-${randomUUID().slice(0, 8)}`;

/**
 * Runs the API and worker in this process against local Postgres/Redis. Call startTelemetry
 * before this so HTTP, Redis and Postgres modules load instrumented.
 */
export async function startStack({
  prefix = uniquePrefix(),
  workerEnv = {},
  databaseUrl = DATABASE_URL,
  apiEnv = {},
} = {}) {
  const { createApp } = await import('../../apps/api/dist/app.factory.js');
  const { loadApiConfig } = await import('../../apps/api/dist/config.js');
  const { startJobWorker } =
    await import('../../apps/worker/dist/job-worker.js');
  const { loadWorkerConfig } = await import('../../apps/worker/dist/config.js');
  const logs = [];
  const logDestination = new Writable({
    write(chunk, _encoding, done) {
      for (const line of chunk.toString().trim().split('\n'))
        logs.push(JSON.parse(line));
      done();
    },
  });
  const common = {
    NODE_ENV: 'test',
    REDIS_URL,
    QUEUE_PREFIX: prefix,
    LOG_LEVEL: 'info',
    MAIL_SEAL_KEY,
    // Set to run the whole suite at a given pool, such as production's smallest.
    DATABASE_POOL_MAX: process.env.TEST_DATABASE_POOL_MAX ?? '',
  };
  const app = await createApp(
    loadApiConfig({
      ...common,
      DATABASE_URL: databaseUrl,
      DIAGNOSTICS_ENABLED: 'true',
      MOCK_PROVIDER_WEBHOOK_SECRET: WEBHOOK_SECRET,
      STATUS_TOKEN_SECRET,
      AUTH_CODE_SECRET,
      WEB_REVALIDATE_SECRET: 'integration-revalidate-secret-32-characters',
      OPS_TOTP_KEY,
      CHANGELOG_SIGNING_SECRET: CHANGELOG_SECRET,
      // A test that lifts the code-request limit to sign many people in lifts sign-in codes too
      // (their own setting, at most 1,000), unless it sets them itself.
      ...(apiEnv.RATE_LIMIT_AUTH_PER_HOUR
        ? {
            RATE_LIMIT_SIGN_IN_CODES_PER_HOUR: String(
              Math.min(1000, Number(apiEnv.RATE_LIMIT_AUTH_PER_HOUR)),
            ),
          }
        : {}),
      ...apiEnv,
    }),
    { logDestination },
  );
  await app.listen(0, '127.0.0.1');
  const worker = await startJobWorker(
    loadWorkerConfig({
      ...common,
      DATABASE_URL: databaseUrl,
      MOCK_PROVIDER_WEBHOOK_SECRET: WEBHOOK_SECRET,
      ...workerEnv,
    }),
    { logDestination },
  );
  return {
    api: await app.getUrl(),
    /** The Nest app, for tests that reach a provider (readiness, the pool). */
    app,
    prefix,
    logs,
    async stop() {
      await worker.close();
      await app.close();
    },
  };
}

/**
 * Rate limits count by the clock's minute: requests sent as one ends are split between two counts,
 * and the one that should be refused passes. Waits for the next when this one is nearly over.
 */
export async function clearOfMinuteEnd() {
  const left = 60_000 - (Date.now() % 60_000);
  if (left < 10_000)
    await new Promise((resolve) => setTimeout(resolve, left + 100));
}

export async function postProbe(api, body, headers = {}) {
  const response = await fetch(`${api}/v1/diagnostics/trace-probe`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

export async function waitForState(api, jobId, wanted, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const response = await fetch(`${api}/v1/diagnostics/trace-probe/${jobId}`);
    if (response.status === 200) {
      const { data: status } = await response.json();
      if (wanted.includes(status.state)) return status;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(
    `job ${jobId} did not reach ${wanted.join('/')} in ${timeoutMs} ms`,
  );
}

/** Polls a job directly in Redis (for jobs placed by tests, whose IDs the API does not accept). */
export async function waitForJob(queue, jobId, wanted, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    // State before job data, so a terminal state is never paired with a stale attempt count.
    const state = await queue.getJobState(jobId);
    const job = wanted.includes(state) ? await queue.getJob(jobId) : undefined;
    if (job) return { state, attemptsMade: job.attemptsMade };
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(
    `job ${jobId} did not reach ${wanted.join('/')} in ${timeoutMs} ms`,
  );
}

/** Headers a browser on the web app would send with an authenticated, state-changing request. */
export const browserHeaders = (cookie, extra = {}) => ({
  origin: WEB,
  'x-tipme-csrf': '1',
  'content-type': 'application/json',
  ...(cookie ? { cookie } : {}),
  ...extra,
});

/**
 * The code in the newest WhatsApp or SMS message to `phone` in the pretend inbox. Phone codes are
 * written in the same transaction as the 202, so no wait is needed. The newest entry overall may be
 * someone else's: the mail worker delivers queued email into this inbox every 500 ms, whenever its
 * tick lands, so an invitation queued just before the code request can arrive after it.
 */
export async function phoneCodeFrom(api, phone) {
  const { data } = await (await fetch(`${api}/v1/dev/inbox`)).json();
  // The hint the API writes: phoneHint() in packages/database/src/operations/phone.ts.
  const hint = `•••${phone.slice(-4)}`;
  const message = data.find(
    (entry) => entry.channel !== 'email' && entry.to === hint,
  );
  return /\b(\d{6})\b/.exec(message?.body ?? '')?.[1];
}

/** Signs in through the API (code read from the pretend inbox) and returns the session cookie. */
export async function signIn(api, phone) {
  const send = await fetch(`${api}/v1/auth/code`, {
    method: 'POST',
    headers: browserHeaders(),
    body: JSON.stringify({ phone }),
  });
  if (send.status !== 202)
    throw new Error(`code request failed: ${send.status}`);
  const code = await phoneCodeFrom(api, phone);
  const verify = await fetch(`${api}/v1/auth/verify`, {
    method: 'POST',
    headers: browserHeaders(),
    body: JSON.stringify({ phone, code, deviceLabel: 'Integration test' }),
  });
  if (verify.status !== 200) throw new Error(`verify failed: ${verify.status}`);
  const cookie = verify.headers
    .getSetCookie()
    .find((c) => c.startsWith('tipme_session='));
  return {
    cookie: cookie.split(';')[0],
    setCookie: cookie,
    body: await verify.json(),
  };
}

/** The code that closes an account, from its own email; null when it has no proven address. */
export async function closeCode(api, cookie) {
  const sent = Date.now();
  const asked = await fetch(`${api}/v1/me/account/close-code`, {
    method: 'POST',
    headers: browserHeaders(cookie),
  });
  if (asked.status === 409) return null;
  if (asked.status !== 202)
    throw new Error(`closing code request failed: ${asked.status}`);
  for (let i = 0; i < 100; i++) {
    const { data } = await (await fetch(`${api}/v1/dev/inbox`)).json();
    const mail = data.find(
      (m) =>
        m.subject === 'Confirm closing your TipMe account' &&
        Date.parse(m.sentAt) >= sent - 1000,
    );
    if (mail) return /\b(\d{6})\b/.exec(mail.body)[1];
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('no closing code arrived');
}

/** Closes the account as Settings does: the emailed code, when there is one, then the request. */
export async function closeAccount(api, cookie) {
  const emailCode = await closeCode(api, cookie);
  return fetch(`${api}/v1/me/account`, {
    method: 'DELETE',
    headers: browserHeaders(cookie),
    body: JSON.stringify({
      confirm: 'DELETE',
      ...(emailCode ? { emailCode } : {}),
    }),
  });
}

/**
 * Authenticator codes for tests: each call returns a code for a step after the last one used
 * (codes are single-use), waiting for the next 30-second step when the window is used up.
 */
export function totpClock(secret) {
  let last = -1n;
  return async function nextCode() {
    const { totpAt } = await import('../../packages/domain/dist/index.js');
    for (;;) {
      const now = Date.now();
      const current = BigInt(Math.floor(now / 30_000));
      // The server accepts the previous, current and next step. The previous one expires at the
      // next 30-second boundary, so it is used only with 5 seconds to spare: a request that
      // crossed the boundary on its way would otherwise be refused (a CI flake).
      const oldest = now % 30_000 < 25_000 ? current - 1n : current;
      const step = last + 1n > oldest ? last + 1n : oldest;
      if (step <= current + 1n) {
        last = step;
        return totpAt(secret, step);
      }
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  };
}

const cookieFrom = (response, name) =>
  response.headers
    .getSetCookie()
    .find((c) => c.startsWith(`${name}=`))
    ?.split(';')[0];

/**
 * Makes `phone` the Owner (database operation, as `pnpm ops:grant-owner` does), signs in,
 * enrols an authenticator and opens an admin grant. `cookie` carries both cookies.
 */
export async function opsSignIn(api, db, phone) {
  const { grantOwner } = await import('../../packages/database/dist/index.js');
  const { enrolmentCode } = await grantOwner(db, { phone });
  const session = await signIn(api, phone);
  const enrol = await fetch(`${api}/v1/ops/enrol`, {
    method: 'POST',
    headers: browserHeaders(session.cookie),
    body: JSON.stringify({ enrolmentCode }),
  });
  if (enrol.status !== 200) throw new Error(`enrol failed: ${enrol.status}`);
  const { secret } = (await enrol.json()).data;
  const nextCode = totpClock(secret);
  const confirm = await fetch(`${api}/v1/ops/enrol/confirm`, {
    method: 'POST',
    headers: browserHeaders(session.cookie),
    body: JSON.stringify({ code: await nextCode() }),
  });
  if (confirm.status !== 200)
    throw new Error(`confirm failed: ${confirm.status}`);
  const ops = cookieFrom(confirm, 'tipme_ops');
  return {
    cookie: `${session.cookie}; ${ops}`,
    sessionCookie: session.cookie,
    opsCookie: ops,
    secret,
    nextCode,
  };
}

/**
 * Reads a text/event-stream response without EventSource: `frames` are the raw blocks between blank
 * lines (`data: {...}`, `retry: 5000`, `: hb`). `ended` resolves when the server closes the stream.
 */
export function openEventStream(url, headers = {}) {
  return new Promise((resolve, reject) => {
    const request = http.get(
      url,
      { headers: { accept: 'text/event-stream', ...headers } },
      (response) => {
        const stream = {
          status: response.statusCode,
          headers: response.headers,
          body: '',
          frames: [],
          ended: new Promise((done) => {
            response.on('end', done);
            response.on('close', done);
            response.on('error', done);
          }),
          close() {
            request.destroy();
          },
          /** Resolves with the first frame matching `pattern`; rejects after `ms`. */
          waitFor(pattern, ms = 5000) {
            const found = stream.frames.find((f) => pattern.test(f));
            if (found) return Promise.resolve(found);
            return new Promise((done, fail) => {
              const timer = setTimeout(
                () =>
                  fail(
                    new Error(
                      `no frame matching ${pattern} in ${ms} ms: ${JSON.stringify(stream.frames)}`,
                    ),
                  ),
                ms,
              );
              waiters.push({
                pattern,
                done: (f) => (clearTimeout(timer), done(f)),
              });
            });
          },
        };
        const waiters = [];
        let buffer = '';
        response.setEncoding('utf8');
        response.on('data', (chunk) => {
          stream.body += chunk;
          buffer += chunk;
          let at;
          while ((at = buffer.indexOf('\n\n')) !== -1) {
            const frame = buffer.slice(0, at);
            buffer = buffer.slice(at + 2);
            stream.frames.push(frame);
            for (const w of [...waiters])
              if (w.pattern.test(frame)) {
                waiters.splice(waiters.indexOf(w), 1);
                w.done(frame);
              }
          }
        });
        resolve(stream);
      },
    );
    request.on('error', reject);
  });
}

/**
 * Feature switches live in the database (owner, 14 Nov 2026), so a test turns one on or off there,
 * then clears this process's cached switches (the API and worker of startStack run in this process).
 * The value a stack's env gives is only its first-start seed.
 */
export async function setSwitch(pool, key, on) {
  const { invalidateFeatureSwitches } =
    await import('../../packages/database/dist/index.js');
  await pool.query(
    `INSERT INTO feature_switches (key, enabled, source, changed_at, reason)
     VALUES ($1, $2, 'staff', now(), 'Set by a test')
     ON CONFLICT (key) DO UPDATE SET enabled = $2, source = 'staff', changed_at = now()`,
    [key, on],
  );
  invalidateFeatureSwitches();
}

/**
 * The public developer API (spec 2026-12-16-public-api-design) in this process, on its own port, with
 * the same settings startStack gives the app API. No worker: the public app queues nothing yet.
 */
export async function startPublicStack({
  prefix = uniquePrefix(),
  databaseUrl = DATABASE_URL,
  apiEnv = {},
} = {}) {
  const { createPublicApp } =
    await import('../../apps/api/dist/public/public-app.factory.js');
  const { loadApiConfig } = await import('../../apps/api/dist/config.js');
  const logs = [];
  const logDestination = new Writable({
    write(chunk, _encoding, done) {
      for (const line of chunk.toString().trim().split('\n'))
        logs.push(JSON.parse(line));
      done();
    },
  });
  const app = await createPublicApp(
    loadApiConfig({
      NODE_ENV: 'test',
      REDIS_URL,
      QUEUE_PREFIX: prefix,
      LOG_LEVEL: 'info',
      MAIL_SEAL_KEY,
      DATABASE_URL: databaseUrl,
      DATABASE_POOL_MAX: process.env.TEST_DATABASE_POOL_MAX ?? '',
      MOCK_PROVIDER_WEBHOOK_SECRET: WEBHOOK_SECRET,
      STATUS_TOKEN_SECRET,
      AUTH_CODE_SECRET,
      WEB_REVALIDATE_SECRET: 'integration-revalidate-secret-32-characters',
      OPS_TOTP_KEY,
      ...apiEnv,
    }),
    { logDestination },
  );
  await app.listen(0, '127.0.0.1');
  return {
    api: await app.getUrl(),
    app,
    prefix,
    logs,
    stop: () => app.close(),
  };
}

/**
 * Revokes every API key still standing, so each test starts clean: an account holds only its plan's
 * live secret keys (Free 2), and tests that share the demo accounts would otherwise run out.
 */
export async function revokeAllApiKeys(pool) {
  await pool.query(
    'UPDATE api_keys SET revoked_at = now() WHERE revoked_at IS NULL',
  );
}

/**
 * Removes every OAuth app and all that points at one (grants, codes, tokens, their checkouts). Since
 * step 9 (0177) that reaches the append-only ledger and the quotes (an app's App earnings and its fee
 * on a quote), so it opts in as `reset()` does: test files only.
 *
 * It locks all those tables one after another while the stack's worker may be reading them in another
 * order, so Postgres now and then ends it as a deadlock (40P01). The transaction is rolled back whole,
 * so it simply goes again; any other error is thrown at once.
 */
export async function truncateOAuthApps(pool, attempts = 5) {
  const client = await pool.connect();
  try {
    for (let attempt = 1; ; attempt += 1) {
      try {
        await client.query('BEGIN');
        await client.query(`SET LOCAL tipme.allow_truncate = 'on'`);
        await client.query('TRUNCATE oauth_apps CASCADE');
        await client.query('COMMIT');
        return;
      } catch (error) {
        await client.query('ROLLBACK');
        if (error.code !== '40P01' || attempt >= attempts) throw error;
      }
    }
  } finally {
    client.release();
  }
}
