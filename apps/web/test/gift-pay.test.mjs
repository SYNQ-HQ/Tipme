import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  emailUse,
  giftPayOf,
  payStateOf,
  withGiftToken,
} from '../src/lib/giving/gift-pay.ts';
import { startGiftAndLeave } from '../src/lib/giving/start-gift.ts';
import { createPayFlow } from '../src/lib/pay/pay-flow.ts';

// Paying a gift on TipMe's own page (28 Dec 2026). The rules are the tips' (pay-flow.test.mjs): here,
// only what a gift changes, and how its page is reached.

const GIFT = '0b0f7a52-6b0a-4a7e-9d33-0a6f2b1c9d11';
const VIEW = {
  status: 'pending',
  organisation: { name: 'Grace', slug: 'grace', logoPath: null },
  branch: null,
  category: 'Offering',
  currency: 'NGN',
  amountMinor: '600000',
  methods: ['card', 'bank_transfer'],
  now: new Date().toISOString(),
  payment: { open: false, ui: null, expiresAt: null },
  scriptUrl: 'https://partner.test/v1/script.js',
};
const refused = (status, code) => ({ ok: false, status, code });
const settle = async () => {
  for (let i = 0; i < 40; i++) await Promise.resolve();
};

async function flowOf({ open, view = VIEW, status = 'pending', flag = null }) {
  const went = [];
  const timers = [];
  const flow = createPayFlow({
    tipId: GIFT,
    receiptPath: `/gift/${GIFT}`,
    readPayment: async () => ({ ok: true, data: giftPayOf(view) }),
    openPayment: async () => open,
    readStatus: async () => ({ ok: true, data: { state: payStateOf(status) } }),
    loadScript: async () => ({
      initCheckout: () => new Promise(() => undefined),
    }),
    mountBank: async () => undefined,
    mountBoxes: async () => undefined,
    clearBoxes: () => undefined,
    go: (url) => went.push(url),
    replace: (url) => went.push(`replace:${url}`),
    online: () => true,
    readFlag: () => flag,
    writeFlag: () => undefined,
    now: () => Date.now(),
    setTimeout: (fn) => timers.push(fn),
    clearTimeout: () => undefined,
  });
  flow.start();
  await settle();
  return { flow, went, timers, stage: () => flow.get().stage };
}

test('a gift as the rules read it: only “successful” or given back is paid, and the total is the gift', () => {
  assert.equal(payStateOf('pending'), 'waiting');
  assert.equal(payStateOf('failed'), 'declined');
  assert.equal(payStateOf('successful'), 'paid');
  assert.equal(payStateOf('refunded'), 'paid');
  const gift = giftPayOf(VIEW);
  assert.equal(gift.totalMinor, '600000');
  assert.equal(gift.state, 'waiting');
  // Nothing about a fee or a refund reaches the page (owner, 28 Dec 2026).
  assert.equal('refundFeeMinor' in gift, false);
  assert.equal('status' in gift, false);
});

test('each refusal has its own screen', async () => {
  for (const [code, status, stage] of [
    ['GIVING_NOT_OPEN', 409, 'hold'],
    ['GIVING_COLLECTION_NOT_CHOSEN', 503, 'hold'],
    ['PAYMENT_START_REJECTED', 502, 'hold'],
    ['GIVING_NOT_TAKING_GIFTS', 409, 'closed'],
    ['GIVING_CATEGORY_NOT_FOUND', 404, 'closed'],
    ['GIVING_AMOUNT_TOO_SMALL', 400, 'closed'],
    ['GIVING_AMOUNT_TOO_LARGE', 400, 'closed'],
    ['GIFT_NOT_PAYABLE', 409, 'old'],
    ['NOT_FOUND', 404, 'key'],
    ['NETWORK', 0, 'net'],
  ])
    assert.equal(
      (await flowOf({ open: refused(status, code) })).stage(),
      stage,
      code,
    );
});

test('a gift already given says so, and one not paid is over', async () => {
  const open = refused(409, 'GIFT_NOT_PAYABLE');
  for (const [status, stage] of [
    ['successful', 'paid'],
    ['failed', 'old'],
  ])
    assert.equal(
      (await flowOf({ open, view: { ...VIEW, status } })).stage(),
      stage,
    );
});

