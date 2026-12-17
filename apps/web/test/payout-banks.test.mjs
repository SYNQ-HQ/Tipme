import assert from 'node:assert/strict';
import { createRequire, register } from 'node:module';
import { test } from 'node:test';
import {
  bankListSlot,
  payoutBanksReducer,
  payoutBanksStart,
  readPayoutBanks,
} from '../src/lib/payout-banks.ts';

// The bank list the add-bank form needs: loading, loaded or failed, so a failed read is never an
// endless "Loading the list of banks…" (audit #1; owner feedback).
const BANKS = [{ code: '044', name: 'Access Bank' }];
const ok = async (path) => {
  assert.equal(path, '/v1/payout-banks');
  return { ok: true, status: 200, data: BANKS };
};

test('a list that arrives is loaded', async () => {
  assert.deepEqual(await readPayoutBanks(ok), { banks: BANKS, failed: false });
});

test('a list that does not arrive is failed, with no banks', async () => {
  for (const result of [
    { ok: false, status: 500, code: 'INTERNAL_ERROR' },
    { ok: false, status: 0, code: 'NETWORK' },
    { ok: false, status: 502, code: 'PARTNER_UNAVAILABLE' },
  ])
    assert.deepEqual(await readPayoutBanks(async () => result), {
      banks: null,
      failed: true,
    });
});

const fail = async () => ({ ok: false, status: 500, code: 'INTERNAL_ERROR' });
const answer = async (state, reader) =>
  payoutBanksReducer(state, {
    type: 'answered',
    answer: await readPayoutBanks(reader),
  });
const retry = (state) => payoutBanksReducer(state, { type: 'retry' });

test('fail, retry, ok: the banks arrive and nothing is failed or retrying', async () => {
  let state = await answer(payoutBanksStart, fail);
  assert.equal(state.failed, true);
  state = retry(state);
  // While the new read is awaited the failure stays (Try again keeps its place), marked busy.
  assert.deepEqual(state, { banks: null, failed: true, retrying: true });
  state = await answer(state, ok);
  assert.deepEqual(state, { banks: BANKS, failed: false, retrying: false });
});

test('fail, retry, fail: failed again and ready for another try', async () => {
  let state = retry(await answer(payoutBanksStart, fail));
  state = await answer(state, fail);
  assert.deepEqual(state, { banks: null, failed: true, retrying: false });
  assert.equal(retry(state).retrying, true);
});

test('a retry while loading or loaded changes nothing', async () => {
  assert.equal(retry(payoutBanksStart), payoutBanksStart);
  const loaded = await answer(payoutBanksStart, ok);
  assert.equal(retry(loaded), loaded);
});

test('the slot is the list, the failure or the loading line', async () => {
  const loaded = await answer(payoutBanksStart, ok);
  assert.deepEqual(bankListSlot(loaded), { kind: 'list', banks: BANKS });
  const failed = await answer(payoutBanksStart, fail);
  assert.deepEqual(bankListSlot(failed), { kind: 'failed', retrying: false });
  assert.deepEqual(bankListSlot(retry(failed)), {
    kind: 'failed',
    retrying: true,
  });
  assert.deepEqual(bankListSlot(payoutBanksStart), { kind: 'loading' });
});

// The form itself, rendered to the HTML a person gets: TSX with the `@/` alias, loaded through a
// small module hook (tsx-alias-loader.mjs).
register('./tsx-alias-loader.mjs', import.meta.url);
const require = createRequire(import.meta.url);
const { createElement } = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { CollectBankForm } =
  await import('../src/app/dashboard/withdraw/collect-bank-form.tsx');

const render = (bankList) =>
  renderToStaticMarkup(
    createElement(CollectBankForm, {
      bank: null,
      read: {},
      bankList,
      onRetryBanks() {},
      onAdded() {},
      onCheckAgain: async () => {},
    }),
  );
const continueButton = (html) =>
  html.match(/<button[^>]*type="submit"[^>]*>/)?.[0] ?? '';

test('form, failed: our words, Try again, no loading line, Continue disabled', () => {
  const html = render({ banks: null, failed: true, retrying: false });
  assert.match(
    html,
    /<p role="alert"[^>]*>We couldn’t load the list of banks\./,
  );
  assert.match(html, /<button[^>]*>Try again<\/button>/);
  assert.doesNotMatch(html, /Loading the list/);
  assert.match(continueButton(html), /disabled/);
  assert.doesNotMatch(html, /paystack|flutterwave|partner/i);
});

test('form, retrying: Try again stays, marked busy and not disabled (focus kept)', () => {
  const html = render({ banks: null, failed: true, retrying: true });
  const button = html.match(/<button[^>]*>Try again<\/button>/)?.[0] ?? '';
  assert.match(button, /aria-busy="true"/);
  assert.match(button, /aria-disabled="true"/);
  assert.doesNotMatch(button, / disabled/);
});

test('form, loading: the loading line, no alert, Continue disabled', () => {
  const html = render({ banks: null, failed: false, retrying: false });
  assert.match(html, /Loading the list of banks…/);
  assert.doesNotMatch(html, /role="alert"|Try again/);
  assert.match(continueButton(html), /disabled/);
});

test('form, loaded: the bank picker, no alert, no loading line, Continue enabled', () => {
  const html = render({ banks: BANKS, failed: false, retrying: false });
  assert.doesNotMatch(html, /Loading the list|role="alert"|Try again/);
  assert.match(html, /role="combobox"/);
  assert.doesNotMatch(continueButton(html), /disabled/);
});
