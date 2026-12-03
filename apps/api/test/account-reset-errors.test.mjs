import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OperationError } from '@tipme/database';
import { ApiExceptionFilter } from '../dist/http/api-exception.filter.js';

// Account reset (plan 2026-11-27, Task 2): what its refusals answer once a route meets them. The
// reused codes keep the statuses they already had (pre-flight ruling P-10).
function answerTo(exception) {
  const filter = new ApiExceptionFilter(
    { warn() {}, error() {} },
    { capture() {} },
  );
  const sent = {};
  const response = {
    getHeader: () => undefined,
    setHeader() {},
    locals: {},
    status(code) {
      sent.status = code;
      return this;
    },
    json(body) {
      sent.body = body;
    },
  };
  filter.catch(exception, {
    switchToHttp: () => ({
      getResponse: () => response,
      getRequest: () => ({ route: { path: '/v1/ops/account-resets' } }),
    }),
  });
  return {
    status: sent.status,
    code: sent.body.error.code,
    message: sent.body.error.message,
  };
}

test('each new reset refusal answers its own code: 409, 403 for your own page, 404 not set up', () => {
  const expected = {
    PAYMENT_IN_PROGRESS: 409,
    PAYOUT_IN_PROGRESS: 409,
    SHARE_IN_PROGRESS: 409,
    PRO_PAYMENT_IN_PROGRESS: 409,
    WITHDRAWAL_HOLD: 409,
    PAYMENT_SETUP_IN_PROGRESS: 409,
    BANK_CHANGE_IN_PROGRESS: 409,
    RECOVERY_OPEN: 409,
    CANNOT_RESET_SELF: 403,
    ACCOUNT_CHANGED: 409,
    PAGE_NOT_SET_UP: 404,
  };
  for (const [code, status] of Object.entries(expected)) {
    const answer = answerTo(new OperationError(code));
    assert.deepEqual([answer.status, answer.code], [status, code], code);
    assert.ok(answer.message.length > 10, code);
    assert.doesNotMatch(answer.message, /bachs|licen[cs]ed|approved/i, code);
  }
});

test('a bank save that met a reset says to add bank details again', () => {
  assert.equal(
    answerTo(new OperationError('ACCOUNT_CHANGED')).message,
    'Your payment setup changed while you were saving. Please add your bank details again.',
  );
});

test('the reused codes keep their statuses', () => {
  for (const [code, status] of [
    ['HAS_BALANCE', 409],
    ['PAGE_SUSPENDED', 409],
    ['EMAIL_VERIFICATION_REQUIRED', 409],
    ['PROFILE_NOT_FOUND', 404],
  ]) {
    const answer = answerTo(new OperationError(code));
    assert.deepEqual([answer.status, answer.code], [status, code], code);
  }
});
