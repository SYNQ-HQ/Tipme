import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  appReversalSlip,
  sheetRows,
  tipSteps,
} from '../src/lib/poster-tip-sheet.ts';

// The poster Tips' tip sheet (plan 2026-12-13-dashboard-tips-fidelity, Task 7): its three steps
// and its rows, as pure functions over the tip the API reads.

test('tipSteps: a paid tip has none, as its stamp already says it arrived', () => {
  assert.deepEqual(tipSteps('paid'), []);
});

test('tipSteps: a tip being checked has the last two steps off', () => {
  assert.deepEqual(tipSteps('confirming'), [
    { label: 'Tip sent', small: '', on: true },
    { label: 'Being checked', small: 'Usually a few minutes', on: false },
    { label: 'In your balance', small: 'Once it clears', on: false },
  ]);
});

test('tipSteps: a declined or expired tip stops at its own step', () => {
  assert.deepEqual(tipSteps('failed'), [
    { label: 'Tip sent', small: '', on: true },
    { label: 'Declined', small: '', on: false, bad: true },
  ]);
  assert.deepEqual(tipSteps('cancelled'), [
    { label: 'Tip sent', small: '', on: true },
    { label: 'Expired', small: '', on: false, bad: true },
  ]);
});

const tip = {
  at: '2026-12-11T08:49:00.000Z',
  netMinor: '485000',
  campaignName: null,
  linkTag: null,
  purpose: null,
  proof: { referenceTail: null },
};
const fee = { label: 'TipMe fee (3%)', minor: '15000' };
const now = new Date('2026-12-13T10:00:00.000Z');
const at = '11 Dec, 09:49';

test('sheetRows: You keep, the fee, When and Came from, in that order', () => {
  assert.deepEqual(sheetRows(tip, fee, now), [
    { label: 'You keep', value: '₦4,850', minor: '485000' },
    {
      label: 'TipMe fee (3%)',
      value: '−₦150',
      minor: '15000',
      minus: true,
    },
    { label: 'When', value: at },
    { label: 'Came from', value: 'Your page' },
  ]);
});

test('sheetRows: a tip from abroad says so beside where it came from, and only in naira', () => {
  const from = (over) =>
    sheetRows({ ...tip, fromAbroad: true, ...over }, fee, now).find(
      (r) => r.label === 'Came from',
    ).value;
  assert.equal(from({}), 'Your page, abroad');
  assert.equal(from({ campaignName: 'New shoes' }), 'New shoes, abroad');
  assert.doesNotMatch(
    JSON.stringify(sheetRows({ ...tip, fromAbroad: true }, fee, now)),
    /\$/,
  );
});

test('sheetRows: a campaign tip names the campaign', () => {
  const rows = sheetRows({ ...tip, campaignName: 'New shoes' }, fee, now);
  assert.equal(rows.find((r) => r.label === 'Came from').value, 'New shoes');
});

test('sheetRows: a tip link’s tag adds From link after Came from (public API step 7)', () => {
  assert.equal(
    sheetRows(tip, fee, now).some((r) => r.label === 'From link'),
    false,
  );
  const rows = sheetRows({ ...tip, linkTag: 'menu' }, fee, now);
  const from = rows.findIndex((r) => r.label === 'Came from');
  assert.deepEqual(rows[from + 1], { label: 'From link', value: 'menu' });
});

test('sheetRows: a purpose adds For; none adds nothing', () => {
  assert.equal(
    sheetRows(tip, fee, now).some((r) => r.label === 'For'),
    false,
  );
  const rows = sheetRows({ ...tip, purpose: 'great_service' }, fee, now);
  assert.deepEqual(rows[rows.length - 1], {
    label: 'For',
    value: 'Great service',
  });
});

test('sheetRows: the reference tail shows with the ellipsis, last', () => {
  const rows = sheetRows(
    { ...tip, purpose: 'gift', proof: { referenceTail: 'a1b2c3' } },
    fee,
    now,
  );
  assert.deepEqual(rows.slice(-2), [
    { label: 'For', value: 'A gift' },
    { label: 'Reference', value: '…a1b2c3' },
  ]);
});

test('the sheet never writes the payment provider', () => {
  const sources = [
    '../src/components/dashboard-poster/tips/tip-sheet.tsx',
    '../src/lib/poster-tip-sheet.ts',
  ].map((p) => readFileSync(new URL(p, import.meta.url), 'utf8'));
  for (const text of sources)
    assert.doesNotMatch(text, /proof\.provider|\.provider\b/);
});

test('sheetRows: a tip through an app names it and its fee, paid on top (public API step 9, F7)', () => {
  const rows = sheetRows(
    {
      ...tip,
      supporterLabel: 'Tobi',
      app: { name: 'Example Books', feeMinor: '25000' },
    },
    fee,
    now,
  );
  assert.equal(rows[0].value, '₦4,850', 'You keep is unchanged by the app fee');
  assert.equal(
    rows.some((r) => r.label === 'Came from'),
    false,
  );
  assert.deepEqual(
    rows.filter(
      (r) => r.label === 'Came through' || r.label.endsWith('’s fee'),
    ),
    [
      { label: 'Came through', value: 'Example Books (an app you connected)' },
      {
        label: 'Example Books’s fee',
        value: '₦250, paid by Tobi on top. Not from your tip.',
      },
    ],
  );
  const none = sheetRows(
    { ...tip, app: { name: 'Example Books', feeMinor: '0' } },
    fee,
    now,
  );
  assert.equal(
    none.find((r) => r.label === 'Example Books’s fee').value,
    'None on your tips',
  );
});

test('F7: a refunded tip through an app keeps nothing and says both fees were kept', () => {
  const app = {
    name: 'Example Books',
    feeMinor: '25000',
    reversal: {
      kind: 'refund',
      amountMinor: '475000',
      at: '2026-12-18T09:00:00.000Z',
    },
  };
  const detail = { ...tip, netMinor: '475000', supporterLabel: 'Tobi', app };
  assert.equal(sheetRows(detail, fee, now)[0].value, '₦0');
  assert.deepEqual(appReversalSlip(detail, { ...fee, minor: '25000' }), {
    tag: 'Refunded',
    tone: 'done',
    title: 'TipMe refunded Tobi ₦4,750 on 18 Dec',
    say: 'Your ₦4,750 went back to Tobi. TipMe kept its ₦250 fee and Example Books kept its ₦250, as with every refund.',
  });
});

test('F7: a chargeback takes the whole payment; the app’s part comes from its own earnings', () => {
  const app = {
    name: 'Example Books',
    feeMinor: '25000',
    reversal: {
      kind: 'chargeback',
      amountMinor: '525000',
      at: '2026-12-18T09:00:00.000Z',
    },
  };
  const detail = { ...tip, netMinor: '475000', supporterLabel: 'Tobi', app };
  assert.equal(sheetRows(detail, fee, now)[0].value, '₦0');
  assert.deepEqual(appReversalSlip(detail, fee), {
    tag: 'Taken back',
    tone: 'error',
    title: 'Tobi’s bank took the payment back',
    say: 'The bank took back the whole ₦5,250. Your ₦4,750 came out of your balance; Example Books’s ₦250 came out of its own earnings, not yours.',
  });
  assert.equal(appReversalSlip({ ...tip, app: null }, fee), null);
});
