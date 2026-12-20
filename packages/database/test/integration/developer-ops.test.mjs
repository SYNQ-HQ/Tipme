import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  createApiKey,
  overviewTotalsQuery,
  listKeyAlerts,
  mailSealing,
  markKeyAlertHandled,
  opsDeveloperOverview,
  recordBrowserLeak,
  recordGithubLeak,
} from '../../dist/index.js';
import { ADA, TOBI, useDatabase } from './helpers.mjs';

// Public API step 10, Task 4: what Ops → Developers reads (boards O1 and O4). Counts come from the
// request log in one mode and window only; errors are answers of 400 and up; keys are shown by how
// they start and their last four, never whole. Leak alerts list newest first and are marked handled
// once, audited.

const sealing = mailSealing(Buffer.alloc(32, 7));
const NOW = new Date('2026-12-20T10:00:00Z');
const HOUR = 3_600_000;
const ago = (ms) => new Date(NOW.getTime() - ms);

async function setup(t) {
  const database = await useDatabase(t);
  await database.fresh();
  const q = (text, values = []) =>
    database.pool.query(text, values).then((r) => r.rows);
  const userOf = async (profile) =>
    (
      await q('SELECT user_id, handle FROM profiles WHERE id = $1', [profile])
    )[0];
  const ada = await userOf(ADA);
  const tobi = await userOf(TOBI);
  const make = async (user, mode = 'live', kind = 'secret', name = 'Shop') => {
    const made = await createApiKey(database.db, {
      userId: user.user_id,
      name,
      mode,
      kind,
      scopes: ['pages:read', 'checkouts:write'],
      ...(kind === 'publishable'
        ? { allowedOrigins: ['https://shop.example.com'] }
        : {}),
    });
    const [{ id }] = await q('SELECT id FROM api_keys WHERE public_id = $1', [
      made.id,
    ]);
    return { ...made, uuid: id, user, mode };
  };
  /** n calls from a key at a time, with this answer. */
  const calls = async (key, n, { at = ago(HOUR), status = 200, mode } = {}) => {
    for (let i = 0; i < n; i += 1)
      await q(
        `INSERT INTO api_request_log (at, key_id, user_id, mode, method, route, status, request_id, duration_ms)
         VALUES ($1, $2, $3, $4, 'GET', '/v1/pages/:handle', $5, $6, 12)`,
        [
          at,
          key.uuid,
          key.user.user_id,
          mode ?? key.mode,
          status,
          `req_${randomUUID()}`,
        ],
      );
  };
  return { database, q, ada, tobi, make, calls };
}

test('the overview counts only the asked mode and window, errors from 400 up', async (t) => {
  const { database, ada, tobi, make, calls } = await setup(t);
  const shop = await make(ada, 'live', 'secret', 'Shop server');
  const desk = await make(tobi, 'live', 'secret', 'Ticket desk');
  const testKey = await make(ada, 'test', 'secret', 'Laptop');
  await calls(shop, 5);
  await calls(shop, 2, { status: 429 });
  await calls(shop, 1, { status: 500 });
  await calls(desk, 3);
  await calls(desk, 1, { status: 399 });
  // Edges: exactly 24 hours ago is out, a moment later is in; after now is out.
  await calls(desk, 1, { at: ago(24 * HOUR) });
  await calls(desk, 1, { at: ago(24 * HOUR - 1000) });
  await calls(desk, 1, { at: new Date(NOW.getTime() + 1000) });
  await calls(testKey, 4);
  await calls(desk, 2, { at: ago(3 * 24 * HOUR) });

  const day = await opsDeveloperOverview(database.db, {
    window: '24h',
    mode: 'live',
    now: NOW,
  });
  assert.equal(day.calls, 13);
  assert.equal(day.errors, 3);
  assert.equal(day.errorRateBps, Math.floor((3 * 10_000) / 13));
  assert.deepEqual(
    day.topKeys.map((k) => [k.name, k.calls, k.errors, k.ownerHandle]),
    [
      ['Shop server', 8, 3, ada.handle],
      ['Ticket desk', 5, 0, tobi.handle],
    ],
  );
  const [top] = day.topKeys;
  assert.equal(top.start, 'tm_live_sk_');
  assert.equal(top.last4, shop.key.slice(-4));
  assert.equal(top.state, 'working');
  assert.doesNotMatch(JSON.stringify(day), new RegExp(shop.key));
  assert.equal(day.liveKeysWorking, 2);
  assert.deepEqual(day.topApps, []);

  const week = await opsDeveloperOverview(database.db, {
    window: '7d',
    mode: 'live',
    now: NOW,
  });
  assert.equal(week.calls, 16);

  const testDay = await opsDeveloperOverview(database.db, {
    window: '24h',
    mode: 'test',
    now: NOW,
  });
  assert.equal(testDay.calls, 4);
  assert.deepEqual(
    testDay.topKeys.map((k) => k.start),
    ['tm_test_sk_'],
  );
});

