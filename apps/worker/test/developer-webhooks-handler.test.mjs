import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { SCHEDULED_RUN_RETENTION } from '../dist/ensure-schedule.js';
import {
  DEVELOPER_WEBHOOKS_JOB,
  DEVELOPER_WEBHOOKS_LOCK_TTL_MS,
  ensureDeveloperWebhooksSchedule,
  handleDeveloperWebhooks,
} from '../dist/handlers/developer-webhooks.js';

// Outgoing webhooks (public API step 5): one run of the `developer.webhooks` job. No database and no
// HTTP: the operations and the sender are fakes (packages/database/test/integration/webhooks.test.mjs
// covers the operations, webhook-transport.test.mjs the sender, and
// tests/integration/developer-webhooks-delivery.test.mjs the two together).

const NOW = new Date('2026-12-17T12:00:00Z');

function fakes({
  modes = ['test', 'live'],
  claims = [],
  outcomes = {},
  missing,
} = {}) {
  const calls = {
    fanOut: [],
    fanOutOptions: [],
    claim: [],
    record: [],
    purge: [],
    failApps: 0,
    sent: [],
    log: [],
  };
  let batch = 0;
  return {
    calls,
    deps: {
      db: {},
      sealing: {},
      webOrigin: 'https://usetipme.xyz',
      now: () => NOW,
      log: (entry) => calls.log.push(entry),
      openModes: async () => modes,
      ops: {
        fanOut: async (_db, options) => {
          calls.fanOut.push(options.modes);
          calls.fanOutOptions.push(options);
          return { events: 2, deliveries: 3, missing: missing ?? [] };
        },
        claim: async (_db, _sealing, options) => {
          calls.claim.push(options);
          return claims[batch++] ?? [];
        },
        record: async (_db, _sealing, input) => {
          calls.record.push(input);
          return {
            status: input.outcome.ok ? 'succeeded' : 'pending',
            disabled: false,
          };
        },
        purge: async (_db, before) => {
          calls.purge.push(before);
          return 0;
        },
        failApps: async () => {
          calls.failApps += 1;
          return 4;
        },
      },
      send: async (request) => {
        calls.sent.push(request);
        return (
          outcomes[request.headers['TipMe-Event-Id']] ?? {
            ok: true,
            statusCode: 200,
            error: null,
            response: 'ok',
          }
        );
      },
    },
  };
}

const delivery = (n, extra = {}) => ({
  uuid: `uuid-${n}`,
  publicId: `whd_${n}`,
  mode: 'test',
  eventId: `evt_${n}`,
  url: 'https://hooks.example.com/tipme',
  body: `{"id":"evt_${n}"}`,
  secrets: ['tm_whsec_new', 'tm_whsec_old'],
  attempts: 0,
  ...extra,
});

test('a run fans out, sends each claimed delivery signed with every secret, records each outcome and purges the log', async () => {
  const failing = {
    ok: false,
    statusCode: 500,
    error: 'http_status',
    response: 'no',
  };
  const { calls, deps } = fakes({
    claims: [[delivery(1), delivery(2)]],
    outcomes: { evt_2: failing },
  });
  const result = await handleDeveloperWebhooks(deps);
  assert.deepEqual(calls.fanOut, [['test', 'live']]);
  assert.deepEqual(calls.claim[0].modes, ['test', 'live']);
  assert.equal(calls.sent.length, 2);
  const [first] = calls.sent;
  assert.equal(first.url, 'https://hooks.example.com/tipme');
  assert.equal(first.body, '{"id":"evt_1"}');
  const t = NOW.getTime() / 1000;
  const v1 = (secret) =>
    createHmac('sha256', secret).update(`${t}.{"id":"evt_1"}`).digest('hex');
  assert.equal(
    first.headers['TipMe-Signature'],
    `t=${t},v1=${v1('tm_whsec_new')},v1=${v1('tm_whsec_old')}`,
  );
  // Every delivery names the body's version.
  assert.equal(first.headers['TipMe-Webhook-Version'], '2026-12-16');
  // Bodies are rendered at fan-out, with links on the web origin.
  assert.equal(calls.fanOutOptions[0].webOrigin, 'https://usetipme.xyz');
  assert.deepEqual(
    calls.record.map((r) => [r.deliveryUuid, r.outcome.ok]),
    [
      ['uuid-1', true],
      ['uuid-2', false],
    ],
  );
  assert.equal(calls.purge.length, 1);
  assert.equal(calls.purge[0].getTime(), NOW.getTime() - 30 * 24 * 3_600_000);
  assert.deepEqual(result, {
    fannedOut: 2,
    queued: 3,
    sent: 2,
    succeeded: 1,
    failed: 1,
    disabled: 0,
    purged: 0,
  });
});

test('a mode whose switch is off is neither fanned out nor sent; with both off nothing runs but the purge', async () => {
  const one = fakes({ modes: ['live'] });
  await handleDeveloperWebhooks(one.deps);
  assert.deepEqual(one.calls.fanOut, [['live']]);
  assert.deepEqual(one.calls.claim[0].modes, ['live']);
  const none = fakes({ modes: [] });
  await handleDeveloperWebhooks(none.deps);
  assert.deepEqual(none.calls.fanOut, []);
  assert.deepEqual(none.calls.claim, []);
  assert.equal(none.calls.purge.length, 1);
});

