import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { formatApiKey } from '@tipme/contracts';
import {
  createApiKey,
  findApiKeyByHash,
  mailSealing,
  recordBrowserLeak,
  refuseBrowserKey,
  recordGithubLeak,
  rollApiKey,
} from '../../dist/index.js';
import { ADA, useDatabase } from './helpers.mjs';

// Public API step 10, Task 3: GitHub secret scanning reports. A live secret key TipMe made is revoked
// at once and its owner emailed; a test key is kept and the owner emailed; one alert per key and
// place, so a report sent again records and mails nothing new. Shape and checksum come before any
// read: noise never reaches the lookup.

const sealing = mailSealing(Buffer.alloc(32, 7));
const URL_A = 'https://github.com/example-dev/shop/blob/3f2a1c9/.env';
const NOW = new Date('2026-12-20T09:41:00Z');

async function setup(t) {
  const database = await useDatabase(t);
  await database.fresh();
  const q = (text, values = []) =>
    database.pool.query(text, values).then((r) => r.rows);
  const [{ user_id: userId }] = await q(
    'SELECT user_id FROM profiles WHERE id = $1',
    [ADA],
  );
  await q(
    `UPDATE users SET email = 'ada@example.com', email_verified_at = now() WHERE id = $1`,
    [userId],
  );
  const make = (mode = 'live', kind = 'secret') =>
    createApiKey(database.db, {
      userId,
      name: 'Shop server',
      mode,
      kind,
      scopes: kind === 'secret' ? ['pages:read'] : ['pages:read'],
      ...(kind === 'publishable'
        ? { allowedOrigins: ['https://shop.example.com'] }
        : {}),
    });
  const alerts = () =>
    q(
      'SELECT kind, outcome, source, url, owner_emailed, dedupe FROM developer_key_alerts ORDER BY found_at, id',
    );
  const mails = () =>
    q(
      `SELECT type, dedupe_key FROM mail_messages WHERE type = 'api_key_leaked' ORDER BY created_at`,
    );
  return { database, q, userId, make, alerts, mails };
}

const spyFind = () => {
  const calls = [];
  return {
    calls,
    find: (db, hash) => {
      calls.push(hash);
      return findApiKeyByHash(db, hash);
    },
  };
};

test('a working live secret key is revoked, recorded once and its owner emailed once', async (t) => {
  const { database, q, make, alerts, mails } = await setup(t);
  const { key, id } = await make();
  const report = { token: key, source: 'commit', url: URL_A, now: NOW };
  const first = await recordGithubLeak(database.db, sealing, report);
  assert.equal(first.label, 'true_positive');
  assert.equal(first.keyId, id);
  assert.equal(first.outcome, 'revoked');
  const [row] = await q(
    'SELECT revoked_at, revoked_reason, revoked_by FROM api_keys WHERE public_id = $1',
    [id],
  );
  assert.equal(row.revoked_at.toISOString(), NOW.toISOString());
  assert.equal(row.revoked_reason, 'github');
  assert.equal(row.revoked_by, null);
  const dedupe = `github:${createHash('sha256').update(URL_A).digest('hex')}`;
  assert.deepEqual(await alerts(), [
    {
      kind: 'github',
      outcome: 'revoked',
      source: 'commit',
      url: URL_A,
      owner_emailed: true,
      dedupe,
    },
  ]);
  assert.equal((await mails()).length, 1);
  // GitHub sends the same report again: nothing new.
  const again = await recordGithubLeak(database.db, sealing, {
    ...report,
    now: new Date(NOW.getTime() + 60_000),
  });
  assert.equal(again.label, 'true_positive');
  assert.equal(again.outcome, null);
  assert.equal((await alerts()).length, 1);
  assert.equal((await mails()).length, 1);
  // Found somewhere else after it was revoked: recorded, no second email.
  const elsewhere = await recordGithubLeak(database.db, sealing, {
    ...report,
    url: 'https://gist.github.com/example-dev/9c1e2b7',
    source: 'gist_content',
  });
  assert.equal(elsewhere.outcome, 'already_revoked');
  const rows = await alerts();
  assert.equal(rows.length, 2);
  assert.equal(rows[1].owner_emailed, false);
  assert.equal((await mails()).length, 1);
});

test('a test secret key is kept, recorded and its owner emailed', async (t) => {
  const { database, q, make, alerts, mails } = await setup(t);
  const { key, id } = await make('test');
  const out = await recordGithubLeak(database.db, sealing, {
    token: key,
    source: 'content',
    url: URL_A,
    now: NOW,
  });
  assert.equal(out.label, 'true_positive');
  assert.equal(out.outcome, 'kept_test');
  const [row] = await q(
    'SELECT revoked_at FROM api_keys WHERE public_id = $1',
    [id],
  );
  assert.equal(row.revoked_at, null);
  assert.equal((await alerts())[0].outcome, 'kept_test');
  assert.equal((await mails()).length, 1);
});