test('top keys carry checkouts, paid and the paused flag; test mode counts test checkouts', async (t) => {
  const { database, q, ada, make, calls } = await setup(t);
  const live = await make(ada, 'live', 'secret', 'Shop server');
  const test = await make(ada, 'test', 'secret', 'Laptop');
  await calls(live, 2);
  await calls(test, 2);
  await q(`UPDATE api_keys SET paused_until = $2 WHERE id = $1`, [
    live.uuid,
    new Date(NOW.getTime() + HOUR),
  ]);
  const [{ id: profileId }] = await q('SELECT id FROM profiles WHERE id = $1', [
    ADA,
  ]);
  for (const status of ['pending', 'expired'])
    await q(
      `INSERT INTO api_checkouts (id, public_id, user_id, key_id, profile_id, amount_minor, currency, status, expires_at, created_at)
       VALUES ($1, $2, $3, $4, $5, 50000, 'NGN', $6, $7, $8)`,
      [
        randomUUID(),
        `chk_${randomUUID().replaceAll('-', '').slice(0, 24)}`,
        ada.user_id,
        live.uuid,
        profileId,
        status,
        NOW,
        ago(HOUR),
      ],
    );
  for (const status of ['pending', 'paid', 'paid', 'failed'])
    await q(
      `INSERT INTO dev_test_checkouts (id, public_id, user_id, key_id, profile_id, amount_minor, currency, status, expires_at, created_at)
       VALUES ($1, $2, $3, $4, $5, 50000, 'NGN', $6, $7, $8)`,
      [
        randomUUID(),
        `chk_test_${randomUUID().replaceAll('-', '').slice(0, 20)}`,
        ada.user_id,
        test.uuid,
        profileId,
        status,
        NOW,
        ago(HOUR),
      ],
    );
  const liveDay = await opsDeveloperOverview(database.db, {
    window: '24h',
    mode: 'live',
    now: NOW,
  });
  assert.equal(liveDay.topKeys[0].checkouts, 2);
  assert.equal(liveDay.topKeys[0].paid, 0);
  assert.equal(liveDay.topKeys[0].paused, true);
  assert.equal(liveDay.topKeys[0].state, 'paused');
  // A paused key isn't counted as working (it makes no live checkout while paused).
  assert.equal(liveDay.liveKeysWorking, 0);
  const testDay = await opsDeveloperOverview(database.db, {
    window: '24h',
    mode: 'test',
    now: NOW,
  });
  assert.equal(testDay.topKeys[0].checkouts, 4);
  assert.equal(testDay.topKeys[0].paid, 2);
  assert.equal(testDay.topKeys[0].paused, false);
});

