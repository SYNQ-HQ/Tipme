import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import {
  bankListSlot,
  loadPayoutBanks,
  payoutBanksStart,
} from '../src/lib/payout-banks.ts';

// The bank list the add-bank form needs: loading, loaded or failed, so a failed read is never an
// endless "Loading the list of banks…" (audit #1; owner feedback).
const BANKS = [{ code: '044', name: 'Access Bank' }];

test('a list that arrives is loaded', async () => {
  const state = await loadPayoutBanks(async (path) => {
    assert.equal(path, '/v1/payout-banks');
    return { ok: true, status: 200, data: BANKS };
  });
  assert.deepEqual(state, { banks: BANKS, failed: false });
});

test('a list that does not arrive is failed, with no banks', async () => {
  for (const result of [
    { ok: false, status: 500, code: 'INTERNAL_ERROR' },
    { ok: false, status: 0, code: 'NETWORK' },
    { ok: false, status: 502, code: 'PARTNER_UNAVAILABLE' },
  ])
    assert.deepEqual(await loadPayoutBanks(async () => result), {
      banks: null,
      failed: true,
    });
});

test('a try again starts from loading, whatever came before', () => {
  assert.deepEqual(payoutBanksStart, { banks: null, failed: false });
});

test('the form shows the list, the failure or the loading line', () => {
  assert.equal(bankListSlot(BANKS, false), 'list');
  assert.equal(bankListSlot(null, true), 'failed');
  assert.equal(bankListSlot(null, false), 'loading');
});

// The failed state, rendered: our words, a Try again, and never the partner's error or name.
const require = createRequire(import.meta.url);
const ts = require('typescript');
const out = new URL(
  '../node_modules/.cache/payout-banks-test/',
  import.meta.url,
);
mkdirSync(out, { recursive: true });
writeFileSync(
  new URL('failed.mjs', out),
  ts.transpileModule(
    readFileSync(
      new URL(
        '../src/components/account/bank-list-failed.tsx',
        import.meta.url,
      ),
      'utf8',
    ),
    {
      compilerOptions: {
        jsx: ts.JsxEmit.ReactJSX,
        module: ts.ModuleKind.ES2022,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText,
);
const { BankListFailed } = await import(new URL('failed.mjs', out));
const { renderToStaticMarkup } = require('react-dom/server');
const { createElement } = require('react');

test('failed: the message is an alert, with a secondary Try again', () => {
  const html = renderToStaticMarkup(
    createElement(BankListFailed, { onRetry() {} }),
  );
  assert.match(html, /role="alert"/);
  assert.match(html, /We couldn’t load the list of banks\./);
  assert.match(html, /<button[^>]*>Try again<\/button>/);
  assert.doesNotMatch(html, /Loading the list/);
  assert.doesNotMatch(html, /paystack|flutterwave|partner/i);
});
