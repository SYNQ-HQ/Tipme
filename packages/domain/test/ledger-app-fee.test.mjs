import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildAppShortfallRepayPosting,
  buildCollectTransferPosting,
  buildCollectPaymentPosting,
  buildDisputeLossPosting,
  buildPaymentPosting,
  buildPayoutPosting,
  buildRefundReversalPosting,
  buildReversalPosting,
  buildUserPayoutFeePosting,
  buildUserPayoutFeeRefundPosting,
  isBalanced,
  priceTip,
} from '../dist/index.js';

// Public API step 9 (plan Task 3, Review Focus 2): the app fee in the payment posting. The person's
// lines never change because of an app fee.

const APP = 'app-1';
const sum = (lines, account, side) =>
  lines
    .filter((l) => l.account === account && l.side === side)
    .reduce((t, l) => t + l.amountMinor, 0n);
const withoutApp = (lines) =>
  lines.filter(
    (l) =>
      !l.oauthAppId &&
      !['app_payable', 'platform_clearing', 'provider_fee_recovered'].includes(
        l.account,
      ),
  );

const input = (tip, o = {}) => {
  const q = o.feeFree
    ? priceTip(tip, undefined, { feeFree: true })
    : priceTip(tip, undefined, { shareBps: o.shareBps ?? 500n });
  return {
    grossMinor: tip + (o.appFee?.feeMinor ?? 0n),
    platformFeeMinor: q.platformFeeMinor,
    quotedProviderFeeMinor: q.providerFeeMinor,
    actualProviderFeeMinor: o.actual ?? q.providerFeeMinor,
    recipientNetMinor: q.recipientNetMinor,
    profileId: 'p1',
    // A business share is at most half the net (SHARE_CAP_BPS).
    ...(o.share
      ? {
          businessShare: {
            businessId: 'b1',
            amountMinor:
              o.share < q.recipientNetMinor / 2n
                ? o.share
                : q.recipientNetMinor / 4n,
          },
        }
      : {}),
    ...(o.appFee ? { appFee: o.appFee } : {}),
  };
};

test('every mix balances and the person’s lines equal the same tip without a fee', () => {
  const fees = [
    { oauthAppId: APP, feeMinor: 25000n, processingMinor: 375n },
    { oauthAppId: APP, feeMinor: 10000n, processingMinor: 0n }, // TipMe pays processing
    { oauthAppId: APP, feeMinor: 1n, processingMinor: 1n },
  ];
  const mixes = [
    {},
    { feeFree: true },
    { share: 100000n },
    { shareBps: 250n }, // a custom rate
    { actual: 20000n }, // an international card: actual fee above the quote
    { actual: 0n }, // bank transfer
    { share: 50000n, actual: 30000n },
  ];
  for (const tip of [200000n, 500000n, 2500000n])
    for (const mix of mixes)
      for (const appFee of fees) {
        const plain = buildCollectPaymentPosting(input(tip, mix));
        const lines = buildCollectPaymentPosting(
          input(tip, { ...mix, appFee }),
        );
        const what = `${tip} ${JSON.stringify(mix, (_, v) => (typeof v === 'bigint' ? String(v) : v))} ${appFee.feeMinor}`;
        assert.ok(isBalanced(lines), what);
        assert.deepEqual(withoutApp(lines), withoutApp(plain), what);
        assert.equal(
          sum(lines, 'app_payable', 'credit'),
          appFee.feeMinor - appFee.processingMinor,
          what,
        );
        for (const l of lines.filter((x) => x.account === 'app_payable'))
          assert.equal(l.oauthAppId, APP, what);
        // Owner, 21 Dec 2026: the app's part is held for the app (as a share is), and only the
        // processing it pays stays with TipMe's own line.
        assert.deepEqual(
          lines.filter(
            (l) => l.account === 'held_for_recipients' && l.oauthAppId,
          ),
          appFee.feeMinor - appFee.processingMinor > 0n
            ? [
                {
                  account: 'held_for_recipients',
                  side: 'debit',
                  amountMinor: appFee.feeMinor - appFee.processingMinor,
                  oauthAppId: APP,
                },
              ]
            : [],
          what,
        );
        const clearing = (ls) =>
          sum(ls, 'platform_clearing', 'debit') -
          sum(ls, 'platform_clearing', 'credit');
        assert.equal(
          clearing(lines) - clearing(plain),
          appFee.processingMinor,
          what,
        );
        assert.equal(
          sum(lines, 'provider_fee_recovered', 'credit') -
            sum(plain, 'provider_fee_recovered', 'credit'),
          appFee.processingMinor,
          what,
        );
      }
});

