import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

// Every browser test signs up "a new person" from tests/e2e/identity.ts. Its seven digits were the
// clock's last five (they repeat every 100 s), the worker's last digit and the project, so a worker
// signing up again 100 s later, to the millisecond, signed in to an earlier test's account: that
// account already has a username, so "Username" never showed (studio-starter.spec.ts at 430, CI
// run 48061633025: the only new-sign-in notice of the shard, at the moment the test started).

async function load(t) {
  try {
    return await import('../tests/e2e/identity.ts');
  } catch (error) {
    // On CI a Node that can't load .ts would turn this test into a silent skip: fail there instead.
    if (error.code !== 'ERR_UNKNOWN_FILE_EXTENSION' || process.env.CI)
      throw error;
    t.skip('this Node cannot load .ts files');
    return null;
  }
}

function tempClaims(t) {
  const dir = mkdtempSync(join(tmpdir(), 'tipme-identity-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const desktop = (workerIndex) => ({
  project: { name: 'desktop' },
  workerIndex,
});

test('a worker that signs up again 100 s later, to the millisecond, is a new person', async (t) => {
  const mod = await load(t);
  if (!mod) return;
  let at = 1_765_000_012_345;
  const identity = mod.identityMaker({
    now: () => at,
    claims: tempClaims(t),
  });
  const first = identity(desktop(3));
  at += 100_000;
  const again = identity(desktop(3));
  assert.notEqual(again.email, first.email);
  assert.notEqual(again.handle, first.handle);
  assert.notEqual(again.phone, first.phone);
});

test('a worker standing in for another (workerIndex + 10, or a fixed index) is a new person too', async (t) => {
  const mod = await load(t);
  if (!mod) return;
  const claims = tempClaims(t);
  // Two worker processes: each makes its own maker, sharing only the run's claims folder.
  const one = mod.identityMaker({ now: () => 1_765_000_000_000, claims });
  const other = mod.identityMaker({ now: () => 1_765_000_000_000, claims });
  const seen = new Set();
  for (const who of [one(desktop(8)), other(desktop(18)), other(desktop(8))])
    seen.add(who.email);
  assert.equal(seen.size, 3);
});

test('the shape callers read stays the same: +234803 and 7 digits, e2e_ and the same digits', async (t) => {
  const mod = await load(t);
  if (!mod) return;
  const identity = mod.identityMaker({
    now: () => 1_765_000_012_345,
    claims: tempClaims(t),
  });
  const who = identity({ project: { name: 'mobile' }, workerIndex: 14 });
  assert.match(who.phone, /^\+234803\d{7}$/);
  assert.match(who.handle, /^e2e_\d{7}$/);
  const digits = who.handle.slice(4);
  assert.equal(who.phone, `+234803${digits}`);
  assert.equal(who.email, `kemi@e2e-${digits}.example`);
  // The last two digits still keep workers and projects apart at the same moment.
  assert.equal(digits.slice(-2), '41');
});
