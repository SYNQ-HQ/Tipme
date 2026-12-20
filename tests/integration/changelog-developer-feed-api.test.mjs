import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import * as ops from '../../packages/database/dist/index.js';
import { WEB, setSwitch, startStack } from './helpers.mjs';

// Public API step 13: the developer What's new feed the docs build reads. Only approved (published),
// live, not-withdrawn developer notes, newest first, at most 100, for anyone.
let database;
let stack;
before(async () => {
  database = await openTestDatabase();
  await database.reset();
  // Withdrawn entries name a person (withdrawn_by).
  await ops.seedDemoProfiles(database.db);
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: { WEB_ORIGIN: WEB },
  });
});
after(async () => {
  await stack?.stop();
  await database.close();
});

const q = (text, values = []) =>
  database.pool.query(text, values).then((result) => result.rows);

beforeEach(async () => {
  await q('DELETE FROM changelog_entries');
});

/** An entry, published (approved) with its note unless said otherwise. */
async function entry(number, over = {}) {
  const v = {
    note: `Webhooks: change ${number}.`,
    published: true,
    liveAt: '2026-12-18T13:20:00Z',
    withdrawn: false,
    ...over,
  };
  await q(
    `INSERT INTO changelog_entries
       (pr_number, merge_sha, merged_at, pr_title, staff_text, user_text, audience,
        developer_text, published_audience, published_revision, published_developer_text,
        live_at, live_version, withdrawn_at, withdrawn_by, withdrawn_reason)
     VALUES ($1, repeat('d', 40), '2026-12-17T10:00:00Z', 't', 'staff words', NULL, 'staff',
        $2, CASE WHEN $3 THEN 'staff' END, CASE WHEN $3 THEN 1 END, CASE WHEN $3 THEN $2 END,
        $4::timestamptz, CASE WHEN $4::timestamptz IS NOT NULL THEN 'abcdef123456' END,
        CASE WHEN $5 THEN now() END,
        CASE WHEN $5 THEN (SELECT id FROM users ORDER BY id LIMIT 1) END,
        CASE WHEN $5 THEN 'not shipping' END)`,
    [number, v.note, v.published, v.liveAt, v.withdrawn],
  );
}

const feed = async () => {
  const response = await fetch(`${stack.api}/v1/changelog/developers`);
  return { response, body: await response.json() };
};
const sha256 = (value) => createHash('sha256').update(value).digest('hex');

test('only published, live, not-withdrawn notes, newest live first, signed out, cached 5 minutes', async () => {
  await entry(548, { liveAt: '2026-12-18T13:20:00Z' });
  await entry(555, { liveAt: '2026-12-19T13:20:00Z' });
  await entry(546, { liveAt: '2026-12-18T09:00:00Z' });
  await entry(560, { published: false }); // a draft note, not approved
  await entry(561, { liveAt: null }); // approved, not yet live
  await entry(562, { withdrawn: true }); // withdrawn
  await entry(563, { note: null, published: false }); // no note
  const { response, body } = await feed();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'public, max-age=300');
  assert.deepEqual(body.data.entries, [
    {
      number: 555,
      liveAt: '2026-12-19T13:20:00.000Z',
      text: 'Webhooks: change 555.',
    },
    {
      number: 548,
      liveAt: '2026-12-18T13:20:00.000Z',
      text: 'Webhooks: change 548.',
    },
    {
      number: 546,
      liveAt: '2026-12-18T09:00:00.000Z',
      text: 'Webhooks: change 546.',
    },
  ]);
  // The version covers the developer_api switch too (review round 1, m2): the page's "not open"
  // line follows it, so flipping it must make the hourly check rebuild.
  assert.equal(
    body.data.version,
    sha256(JSON.stringify({ apiOpen: false, entries: body.data.entries })),
  );
  // No staff text, title or user text ever leaves.
  assert.doesNotMatch(JSON.stringify(body), /staff words/);
});

test('at most 100 entries; the version is stable, and changes when a note is withdrawn', async () => {
  for (let n = 1; n <= 101; n += 1)
    await entry(1000 + n, {
      liveAt: new Date(Date.UTC(2026, 11, 1) + n * 60_000).toISOString(),
    });
  const first = (await feed()).body.data;
  assert.equal(first.entries.length, 100);
  assert.equal(first.entries[0].number, 1101);
  assert.equal(first.entries.at(-1).number, 1002);
  assert.equal((await feed()).body.data.version, first.version);
  await q(
    `UPDATE changelog_entries SET withdrawn_at = now(),
            withdrawn_by = (SELECT id FROM users ORDER BY id LIMIT 1),
            withdrawn_reason = 'not shipping' WHERE pr_number = 1101`,
  );
  const after = (await feed()).body.data;
  assert.notEqual(after.version, first.version);
  assert.equal(after.entries[0].number, 1100);
});

test('an empty feed is an empty list with its own version', async () => {
  const { response, body } = await feed();
  assert.equal(response.status, 200);
  assert.deepEqual(body.data, {
    entries: [],
    version: sha256(JSON.stringify({ apiOpen: false, entries: [] })),
  });
});

test('turning developer_api on or off changes the version, not the entries', async (t) => {
  await entry(548);
  t.after(() => setSwitch(database.pool, 'developer_api', false));
  await setSwitch(database.pool, 'developer_api', false);
  const closed = (await feed()).body.data;
  await setSwitch(database.pool, 'developer_api', true);
  const open = (await feed()).body.data;
  assert.deepEqual(open.entries, closed.entries);
  assert.notEqual(open.version, closed.version);
  assert.equal(
    open.version,
    sha256(JSON.stringify({ apiOpen: true, entries: open.entries })),
  );
});
