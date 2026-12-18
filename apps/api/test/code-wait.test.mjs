import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CodeWaitException,
  codeRefused,
} from '../dist/http/coded.exception.js';

// A code request that sent nothing (lockout fixes, 18 Dec 2026): 429 with whole seconds to wait.

const now = new Date('2026-12-18T12:00:00Z');
const at = (ms) => new Date(now.getTime() + ms);

test('the wait is whole seconds, rounded up, never under one', () => {
  assert.equal(
    new CodeWaitException('SIGN_IN_LOCKED', at(1_500), now).retryAfterSeconds,
    2,
  );
  assert.equal(
    new CodeWaitException('SIGN_IN_LOCKED', at(900_000), now).retryAfterSeconds,
    900,
  );
  // Already past (the clock moved on while answering): still one second, never 0 or less.
  assert.equal(
    new CodeWaitException('TOO_MANY_CODES', at(-5_000), now).retryAfterSeconds,
    1,
  );
  const locked = new CodeWaitException('SIGN_IN_LOCKED', at(60_000), now);
  assert.equal(locked.getStatus(), 429);
  assert.equal(locked.code, 'SIGN_IN_LOCKED');
});

test('only a lock or the hourly limit is refused here; anything else is the caller’s', () => {
  assert.equal(codeRefused({ status: 'sent' }), null);
  assert.equal(codeRefused({ status: 'no_email' }), null);
  assert.equal(codeRefused({ status: 'held' }), null);
  // A code check's bare answers, and a phone lock with no end: the caller's own refusals.
  assert.equal(codeRefused('invalid'), null);
  assert.equal(codeRefused('expired'), null);
  assert.equal(codeRefused({ status: 'locked' }), null);
  const retryAt = new Date(Date.now() + 120_000);
  assert.equal(
    codeRefused({ status: 'locked', retryAt }).code,
    'SIGN_IN_LOCKED',
  );
  assert.equal(
    codeRefused({ status: 'rate_limited', retryAt }).code,
    'TOO_MANY_CODES',
  );
});