test('failing endpoints: failing or turned off by TipMe, in the mode, newest 10', async (t) => {
  const { database, q, ada } = await setup(t);
  const endpoint = (url, extra) =>
    q(
      `INSERT INTO webhook_endpoints (id, public_id, user_id, mode, url, secret_sealed, enabled, disabled_reason, disabled_at, failing_since)
       VALUES ($1, $2, $3, $4, $5, 'sealed', $6, $7, $8, $9)`,
      [
        randomUUID(),
        `we_${randomUUID().replaceAll('-', '').slice(0, 24)}`,
        ada.user_id,
        extra.mode ?? 'live',
        url,
        extra.disabledReason === undefined,
        extra.disabledReason ?? null,
        extra.disabledAt ?? null,
        extra.failingSince ?? null,
      ],
    );
  await endpoint('https://healthy.example.com/hook', {});
  await endpoint('https://owner-off.example.com/hook', {
    disabledReason: undefined,
  });
  await q(
    `UPDATE webhook_endpoints SET enabled = false, disabled_at = $1 WHERE url = 'https://owner-off.example.com/hook'`,
    [ago(HOUR)],
  );
  await endpoint('https://test.example.com/hook', {
    mode: 'test',
    failingSince: ago(HOUR),
  });
  for (let i = 0; i < 11; i += 1)
    await endpoint(`https://f${i}.example.com/hook`, {
      failingSince: ago((20 - i) * HOUR),
    });
  await endpoint('https://off.example.com/hook', {
    disabledReason: 'failing',
    disabledAt: ago(30 * 60_000),
    failingSince: ago(80 * HOUR),
  });
  const live = await opsDeveloperOverview(database.db, {
    window: '24h',
    mode: 'live',
    now: NOW,
  });
  assert.equal(live.failingEndpoints.length, 10);
  assert.equal(live.failingEndpoints[0].url, 'https://off.example.com/hook');
  assert.equal(live.failingEndpoints[0].disabledReason, 'failing');
  assert.equal(live.failingEndpoints[1].url, 'https://f10.example.com/hook');
  assert.equal(live.failingEndpoints[0].ownerHandle, ada.handle);
  const urls = live.failingEndpoints.map((e) => e.url);
  for (const quiet of ['healthy', 'owner-off', 'test', 'f0.'])
    assert.ok(!urls.some((u) => u.includes(quiet)), quiet);
});

test('the window scan reads the api_request_log_at index', async (t) => {
  // Review m8: the plan of the overview's own totals statement, not a hand-written copy.
  const { database } = await setup(t);
  const { text, values } = overviewTotalsQuery({
    window: '24h',
    mode: 'live',
    now: NOW,
  });
  // One connection, so the setting and the EXPLAIN meet.
  const client = await database.pool.connect();
  try {
    await client.query('SET enable_seqscan = off');
    const plan = await client.query(`EXPLAIN ${text}`, values);
    assert.match(
      plan.rows.map((r) => r['QUERY PLAN']).join('\n'),
      /api_request_log_at/,
    );
  } finally {
    await client.query('RESET enable_seqscan');
    client.release();
  }
});

