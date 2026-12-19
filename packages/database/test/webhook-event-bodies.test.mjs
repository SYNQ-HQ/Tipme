import assert from 'node:assert/strict';
import { test } from 'node:test';
import { publicApiEventSchema } from '@tipme/contracts';
import {
  eventCheckout,
  publicEvent,
  publicLiveCheckout,
  publicLiveTip,
  publicPayout,
  publicTestCheckout,
  publicTestTip,
  renderLiveEvents,
  renderTestEvents,
  webhookPingEvent,
} from '../dist/index.js';

// The webhook body contract (owner, 18 Dec 2026: "let's fix both"): each delivery carries the event
// exactly as `GET /v1/events/{id}` shows it, object included, rendered by the one shared view. One
// body per type, written out in full, so any change to a body's fields or their order shows here.

const WEB = 'https://usetipme.xyz';
const AT = new Date('2026-12-18T09:00:00.000Z');
const PAID = new Date('2026-12-18T09:05:00.000Z');
const id = (prefix, n) => `${prefix}_${String(n).repeat(24)}`;

const liveTip = (extra = {}) => ({
  uuid: 'internal',
  publicId: id('tip', 1),
  status: 'paid',
  handle: 'ada',
  amountMinor: 500_000n,
  feeMinor: 25_000n,
  shareMinor: 0n,
  netMinor: 475_000n,
  supporterName: 'Bola',
  message: 'A private note',
  keyPublicId: null,
  checkoutPublicId: null,
  tag: null,
  createdAt: AT,
  paidAt: PAID,
  ...extra,
});
const testTip = {
  publicId: id('tip', 2),
  handle: 'ada',
  amountMinor: 500_000n,
  feeMinor: 25_000n,
  netMinor: 475_000n,
  supporterName: 'Bola',
  message: 'A private note',
  keyPublicId: id('key', 3),
  checkoutPublicId: id('chk', 4),
  createdAt: AT,
};
const payout = (status, paidAt) => ({
  uuid: 'internal',
  publicId: id('po', 5),
  status,
  amountMinor: 1_000_000n,
  feeMinor: 5_000n,
  createdAt: AT,
  paidAt,
});
const checkout = (status, extra = {}) => ({
  uuid: 'internal',
  publicId: id('chk', 6),
  userId: 'internal',
  keyUuid: 'internal',
  handle: 'ada',
  displayName: 'Ada',
  avatarPath: null,
  amountMinor: 500_000n,
  currency: 'NGN',
  supporterName: 'Bola',
  message: 'A private note',
  returnUrl: 'https://shop.example.com/done',
  metadata: { order: '42' },
  status,
  quoteId: null,
  tipPublicId: status === 'paid' ? id('tip', 7) : null,
  receiptTipId: null,
  expiresAt: PAID,
  decidedAt: null,
  createdAt: AT,
  ...extra,
});
const event = (type) => ({ publicId: id('evt', 8), type, createdAt: PAID });

const tipObject = (status) => ({
  object: 'tip',
  id: id('tip', 1),
  mode: 'live',
  status,
  page: 'ada',
  amount: '500000',
  fee: '25000',
  business_share: '0',
  net: '475000',
  currency: 'NGN',
  supporter_name: 'Bola',
  source: 'tipme',
  tag: null,
  key: null,
  checkout: null,
  created_at: '2026-12-18T09:00:00.000Z',
  paid_at: '2026-12-18T09:05:00.000Z',
});
const payoutObject = (status, paidAt) => ({
  object: 'payout',
  id: id('po', 5),
  mode: 'live',
  status,
  amount: '1000000',
  fee: '5000',
  currency: 'NGN',
  created_at: '2026-12-18T09:00:00.000Z',
  paid_at: paidAt,
});
const checkoutObject = (mode, status) => ({
  object: 'checkout',
  id: id('chk', 6),
  mode,
  status,
  page: 'ada',
  amount: '500000',
  currency: 'NGN',
  supporter_name: 'Bola',
  message: null,
  return_url: 'https://shop.example.com/done',
  metadata: { order: '42' },
  url: `${WEB}/${mode === 'live' ? 'checkout' : 'test-checkout'}/${id('chk', 6)}`,
  expires_at: '2026-12-18T09:05:00.000Z',
  created_at: '2026-12-18T09:00:00.000Z',
  tip: status === 'paid' ? id('tip', 7) : null,
});
const envelope = (mode, type, object) => ({
  object: 'event',
  id: id('evt', 8),
  mode,
  type,
  created_at: '2026-12-18T09:05:00.000Z',
  data: { object },
});

