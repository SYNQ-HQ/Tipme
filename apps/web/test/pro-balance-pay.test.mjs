import assert from 'node:assert/strict';
import { register } from 'node:module';
import { afterEach, beforeEach, test } from 'node:test';

register('./tsx-alias-loader.mjs', import.meta.url);
const { payFromBalance: pay } = await import('../src/lib/pro-buy.ts');

// Pro paid from the balance (lib/pro-buy.ts): money leaves at once, so one key is kept until the
// server says what became of the payment. A new key after a lost answer would buy a second month.
// The try under way outlives a sheet, so each test ends with an answer that settles it.
const realFetch = globalThis.fetch;
const PRICE = '300000';
const FREE = { current: null, next: null };
const ON_PRO = { current: { endsAt: '2027-01-24T12:00:00.000Z' }, next: null };
const purchase = (status) => ({ purchaseId: 'p1', status });
const refusal = (status, code, more = {}) => ({
  status,
  body: { error: { code, message: code, ...more } },
});
const LOST = 'lost';

/** `answers` to each payment in turn; `plan` is what GET /v1/me/pro says (null: it can't be read). */
let answers;
let plan;
let keys;
beforeEach(() => {
  keys = [];
  plan = { ...FREE, openPurchase: null };
  globalThis.fetch = async (url, init) => {
    const reply = (status, body) =>
      new Response(JSON.stringify(body), { status });
    if (init.method !== 'POST')
      return plan
        ? reply(200, { data: plan })
        : reply(400, { error: { code: 'NO' } });
    keys.push(init.headers['idempotency-key']);
    const answer = answers.shift();
    if (answer === LOST) throw new TypeError('fetch failed');
    return answer.body
      ? reply(answer.status, answer.body)
      : reply(201, { data: answer });
  };
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

const MAY_HAVE_GONE = /couldn’t confirm this payment. It may have gone through/;
const sameKey = () => assert.equal(new Set(keys).size, 1);

test('a lost answer and a server error keep the key, and say it may have gone through', async () => {
  answers = [LOST, refusal(500, 'INTERNAL_ERROR'), purchase('PAID')];
  for (let n = 0; n < 2; n++) {
    const said = await pay(PRICE, FREE);
    assert.equal(said.ok, false);
    assert.equal(said.unsure, true);
    assert.match(said.message, MAY_HAVE_GONE);
    assert.doesNotMatch(said.message, /nothing|try again/i);
  }
  assert.equal((await pay(PRICE, FREE)).purchase.status, 'PAID');
  sameKey();
});

test('the plan read after a lost answer settles it: bought, or still being paid', async () => {
  answers = [LOST, LOST, purchase('PAID')];
  plan = { ...ON_PRO, openPurchase: null };
  assert.deepEqual(await pay(PRICE, FREE), {
    ok: true,
    purchase: { status: 'PAID', purchaseId: null },
  });
  // Paying for the month after is a new payment.
  plan = { ...ON_PRO, openPurchase: purchase('COLLECTING') };
  assert.deepEqual(await pay(PRICE, ON_PRO), {
    ok: true,
    purchase: purchase('COLLECTING'),
  });
  await pay(PRICE, ON_PRO);
  assert.equal(new Set(keys).size, 3);
});

test('a plan that can’t be read leaves it unknown; one that shows the month later starts afresh', async () => {
  answers = [LOST, purchase('PAID')];
  plan = null;
  assert.match((await pay(PRICE, FREE)).message, MAY_HAVE_GONE);
  await pay(PRICE, ON_PRO);
  assert.notEqual(keys[0], keys[1]);
});

test('signed out or too many tries never makes an unsure payment sound refused, nor drops its key', async () => {
  answers = [
    LOST,
    refusal(401, 'UNAUTHENTICATED'),
    refusal(429, 'RATE_LIMITED'),
    purchase('PAID'),
  ];
  for (let n = 0; n < 3; n++)
    assert.match((await pay(PRICE, FREE)).message, MAY_HAVE_GONE);
  await pay(PRICE, FREE);
  sameKey();
});

test('a wrong PIN records nothing: the right one pays under the same key', async () => {
  answers = [
    refusal(400, 'WITHDRAWAL_PIN_WRONG', { triesLeft: 4 }),
    purchase('PAID'),
  ];
  const wrong = await pay(PRICE, FREE, '1111');
  assert.deepEqual(wrong.pin, { code: 'WITHDRAWAL_PIN_WRONG', triesLeft: 4 });
  assert.equal((await pay(PRICE, FREE, '4826')).ok, true);
  sameKey();
});

test('a definite refusal ends the try, even one answered 503', async () => {
  const codes = [
    [409, 'INSUFFICIENT_BALANCE'],
    [409, 'PRO_BALANCE_REFUSED'],
    [409, 'PRO_PRICE_CHANGED'],
    [503, 'PAYOUT_PROVIDER_UNAVAILABLE'],
  ];
  answers = [...codes.map((c) => refusal(...c)), purchase('FAILED')];
  for (const [, code] of codes) {
    const said = await pay(PRICE, FREE);
    assert.equal(said.unsure, undefined, code);
    assert.equal(Boolean(said.priceChanged), code === 'PRO_PRICE_CHANGED');
  }
  await pay(PRICE, FREE);
  assert.equal(new Set(keys).size, 5);
});

test('the price changed after a lost answer: the kept key can’t wedge the person', async () => {
  answers = [
    LOST,
    refusal(409, 'IDEMPOTENCY_CONFLICT'),
    refusal(409, 'IDEMPOTENCY_CONFLICT'),
    purchase('PAID'),
  ];
  await pay(PRICE, FREE);
  // Recorded at the old price, and the plan can't be read: still unknown.
  plan = null;
  assert.match((await pay('350000', FREE)).message, MAY_HAVE_GONE);
  // The plan shows no month and nothing open: that payment is over, so the next is a new one.
  plan = { ...FREE, openPurchase: null };
  const said = await pay('350000', FREE);
  assert.equal(said.priceChanged, true);
  assert.match(said.message, /didn’t buy a month/);
  assert.equal((await pay('350000', FREE)).ok, true);
  assert.equal(new Set(keys.slice(0, 3)).size, 1);
  assert.notEqual(keys[3], keys[0]);
});
