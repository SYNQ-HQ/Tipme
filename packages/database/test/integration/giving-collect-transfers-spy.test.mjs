import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mock, test } from 'node:test';

// Giving phase 2, slice 3a (plan Task 8, owner-mandated, controller ruling R3): a SPY proving
// `scheduleGiftTransfer` is called on EVERY You collect booking, repeats included, so the
// idempotence the transfer's own insert relies on is exercised, not skipped by an early return in
// `bookGiftPayment`. It needs its own process because it replaces a module:
//   TIPME_TEST_DATABASE=tipme_test_lane6 node --import ./packages/observability/dist/register.js \
//     --test --test-concurrency=1 --experimental-test-module-mocks \
//     packages/database/test/integration/giving-collect-transfers-spy.test.mjs
// Every import of the built package comes AFTER the mock is set, so `giving-money` links to it.
// The shared integration runner passes no such flag, so without it this file runs itself again in a
// child process that has it, and passes only if the child does.

const SELF = fileURLToPath(import.meta.url);

if (typeof mock.module !== 'function') {
  test('a You collect booking schedules the gift transfer every time (in a child with module mocks on)', () => {
    const child = spawnSync(
      process.execPath,
      [
        '--experimental-test-module-mocks',
        ...process.execArgv.filter((arg) => !arg.startsWith('--test')),
        SELF,
      ],
      {
        encoding: 'utf8',
        env: { ...process.env, NODE_TEST_CONTEXT: undefined },
      },
    );
    assert.equal(child.status, 0, `${child.stdout}\n${child.stderr}`);
  });
} else {
  const TRANSFERS = new URL(
    '../../dist/operations/giving-collect-transfers.js',
    import.meta.url,
  );
  const real = await import(TRANSFERS.href);
  const spy = mock.fn(real.scheduleGiftTransfer);
  mock.module(TRANSFERS.href, {
    exports: { ...real, scheduleGiftTransfer: spy },
  });

  const { bookGiftPayment } = await import('../../dist/index.js');
  const { seedGift, seedOrganisation, seedOrganisationBank } =
    await import('./giving-fixtures.mjs');
  const { useDatabase } = await import('./helpers.mjs');

  test('a You collect booking schedules the gift transfer every time, repeats included', async (t) => {
    const database = await useDatabase(t);
    const { db, pool } = database;
    await database.fresh();
    const org = await seedOrganisation(pool, { route: 'collect' });
    await seedOrganisationBank(pool, org.organisationId);
    const { giftId } = await seedGift(pool, {
      organisationId: org.organisationId,
      categoryId: org.categories.tithe,
      amountMinor: 600_000n,
    });
    await pool.query(
      `UPDATE giving_gifts SET route = 'collect', fee_bps = 300, fee_minor = 18000,
            organisation_minor = 582000 WHERE id = $1`,
      [giftId],
    );
    const gift = {
      id: giftId,
      organisationId: org.organisationId,
      route: 'collect',
      amountMinor: 600_000n,
      currency: 'NGN',
      feeMinor: 18_000n,
      organisationMinor: 582_000n,
    };

    assert.equal(spy.mock.callCount(), 0);
    await db.transaction((tx) => bookGiftPayment(tx, gift, 0n));
    await db.transaction((tx) => bookGiftPayment(tx, gift, 0n));

    assert.equal(spy.mock.callCount(), 2);
    for (const call of spy.mock.calls)
      assert.equal(call.arguments[1].id, giftId);
    // The real function ran both times: one row, not two.
    const rows = await pool.query(
      `SELECT idempotency_key FROM collect_transfers WHERE gift_id = $1`,
      [giftId],
    );
    assert.deepEqual(
      rows.rows.map((row) => row.idempotency_key),
      [`tipme-gift-transfer-${giftId}`],
    );
  });
}
