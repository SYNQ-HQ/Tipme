import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  featureOn,
  invalidateFeatureSwitches,
  resetFeatureSwitchMemory,
} from '../dist/index.js';

// A stand-in database whose reads wait until the test lets each one answer, so a read can be kept
// in flight across a change.
function slowDb() {
  const reads = [];
  const db = {
    select: () => ({
      from: () =>
        new Promise((resolve) => {
          reads.push(resolve);
        }),
    }),
  };
  return { db, reads };
}

// Merge train 2: under load, a read that started before a switch changed was handed to callers
// that asked after the change, so they saw the old value (account-api's celebrate, once).
test('a read that started before a change is not reused by a caller who asks after it', async () => {
  resetFeatureSwitchMemory();
  const { db, reads } = slowDb();
  const before = featureOn(db, 'campaign_pages');
  await Promise.resolve();
  assert.equal(reads.length, 1);
  // Staff turn it on (the row is written), and this process forgets what it read.
  invalidateFeatureSwitches();
  const after = featureOn(db, 'campaign_pages');
  await Promise.resolve();
  assert.equal(reads.length, 2, 'the later caller starts its own read');
  reads[0]([]);
  reads[1]([{ key: 'campaign_pages', enabled: true }]);
  assert.equal(await before, false);
  assert.equal(await after, true);
  // And the older read, answering last, never overwrites the newer one.
  assert.equal(await featureOn(db, 'campaign_pages'), true);
});

test('callers in the same generation still share one read', async () => {
  resetFeatureSwitchMemory();
  const { db, reads } = slowDb();
  const one = featureOn(db, 'campaign_pages');
  const two = featureOn(db, 'business_pro');
  await Promise.resolve();
  assert.equal(reads.length, 1);
  reads[0]([{ key: 'business_pro', enabled: true }]);
  assert.equal(await one, false);
  assert.equal(await two, true);
});

// Live payments hold (spec 2026-12-14): seeded on, but a failed read with nothing kept is closed.
function failingDb() {
  return {
    select: () => ({
      from: () => Promise.reject(new Error('connection refused')),
    }),
  };
}

test('a failed read with nothing kept closes live payments (its default), like every money switch', async () => {
  resetFeatureSwitchMemory();
  const db = failingDb();
  assert.equal(await featureOn(db, 'live_payments'), false);
  assert.equal(await featureOn(db, 'pro_billing'), false);
});

test('a failed read keeps the last value read for live payments, on or off', async () => {
  resetFeatureSwitchMemory();
  let fail = false;
  let stored = [{ key: 'live_payments', enabled: true }];
  const db = {
    select: () => ({
      from: () =>
        fail
          ? Promise.reject(new Error('connection refused'))
          : Promise.resolve(stored),
    }),
  };
  assert.equal(await featureOn(db, 'live_payments'), true);
  fail = true;
  invalidateFeatureSwitches();
  assert.equal(await featureOn(db, 'live_payments'), true, 'last known: on');
  fail = false;
  stored = [{ key: 'live_payments', enabled: false }];
  invalidateFeatureSwitches();
  assert.equal(await featureOn(db, 'live_payments'), false);
  fail = true;
  invalidateFeatureSwitches();
  assert.equal(await featureOn(db, 'live_payments'), false, 'last known: off');
});

test('a read that finds no live_payments row yet reads its seed: on, so shipping changes nothing', async () => {
  resetFeatureSwitchMemory();
  const db = {
    select: () => ({ from: () => Promise.resolve([]) }),
  };
  assert.equal(await featureOn(db, 'live_payments'), true);
  assert.equal(await featureOn(db, 'pro_billing'), false);
});
