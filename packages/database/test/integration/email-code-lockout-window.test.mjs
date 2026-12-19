import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { MIGRATIONS_FOLDER } from '../../dist/migrations.js';
import { useDatabase } from './helpers.mjs';

// 0171 counts wrong email codes per address and purpose, in a new table. The old one keeps its
// shape so the previous release, still running during a blue/green switch, can go on writing it;
// its rows (short-lived counts and locks, one per address) are cleared. This applies 0170, writes
// rows the old way, upgrades, then runs the old release's own statements.

async function migratedTo(t, database, lastTag) {
  const name = `tipme_upgrade_lockouts_${process.pid}`;
  const admin = new pg.Client({ connectionString: database.url });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${name}`);
  const url = new URL(database.url);
  url.pathname = `/${name}`;
  const pool = new pg.Pool({ connectionString: url.toString() });
  pool.on('error', () => undefined);
  const folder = await mkdtemp(join(tmpdir(), 'tipme-migrations-'));
  t.after(async () => {
    await pool.end();
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.end();
    await rm(folder, { recursive: true, force: true });
  });
  await cp(MIGRATIONS_FOLDER, folder, { recursive: true });
  const journalPath = join(folder, 'meta', '_journal.json');
  const full = await readFile(journalPath, 'utf8');
  const journal = JSON.parse(full);
  const upTo = journal.entries.findIndex((e) => e.tag === lastTag);
  assert.ok(upTo > 0, `journal lists ${lastTag}`);
  journal.entries = journal.entries.slice(0, upTo + 1);
  await writeFile(journalPath, JSON.stringify(journal));
  await migrate(drizzle(pool), { migrationsFolder: folder });
  return {
    pool,
    q: async (text, values = []) => (await pool.query(text, values)).rows,
    // Upgrades to exactly 0171, so later migrations never change what this test is about.
    async upgrade(toTag = '0171_email_code_lockout_window') {
      const upgraded = JSON.parse(full);
      const to = upgraded.entries.findIndex((e) => e.tag === toTag);
      assert.ok(to > upTo, `journal lists ${toTag} after ${lastTag}`);
      upgraded.entries = upgraded.entries.slice(0, to + 1);
      await writeFile(journalPath, JSON.stringify(upgraded));
      await migrate(drizzle(pool), { migrationsFolder: folder });
    },
  };
}

test('0171 clears the old counts and keeps the old release working', async (t) => {
  const database = await useDatabase(t);
  const { q, upgrade } = await migratedTo(
    t,
    database,
    '0170_referral_first_tip',
  );
  await q(
    `INSERT INTO email_code_lockouts (email, failures, locked_until)
     VALUES ('counting@example.com', 3, NULL),
            ('locked@example.com', 0, now() + interval '10 minutes')`,
  );
  await upgrade();

  // The old rows are gone: any lock they held ends, and no count carries over without a purpose.
  assert.deepEqual(await q(`SELECT email FROM email_code_lockouts`), []);
  assert.deepEqual(await q(`SELECT * FROM email_code_purpose_lockouts`), []);

  // The new table is keyed by address and purpose, with the time of the last mistake.
  const columns = await q(
    `SELECT column_name, is_nullable FROM information_schema.columns
      WHERE table_name = 'email_code_purpose_lockouts' ORDER BY column_name`,
  );
  assert.deepEqual(
    columns.map((c) => `${c.column_name}:${c.is_nullable}`),
    [
      'email:NO',
      'failures:NO',
      'last_failure_at:YES',
      'locked_until:YES',
      'purpose:NO',
    ],
  );
  await q(
    `INSERT INTO email_code_purpose_lockouts (email, purpose, failures)
     VALUES ('a@example.com', 'sign_in', 1), ('a@example.com', 'payout_destination', 2)`,
  );
  await assert.rejects(
    q(
      `INSERT INTO email_code_purpose_lockouts (email, purpose, failures)
       VALUES ('a@example.com', 'sign_in', 1)`,
    ),
    /duplicate key/,
  );

  // The previous release's statements, as it runs them during the switch (email-sign-in.ts).
  const oldWrong = () =>
    q(
      `INSERT INTO email_code_lockouts (email, failures) VALUES ($1, 1)
       ON CONFLICT (email) DO UPDATE SET failures = email_code_lockouts.failures + 1
       RETURNING failures`,
      ['old@example.com'],
    );
  assert.deepEqual(await oldWrong(), [{ failures: 1 }]);
  assert.deepEqual(await oldWrong(), [{ failures: 2 }]);
  await q(
    `INSERT INTO email_code_lockouts (email, failures) VALUES ($1, 0)
     ON CONFLICT (email) DO UPDATE SET failures = 0, locked_until = NULL`,
    ['old@example.com'],
  );
  assert.deepEqual(
    await q(`SELECT locked_until FROM email_code_lockouts WHERE email = $1`, [
      'old@example.com',
    ]),
    [{ locked_until: null }],
  );
});