test('a test key found in many places: every place recorded, one email a key a day', async (t) => {
  // Review m2: a repo forked 30 times is 30 reports; the owner hears once a day.
  const { database, make, alerts, mails } = await setup(t);
  const { key } = await make('test');
  for (const [i, at] of [NOW, NOW, new Date('2026-12-21T08:00:00Z')].entries())
    await recordGithubLeak(database.db, sealing, {
      token: key,
      source: 'commit',
      url: `https://github.com/fork-${i}/shop/blob/1/.env`,
      now: at,
    });
  const rows = await alerts();
  assert.equal(rows.length, 3);
  assert.deepEqual(
    rows.map((r) => r.owner_emailed),
    [true, false, true],
  );
  assert.equal((await mails()).length, 2);
});

test('a rolled-out key in its 24 hours is revoked at once', async (t) => {
  const { database, q, userId, make } = await setup(t);
  const { key, id } = await make();
  await rollApiKey(database.db, { userId, publicId: id, old: 'keep_24h' });
  const out = await recordGithubLeak(database.db, sealing, {
    token: key,
    source: 'commit',
    url: URL_A,
    now: new Date(),
  });
  assert.equal(out.outcome, 'revoked');
  const [row] = await q(
    'SELECT revoked_at FROM api_keys WHERE public_id = $1',
    [id],
  );
  assert.ok(row.revoked_at);
});

test('noise, a broken checksum and an unknown key are false_positive; only well-formed keys are looked up', async (t) => {
  const { database, alerts, mails } = await setup(t);
  const { key } = await (async () => ({
    key: formatApiKey('live', 'secret', 'Q'.repeat(43)),
  }))();
  const spy = spyFind();
  for (const token of ['hello', `${key.slice(0, -1)}A`, 'tm_live_sk_short'])
    assert.equal(
      (
        await recordGithubLeak(
          database.db,
          sealing,
          { token, source: null, url: null, now: NOW },
          spy,
        )
      ).label,
      'false_positive',
    );
  assert.equal(spy.calls.length, 0, 'never looked up');
  const unknown = await recordGithubLeak(
    database.db,
    sealing,
    { token: key, source: null, url: null, now: NOW },
    spy,
  );
  assert.equal(unknown.label, 'false_positive');
  assert.equal(spy.calls.length, 1);
  assert.equal((await alerts()).length, 0);
  assert.equal((await mails()).length, 0);
});

test('a publishable key TipMe made is true_positive with no action', async (t) => {
  const { database, q, make, alerts } = await setup(t);
  const { key, id } = await make('live', 'publishable');
  const out = await recordGithubLeak(database.db, sealing, {
    token: key,
    source: 'commit',
    url: URL_A,
    now: NOW,
  });
  assert.equal(out.label, 'true_positive');
  assert.equal(out.outcome, null);
  const [row] = await q(
    'SELECT revoked_at FROM api_keys WHERE public_id = $1',
    [id],
  );
  assert.equal(row.revoked_at, null);
  assert.equal((await alerts()).length, 0);
});

test('an address that is not https, or too long, is kept as none', async (t) => {
  const { database, make, alerts } = await setup(t);
  const { key } = await make('test');
  await recordGithubLeak(database.db, sealing, {
    token: key,
    source: 'x'.repeat(80),
    url: 'http://example.com/a',
    now: NOW,
  });
  const [row] = await alerts();
  assert.equal(row.url, null);
  assert.equal(row.source, null);
});

test('a browser refusal becomes one alert a key a UTC day', async (t) => {
  const { database, make, alerts } = await setup(t);
  const { id } = await make();
  const [{ id: uuid }] = await database.pool
    .query('SELECT id FROM api_keys WHERE public_id = $1', [id])
    .then((r) => r.rows);
  await recordBrowserLeak(database.db, { keyUuid: uuid, now: NOW });
  await recordBrowserLeak(database.db, {
    keyUuid: uuid,
    now: new Date(NOW.getTime() + 3_600_000),
  });
  assert.deepEqual(
    (await alerts()).map((a) => [a.kind, a.outcome, a.dedupe, a.owner_emailed]),
    [['browser', 'refused_browser', 'browser:2026-12-20', true]],
  );
  await recordBrowserLeak(database.db, {
    keyUuid: uuid,
    now: new Date('2026-12-21T00:00:01Z'),
  });
  assert.equal((await alerts()).length, 2);
});

test("refuseBrowserKey queues the owner's email and records the alert together, once a day", async (t) => {
  const { database, q, make, alerts } = await setup(t);
  const { id } = await make();
  const [{ id: uuid }] = await q(
    'SELECT id FROM api_keys WHERE public_id = $1',
    [id],
  );
  assert.equal(
    await refuseBrowserKey(database.db, sealing, { keyUuid: uuid, now: NOW }),
    true,
  );
  await refuseBrowserKey(database.db, sealing, {
    keyUuid: uuid,
    now: new Date(NOW.getTime() + 60_000),
  });
  assert.deepEqual(
    (await alerts()).map((a) => a.outcome),
    ['refused_browser'],
  );
  const mails = await q(
    `SELECT id FROM mail_messages WHERE type = 'api_key_used_in_browser'`,
  );
  assert.equal(mails.length, 1);
});
