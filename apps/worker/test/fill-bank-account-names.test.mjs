import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  fillOptionsFrom,
  runFillBankAccountNames,
} from '../dist/handlers/fill-bank-account-names.js';

// The bank holder-name backfill (owner, 13 Dec 2026), run by hand: a dry run unless --write, batched,
// paused between reads and capped per run. The database operation is replaced, so nothing here reads
// a partner or a database.

const db = {};
const sealing = {};
const provider = { name: 'bachs-live' };

const batch = (extra = {}) => ({
  dryRun: false,
  checked: 2,
  filled: 2,
  failed: 0,
  unresolvable: 0,
  left: 0,
  stopped: null,
  ...extra,
});

test('options: a dry run of one batch unless told otherwise; bad numbers are refused', () => {
  assert.deepEqual(fillOptionsFrom([]), {
    write: false,
    batch: 50,
    max: 500,
    pauseMs: 250,
  });
  assert.deepEqual(
    fillOptionsFrom(['--write', '--batch=10', '--max=30', '--pause-ms=1000']),
    { write: true, batch: 10, max: 30, pauseMs: 1000 },
  );
  for (const bad of [
    '--batch=0',
    '--max=-1',
    '--pause-ms=x',
    '--batch=201',
    '--nope',
  ])
    assert.throws(() => fillOptionsFrom([bad]), /not a valid option/);
});

test('a dry run reads one batch and writes nothing', async () => {
  const calls = [];
  const lines = [];
  const result = await runFillBankAccountNames({
    db,
    sealing,
    provider,
    options: fillOptionsFrom([]),
    print: (line) => lines.push(line),
    fill: async (database, input) => {
      assert.equal(database, db);
      assert.equal(input.provider, provider);
      assert.equal(input.sealing, sealing);
      calls.push({ dryRun: input.dryRun, maxReads: input.maxReads });
      return batch({ dryRun: true, filled: 2, left: 7 });
    },
  });
  assert.deepEqual(calls, [{ dryRun: true, maxReads: 50 }]);
  assert.equal(result.filled, 2);
  assert.match(lines.at(-1), /Dry run: .* would get a name .* --write/);
});

test('a written run goes batch by batch until none are left, the cap, or a rate limit', async () => {
  const runs = [batch({ left: 4 }), batch({ left: 2 }), batch({ left: 0 })];
  const calls = [];
  const write = fillOptionsFrom(['--write', '--batch=2', '--max=10']);
  const lines = [];
  const done = await runFillBankAccountNames({
    db,
    sealing,
    provider,
    options: write,
    print: (line) => lines.push(line),
    fill: async (_db, input) => {
      calls.push(input.maxReads);
      assert.equal(input.dryRun, false);
      assert.equal(input.pauseMs, 250);
      return runs.shift();
    },
  });
  assert.deepEqual(calls, [2, 2, 2]);
  assert.equal(done.filled, 6);
  assert.equal(done.left, 0);

  // The cap: 3 reads at most, the last batch smaller.
  const capped = [];
  await runFillBankAccountNames({
    db,
    sealing,
    provider,
    options: fillOptionsFrom(['--write', '--batch=2', '--max=3']),
    print: () => {},
    fill: async (_db, input) => {
      capped.push(input.maxReads);
      return batch({ checked: input.maxReads, left: 9 });
    },
  });
  assert.deepEqual(capped, [2, 1]);

  // A rate limit ends it; so does a batch that read nothing.
  for (const answer of [
    batch({ left: 9, stopped: 'rate_limited' }),
    batch({ checked: 0, filled: 0, left: 9 }),
  ]) {
    let n = 0;
    await runFillBankAccountNames({
      db,
      sealing,
      provider,
      options: write,
      print: () => {},
      fill: async () => {
        n += 1;
        return answer;
      },
    });
    assert.equal(n, 1);
  }
});

test('the lines it prints carry counts only', async () => {
  const lines = [];
  await runFillBankAccountNames({
    db,
    sealing,
    provider,
    options: fillOptionsFrom(['--write']),
    print: (line) => lines.push(line),
    fill: async (_db, input) => {
      input.log({
        event: 'payout_account_name.fill',
        dryRun: false,
        filled: 1,
      });
      return batch({ left: 0, failed: 1, unresolvable: 1 });
    },
  });
  for (const line of lines) assert.doesNotMatch(line, /[A-Z]{3,} [A-Z]{3,}/);
  assert.match(
    lines.at(-1),
    /Filled 2 holder name\(s\); 1 failed \(1 with no full account number to look up\); 0 left/,
  );
});
