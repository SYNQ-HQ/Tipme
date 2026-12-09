import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { mailSealing } from '../../dist/index.js';
import { ADA, useDatabase } from './helpers.mjs';

const sealing = mailSealing(Buffer.alloc(32, 7));
const OWNER_EMAIL = 'owner@example.com';

async function fresh(t) {
  const database = await useDatabase(t);
  await database.fresh();
  const rows = (sql, params) =>
    database.pool.query(sql, params).then((r) => r.rows);
  const [{ user_id: userId }] = await rows(
    'SELECT user_id FROM profiles WHERE id = $1',
    [ADA],
  );
  await rows(
    'UPDATE users SET email = $1, email_verified_at = now() WHERE id = $2',
    [OWNER_EMAIL, userId],
  );
  return { ...database, rows, userId };
}

test('mailOwner stores an expiry on the queued row', async (t) => {
  const { mailOwner } = await import('../../dist/operations/account-mail.js');
  const { db, rows } = await fresh(t);
  const expiresAt = new Date(Date.now() + 24 * 3_600_000);
  const base = { profileId: ADA, type: 'username_take_back_cancelled' };
  const withExpiry = `test.${randomUUID()}`;
  await mailOwner(db, sealing, {
    ...base,
    data: { old: 'ada' },
    dedupeKey: withExpiry,
    expiresAt,
  });
  const without = `test.${randomUUID()}`;
  await mailOwner(db, sealing, {
    ...base,
    data: { old: 'ada' },
    dedupeKey: without,
  });
  const [kept] = await rows(
    'SELECT expires_at FROM mail_messages WHERE dedupe_key = $1',
    [withExpiry],
  );
  assert.equal(new Date(kept.expires_at).getTime(), expiresAt.getTime());
  const [open] = await rows(
    'SELECT expires_at FROM mail_messages WHERE dedupe_key = $1',
    [without],
  );
  assert.equal(open.expires_at, null);
});
