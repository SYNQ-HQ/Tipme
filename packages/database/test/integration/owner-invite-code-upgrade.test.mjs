import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { MIGRATIONS_FOLDER } from '../../dist/migrations.js';
import { useDatabase } from './helpers.mjs';

// The owner invite code's migration, over rows the release before it wrote; then that release's own
// statements, which go on running until the switch to the new one.

const TAG = /_owner_invite_code$/;

test('open owner invitations are cancelled and marked; the release before keeps working', async (t) => {
  const database = await useDatabase(t);
  const name = `tipme_upgrade_owner_code_${process.pid}`;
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
  const journal = JSON.parse(await readFile(journalPath, 'utf8'));
  const at = journal.entries.findIndex((e) => TAG.test(e.tag));
  assert.ok(at > 0);
  // The migrator silently skips one dated before the one it follows.
  assert.ok(journal.entries[at].when > journal.entries[at - 1].when);
  const migrateTo = async (count) => {
    await writeFile(
      journalPath,
      JSON.stringify({ ...journal, entries: journal.entries.slice(0, count) }),
    );
    await migrate(drizzle(pool), { migrationsFolder: folder });
  };
  const q = async (text, values = []) => (await pool.query(text, values)).rows;

  await migrateTo(at);
  const userId = randomUUID();
  const businessId = randomUUID();
  const locationId = randomUUID();
  await q(`INSERT INTO users (id, phone_e164) VALUES ($1, '+2348012345678')`, [
    userId,
  ]);
  await q(
    `INSERT INTO businesses (id, slug, name, status, contact_name, contact_email, created_by, verified_at, verified_by)
     VALUES ($1, 'chilli', 'Chilli', 'verified', 'Funke', 'funke@example.com', $2, now(), $2)`,
    [businessId, userId],
  );
  await q(
    `INSERT INTO business_locations (id, business_id, slug, name, address) VALUES ($1, $2, 'vi', 'VI', '27 Ademola Adetokunbo, Lagos')`,
    [locationId, businessId],
  );
  // The release before's own INSERT.
  const invite = async (kind, role, days = 7) => {
    const id = randomUUID();
    await q(
      `INSERT INTO business_invitations
         (id, business_id, location_id, kind, manager_role, target, email_lower,
          invited_profile_id, code_sha256, invited_by, created_at, expires_at)
       VALUES ($1, $2, $3, $4, $5, 'link', NULL, NULL, $6, $7, now(), now() + make_interval(days => $8))`,
      [
        id,
        businessId,
        role === 'owner' ? null : locationId,
        kind,
        role,
        randomUUID(),
        userId,
        days,
      ],
    );
    return id;
  };
  const accept = (id) =>
    q(
      `UPDATE business_invitations SET accepted_at = now(), accepted_by = $2 WHERE id = $1`,
      [id, userId],
    );
  const open = await invite('manager', 'owner');
  const joined = await invite('manager', 'owner');
  await accept(joined);
  const staff = await invite('staff', null);
  const manager = await invite('manager', 'location_manager');

  await migrateTo(at + 1);
  const rows = Object.fromEntries(
    (
      await q(
        `SELECT id, revoked_at IS NOT NULL AS revoked, revoked_for_code AS marked FROM business_invitations`,
      )
    ).map((row) => [row.id, [row.revoked, row.marked]]),
  );
  assert.deepEqual(rows, {
    [open]: [true, true],
    [joined]: [false, false],
    [staff]: [false, false],
    [manager]: [false, false],
  });

  // The release before: staff and location managers are invited, answered and cancelled as ever.
  await accept(staff);
  await accept(await invite('staff', null));
  await q(`UPDATE business_invitations SET revoked_at = now() WHERE id = $1`, [
    manager,
  ]);
  await q(`UPDATE business_invitations SET declined_at = now() WHERE id = $1`, [
    await invite('manager', 'location_manager'),
  ]);
  // It can't make an owner invitation, which it would make with no code.
  await assert.rejects(
    invite('manager', 'owner'),
    /business_invitations_owner_code/,
  );
});
