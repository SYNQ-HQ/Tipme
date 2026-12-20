import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { ADA, useDatabase } from './helpers.mjs';

// 0176 (public API step 10): developer_key_alerts, one row per key and place, and api_keys'
// revoked_by and revoked_reason.

const ID = () => randomBytes(12).toString('hex').slice(0, 24);

async function setup(t) {
  const database = await useDatabase(t);
  await database.fresh();
  const q = (text, values = []) =>
    database.pool.query(text, values).then((r) => r.rows);
  const [{ user_id: userId }] = await q(
    'SELECT user_id FROM profiles WHERE id = $1',
    [ADA],
  );
  const keyId = randomUUID();
  await q(
    `INSERT INTO api_keys (id, public_id, user_id, name, mode, kind, secret_hash, last4, scopes)
     VALUES ($1, $2, $3, 'Server', 'live', 'secret', $4, 'abcd', ARRAY['checkouts:write'])`,
    [keyId, `key_${ID()}`, userId, randomBytes(32)],
  );
  return { q, keyId, userId };
}

const alert = (q, keyId, extra = {}) =>
  q(
    `INSERT INTO developer_key_alerts (id, key_id, kind, outcome, source, url, dedupe, owner_emailed)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
    [
      randomUUID(),
      keyId,
      extra.kind ?? 'github',
      extra.outcome ?? 'revoked',
      'source' in extra ? extra.source : 'commit',
      'url' in extra
        ? extra.url
        : 'https://github.com/example-dev/shop/blob/3f2a1c9/.env',
      extra.dedupe ?? 'github:abc',
      extra.ownerEmailed ?? true,
    ],
  );

test('an alert is stored and read back; one per key and place', async (t) => {
  const { q, keyId } = await setup(t);
  const [row] = await alert(q, keyId);
  assert.equal(row.kind, 'github');
  assert.equal(row.outcome, 'revoked');
  assert.equal(row.owner_emailed, true);
  assert.ok(row.found_at instanceof Date);
  assert.equal(row.handled_at, null);
  await assert.rejects(alert(q, keyId), { code: '23505' });
  // Another place for the same key is another alert.
  await alert(q, keyId, {
    dedupe: 'browser:2026-12-20',
    kind: 'browser',
    outcome: 'refused_browser',
    source: null,
    url: null,
  });
  assert.equal(
    (await q('SELECT count(*)::int AS n FROM developer_key_alerts'))[0].n,
    2,
  );
});

test('the checks refuse a plain-http address, unknown kinds and outcomes, and a half-handled row', async (t) => {
  const { q, keyId, userId } = await setup(t);
  await assert.rejects(
    alert(q, keyId, { url: 'http://github.com/x', dedupe: 'a' }),
    { code: '23514' },
  );
  await assert.rejects(
    alert(q, keyId, { url: `https://${'x'.repeat(2050)}`, dedupe: 'b' }),
    { code: '23514' },
  );
  await assert.rejects(alert(q, keyId, { kind: 'email', dedupe: 'c' }), {
    code: '23514',
  });
  await assert.rejects(alert(q, keyId, { outcome: 'ignored', dedupe: 'd' }), {
    code: '23514',
  });
  await assert.rejects(
    alert(q, keyId, { source: 'x'.repeat(41), dedupe: 'e' }),
    {
      code: '23514',
    },
  );
  const [row] = await alert(q, keyId, { dedupe: 'f' });
  await assert.rejects(
    q('UPDATE developer_key_alerts SET handled_at = now() WHERE id = $1', [
      row.id,
    ]),
    { code: '23514' },
  );
  await q(
    `UPDATE developer_key_alerts SET handled_at = now(), handled_by = $2, handled_note = 'Rolled.' WHERE id = $1`,
    [row.id, userId],
  );
});

test('api_keys takes who revoked it and a known reason only', async (t) => {
  const { q, keyId, userId } = await setup(t);
  await q(
    `UPDATE api_keys SET revoked_at = now(), revoked_by = $2, revoked_reason = 'leaked' WHERE id = $1`,
    [keyId, userId],
  );
  await q(
    `UPDATE api_keys SET revoked_reason = 'github', revoked_by = NULL WHERE id = $1`,
    [keyId],
  );
  await assert.rejects(
    q(`UPDATE api_keys SET revoked_reason = 'bored' WHERE id = $1`, [keyId]),
    { code: '23514' },
  );
});
