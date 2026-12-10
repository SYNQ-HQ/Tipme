import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { handleGivingGifts } from '../dist/handlers/giving-gifts.js';

// TipMe Giving, Task 18: open gifts are read back inside the existing payments reconciliation tick
// (no schedule of its own), from the pretend provider only, and a paid gift is recorded whether or
// not the `giving` switch is on (the money was taken); the switch only reaches confirmGift.
const NOW = new Date('2026-11-28T10:00:00Z');

test('reads back the pretend provider’s gifts with the tick’s time, age and switch', async () => {
  const calls = [];
  const reads = [];
  const logs = [];
  const result = await handleGivingGifts({
    db: { tag: 'db' },
    mock: {
      async verifyTransaction(reference) {
        reads.push(reference);
        return {
          status: 'succeeded',
          amountMinor: 500_000n,
          currency: 'NGN',
          feeMinor: 0n,
          method: 'NGN_BANK_TRANSFER',
        };
      },
    },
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
  assert.deepEqual(reads, ['mock_gift_x']);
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
