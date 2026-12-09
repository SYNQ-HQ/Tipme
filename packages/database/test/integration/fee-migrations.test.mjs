import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { currentProPrice } from '../../dist/index.js';
import { openTestDatabase } from '../../dist/test-support.js';

// The owner's pricing, 12 Nov 2026, as data: Pro's default price becomes ₦5,000 a month through
// the price history (never by editing 0087).
const migration = (name) =>
  readFile(new URL(`../../drizzle/${name}.sql`, import.meta.url), 'utf8').then(
    (sql) => sql.split('--> statement-breakpoint'),
  );

test('a freshly migrated database charges ₦5,000 for Pro, with ₦2,500 kept as history and an audit row', async (t) => {
  // This process's own copy of the migrated template, read before any test resets it.
  const database = await openTestDatabase();
  t.after(() => database.close());
  const price = await currentProPrice(database.db);
  assert.equal(price.amountMinor, 500_000n);
  assert.equal(price.setBy, null);
  assert.match(price.reason, /12 Nov 2026/);
  const { rows: history } = await database.pool.query(
    `SELECT amount_minor::text AS amount FROM pro_prices WHERE plan = 'personal' ORDER BY effective_from, created_at`,
  );
  assert.deepEqual(
    history.map((row) => row.amount),
    ['250000', '500000'],
  );
  const { rows: audit } = await database.pool.query(
    `SELECT staff_user_id, permission, reason FROM audit_events
      WHERE action = 'pro.price_changed' AND subject_id = $1`,
    [price.id],
  );
  assert.equal(audit.length, 1);
  assert.equal(audit[0].staff_user_id, null);
  assert.equal(audit[0].permission, 'pro.price');
  assert.match(audit[0].reason, /\[change: \{"from":"250000","to":"500000"/);
  // Running it again never adds a second ₦5,000 row (it only acts when the price differs).
  for (const statement of await migration('0093_pro_price_5000'))
    await database.pool.query(statement);
  assert.equal(
    // Personal prices only: Business Pro's own ₦7,000 row (0102, merge train 2) is not Pro's.
    (
      await database.pool.query(
        `SELECT count(*)::int AS n FROM pro_prices WHERE plan = 'personal'`,
      )
    ).rows[0].n,
    2,
  );
});
