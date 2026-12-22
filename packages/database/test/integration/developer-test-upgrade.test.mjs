import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { createDatabase, seedDemoProfiles } from '../../dist/index.js';
import { MIGRATIONS_FOLDER } from '../../dist/migrations.js';
import { ADA, useDatabase } from './helpers.mjs';

// 0164 (review of #522) changes tables 0163 created, which may already hold rows on staging:
// idempotency entries become per API key, every test event gets the checkout it is about (orphans
// go), and every link cascades. This applies 0163, writes rows in its shape, then upgrades.

test('0164 upgrades test mode rows written under 0163', async (t) => {
  const database = await useDatabase(t);
  const name = `tipme_upgrade_devtest_${process.pid}`;
  const admin = new pg.Client({ connectionString: database.url });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${name}`);
  const url = new URL(database.url);
  url.pathname = `/${name}`;
  const pool = new pg.Pool({ connectionString: url.toString() });
  pool.on('error', () => undefined);
  const folder = await mkdtemp(join(tmpdir(), 'tipme-migrations-'));
  const old = createDatabase(url.toString());
  t.after(async () => {
    await old.close();
    await pool.end();
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.end();
    await rm(folder, { recursive: true, force: true });
  });

  // The schema as 0163 left it.
  await cp(MIGRATIONS_FOLDER, folder, { recursive: true });
  const journalPath = join(folder, 'meta', '_journal.json');
  const journal = JSON.parse(await readFile(journalPath, 'utf8'));
  const mine = journal.entries.findIndex((e) => e.tag.startsWith('0164_'));
  assert.ok(mine > 0, 'journal lists 0164');
  assert.equal(journal.entries[mine - 1].tag, '0163_developer_test_mode');
  journal.entries = journal.entries.slice(0, mine);
  await writeFile(journalPath, JSON.stringify(journal));
  await migrate(drizzle(pool), { migrationsFolder: folder });

  // The seed writes today's profile columns; the pause clock arrives later (0169_collect_waiting_since).
  await pool.query(
    `ALTER TABLE profiles ADD COLUMN collect_waiting_since timestamptz`,
  );
  await seedDemoProfiles(old.db);
  await pool.query(`ALTER TABLE profiles DROP COLUMN collect_waiting_since`);
  const q = async (text, values = []) => (await pool.query(text, values)).rows;
  const [ada] = await q('SELECT user_id FROM profiles WHERE id = $1', [ADA]);
  // In 0163's shape, by hand: today's createApiKey writes columns later migrations added (0165).
  const apiKey = { uuid: randomUUID() };
  await q(
    `INSERT INTO api_keys (id, public_id, user_id, name, mode, kind, secret_hash, last4, scopes)
     VALUES ($1, 'key_old000000000000000000000', $2, 'Old', 'test', 'secret', $3, 'abcd',
             ARRAY['checkouts:write'])`,
    [apiKey.uuid, ada.user_id, randomBytes(32)],
  );

  const checkout = async (publicId, status) => {
    const id = randomUUID();
    await q(
      `INSERT INTO dev_test_checkouts (id, public_id, user_id, key_id, profile_id, amount_minor,
         currency, status, expires_at)
       VALUES ($1, $2, $3, $4, $5, 500000, 'NGN', $6, now())`,
      [id, publicId, ada.user_id, apiKey.uuid, ADA, status],
    );
    return id;
  };
  const event = (publicId, type, objectId) =>
    q(
      `INSERT INTO dev_test_events (id, public_id, user_id, type, object_id)
       VALUES ($1, $2, $3, $4, $5)`,
      [randomUUID(), publicId, ada.user_id, type, objectId],
    );
  const paid = await checkout('chk_paid00000000000000000000', 'paid');
  await q(
    `INSERT INTO dev_test_tips (id, public_id, checkout_id, user_id, profile_id, tip_minor,
       fee_minor, net_minor, currency)
     VALUES ($1, 'tip_paid00000000000000000000', $2, $3, $4, 500000, 25000, 475000, 'NGN')`,
    [randomUUID(), paid, ada.user_id, ADA],
  );
  const expired = await checkout('chk_late00000000000000000000', 'expired');
  await event('evt_paid', 'tip.paid', 'tip_paid00000000000000000000');
  await event('evt_late', 'checkout.expired', 'chk_late00000000000000000000');
  // Orphans: their checkout (or tip) is gone.
  await event(
    'evt_gone_chk',
    'checkout.expired',
    'chk_gone00000000000000000000',
  );
  await event('evt_gone_tip', 'tip.paid', 'tip_gone00000000000000000000');
  await q(
    `INSERT INTO api_idempotency_keys (user_id, mode, key, request_hash, response_status, response_body)
     VALUES ($1, 'test', 'k-1', '\\x00', 201, '{}')`,
    [ada.user_id],
  );

  await migrate(drizzle(pool), { migrationsFolder: MIGRATIONS_FOLDER });

  assert.deepEqual(
    await q(
      'SELECT public_id, checkout_id, user_id FROM dev_test_events ORDER BY public_id',
    ),
    [
      { public_id: 'evt_late', checkout_id: expired, user_id: ada.user_id },
      { public_id: 'evt_paid', checkout_id: paid, user_id: ada.user_id },
    ],
  );
  const [column] = await q(
    `SELECT is_nullable FROM information_schema.columns
     WHERE table_name = 'dev_test_events' AND column_name = 'checkout_id'`,
  );
  assert.equal(column.is_nullable, 'NO');

  // Idempotency entries are recreated per key: old ones (24 h replay only) are gone.
  assert.deepEqual(
    (
      await q(
        `SELECT column_name FROM information_schema.columns
         WHERE table_name = 'api_idempotency_keys' ORDER BY ordinal_position`,
      )
    ).map((r) => r.column_name),
    [
      'key_id',
      'key',
      'request_hash',
      'response_status',
      'response_body',
      'created_at',
      // 0174 (step 8): an OAuth grant's entries.
      'grant_id',
    ],
  );
  assert.equal((await q('SELECT * FROM api_idempotency_keys')).length, 0);

  // Every link out of the test tables cascades.
  const links = await q(
    `SELECT conrelid::regclass::text AS t, confrelid::regclass::text AS r, confdeltype AS d
     FROM pg_constraint
     WHERE contype = 'f' AND conrelid::regclass::text IN
       ('dev_test_checkouts', 'dev_test_tips', 'dev_test_events', 'api_idempotency_keys')
     ORDER BY 1, 2`,
  );
  assert.deepEqual(
    links.map((l) => `${l.t}->${l.r}:${l.d}`),
    [
      'api_idempotency_keys->api_keys:c',
      'api_idempotency_keys->oauth_grants:c',
      'dev_test_checkouts->api_keys:c',
      'dev_test_checkouts->oauth_grants:c',
      'dev_test_checkouts->profiles:c',
      'dev_test_checkouts->users:c',
      'dev_test_events->dev_test_checkouts:c',
      'dev_test_events->users:c',
      'dev_test_tips->dev_test_checkouts:c',
      'dev_test_tips->profiles:c',
      'dev_test_tips->users:c',
    ],
  );

  // The plan limit can now be set.
  await q(
    `INSERT INTO developer_limits (plan, name, value, reason)
     VALUES ('free', 'open_checkouts', 5, 'Upgrade test')`,
  );

  // An event goes with its checkout; the checkouts go with their key.
  await q('DELETE FROM dev_test_checkouts WHERE id = $1', [paid]);
  assert.equal((await q('SELECT * FROM dev_test_events')).length, 1);
  assert.equal((await q('SELECT * FROM dev_test_tips')).length, 0);
  await q('DELETE FROM api_keys WHERE id = $1', [apiKey.uuid]);
  assert.equal((await q('SELECT * FROM dev_test_checkouts')).length, 0);
  assert.equal((await q('SELECT * FROM dev_test_events')).length, 0);
});
