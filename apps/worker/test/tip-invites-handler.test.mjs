import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { handleTipInvites } from '../dist/handlers/tip-invites.js';
import { handleDomainEvent } from '../dist/handlers/domain-events.js';
import { liveSignalFor } from '../dist/live-signals.js';

// Invites to get a tip (28 Dec 2026): the sweep every 15 minutes, and a page going live.
const NOW = new Date('2026-12-28T10:00:00Z');
const PROFILE = '0b7e3a52-6a1c-4c53-9a3e-1f2d4b6c8e90';

async function sweep(on) {
  const calls = [];
  const logs = [];
  const outcome = await handleTipInvites({
    db: 'db',
    sealing: 'sealing',
    now: () => NOW,
    switchOn: async (key) => (assert.equal(key, 'tip_invites'), on),
    log: (entry) => logs.push(entry),
    purge: async (db, input) => {
      calls.push(['purge', input]);
      return { emails: 1, mail: 2, invites: 3 };
    },
    tell: async (db, sealing, input) => {
      calls.push(['tell', input]);
      return { told: 4, failed: 0 };
    },
  });
  return { outcome, calls, logs };
}

test('it deletes what must go whatever the switch says, and tells people only while it is on', async () => {
  const off = await sweep(false);
  assert.equal(off.outcome, 'swept');
  assert.deepEqual(off.calls, [['purge', { now: NOW }]]);
  assert.deepEqual(off.logs, [
    {
      event: 'tip_invites.swept',
      emails: 1,
      mail: 2,
      invites: 3,
      told: 0,
      failed: 0,
    },
  ]);
  const on = await sweep(true);
  assert.deepEqual(on.calls, [
    ['purge', { now: NOW }],
    ['tell', { now: NOW }],
  ]);
  assert.equal(on.logs[0].told, 4);
});

test('nothing to say when nothing moved', async () => {
  const logs = [];
  await handleTipInvites({
    db: 'db',
    sealing: 'sealing',
    now: () => NOW,
    switchOn: async () => true,
    log: (entry) => logs.push(entry),
    purge: async () => ({ emails: 0, mail: 0, invites: 0 }),
    tell: async () => ({ told: 0, failed: 0 }),
  });
  assert.deepEqual(logs, []);
});

test('a page going live tells its invites’ supporters while the switch is on, and never fails the event', async () => {
  const logger = { info() {}, warn: (entry) => warnings.push(entry) };
  const warnings = [];
  const told = [];
  const run = (on, tell) =>
    handleDomainEvent(
      'tip_invite.check',
      { profileId: PROFILE },
      { db: 'db', logger, sealing: 'sealing', tipInvites: { on, tell } },
    );
  const tell = async (_db, _sealing, input) => {
    told.push(input.profileId);
    return { told: 1, failed: 0 };
  };
  assert.equal(await run(async () => false, tell), 'logged');
  assert.deepEqual(told, []);
  assert.equal(await run(async () => true, tell), 'logged');
  assert.deepEqual(told, [PROFILE]);
  assert.equal(
    await run(
      async () => true,
      async () => {
        throw new TypeError('secret detail');
      },
    ),
    'logged',
  );
  assert.deepEqual(warnings, [
    { event: 'tip_invites.instant_failed', error: 'TypeError' },
  ]);
});

test('the bell of the supporter, and nobody else’s, re-reads', () => {
  assert.deepEqual(liveSignalFor('tip_invite.ready', { userId: PROFILE }), [
    { to: { user: PROFILE }, type: 'notifications.changed' },
  ]);
  assert.deepEqual(liveSignalFor('tip_invite.ready', { userId: 'x' }), []);
  assert.deepEqual(
    liveSignalFor('tip_invite.check', { profileId: PROFILE }),
    [],
  );
});

test('the worker runs it every 15 minutes, always scheduled', () => {
  const source = readFileSync(
    new URL('../src/job-worker.ts', import.meta.url),
    'utf8',
  );
  assert.match(source, /TIP_INVITES_JOB = 'tip_invites\.sweep'/);
  assert.match(source, /id: TIP_INVITES_JOB,\s+every: 15 \* 60_000/);
  assert.match(source, /job\.name === TIP_INVITES_JOB/);
});