test('a sender that throws is recorded as a failed try, never stops the run', async () => {
  const { calls, deps } = fakes({ claims: [[delivery(1), delivery(2)]] });
  const send = deps.send;
  deps.send = async (request) => {
    if (request.headers['TipMe-Event-Id'] === 'evt_1') throw new Error('boom');
    return send(request);
  };
  const result = await handleDeveloperWebhooks(deps);
  assert.equal(result.sent, 2);
  assert.deepEqual(calls.record[0].outcome, {
    ok: false,
    statusCode: null,
    error: 'connection_failed',
    response: null,
  });
});

test('claims keep coming in batches until none is due or the time budget is spent', async () => {
  const { calls, deps } = fakes({
    claims: [[delivery(1)], [delivery(2)], []],
  });
  const result = await handleDeveloperWebhooks(deps);
  assert.equal(calls.claim.length, 3);
  assert.equal(result.sent, 2);
  let clock = NOW.getTime();
  const slow = fakes({ claims: [[delivery(1)], [delivery(2)], [delivery(3)]] });
  slow.deps.now = () => new Date((clock += 6_000));
  const partial = await handleDeveloperWebhooks(slow.deps);
  assert.ok(partial.sent < 3, String(partial.sent));
});

test('the job runs every 30 seconds with run retention, under a lock shorter than its interval', async () => {
  const upserts = [];
  const schedule = ensureDeveloperWebhooksSchedule({
    queue: {
      upsertJobScheduler: async (...args) => upserts.push(args),
      removeJobScheduler: async () => true,
    },
    logger: { warn() {} },
    intervalMs: 30_000,
  });
  await schedule.ready;
  assert.equal(upserts[0][0], DEVELOPER_WEBHOOKS_JOB);
  assert.deepEqual(upserts[0][1], { every: 30_000 });
  assert.deepEqual(upserts[0][2].opts, SCHEDULED_RUN_RETENTION);
  assert.ok(DEVELOPER_WEBHOOKS_LOCK_TTL_MS < 30_000);
});

test('with delivery off (interval 0) the schedule is removed from Redis, not left firing', async () => {
  const removed = [];
  const upserts = [];
  const schedule = ensureDeveloperWebhooksSchedule({
    queue: {
      upsertJobScheduler: async (...args) => upserts.push(args),
      removeJobScheduler: async (id) => removed.push(id),
    },
    logger: { warn() {} },
    intervalMs: 0,
  });
  await schedule.ready;
  assert.deepEqual(removed, [DEVELOPER_WEBHOOKS_JOB]);
  assert.deepEqual(upserts, []);
});

test('a try whose record step throws never aborts the run: the rest are recorded and the log is purged', async () => {
  const { calls, deps } = fakes({
    claims: [[delivery(1), delivery(2)], [delivery(3)]],
  });
  const record = deps.ops.record;
  const recordFailures = [];
  deps.ops.record = async (db, sealing, input) => {
    if (input.deliveryUuid === 'uuid-1') {
      recordFailures.push(input.outcome.response);
      throw new Error('invalid byte sequence for encoding "UTF8": 0x00');
    }
    return record(db, sealing, input);
  };
  const logged = [];
  deps.log = (entry) => logged.push(entry);
  const result = await handleDeveloperWebhooks(deps);
  assert.equal(result.sent, 3);
  assert.deepEqual(
    calls.record.map((r) => r.deliveryUuid),
    ['uuid-2', 'uuid-3'],
  );
  // Tried as received, then once more without the answer, before giving up on it for this run.
  assert.deepEqual(recordFailures, ['ok', null]);
  assert.equal(calls.purge.length, 1);
  assert.ok(
    logged.some(
      (entry) =>
        entry.event === 'developer_webhooks.record_failed' &&
        entry.delivery_id === 'whd_1',
    ),
  );
});

test('with delivery off (interval 0) a run already queued does nothing at all', async () => {
  const { calls, deps } = fakes({ claims: [[delivery(1)]] });
  let asked = false;
  deps.openModes = async () => {
    asked = true;
    return ['test', 'live'];
  };
  const result = await handleDeveloperWebhooks({ ...deps, intervalMs: 0 });
  assert.equal(asked, false);
  assert.deepEqual(calls, {
    fanOut: [],
    fanOutOptions: [],
    claim: [],
    record: [],
    purge: [],
    failApps: 0,
    sent: [],
    log: [],
  });
  assert.equal(result.sent, 0);
});

test('an event whose object was gone at fan-out is logged by its id, and the run goes on', async () => {
  const { calls, deps } = fakes({
    claims: [[delivery(1)]],
    missing: ['evt_gone'],
  });
  const result = await handleDeveloperWebhooks(deps);
  assert.equal(result.sent, 1);
  assert.deepEqual(
    calls.log.filter(
      (entry) => entry.event === 'developer_webhooks.object_missing',
    ),
    [{ event: 'developer_webhooks.object_missing', event_id: 'evt_gone' }],
  );
});

test('fix round 1 (I-2): with oauth_apps off, apps get nothing fanned out or sent and their queued deliveries stop', async () => {
  const off = fakes({ claims: [[delivery(1)]] });
  off.deps.appsOpen = async () => false;
  await handleDeveloperWebhooks(off.deps);
  assert.equal(off.calls.fanOutOptions[0].apps, false);
  assert.equal(off.calls.claim[0].apps, false);
  assert.equal(off.calls.failApps, 1);
  // Keys' webhooks carry on.
  assert.equal(off.calls.sent.length, 1);
  const on = fakes();
  on.deps.appsOpen = async () => true;
  await handleDeveloperWebhooks(on.deps);
  assert.equal(on.calls.fanOutOptions[0].apps, true);
  assert.equal(on.calls.claim[0].apps, true);
  assert.equal(on.calls.failApps, 0);
});