const cases = [
  [
    'live tip.paid',
    publicEvent(event('tip.paid'), 'live', publicLiveTip(liveTip(), false)),
    envelope('live', 'tip.paid', tipObject('paid')),
  ],
  [
    'live tip.refunded',
    publicEvent(
      event('tip.refunded'),
      'live',
      publicLiveTip(liveTip({ status: 'refunded' }), false),
    ),
    envelope('live', 'tip.refunded', tipObject('refunded')),
  ],
  [
    'live tip.reversed',
    publicEvent(
      event('tip.reversed'),
      'live',
      publicLiveTip(liveTip({ status: 'reversed' }), false),
    ),
    envelope('live', 'tip.reversed', tipObject('reversed')),
  ],
  [
    'live payout.paid',
    publicEvent(
      event('payout.paid'),
      'live',
      publicPayout(payout('paid', PAID)),
    ),
    envelope(
      'live',
      'payout.paid',
      payoutObject('paid', '2026-12-18T09:05:00.000Z'),
    ),
  ],
  [
    'live payout.failed',
    publicEvent(
      event('payout.failed'),
      'live',
      publicPayout(payout('failed', null)),
    ),
    envelope('live', 'payout.failed', payoutObject('failed', null)),
  ],
  [
    'live checkout.paid',
    publicEvent(
      event('checkout.paid'),
      'live',
      eventCheckout(publicLiveCheckout(checkout('paid'), WEB), false),
    ),
    envelope('live', 'checkout.paid', checkoutObject('live', 'paid')),
  ],
  [
    'live checkout.expired',
    publicEvent(
      event('checkout.expired'),
      'live',
      eventCheckout(publicLiveCheckout(checkout('expired'), WEB), false),
    ),
    envelope('live', 'checkout.expired', checkoutObject('live', 'expired')),
  ],
  [
    'test tip.paid',
    publicEvent(event('tip.paid'), 'test', publicTestTip(testTip, false)),
    envelope('test', 'tip.paid', {
      object: 'tip',
      id: id('tip', 2),
      mode: 'test',
      status: 'paid',
      page: 'ada',
      amount: '500000',
      fee: '25000',
      business_share: '0',
      net: '475000',
      currency: 'NGN',
      supporter_name: 'Bola',
      source: 'api_key',
      tag: null,
      key: id('key', 3),
      checkout: id('chk', 4),
      created_at: '2026-12-18T09:00:00.000Z',
      paid_at: '2026-12-18T09:00:00.000Z',
    }),
  ],
  [
    'test checkout.paid',
    publicEvent(
      event('checkout.paid'),
      'test',
      eventCheckout(publicTestCheckout(checkout('paid'), WEB), false),
    ),
    envelope('test', 'checkout.paid', checkoutObject('test', 'paid')),
  ],
  [
    'test checkout.expired',
    publicEvent(
      event('checkout.expired'),
      'test',
      eventCheckout(publicTestCheckout(checkout('expired'), WEB), false),
    ),
    envelope('test', 'checkout.expired', checkoutObject('test', 'expired')),
  ],
];

for (const [name, rendered, expected] of cases)
  test(`the ${name} body, field for field and in order`, () => {
    const body = JSON.stringify(rendered);
    assert.equal(body, JSON.stringify(expected));
    assert.deepEqual(publicApiEventSchema.parse(JSON.parse(body)), expected);
    // No message (the object's own, or a checkout's), and never an email or phone.
    assert.doesNotMatch(body, /private note|email|phone/i);
    assert.equal('message' in rendered.data.object, name.includes('checkout'));
  });

test('a ping carries no object: data.object is null, in the same envelope', () => {
  const body = JSON.stringify(
    webhookPingEvent({ publicId: id('evt', 9), createdAt: PAID }),
  );
  assert.equal(
    body,
    JSON.stringify({
      object: 'event',
      id: id('evt', 9),
      mode: 'test',
      type: 'ping',
      created_at: '2026-12-18T09:05:00.000Z',
      data: { object: null },
    }),
  );
});

// Review m3 (PR #547): the fan-out passes one transaction client, and pg warns (and pg@9 will throw)
// when a second query starts on a client before the first ends. So the reads run one after another.
// A stand-in database answers every query builder with no rows after a short wait and counts how
// many are in flight at once.
function oneClient() {
  let inFlight = 0;
  let most = 0;
  let queries = 0;
  const chain = new Proxy(function () {}, {
    get(_target, prop) {
      if (prop === 'then')
        return (resolve, reject) => {
          queries += 1;
          inFlight += 1;
          most = Math.max(most, inFlight);
          setTimeout(() => {
            inFlight -= 1;
            resolve([]);
          }, 5);
          void reject;
        };
      return () => chain;
    },
    apply: () => chain,
  });
  return { db: chain, stats: () => ({ most, queries }) };
}

test('live event bodies read tips, payouts and checkouts one query at a time', async () => {
  const { db, stats } = oneClient();
  const at = AT;
  const events = [
    {
      publicId: id('evt', 1),
      type: 'tip.paid',
      tipId: 't',
      payoutId: null,
      checkoutId: null,
      createdAt: at,
    },
    {
      publicId: id('evt', 2),
      type: 'payout.paid',
      tipId: null,
      payoutId: 'p',
      checkoutId: null,
      createdAt: at,
    },
    {
      publicId: id('evt', 3),
      type: 'checkout.paid',
      tipId: null,
      payoutId: null,
      checkoutId: 'c',
      createdAt: at,
    },
  ];
  const bodies = await renderLiveEvents(db, 'user', events, {
    withMessages: false,
    webOrigin: WEB,
  });
  assert.deepEqual(bodies, [null, null, null]);
  assert.ok(stats().queries >= 3, String(stats().queries));
  assert.equal(stats().most, 1);
});

test('test event bodies read tips and checkouts one query at a time', async () => {
  const { db, stats } = oneClient();
  const events = [
    {
      publicId: id('evt', 4),
      type: 'tip.paid',
      objectId: id('tip', 2),
      createdAt: AT,
    },
    {
      publicId: id('evt', 5),
      type: 'checkout.paid',
      objectId: id('chk', 6),
      createdAt: AT,
    },
  ];
  const bodies = await renderTestEvents(db, 'user', events, {
    withMessages: false,
    webOrigin: WEB,
  });
  assert.deepEqual(bodies, [null, null]);
  assert.ok(stats().queries >= 2, String(stats().queries));
  assert.equal(stats().most, 1);
});
