import assert from 'node:assert/strict';
import test from 'node:test';
import {
  appWithdrawAmountChosen as chosen,
  appWithdrawAnswered as answered,
  appWithdrawKey as keyFor,
} from '../src/lib/developers/app-withdraw-try.ts';

const no = (status, code) => ({ ok: false, status, code });

test('a lost answer keeps the key, through a 5xx, a sign-out, too many tries and a new amount', () => {
  const key = keyFor('lost');
  for (const answer of [
    no(0),
    no(503, 'DEPENDENCY_UNAVAILABLE'),
    no(401, 'UNAUTHENTICATED'),
    no(429, 'RATE_LIMITED'),
  ]) {
    assert.equal(answered('lost', answer), 'unsure');
    chosen('lost');
    assert.equal(keyFor('lost'), key);
  }
  assert.equal(answered('lost', { ok: true }), 'sent');
  assert.notEqual(keyFor('lost'), key);
});

test('a conflict keeps the key until they choose an amount again', () => {
  const key = keyFor('conflict');
  assert.equal(
    answered('conflict', no(409, 'IDEMPOTENCY_CONFLICT')),
    'refused',
  );
  assert.equal(keyFor('conflict'), key);
  chosen('conflict');
  assert.notEqual(keyFor('conflict'), key);
});

test('a clear refusal ends the try; one for the PIN recorded nothing and keeps it', () => {
  const key = keyFor('refused');
  assert.equal(
    answered('refused', no(409, 'WITHDRAWAL_PIN_REQUIRED')),
    'refused',
  );
  assert.equal(keyFor('refused'), key);
  assert.equal(answered('refused', no(429, 'RATE_LIMITED')), 'refused');
  const next = keyFor('refused');
  assert.notEqual(next, key);
  answered('refused', no(409, 'WITHDRAWALS_PAUSED'));
  assert.notEqual(keyFor('refused'), next);
});

test('each app has its own', () => {
  assert.notEqual(keyFor('one'), keyFor('two'));
});
