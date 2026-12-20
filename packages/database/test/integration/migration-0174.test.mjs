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

// 0174 (public API step 8, "Connect with TipMe"): OAuth apps, grants, codes and tokens, and the four
// tables that held a key_id for a public call now hold exactly one of key_id or grant_id.

const ID = () => randomBytes(12).toString('hex').slice(0, 24);

async function userOf(q) {
  const [row] = await q('SELECT user_id FROM profiles WHERE id = $1', [ADA]);
  return row.user_id;
}

async function makeKey(q, userId) {
  const id = randomUUID();
  await q(
    `INSERT INTO api_keys (id, public_id, user_id, name, mode, kind, secret_hash, last4, scopes)
     VALUES ($1, $2, $3, 'Server', 'live', 'secret', $4, 'abcd', ARRAY['checkouts:write'])`,
    [id, `key_${ID()}`, userId, randomBytes(32)],
  );
  return id;
}

async function makeApp(q, userId, extra = {}) {
  const id = randomUUID();
  const kind = extra.kind ?? 'server';
  await q(
    `INSERT INTO oauth_apps (id, client_id, owner_user_id, name, kind, website, privacy_url,
       redirect_uris, scopes, client_secret_hash)
     VALUES ($1, $2, $3, 'Example Books', $4, 'https://books.example.com',
       'https://books.example.com/privacy', ARRAY['https://books.example.com/back'],
       ARRAY['pages:read'], $5)`,
    [
      id,
      `app_${ID()}`,
      userId,
      kind,
      'secret' in extra
        ? extra.secret
        : kind === 'server'
          ? randomBytes(32)
          : null,
    ],
  );
  return id;
}

async function makeGrant(q, appId, userId, mode = 'live') {
  const id = randomUUID();
  await q(
    `INSERT INTO oauth_grants (id, public_id, app_id, user_id, mode, scopes, allowed_at)
     VALUES ($1, $2, $3, $4, $5, ARRAY['pages:read'], now())`,
    [id, `grant_${ID()}`, appId, userId, mode],
  );
  return id;
}

test('0174 keeps rows written before it, each with its key', async (t) => {
  const database = await useDatabase(t);
  const name = `tipme_upgrade_oauth_${process.pid}`;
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

  // The schema as 0173 left it.
  await cp(MIGRATIONS_FOLDER, folder, { recursive: true });
  const journalPath = join(folder, 'meta', '_journal.json');
  const journal = JSON.parse(await readFile(journalPath, 'utf8'));
  const mine = journal.entries.findIndex((e) => e.tag === '0174_oauth_apps');
  assert.ok(mine > 0, 'journal lists 0174');
  const full = journal.entries.slice();
  journal.entries = journal.entries.slice(0, mine);
  await writeFile(journalPath, JSON.stringify(journal));
  await migrate(drizzle(pool), { migrationsFolder: folder });

  await seedDemoProfiles(old.db);
  const q = async (text, values = []) => (await pool.query(text, values)).rows;
  const userId = await userOf(q);
  const keyId = await makeKey(q, userId);
  await q(
    `INSERT INTO api_request_log (key_id, user_id, mode, method, route, status, request_id, duration_ms)
     VALUES ($1, $2, 'live', 'GET', '/v1/me', 200, 'req_1', 3)`,
    [keyId, userId],
  );
  await q(
    `INSERT INTO api_idempotency_keys (key_id, key, request_hash) VALUES ($1, 'k1', $2)`,
    [keyId, randomBytes(32)],
  );
  await q(
    `INSERT INTO dev_test_checkouts (id, public_id, user_id, key_id, profile_id, amount_minor,
       currency, expires_at)
     VALUES ($1, $2, $3, $4, $5, 500000, 'NGN', now())`,
    [randomUUID(), `co_${ID()}`, userId, keyId, ADA],
  );
  await q(
    `INSERT INTO api_checkouts (id, public_id, user_id, key_id, profile_id, amount_minor,
       currency, expires_at)
     VALUES ($1, $2, $3, $4, $5, 500000, 'NGN', now())`,
    [randomUUID(), `co_${ID()}`, userId, keyId, ADA],
  );

  journal.entries = full;
  await writeFile(journalPath, JSON.stringify(journal));
  await migrate(drizzle(pool), { migrationsFolder: folder });

  for (const table of [
    'api_request_log',
    'api_idempotency_keys',
    'dev_test_checkouts',
    'api_checkouts',
  ]) {
    const rows = await q(`SELECT key_id, grant_id FROM ${table}`);
    assert.equal(rows.length, 1, table);
    assert.equal(rows[0].key_id, keyId, table);
    assert.equal(rows[0].grant_id, null, table);
  }
  // The old primary key's rule stays: one row per key and Idempotency-Key.
  await assert.rejects(
    q(
      `INSERT INTO api_idempotency_keys (key_id, key, request_hash) VALUES ($1, 'k1', $2)`,
      [keyId, randomBytes(32)],
    ),
    /api_idempotency_keys_key_id_key/,
  );
  // The owner role holds the new permissions.
  const perms = await q(
    `SELECT permission FROM role_permissions WHERE role_id = 'owner' AND permission LIKE 'developers.%'`,
  );
  // No owner role exists on a fresh database until an owner is granted; when it does, it has both.
  const roles = await q(`SELECT id FROM roles WHERE id = 'owner'`);
  if (roles.length)
    assert.deepEqual(perms.map((r) => r.permission).sort(), [
      'developers.manage',
      'developers.view',
    ]);
});