test('the gross must be tip + fee; a direct tip can never carry an app fee', () => {
  const appFee = { oauthAppId: APP, feeMinor: 25000n, processingMinor: 375n };
  const bad = { ...input(500000n, { appFee }), grossMinor: 500000n };
  assert.throws(() => buildCollectPaymentPosting(bad), RangeError);
  assert.throws(
    () =>
      buildCollectPaymentPosting(
        input(500000n, { appFee: { ...appFee, processingMinor: 25001n } }),
      ),
    RangeError,
  );
  assert.throws(
    () =>
      buildCollectPaymentPosting(
        input(500000n, { appFee: { ...appFee, oauthAppId: '' } }),
      ),
    RangeError,
  );
  assert.throws(
    () => buildPaymentPosting(input(500000n, { appFee })),
    RangeError,
  );
});

test('a staff refund takes nothing from app_payable; a chargeback of half the gross takes half', () => {
  const appFee = { oauthAppId: APP, feeMinor: 25000n, processingMinor: 375n };
  const lines = buildCollectPaymentPosting(input(500000n, { appFee }));
  const refund = buildRefundReversalPosting(lines, { refundedMinor: 475000n });
  assert.equal(sum(refund.lines, 'app_payable', 'debit'), 0n);
  // A chargeback reverses every credit line in proportion (as a direct tip's does).
  const credits = lines.filter((l) => l.side === 'credit');
  const total = credits.reduce((t, l) => t + l.amountMinor, 0n);
  const balancedCredits = [
    { account: 'provider_clearing', side: 'debit', amountMinor: total },
    ...credits,
  ];
  const back = buildReversalPosting(balancedCredits, {
    refundedMinor: total / 2n,
  });
  assert.ok(isBalanced(back));
  assert.equal(sum(back, 'app_payable', 'debit'), (25000n - 375n) / 2n);
  const whole = buildReversalPosting(balancedCredits, { refundedMinor: total });
  assert.equal(sum(whole, 'app_payable', 'debit'), 25000n - 375n);
  assert.equal(whole.find((l) => l.account === 'app_payable').oauthAppId, APP);
});

test('App earnings pay out from app_payable only, with the ₦50 fee and its refund', () => {
  const payout = buildPayoutPosting({ amountMinor: 1995000n, oauthAppId: APP });
  assert.deepEqual(payout[0], {
    account: 'app_payable',
    side: 'debit',
    amountMinor: 1995000n,
    oauthAppId: APP,
  });
  assert.ok(isBalanced(payout));
  const fee = buildUserPayoutFeePosting({ feeMinor: 5000n, oauthAppId: APP });
  assert.equal(fee[0].account, 'app_payable');
  const back = buildUserPayoutFeeRefundPosting({
    feeMinor: 5000n,
    oauthAppId: APP,
  });
  assert.equal(back[0].account, 'app_payable');
  assert.equal(back[0].side, 'credit');
  assert.throws(
    () =>
      buildPayoutPosting({ amountMinor: 1n, oauthAppId: APP, profileId: 'p1' }),
    RangeError,
  );
  // Owner, 21 Dec 2026: the fee moves to the owner's account like a tip's share, held for the app.
  const moved = buildCollectTransferPosting({
    amountMinor: 2000000n,
    oauthAppId: APP,
  });
  assert.deepEqual(moved, [
    { account: 'provider_clearing', side: 'debit', amountMinor: 2000000n },
    {
      account: 'held_for_recipients',
      side: 'credit',
      amountMinor: 2000000n,
      oauthAppId: APP,
    },
  ]);
});

