import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BANK_CHECK_YEARS_AFTER_CLOSING,
  PAYMENT_RECORD_YEARS_AFTER_ASSESSMENT,
  bankChecksExpireBefore,
  paymentRecordsExpireBefore,
} from '../dist/index.js';

// How long records are kept (owner, 27 Dec 2026; a lawyer still has to confirm both periods).

test('the periods: six years after the year of assessment, five after closing', () => {
  assert.equal(PAYMENT_RECORD_YEARS_AFTER_ASSESSMENT, 6);
  assert.equal(BANK_CHECK_YEARS_AFTER_CLOSING, 5);
});

test('a payment is kept to the end of the sixth year after the year it is assessed in, by Lagos dates', () => {
  // Paid in 2026, assessed in 2027, kept to the end of 2033: it may go from 1 January 2034.
  const endOf2026 = new Date('2026-12-31T23:00:00Z'); // midnight in Lagos
  assert.deepEqual(
    paymentRecordsExpireBefore(new Date('2033-12-31T22:59:59Z')),
    new Date('2025-12-31T23:00:00Z'),
  );
  assert.deepEqual(
    paymentRecordsExpireBefore(new Date('2033-12-31T23:00:00Z')),
    endOf2026,
  );
  assert.deepEqual(
    paymentRecordsExpireBefore(new Date('2034-07-01T00:00:00Z')),
    endOf2026,
  );
});

test('bank checks are kept five years to the moment, and never less over a leap day', () => {
  assert.deepEqual(
    bankChecksExpireBefore(new Date('2031-12-27T10:00:00Z')),
    new Date('2026-12-27T10:00:00Z'),
  );
  assert.deepEqual(
    bankChecksExpireBefore(new Date('2032-02-29T10:00:00Z')),
    new Date('2027-02-28T10:00:00Z'),
  );
});