test('apps, grants, codes and tokens; exactly one caller on each public call table', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const q = async (text, values = []) =>
    (await database.pool.query(text, values)).rows;
  const userId = await userOf(q);
  const keyId = await makeKey(q, userId);
  const appId = await makeApp(q, userId);
  const grantId = await makeGrant(q, appId, userId);
  const codeId = randomUUID();
  await q(
    `INSERT INTO oauth_codes (id, code_hash, grant_id, redirect_uri, code_challenge, scopes, expires_at)
     VALUES ($1, $2, $3, 'https://books.example.com/back', 'c', ARRAY['pages:read'], now() + interval '10 minutes')`,
    [codeId, randomBytes(32), grantId],
  );
  for (const kind of ['access', 'refresh'])
    await q(
      `INSERT INTO oauth_tokens (id, grant_id, code_id, kind, token_hash, expires_at)
       VALUES ($1, $2, $3, $4, $5, now() + interval '1 hour')`,
      [randomUUID(), grantId, codeId, kind, randomBytes(32)],
    );
  assert.equal(await database.count('oauth_tokens'), 2);

  // One active grant per (app, user, mode); a revoked one doesn't count; the other mode is apart.
  await assert.rejects(makeGrant(q, appId, userId), /oauth_grants_active/);
  await makeGrant(q, appId, userId, 'test');
  await q(
    `UPDATE oauth_grants SET revoked_at = now(), revoked_reason = 'user' WHERE id = $1`,
    [grantId],
  );
  await makeGrant(q, appId, userId);

  // A public app has no secret.
  await assert.rejects(
    makeApp(q, userId, { kind: 'public', secret: randomBytes(32) }),
    /oauth_apps_public_no_secret/,
  );
  await makeApp(q, userId, { kind: 'public' });

  const log = (key, grant) =>
    q(
      `INSERT INTO api_request_log (key_id, grant_id, user_id, mode, method, route, status, request_id, duration_ms)
       VALUES ($1, $2, $3, 'live', 'GET', '/v1/me', 200, 'req_1', 3)`,
      [key, grant, userId],
    );
  await assert.rejects(log(keyId, grantId), /api_request_log_caller/);
  await assert.rejects(log(null, null), /api_request_log_caller/);
  await log(keyId, null);
  await log(null, grantId);

  const idem = (key, grant, name = 'k') =>
    q(
      `INSERT INTO api_idempotency_keys (key_id, grant_id, key, request_hash) VALUES ($1, $2, $3, $4)`,
      [key, grant, name, randomBytes(32)],
    );
  await assert.rejects(idem(keyId, grantId), /api_idempotency_keys_caller/);
  await assert.rejects(idem(null, null), /api_idempotency_keys_caller/);
  await idem(keyId, null);
  await idem(null, grantId);
  await assert.rejects(
    idem(null, grantId),
    /api_idempotency_keys_grant_id_key/,
  );

  for (const table of ['dev_test_checkouts', 'api_checkouts']) {
    const checkout = (key, grant) =>
      q(
        `INSERT INTO ${table} (id, public_id, user_id, key_id, grant_id, profile_id, amount_minor,
           currency, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, 500000, 'NGN', now())`,
        [randomUUID(), `co_${ID()}`, userId, key, grant, ADA],
      );
    await assert.rejects(
      checkout(keyId, grantId),
      new RegExp(`${table}_caller`),
    );
    await assert.rejects(checkout(null, null), new RegExp(`${table}_caller`));
    await checkout(keyId, null);
    await checkout(null, grantId);
  }

  // The new developer limit is a known name.
  await q(
    `INSERT INTO developer_limits (plan, name, value, reason) VALUES ('free', 'oauth_apps', 2, 'Test')`,
  );

  // An app's webhook endpoint: one per mode.
  const endpoint = () =>
    q(
      `INSERT INTO webhook_endpoints (id, public_id, user_id, mode, url, secret_sealed, app_id)
       VALUES ($1, $2, $3, 'live', 'https://books.example.com/hook', 'sealed', $4)`,
      [randomUUID(), `we_${ID()}`, userId, appId],
    );
  await endpoint();
  await assert.rejects(endpoint(), /webhook_endpoints_app_mode/);
});