test('a lost dispute takes the app’s part from app_payable; TipMe absorbs only the rest', () => {
  const lines = buildDisputeLossPosting({
    disputedMinor: 525000n,
    recovered: [{ amountMinor: 450000n, profileId: 'p-1' }],
    app: { oauthAppId: APP, amountMinor: 24625n },
  });
  assert.ok(isBalanced(lines));
  assert.equal(sum(lines, 'app_payable', 'debit'), 24625n);
  assert.equal(lines.find((l) => l.account === 'app_payable').oauthAppId, APP);
  assert.equal(
    sum(lines, 'dispute_loss_expense', 'debit'),
    525000n - 450000n - 24625n,
  );
  // Nothing of the app's part was held (it was withdrawn): TipMe paid it, and the app owes it.
  assert.equal(sum(lines, 'platform_clearing', 'credit'), 525000n - 450000n);
  // Held for the app (never sent, or taken back by a `back` transfer): it comes out of held money.
  const held = buildDisputeLossPosting({
    disputedMinor: 525000n,
    recovered: [{ amountMinor: 450000n, profileId: 'p-1' }],
    app: { oauthAppId: APP, amountMinor: 24625n, heldMinor: 20000n },
  });
  assert.ok(isBalanced(held));
  assert.deepEqual(
    held.filter((l) => l.oauthAppId),
    [
      {
        account: 'app_payable',
        side: 'debit',
        amountMinor: 24625n,
        oauthAppId: APP,
      },
      {
        account: 'held_for_recipients',
        side: 'credit',
        amountMinor: 20000n,
        oauthAppId: APP,
      },
    ],
  );
  assert.equal(
    sum(held, 'platform_clearing', 'credit'),
    525000n - 450000n - 20000n,
  );
  // Without an app the posting is exactly as before.
  const plain = buildDisputeLossPosting({
    disputedMinor: 525000n,
    recovered: [{ amountMinor: 450000n, profileId: 'p-1' }],
  });
  assert.equal(sum(plain, 'app_payable', 'debit'), 0n);
  assert.equal(sum(plain, 'dispute_loss_expense', 'debit'), 75000n);
  // Never more than the disputed amount, all parts together.
  assert.throws(
    () =>
      buildDisputeLossPosting({
        disputedMinor: 100n,
        recovered: [{ amountMinor: 90n, profileId: 'p-1' }],
        app: { oauthAppId: APP, amountMinor: 11n },
      }),
    RangeError,
  );
  assert.throws(
    () =>
      buildDisputeLossPosting({
        disputedMinor: 100n,
        recovered: [],
        app: { oauthAppId: '', amountMinor: 10n },
      }),
    RangeError,
  );
});

// Review I-9: a later fee held for the app repays what TipMe covered of a lost dispute, out of the
// app's held money into TipMe's own; app_payable is untouched (the fee's credit already counts).
test('a repaid shortfall moves the app’s held money back to TipMe’s own', () => {
  const lines = buildAppShortfallRepayPosting({
    oauthAppId: APP,
    amountMinor: 24_500n,
  });
  assert.ok(isBalanced(lines));
  assert.deepEqual(lines, [
    {
      account: 'held_for_recipients',
      side: 'credit',
      amountMinor: 24_500n,
      oauthAppId: APP,
    },
    { account: 'platform_clearing', side: 'debit', amountMinor: 24_500n },
  ]);
  assert.equal(
    lines.some((l) => l.account === 'app_payable'),
    false,
  );
  assert.throws(() =>
    buildAppShortfallRepayPosting({ oauthAppId: APP, amountMinor: 0n }),
  );
});
