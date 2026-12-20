import assert from 'node:assert/strict';
import { test } from 'node:test';
import { appFeeMinorOf, priceAppFee } from '../dist/index.js';

// Public API step 9 (plan Task 3): pricing an app's fee on a tip. Test-only cap (1234 bps) and card
// rate (150 bps): the real ones are open money items, set in Ops.

const TIP = 500000n; // ₦5,000
const CAP = 1234n; // 12.34%: obviously a test value
const pct = (bps) => ({ kind: 'percent', bps });
const fixed = (naira) => ({ kind: 'fixed', amount: String(naira * 100) });
const NONE = { kind: 'none' };
const price = (o) =>
  priceAppFee({
    tipMinor: TIP,
    setting: o.setting,
    allowed: o.allowed ?? o.setting,
    asked: o.asked ?? null,
    capBps: o.capBps ?? CAP,
    processing: { payer: o.payer ?? 'app', rateBps: o.rateBps ?? 150n },
    ...(o.atPay ? { atPay: true } : {}),
  });

test('a fee setting in kobo on a tip: percent half up, fixed as is', () => {
  assert.equal(appFeeMinorOf(pct(500), TIP), 25000n);
  assert.equal(appFeeMinorOf(pct(250), 333n), 8n); // 8.325 → 8
  assert.equal(appFeeMinorOf(pct(250), 334n), 8n); // 8.35 → 8 (half up at .5 only)
  assert.equal(appFeeMinorOf(pct(250), 340n), 9n); // 8.5 → 9
  assert.equal(appFeeMinorOf(fixed(100), TIP), 10000n);
  assert.equal(appFeeMinorOf(NONE, TIP), 0n);
});

test('the table: percent, fixed, over the cap, asked, payer app or TipMe', () => {
  const rows = [
    // [what, input, fee, processing]
    ['percent 5%', { setting: pct(500) }, 25000n, 375n],
    ['fixed ₦100', { setting: fixed(100) }, 10000n, 150n],
    // ₦1,000 fixed on ₦5,000 is 20%: cut to the cap, 12.34% = ₦617.
    ['fixed above the cap', { setting: fixed(1000) }, 61700n, 926n],
    ['percent above the cap', { setting: pct(2000) }, 61700n, 926n],
    [
      'asked below the setting',
      { setting: pct(500), asked: pct(300) },
      15000n,
      225n,
    ],
    [
      'allowed lower than the setting',
      { setting: pct(700), allowed: pct(500) },
      25000n,
      375n,
    ],
    ['allowed none', { setting: pct(700), allowed: NONE }, 0n, 0n],
    ['setting none', { setting: NONE, allowed: pct(500) }, 0n, 0n],
    // TipMe pays processing: still computed and returned, so the posting knows its cost.
    ['payer TipMe', { setting: pct(500), payer: 'tipme' }, 25000n, 375n],
  ];
  for (const [what, input, fee, processing] of rows) {
    const result = price(input);
    assert.deepEqual(
      result,
      {
        feeMinor: fee,
        processingMinor: processing,
        payer: input.payer ?? 'app',
      },
      what,
    );
  }
});

test('an asked fee above the setting, the allowed fee or the cap is refused', () => {
  for (const [what, input] of [
    ['above the setting', { setting: pct(500), asked: pct(600) }],
    [
      'above the allowed',
      { setting: pct(700), allowed: pct(500), asked: pct(600) },
    ],
    ['above the cap', { setting: pct(5000), asked: pct(2000) }],
    ['fixed above the cap', { setting: fixed(1000), asked: fixed(1000) }],
    ['setting none', { setting: NONE, asked: pct(100) }],
  ])
    assert.deepEqual(price(input), { refused: 'APP_FEE_TOO_HIGH' }, what);
  // Exactly at every limit is fine.
  assert.equal(price({ setting: pct(500), asked: pct(500) }).feeMinor, 25000n);
});

test('processing never takes more than the fee; a zero fee has none', () => {
  const result = price({ setting: fixed(0.01), rateBps: 10000n });
  assert.equal(result.feeMinor, 1n);
  assert.equal(result.processingMinor, 1n);
  assert.throws(() => price({ setting: pct(500), capBps: 0n }), RangeError);
  assert.throws(() => price({ setting: pct(500), rateBps: -1n }), RangeError);
});

test('at Pay an asked fee is never refused: it is cut to the setting, allowed fee and cap now', () => {
  assert.equal(
    price({ setting: pct(500), asked: pct(600), atPay: true }).feeMinor,
    25000n,
  );
  assert.equal(
    price({ setting: pct(5000), asked: pct(2000), atPay: true }).feeMinor,
    61700n,
  );
  // The cap dropped to 1% after the checkout asked 3%: priced at the new cap.
  assert.equal(
    price({ setting: pct(500), asked: pct(300), capBps: 100n, atPay: true })
      .feeMinor,
    5000n,
  );
  assert.equal(
    price({ setting: pct(500), asked: pct(300), atPay: true }).feeMinor,
    15000n,
  );
  assert.equal(
    price({ setting: NONE, asked: pct(300), atPay: true }).feeMinor,
    0n,
  );
});