test('alerts: counts, newest first, not-handled filter, pages of 50, handled once and audited', async (t) => {
  const { database, q, ada, tobi, make } = await setup(t);
  const live = await make(ada, 'live', 'secret', 'Shop server');
  const testKey = await make(ada, 'test', 'secret', 'Laptop');
  await recordGithubLeak(database.db, sealing, {
    token: live.key,
    source: 'commit',
    url: 'https://github.com/example-dev/shop/blob/1/.env',
    now: ago(2 * HOUR),
  });
  await recordGithubLeak(database.db, sealing, {
    token: live.key,
    source: 'content',
    url: 'https://github.com/example-dev/shop/blob/2/.env',
    now: ago(HOUR),
  });
  await recordBrowserLeak(database.db, {
    keyUuid: testKey.uuid,
    now: ago(3 * HOUR),
  });
  await q(
    `INSERT INTO developer_key_alerts (id, key_id, kind, outcome, dedupe, owner_emailed, found_at)
     VALUES ($1, $2, 'github', 'already_revoked', 'github:old', false, $3)`,
    [randomUUID(), live.uuid, ago(40 * 24 * HOUR)],
  );

  const overview = await opsDeveloperOverview(database.db, {
    window: '24h',
    mode: 'live',
    now: NOW,
  });
  assert.deepEqual(overview.alerts, {
    notHandled: 4,
    last30Days: 3,
    // As board O1 counts them: "from GitHub" leaves out reports on a key already revoked.
    github: 1,
    browser: 1,
    alreadyRevoked: 1,
  });

  const all = await listKeyAlerts(database.db, { show: 'all' });
  assert.equal(all.notHandled, 4);
  assert.deepEqual(
    all.alerts.map((a) => a.outcome),
    ['already_revoked', 'revoked', 'refused_browser', 'already_revoked'],
  );
  assert.equal(all.nextBefore, null);
  const [first] = all.alerts;
  assert.equal(first.key.name, 'Shop server');
  assert.equal(first.key.start, 'tm_live_sk_');
  assert.equal(first.key.ownerHandle, ada.handle);
  // Fix round 1 (board O4 "Reveal…"): the owner's account and masked email.
  assert.equal(first.key.ownerUserId, ada.user_id);
  const [{ email }] = await q('SELECT email FROM users WHERE id = $1', [
    ada.user_id,
  ]);
  assert.equal(
    first.key.ownerEmail,
    email ? `${email[0]}•••@${email.split('@')[1]}` : null,
  );
  assert.equal(first.source, 'content');
  assert.doesNotMatch(JSON.stringify(all), new RegExp(live.key));

  const done = await markKeyAlertHandled(database.db, {
    id: first.id,
    staffUserId: tobi.user_id,
    note: 'Owner rolled the key.',
    now: NOW,
  });
  assert.equal(done, 'handled');
  assert.equal(
    await markKeyAlertHandled(database.db, {
      id: first.id,
      staffUserId: tobi.user_id,
      now: NOW,
    }),
    'already',
  );
  assert.equal(
    await markKeyAlertHandled(database.db, {
      id: randomUUID(),
      staffUserId: tobi.user_id,
      now: NOW,
    }),
    'not_found',
  );
  const audits = await q(
    `SELECT action, subject_type, subject_id, reason, staff_user_id FROM audit_events WHERE action = 'api_key_alert.handled'`,
  );
  assert.deepEqual(audits, [
    {
      action: 'api_key_alert.handled',
      subject_type: 'developer_key_alert',
      subject_id: first.id,
      reason: 'Owner rolled the key.',
      staff_user_id: tobi.user_id,
    },
  ]);
  const open = await listKeyAlerts(database.db, { show: 'not_handled' });
  assert.equal(open.notHandled, 3);
  assert.ok(!open.alerts.some((a) => a.id === first.id));
  const handled = (
    await listKeyAlerts(database.db, { show: 'all' })
  ).alerts.find((a) => a.id === first.id);
  assert.equal(handled.handledNote, 'Owner rolled the key.');
  assert.ok(handled.handledAt);

  // Pages of 50: 55 more, then the page after the cursor.
  for (let i = 0; i < 55; i += 1)
    await q(
      `INSERT INTO developer_key_alerts (id, key_id, kind, outcome, dedupe, owner_emailed, found_at)
       VALUES ($1, $2, 'browser', 'refused_browser', $3, true, $4)`,
      [randomUUID(), testKey.uuid, `browser:p${i}`, ago(5 * HOUR + i * 1000)],
    );
  const page1 = await listKeyAlerts(database.db, { show: 'all' });
  assert.equal(page1.alerts.length, 50);
  assert.ok(page1.nextBefore);
  const page2 = await listKeyAlerts(database.db, {
    show: 'all',
    before: page1.nextBefore,
  });
  assert.equal(page2.alerts.length, 9);
  assert.equal(page2.nextBefore, null);
});