test('accepted, it waits for our API’s word, then opens the gift’s own receipt', async () => {
  for (const [status, went] of [
    ['pending', []],
    ['successful', [`/gift/${GIFT}`]],
  ]) {
    const t = await flowOf({ status, flag: 'accepted' });
    assert.equal(t.stage(), 'confirming');
    for (const timer of t.timers.splice(0)) timer();
    await settle();
    assert.deepEqual(t.went, went);
  }
});

test('the partner’s own page is left for at once: a gift has nothing to say first', async () => {
  const { went, stage } = await flowOf({
    open: { ok: true, data: { ui: 'hosted', checkoutUrl: 'https://p.test/1' } },
  });
  assert.equal(stage(), 'fallback');
  assert.deepEqual(went, ['replace:https://p.test/1']);
});

test('the receipt’s token goes in the fragment only where the tab can’t keep it, only to this gift’s pages', () => {
  const page = { origin: 'https://tipme.example' };
  const denied = () => {
    throw new Error('denied');
  };
  const to = (url, kept) => withGiftToken(url, GIFT, 'secret', page, kept);
  const pay = `https://tipme.example/give/pay/${GIFT}`;
  assert.equal(
    to(pay, () => 'secret'),
    pay,
  );
  assert.equal(to(pay, denied), `${pay}#t=secret`);
  assert.equal(
    to(`/gift/${GIFT}`, () => null),
    `https://tipme.example/gift/${GIFT}#t=secret`,
  );
  for (const url of [
    `https://partner.example/give/pay/${GIFT}`,
    'https://tipme.example/give/pay/another',
    `https://tipme.example/pay/${GIFT}`,
    'https://tipme.example/mock-checkout/x',
  ])
    assert.equal(to(url, denied), url);
});

test('the email for the receipt waits in this tab for our page alone, and is in no address', async () => {
  const kept = new Map();
  const names = ['sessionStorage', 'location', 'fetch'];
  const before = names.map((name) =>
    Object.getOwnPropertyDescriptor(globalThis, name),
  );
  const put = (name, value) =>
    Object.defineProperty(globalThis, name, { value, configurable: true });
  const started = async (checkoutUrl, email) => {
    kept.clear();
    const went = [];
    put('sessionStorage', {
      getItem: (key) => kept.get(key) ?? null,
      setItem: (key, value) => void kept.set(key, value),
      removeItem: (key) => void kept.delete(key),
    });
    put('location', {
      origin: 'https://tipme.example',
      assign: (url) => went.push(url),
    });
    put('fetch', async () =>
      Response.json({
        data: { giftId: GIFT, receiptToken: 'secret', checkoutUrl },
      }),
    );
    const code = await startGiftAndLeave({ amountMinor: '600000', email });
    assert.equal(code, null);
    assert.equal(went.length, 1);
    assert.equal(went[0].includes('example.com'), false);
    return { went: went[0], email: kept.get(`tipme.email.${GIFT}`) };
  };
  try {
    const own = `https://tipme.example/give/pay/${GIFT}`;
    assert.deepEqual(await started(own, 'ngozi@example.com'), {
      went: own,
      email: 'ngozi@example.com',
    });
    assert.equal((await started(own, undefined)).email, undefined);
    // The partner's page: nothing new is kept, as before.
    for (const url of [
      'https://partner.example/pay/1',
      `https://partner.example/give/pay/${GIFT}`,
      'https://tipme.example/mock-checkout/x',
    ])
      assert.deepEqual(await started(url, 'ngozi@example.com'), {
        went: url,
        email: undefined,
      });
  } finally {
    names.forEach((name, index) => {
      if (before[index]) Object.defineProperty(globalThis, name, before[index]);
      else delete globalThis[name];
    });
  }
});

test('the page never names a fee or a refund, and never shouts', () => {
  const text = readFileSync(
    new URL('../src/components/pub/gift-pay-screens.tsx', import.meta.url),
    'utf8',
  );
  assert.doesNotMatch(text, /refund|\bfee\b/i);
  assert.doesNotMatch(text, /[a-z’]!/);
});

test('the giving page says the email is for the payment too, only where TipMe’s own page takes it', () => {
  assert.equal(emailUse(), 'We use it only to send your receipt.');
  assert.equal(emailUse(true), 'We use it for your payment and your receipt.');
});
