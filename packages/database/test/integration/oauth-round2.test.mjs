import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  claimDueWebhookDeliveries,
  createOAuthApp,
  mailSealing,
} from '../../dist/index.js';
import { ADA, useDatabase } from './helpers.mjs';
import { appInput } from './oauth-helpers.mjs';

// Public API step 8, fix round 2 (re-review 1 of #558, N-2): when an app owner's account is suspended
// or deleted, deliveries already queued to the app's endpoints never go out, as for a suspended app.

const sealing = mailSealing(Buffer.alloc(32, 7));

test('N-2: a stopped owner’s app deliveries already queued are failed, never claimed', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const { pool, db } = database;
  const [{ user_id: owner }] = (
    await pool.query('SELECT user_id FROM profiles WHERE id = $1', [ADA])
  ).rows;
  const made = await createOAuthApp(db, sealing, {
    ownerUserId: owner,
    input: appInput({ webhookUrlTest: 'https://books.example.com/test-hooks' }),
  });
  const [endpoint] = (
    await pool.query(
      `SELECT e.id FROM webhook_endpoints e JOIN oauth_apps a ON a.id = e.app_id
        WHERE a.client_id = $1 AND e.mode = 'test'`,
      [made.app.clientId],
    )
  ).rows;
  const queue = (n) =>
    pool.query(
      `INSERT INTO webhook_deliveries (id, public_id, endpoint_id, mode, event_id, event_type, body, status, window_started_at, next_attempt_at, created_at)
       VALUES (gen_random_uuid(), $2, $1, 'test', $3, 'tip.paid', '{}', 'pending', now(), now() - interval '1 second', now())`,
      [
        endpoint.id,
        `whd_${String(n).repeat(24)}`,
        `evt_${String(n).repeat(24)}`,
      ],
    );
  await queue(1);
  await pool.query(`UPDATE users SET status = 'suspended' WHERE id = $1`, [
    owner,
  ]);
  assert.deepEqual(
    await claimDueWebhookDeliveries(db, sealing, { modes: ['test'] }),
    [],
  );
  const statuses = async () =>
    (
      await pool.query(
        'SELECT status, last_error FROM webhook_deliveries ORDER BY public_id',
      )
    ).rows;
  assert.deepEqual(await statuses(), [
    { status: 'failed', last_error: 'endpoint_disabled' },
  ]);
  // Back to active: new deliveries go out again (the failed one stays failed).
  await pool.query(`UPDATE users SET status = 'active' WHERE id = $1`, [owner]);
  await queue(2);
  const claimed = await claimDueWebhookDeliveries(db, sealing, {
    modes: ['test'],
  });
  assert.equal(claimed.length, 1);
  // A deleted owner: the same.
  await queue(3);
  await pool.query(`UPDATE users SET deleted_at = now() WHERE id = $1`, [
    owner,
  ]);
  assert.deepEqual(
    await claimDueWebhookDeliveries(db, sealing, { modes: ['test'] }),
    [],
  );
});
