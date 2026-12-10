import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { handleGivingGifts } from '../dist/handlers/giving-gifts.js';

// TipMe Giving (Task 18; phase 2 slice 1, Task 8): open gifts are read back inside the existing
// payments reconciliation tick (no schedule of its own), at every provider the worker holds, each by
// its recorded name, and a paid gift is recorded whether or not the `giving` switch is on (the money
// was taken); the switch only reaches confirmGift.
const NOW = new Date('2026-11-28T10:00:00Z');

const reader = (name, reads, over = {}) => ({
  async verifyTransaction(reference) {
    reads.push([name, reference]);
    return {
      status: 'succeeded',
      amountMinor: 500_000n,
      currency: 'NGN',
      feeMinor: 0n,
      method: 'NGN_BANK_TRANSFER',
      ...over,
    };
  },
});

test('reads back the pretend provider’s gifts with the tick’s time, age and switch', async () => {
  const calls = [];
  const reads = [];
  const logs = [];
  const result = await handleGivingGifts({
    db: { tag: 'db' },
    providers: [['mock', reader('mock', reads)]],
    sealing: { tag: 'sealing' },
    now: NOW,
    minAgeMs: 120_000,
    givingOn: false,
    log: (entry) => logs.push(entry),
    reconcile: async (db, input) => {
      calls.push({ db: db.tag, ...input, collection: input.collection.name });
      assert.deepEqual(await input.collection.verify('mock_gift_x'), {
        status: 'succeeded',
        amountMinor: 500_000n,
        currency: 'NGN',
        feeMinor: 0n,
        method: 'NGN_BANK_TRANSFER',
      });
      // The worker never starts a gift.
      await assert.rejects(input.collection.start({}));
      return { checked: 2, successful: 1, failed: 0, errors: 1 };
    },
  });
  assert.deepEqual(result, { checked: 2, successful: 1, failed: 0, errors: 1 });
  assert.deepEqual(calls, [
    {
      db: 'db',
      collection: 'mock',
      sealing: { tag: 'sealing' },
      now: NOW,
      minAgeMs: 120_000,
      givingOn: false,
    },
  ]);
  assert.deepEqual(reads, [['mock', 'mock_gift_x']]);
  assert.deepEqual(logs, [
    {
      event: 'giving.gifts_reconciled',
      checked: 2,
      successful: 1,
      failed: 0,
      errors: 1,
    },
  ]);
});

test('reconciles gifts at every provider held, each by its recorded name, and sums the totals', async () => {
  const reads = [];
  const calls = [];
  const result = await handleGivingGifts({
    db: { tag: 'db' },
    providers: [
      ['mock', reader('mock', reads)],
      [
        'bachs',
        reader('bachs', reads, {
          status: 'review',
          collected: true,
          chargeReference: 'ch_1',
        }),
      ],
    ],
    sealing: { tag: 'sealing' },
    now: NOW,
    minAgeMs: 120_000,
    givingOn: true,
    reconcile: async (_db, input) => {
      const { name } = input.collection;
      calls.push(name);
      const read = await input.collection.verify(`${name}_ref`);
      if (name === 'bachs')
        // A partner's read-back, as a gift's: an unknown status is pending; its extras are kept.
        assert.deepEqual(read, {
          status: 'pending',
          amountMinor: 500_000n,
          currency: 'NGN',
          feeMinor: 0n,
          method: 'NGN_BANK_TRANSFER',
          collected: true,
          chargeReference: 'ch_1',
        });
      return name === 'mock'
        ? { checked: 2, successful: 1, failed: 1, errors: 0 }
        : { checked: 3, successful: 1, failed: 0, errors: 1 };
    },
  });
  assert.deepEqual(calls, ['mock', 'bachs']);
  assert.deepEqual(reads, [
    ['mock', 'mock_ref'],
    ['bachs', 'bachs_ref'],
  ]);
  assert.deepEqual(result, { checked: 5, successful: 2, failed: 1, errors: 1 });
});

test('the payments reconciliation tick calls it, with no new schedule', () => {
  const source = readFileSync(
    new URL('../src/job-worker.ts', import.meta.url),
    'utf8',
  );
  const tick = source.slice(source.indexOf('if (job.name === RECONCILE_JOB)'));
  const block = tick.slice(0, tick.indexOf("return 'reconciled';"));
  assert.match(block, /handleGivingGifts\(\{/);
  assert.match(block, /gifts_checked/);
  assert.doesNotMatch(source, /GIVING_GIFTS_JOB|id: 'giving/);
});
