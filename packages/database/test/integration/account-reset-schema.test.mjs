import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { DEMO_PROFILES } from '../../dist/index.js';
import { MIGRATIONS_FOLDER } from '../../dist/migrations.js';
import { useDatabase } from './helpers.mjs';

// Account reset (plan 2026-11-27, Task 2): what the database itself refuses, so no path can write a
// reset or an archived payment account wrongly (spec §5.2, §4.3; ruling R4).

const ADA = DEMO_PROFILES[0];
const TOBI = DEMO_PROFILES[1];
const refused = (promise, name) =>
  assert.rejects(promise, (error) => {
    assert.match(String(error.constraint ?? error.message), name);
    return true;
  });

test('account reset schema', async (t) => {
  const database = await useDatabase(t);
  const q = (text, values) => database.pool.query(text, values);
  const reset = async (values = {}) => {
    const id = values.id ?? randomUUID();
    await q(
      `INSERT INTO account_resets
         (id, profile_id, user_id, requested_by, reason, email, token_sha256, created_at, expires_at,
          confirmed_at, cancelled_at, cancelled_by, cancel_reason, last_refusal, free_rename_used_at,
          live_again_at)
       VALUES ($1, $2, $3, $4, 'Asked by email to start again', 'ada@example.com', $5,
               $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
      [
        id,
        values.profileId ?? ADA.id,
        values.userId ?? ADA.userId,
        TOBI.userId,
        values.tokenSha256 ?? randomUUID(),
        values.createdAt ?? '2026-12-01T10:00:00Z',
        values.expiresAt ?? '2026-12-02T10:00:00Z',
        values.confirmedAt ?? null,
        values.cancelledAt ?? null,
        values.cancelledBy ?? null,
        values.cancelReason ?? null,
        values.lastRefusal ?? null,
        values.freeRenameUsedAt ?? null,
        values.liveAgainAt ?? null,
      ],
    );
    return id;
  };
  const archive = (resetId, values = {}) =>
    q(
      `INSERT INTO payment_account_archive
         (id, profile_id, provider, environment, provider_account_reference, status,
          manual_payouts_at, created_at, archived_at, reset_id)
       VALUES ($1, $2, 'bachs', 'sandbox', $3, $4, NULL, '2026-11-20T10:00:00Z', now(), $5)`,
      [
        randomUUID(),
        values.profileId ?? ADA.id,
        values.reference === undefined ? 'acct_old_1' : values.reference,
        values.status ?? 'ONBOARDING',
        resetId,
      ],
    );

  await t.test(
    'one open reset per page; closed ones stay as history',
    async () => {
      await database.fresh();
      await reset({ confirmedAt: '2026-12-01T11:00:00Z' });
      await reset({
        cancelledAt: '2026-12-01T12:00:00Z',
        cancelReason: 'Sent to the wrong person',
      });
      await reset();
      await refused(reset(), /account_resets_open/);
      // Another page's open reset is its own.
      await reset({ profileId: TOBI.id, userId: TOBI.userId });
      await refused(
        reset({ profileId: TOBI.id, userId: TOBI.userId }),
        /account_resets_open/,
      );
    },
  );

  await t.test('a token is stored once', async () => {
    await database.fresh();
    await reset({ tokenSha256: 'same', confirmedAt: '2026-12-01T11:00:00Z' });
    await refused(
      reset({ profileId: TOBI.id, userId: TOBI.userId, tokenSha256: 'same' }),
      /account_resets_token_sha256/,
    );
  });

  await t.test('a link expires after it was made', async () => {
    await database.fresh();
    for (const expiresAt of ['2026-12-01T10:00:00Z', '2026-12-01T09:00:00Z'])
      await refused(reset({ expiresAt }), /account_resets_expiry/);
  });

  await t.test('a reset is confirmed or cancelled, never both', async () => {
    await database.fresh();
    await refused(
      reset({
        confirmedAt: '2026-12-01T11:00:00Z',
        cancelledAt: '2026-12-01T11:00:00Z',
        cancelReason: 'Both at once',
      }),
      /account_resets_outcome/,
    );
  });

  await t.test('a cancel always says why, and only a cancel does', async () => {
    await database.fresh();
    await refused(
      reset({ cancelledAt: '2026-12-01T11:00:00Z' }),
      /account_resets_cancel_reason/,
    );
    await refused(
      reset({ cancelReason: 'Not cancelled at all' }),
      /account_resets_cancel_reason/,
    );
  });

  await t.test(
    'the free rename and going live again follow a confirmed reset only',
    async () => {
      await database.fresh();
      await refused(
        reset({ freeRenameUsedAt: '2026-12-01T11:00:00Z' }),
        /account_resets_free_rename/,
      );
      await refused(
        reset({ liveAgainAt: '2026-12-01T11:00:00Z' }),
        /account_resets_live_again/,
      );
      await refused(
        reset({
          cancelledAt: '2026-12-01T11:00:00Z',
          cancelReason: 'Changed their mind',
          liveAgainAt: '2026-12-01T12:00:00Z',
        }),
        /account_resets_live_again/,
      );
      await reset({
        confirmedAt: '2026-12-01T11:00:00Z',
        freeRenameUsedAt: '2026-12-01T11:30:00Z',
        liveAgainAt: '2026-12-01T12:00:00Z',
      });
    },
  );

  await t.test(
    'a reset names a real page, account and staff member',
    async () => {
      await database.fresh();
      await refused(
        reset({ profileId: randomUUID() }),
        /account_resets_profile_id_profiles_id_fk/,
      );
      await refused(
        reset({ userId: randomUUID() }),
        /account_resets_user_id_users_id_fk/,
      );
    },
  );

  await t.test(
    'an archived reference is unique; accounts that never got one are not',
    async () => {
      await database.fresh();
      const resetId = await reset({ confirmedAt: '2026-12-01T11:00:00Z' });
      await archive(resetId, { reference: 'acct_old_1' });
      await refused(
        archive(resetId, { reference: 'acct_old_1' }),
        /payment_account_archive_provider_environment_reference/,
      );
      await archive(resetId, { reference: null, status: 'CREATING' });
      await archive(resetId, { reference: null, status: 'FAILED' });
      assert.equal(await database.count('payment_account_archive'), 3);
    },
  );

  await t.test('an archive row names its reset and page', async () => {
    await database.fresh();
    await refused(
      archive(randomUUID()),
      /payment_account_archive_reset_id_account_resets_id_fk/,
    );
    const resetId = await reset({ confirmedAt: '2026-12-01T11:00:00Z' });
    await refused(
      archive(resetId, { profileId: randomUUID() }),
      /payment_account_archive_profile_id_profiles_id_fk/,
    );
  });

  await t.test(
    'accounts.reset is a known permission: a staff adjustment may add it',
    async () => {
      await database.fresh();
      await q(
        `INSERT INTO staff_permission_overrides (user_id, permission, effect, granted_by)
         VALUES ($1, 'accounts.reset', 'add', $2)`,
        [ADA.userId, TOBI.userId],
      );
      await q(
        `INSERT INTO roles (id, name) VALUES ('support_lead', 'Support lead')`,
      );
      await q(
        `INSERT INTO role_permissions (role_id, permission) VALUES ('support_lead', 'accounts.reset')`,
      );
      await refused(
        q(
          `INSERT INTO role_permissions (role_id, permission) VALUES ('support_lead', 'accounts.wipe')`,
        ),
        /role_permissions_known/,
      );
    },
  );
});

// R1/R2: ensureOwnerRole runs only when an owner is granted, so the existing owner gets
// accounts.reset from the migration (as 0136 did for giving.manage). release_check never does.
const TAG = 'account_reset';

test('the migration gives the existing owner accounts.reset, and nobody else', async (t) => {
  const database = await useDatabase(t);
  const name = `tipme_account_reset_${process.pid}`;
  assert.match(name, /^[a-z_0-9]+$/);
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
  // The previous release's schema: every migration before this one.
  await cp(MIGRATIONS_FOLDER, folder, { recursive: true });
  const journalPath = join(folder, 'meta', '_journal.json');
  const journal = JSON.parse(await readFile(journalPath, 'utf8'));
  const mine = journal.entries.findIndex((e) => e.tag.endsWith(TAG));
  assert.ok(mine > 0, `journal lists a migration named ${TAG}`);
  journal.entries = journal.entries.slice(0, mine);
  await writeFile(journalPath, JSON.stringify(journal));
  await migrate(drizzle(pool), { migrationsFolder: folder });

  // The owner and release_check roles exist before the reset did (an earlier migration may have
  // made them already).
  await pool.query(
    `INSERT INTO roles (id, name, system) VALUES ('owner', 'Owner', true), ('release_check', 'Release check', true)
     ON CONFLICT DO NOTHING`,
  );
  await pool.query(
    `INSERT INTO role_permissions (role_id, permission) VALUES ('owner', 'giving.manage'), ('release_check', 'issues.view')
     ON CONFLICT DO NOTHING`,
  );
  const holds = async (role) =>
    (
      await pool.query(
        `SELECT count(*)::int AS n FROM role_permissions
          WHERE role_id = $1 AND permission = 'accounts.reset'`,
        [role],
      )
    ).rows[0].n;

  assert.equal(await holds('owner'), 0);

  await migrate(drizzle(pool), { migrationsFolder: MIGRATIONS_FOLDER });
  assert.equal(await holds('owner'), 1);
  assert.equal(await holds('release_check'), 0);
  // Every permission the owner held before is still a known one (the check was rebuilt, not cut).
  assert.equal(
    (
      await pool.query(
        `SELECT count(*)::int AS n FROM role_permissions WHERE role_id = 'owner' AND permission = 'giving.manage'`,
      )
    ).rows[0].n,
    1,
  );

  // The owner grant is already there: running it again changes nothing.
  await pool.query(
    `INSERT INTO role_permissions (role_id, permission) VALUES ('owner', 'accounts.reset')
     ON CONFLICT DO NOTHING`,
  );
  assert.equal(await holds('owner'), 1);
});
