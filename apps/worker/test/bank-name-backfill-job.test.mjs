import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handlePayoutSetup } from '../dist/handlers/payout-setup.js';

// You collect bank-name check, Task 9: the payout-setup job runs the one-off check of existing banks
// after its sweep, only while `bank_name_backfill` is on. The database operations are replaced, so
// nothing here reads a partner or a database.

const db = {};
const sealing = {};
const provider = { name: 'bachs-sandbox' };
const SWEPT = {
  checked: 0,
  failed: 0,
  destinationsSettled: 0,
  destinationReadsFailed: 0,
  destinationReadsStopped: false,
  accountsCapped: false,
  stoppedEarly: false,
  changedProfileIds: [],
};

function standIns() {
  const calls = [];
  return {
    calls,
    sweep: async (database, input) => {
      assert.equal(database, db);
      assert.equal(input.provider, provider);
      calls.push('sweep');
      return SWEPT;
    },
    checkBankNames: async (database, input) => {
      assert.equal(database, db);
      assert.equal(input.provider, provider);
      assert.equal(input.sealing, sealing);
      assert.ok(input.now instanceof Date);
      calls.push('checkBankNames');
      return { checked: 1, matched: 1, review: 0, failed: 0, left: 0 };
    },
  };
}

test('the payout-setup run checks bank names only while bank_name_backfill is on', async () => {
  const off = standIns();
  const sweptOff = await handlePayoutSetup({
    db,
    provider,
    sealing,
    bankNameBackfillOn: false,
    log: () => {},
    sweep: off.sweep,
    checkBankNames: off.checkBankNames,
  });
  assert.equal(sweptOff, SWEPT);
  assert.deepEqual(off.calls, ['sweep']);

  const on = standIns();
  const sweptOn = await handlePayoutSetup({
    db,
    provider,
    sealing,
    bankNameBackfillOn: true,
    log: () => {},
    sweep: on.sweep,
    checkBankNames: on.checkBankNames,
  });
  assert.equal(sweptOn, SWEPT);
  assert.deepEqual(on.calls, ['sweep', 'checkBankNames']);
});

test("a failed bank-name check is logged and never loses the sweep's result", async () => {
  const logs = [];
  const s = standIns();
  const swept = await handlePayoutSetup({
    db,
    provider,
    sealing,
    bankNameBackfillOn: true,
    log: (entry) => logs.push(entry),
    sweep: s.sweep,
    checkBankNames: async () => {
      throw Object.assign(new Error('connection lost'), {
        name: 'DatabaseError',
      });
    },
  });
  assert.equal(swept, SWEPT);
  assert.deepEqual(logs, [
    {
      event: 'collect_bank.name_check_backfill_failed',
      source: 'backfill',
      error: 'DatabaseError',
    },
  ]);
});
