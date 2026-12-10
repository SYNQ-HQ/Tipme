import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OperationError } from '@tipme/database';
import { ApiExceptionFilter } from '../dist/http/api-exception.filter.js';

// Bank-name check (plan Task 7): the generic issue close refuses a `collect_bank_name` issue, said as
// its own answer so the Ops screen can point staff to the approve and refuse buttons.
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
      getRequest: () => ({ route: { path: '/v1/ops/issues/:id/resolve' } }),
    }),
  });
  return { status: sent.status, error: sent.body.error };
}

test('closing a bank-name issue by hand is a 409 pointing to its decision', () => {
  const { status, error } = answerTo(
    new OperationError('INVALID_INPUT', 'use_bank_name_decide'),
  );
  assert.equal(status, 409);
  assert.equal(error.code, 'ISSUE_BANK_NAME_DECIDE');
  assert.match(error.message, /You collect → Bank names/);
});
