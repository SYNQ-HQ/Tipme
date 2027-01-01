import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  amountMatches,
  createPayFlow,
  isEmail,
  untilOf,
} from '../src/lib/pay/pay-flow.ts';

// The state machine behind /pay/<tip> (spec 2026-12-22-own-checkout-design): every rule about money
// and about never paying twice, with a pretend partner, API and clock.

const T0 = Date.parse('2026-12-22T10:00:00Z');
const RECEIPT = '/tip/tip-1';
const DECLINED = {
  error: { message: 'Your bank or wallet provider declined this payment.' },
};
const DETAILS = {
  type: 'bank_transfer',
  bank: 'Example Bank',
  accountNumber: '0000000000',
  accountName: 'Example account name',
  amount: '5000.000000000000000000',
  currency: 'NGN',
  expiresAt: '2026-12-22T10:30:00.000',
};
const VIEW = {
  state: 'waiting',
  recipient: { handle: 'ada', displayName: 'Ada' },
  currency: 'NGN',
  amountMinor: '500000',
  totalMinor: '500000',
  supporterLabel: null,
  methods: ['bank_transfer', 'card'],
  now: new Date(T0).toISOString(),
  payment: { open: false, ui: null, expiresAt: null },
  scriptUrl: 'https://partner.test/v1/script.js',
};
const ok = (data) => ({ ok: true, data });
const refused = (status, code) => ({ ok: false, status, code });
const NETWORK = refused(0, 'NETWORK');
const settle = async () => {
  for (let i = 0; i < 40; i++) await Promise.resolve();
};

/** A partner checkout that does what it is told: `confirm` and `cancel` answer from the test. */
function partner(options = {}) {
  const handlers = {};
  const calls = [];
  const checkout = {
    calls,
    email: options.email ?? null,
    instructions: options.instructions ?? null,
    on: (type, handler) => (handlers[type] ??= []).push(handler),
    emit(type, detail = {}) {
      for (const handler of handlers[type] ?? []) handler(detail);
    },
    updateCurrency: async (c) => void calls.push(`currency:${c}`),
    updatePaymentMethod: async (m) => void calls.push(`method:${m}`),
    updateEmail: async (email) => {
      calls.push('email');
      if (options.badEmail) throw new Error('invalid email');
      checkout.email = email;
    },
    confirm: () => {
      calls.push('confirm');
      return new Promise((resolve, reject) => {
        checkout.answer = resolve;
        checkout.fail = reject;
      });
    },
    cancelPayment: async () => {
      calls.push('cancel');
      if (options.cancel instanceof Error) throw options.cancel;
      return 'cancel' in options ? options.cancel : true;
    },
  };
  return checkout;
}

function setup(o = {}) {
  let now = o.now ?? T0;
  let timers = [];
  const asked = [];
  const went = [];
  const answers = {
    view: o.view ?? ok(VIEW),
    open:
      o.open ??
      ok({ ui: 'embedded', clientSecret: 'secret-1', expiresAt: null }),
    status: o.status ?? ok({ state: 'waiting' }),
  };
  const next = (name, ...args) => {
    const answer = answers[name];
    return typeof answer === 'function' ? answer(...args) : answer;
  };
  const checkout = o.checkout ?? partner(o.partner);
  const flags = { value: o.flag ?? null };
  const flow = createPayFlow({
    tipId: 'tip-1',
    waits: o.waits,
    readPayment: async () => {
      asked.push('view');
      return next('view');
    },
    openPayment: async (ui) => {
      asked.push(`open:${ui}`);
      return next('open', ui);
    },
    readStatus: async () => {
      asked.push('status');
      return next('status');
    },
    loadScript: async (url) => {
      asked.push(`script:${url}`);
      if (o.script) return o.script();
      return {
        initCheckout: async (secret) => {
          asked.push(`init:${secret}`);
          return o.init ? o.init() : checkout;
        },
      };
    },
    mountBank: async () => void asked.push('bank'),
    mountBoxes: async (_, one) => void asked.push(one ? 'one box' : 'boxes'),
    clearBoxes: () => void asked.push('clear'),
    go: (url) => went.push(url),
    replace: (url) => went.push(`replace:${url}`),
    online: () => o.online?.() ?? true,
    readFlag: () => flags.value,
    writeFlag: (value) => (flags.value = value),
    now: () => now,
    setTimeout: (fn, ms) => {
      const timer = { fn, at: now + ms };
      timers.push(timer);
      return timer;
    },
    clearTimeout: (timer) => (timers = timers.filter((t) => t !== timer)),
  });
  return {
    flow,
    checkout,
    asked,
    went,
    answers,
    flags,
    stage: () => flow.get().stage,
    async advance(ms) {
      const until = now + ms;
      for (;;) {
        const due = timers
          .filter((t) => t.at <= until)
          .sort((a, b) => a.at - b.at)[0];
        if (!due) break;
        now = due.at;
        timers = timers.filter((t) => t !== due);
        due.fn();
        await settle();
      }
      now = until;
      await settle();
    },
  };
}
async function ready(o) {
  const t = setup(o);
  t.flow.start();
  await settle();
  return t;
}
async function paying(o) {
  const t = await ready(o);
  void t.flow.pay('tobi@example.com');
  await settle();
  return t;
}
async function transfer(o) {
  const t = await ready(o);
  t.flow.choose('bank_transfer');
  await settle();
  void t.flow.pay('tobi@example.com');
  await settle();
  t.checkout.instructions = DETAILS;
  t.checkout.answer({ status: 'requires_action', instructions: DETAILS });
  await settle();
  return t;
}

test('an email is enough of one, or it is not', () => {
  for (const good of ['tobi@example.com', ' a.b+c@d.co '])
    assert.equal(isEmail(good), true, good);
  for (const bad of ['', 'tobi', 'tobi@', '@example.com', 'a b@c.d', 'a@b'])
    assert.equal(isEmail(bad), false, bad);
});

test('the partner’s 18 decimals must be exactly our total, and its time is UTC', () => {
  assert.equal(amountMatches('5000.000000000000000000', '500000'), true);
  assert.equal(amountMatches('5000', '500000'), true);
  assert.equal(amountMatches('5000.5', '500050'), true);
  for (const other of [
    '5000.000000000000000001',
    '5000.01',
    '500000',
    '-5000',
    '',
    'NaN',
    '5e3',
    undefined,
  ])
    assert.equal(amountMatches(other, '500000'), false, String(other));
  assert.equal(untilOf('2026-12-22T10:30:00.000'), T0 + 30 * 60_000);
  assert.equal(untilOf('2026-12-22T10:30:00Z'), T0 + 30 * 60_000);
  assert.equal(untilOf('2026-12-22T11:30:00+01:00'), T0 + 30 * 60_000);
  assert.equal(untilOf('soon'), null);
  assert.equal(untilOf(undefined), null);
});

test('it reads, loads the script, then opens one payment; card is chosen first', async () => {
  const t = await ready();
  assert.equal(t.stage(), 'form');
  assert.deepEqual(t.asked, [
    'view',
    'script:https://partner.test/v1/script.js',
    'open:embedded',
    'init:secret-1',
    'bank',
    'clear',
    'boxes',
  ]);
  assert.deepEqual(t.checkout.calls, ['currency:NGN', 'method:card']);
  const { method, boxes, emailSent } = t.flow.get();
  assert.deepEqual(
    { method, boxes, emailSent },
    {
      method: 'card',
      boxes: true,
      emailSent: null,
    },
  );
  // The secret is never in what the page draws from.
  assert.equal(JSON.stringify(t.flow.get()).includes('secret-1'), false);
});

test('only bank transfer allowed: it is chosen, with no card boxes', async () => {
  const t = await ready({ view: ok({ ...VIEW, methods: ['bank_transfer'] }) });
  assert.equal(t.flow.get().method, 'bank_transfer');
  assert.equal(t.asked.includes('boxes'), false);
});

test('changing the way to pay quickly ends on the last one chosen', async () => {
  const t = await ready();
  t.flow.choose('bank_transfer');
  t.flow.choose('card');
  t.flow.choose('bank_transfer');
  await settle();
  assert.equal(t.checkout.calls.at(-1), 'method:bank_transfer');
  assert.equal(t.flow.get().method, 'bank_transfer');
});

test('no token: the page can’t be opened here, and nothing is asked', async () => {
  const t = setup();
  t.flow.start(false);
  await settle();
  assert.equal(t.stage(), 'key');
  assert.deepEqual(t.asked, []);
});

for (const [name, view, stage] of [
  ['paid', { state: 'paid' }, 'paid'],
  ['collected', { state: 'collected' }, 'paid'],
  ['declined', { state: 'declined' }, 'old'],
  ['cancelled', { state: 'cancelled' }, 'old'],
])
  test(`a tip already ${name} opens nothing`, async () => {
    const t = await ready({ view: ok({ ...VIEW, ...view }) });
    assert.equal(t.stage(), stage);
    assert.deepEqual(t.asked, ['view']);
  });

for (const [answer, stage] of [
  [NETWORK, 'net'],
  [refused(500, 'INTERNAL_ERROR'), 'net'],
  [refused(429, 'RATE_LIMITED'), 'net'],
  [refused(404, 'NOT_FOUND'), 'key'],
])
  test(`reading refused with ${answer.code}: ${stage}`, async () => {
    assert.equal((await ready({ view: answer })).stage(), stage);
  });

for (const [answer, stage] of [
  [refused(409, 'TIPPING_NOT_OPEN'), 'hold'],
  [refused(409, 'PAGE_PAUSED'), 'hold'],
  [refused(409, 'DOLLAR_TIPS_CLOSED'), 'hold'],
  [refused(409, 'PAYMENT_ACCOUNT_REQUIRED'), 'hold'],
  [refused(502, 'PAYMENT_START_REJECTED'), 'hold'],
  [refused(409, 'QUOTE_EXPIRED'), 'old'],
  [NETWORK, 'net'],
])
  test(`opening refused with ${answer.code}: ${stage}`, async () => {
    assert.equal((await ready({ open: answer })).stage(), stage);
  });

test('Try again starts over', async () => {
  const t = await ready({ open: refused(409, 'TIPPING_NOT_OPEN') });
  t.answers.open = ok({ ui: 'embedded', clientSecret: 's', expiresAt: null });
  t.flow.retry();
  await settle();
  assert.equal(t.stage(), 'form');
});

test('an unsure start is asked again a few times, then sends the person to a new tip', async () => {
  const t = await ready({ open: refused(503, 'PROVIDER_OUTCOME_UNKNOWN') });
  assert.equal(t.stage(), 'form');
  await t.advance(30_000);
  assert.equal(t.stage(), 'unopened');
  assert.equal(t.asked.filter((a) => a === 'open:embedded').length, 5);
});

test('the script doesn’t load: the partner’s own page, asked for once', async () => {
  const hosted = (ui) =>
    ui === 'hosted'
      ? ok({ ui: 'hosted', checkoutUrl: 'https://partner.test/pay/1' })
      : assert.fail('opened here');
  const failed = await ready({
    open: hosted,
    script: () => Promise.reject(new Error('blocked')),
  });
  assert.equal(failed.stage(), 'fallback');
  assert.deepEqual(failed.went, ['replace:https://partner.test/pay/1']);

  const slow = await ready({
    open: hosted,
    script: () => new Promise(() => {}),
  });
  assert.equal(slow.stage(), 'form');
  await slow.advance(7_999);
  assert.deepEqual(slow.went, []);
  await slow.advance(1);
  assert.deepEqual(slow.went, ['replace:https://partner.test/pay/1']);

  // None at all (the partner can't be named): the same.
  const none = await ready({
    open: hosted,
    view: ok({ ...VIEW, scriptUrl: null }),
  });
  assert.deepEqual(none.went, ['replace:https://partner.test/pay/1']);
});

test('the page the payment was opened for wins, both ways', async () => {
  const away = await ready({
    open: ok({ ui: 'hosted', checkoutUrl: 'https://partner.test/pay/1' }),
  });
  assert.deepEqual(away.went, ['replace:https://partner.test/pay/1']);
  // Opened on this page before, and now the script won't load: no way through until it does.
  const stuck = await ready({
    script: () => Promise.reject(new Error('blocked')),
  });
  assert.equal(stuck.stage(), 'net');
  assert.deepEqual(stuck.went, []);
});

// The redesigned page says what a refund keeps back, so it stays until the person presses.
test('with a fee kept on a refund, the page waits to be pressed before it leaves', async () => {
  const hosted = (ui) =>
    ui === 'hosted'
      ? ok({ ui: 'hosted', checkoutUrl: 'https://partner.test/pay/1' })
      : assert.fail('opened here');
  const view = ok({ ...VIEW, scriptUrl: null, refundFeeMinor: '25000' });
  const t = await ready({ waits: true, open: hosted, view });
  assert.equal(t.stage(), 'fallback');
  assert.equal(t.flow.get().away, 'ready');
  await t.advance(60_000);
  assert.deepEqual(t.went, []);
  t.flow.leave();
  t.flow.leave();
  assert.deepEqual(t.went, ['replace:https://partner.test/pay/1']);
  assert.equal(t.flow.get().away, 'going');

  // Opened on the partner's page before (another tab, or a reload): it waits all the same.
  const again = await ready({
    waits: true,
    open: ok({ ui: 'hosted', checkoutUrl: 'https://partner.test/pay/1' }),
    view: ok({ ...VIEW, refundFeeMinor: '25000' }),
  });
  assert.equal(again.flow.get().away, 'ready');
  assert.deepEqual(again.went, []);
});

test('nothing kept on a refund, or a page that doesn’t say it: it leaves by itself', async () => {
  const open = ok({ ui: 'hosted', checkoutUrl: 'https://partner.test/pay/1' });
  const none = await ready({ waits: true, open });
  assert.deepEqual(none.went, ['replace:https://partner.test/pay/1']);
  const today = await ready({
    open,
    view: ok({ ...VIEW, refundFeeMinor: '25000' }),
  });
  assert.deepEqual(today.went, ['replace:https://partner.test/pay/1']);
});

test('pressed before the partner’s page is ready, nothing happens', async () => {
  const t = await ready({
    waits: true,
    open: () => new Promise(() => {}),
    view: ok({ ...VIEW, scriptUrl: null, refundFeeMinor: '25000' }),
  });
  assert.equal(t.stage(), 'fallback');
  assert.equal(t.flow.get().away, null);
  t.flow.leave();
  assert.deepEqual(t.went, []);
});

test('a bad email stops before the partner is asked', async () => {
  const t = await ready();
  await t.flow.pay('tobi');
  assert.equal(t.stage(), 'form');
  assert.equal(t.flow.get().note, 'email');
  assert.equal(t.checkout.calls.includes('email'), false);
  // Typing again takes the error away.
  t.flow.typed();
  assert.equal(t.flow.get().note, null);
  const partnerSaysNo = await paying({ partner: { badEmail: true } });
  assert.equal(partnerSaysNo.flow.get().note, 'email');
  assert.equal(partnerSaysNo.checkout.calls.includes('confirm'), false);
});

test('a card: working, taking longer, accepted, then the receipt only once our API says paid', async () => {
  const t = await paying();
  assert.equal(t.stage(), 'working');
  assert.equal(t.flow.get().long, false);
  assert.equal(t.flow.get().emailSent, 'tobi@example.com');
  // A second press does nothing.
  void t.flow.pay('tobi@example.com');
  await settle();
  assert.equal(t.checkout.calls.filter((c) => c === 'confirm').length, 1);
  await t.advance(20_000);
  assert.equal(t.flow.get().long, true);
  t.checkout.emit('succeeded');
  t.checkout.answer({ paymentIntent: { status: 'succeeded' } });
  await settle();
  assert.equal(t.stage(), 'confirming');
  assert.equal(t.flow.get().long, false);
  assert.equal(t.flags.value, 'accepted');
  await t.advance(30_000);
  assert.equal(t.flow.get().long, true);
  assert.deepEqual(t.went, []);
  t.answers.status = ok({ state: 'paid' });
  await t.advance(5_000);
  assert.deepEqual(t.went, [RECEIPT]);
  const reads = t.asked.length;
  await t.advance(60_000);
  assert.equal(t.asked.length, reads);
});

test('card details missing: said beside the button, and nothing was started', async () => {
  const t = await paying();
  t.checkout.answer({
    error: { message: 'Complete the payment details first' },
  });
  await settle();
  assert.equal(t.stage(), 'form');
  assert.equal(t.flow.get().note, 'card');
});

test('declined, then paid on the same payment; the event and the answer count once', async () => {
  const t = await paying();
  t.checkout.emit('processing');
  t.checkout.emit('failed', DECLINED);
  t.checkout.answer(DECLINED);
  await settle();
  assert.equal(t.stage(), 'form');
  assert.equal(t.flow.get().note, 'declined');
  void t.flow.pay('');
  await settle();
  assert.equal(t.stage(), 'working');
  assert.equal(t.flow.get().note, null);
  assert.equal(t.checkout.calls.filter((c) => c === 'email').length, 1);
  t.checkout.answer({ status: 'succeeded' });
  await settle();
  assert.equal(t.stage(), 'confirming');
  assert.equal(t.asked.filter((a) => a.startsWith('open')).length, 1);
});

test('the bank asks for a PIN or a code, before or after confirm answers', async () => {
  for (const [type, step] of [
    ['pin', 'pin'],
    ['card_pin', 'pin'],
    ['otp', 'code'],
    ['something_new', 'code'],
  ]) {
    const t = await paying();
    t.checkout.emit('processing');
    t.checkout.emit('change', { verification: { type } });
    assert.equal(t.stage(), 'step');
    assert.equal(t.flow.get().step, step);
    t.checkout.answer({ status: 'requires_action' });
    await settle();
    assert.equal(t.stage(), 'step');
    t.checkout.emit('change', { verification: null });
    assert.equal(t.stage(), 'working');
    t.checkout.emit('succeeded');
    await settle();
    assert.equal(t.stage(), 'confirming');
  }
});

test('leaving the bank’s step cancels it first; refused, the step stays and says so', async () => {
  const left = await paying();
  left.checkout.emit('change', { verification: { type: 'pin' } });
  await left.flow.change();
  await settle();
  assert.equal(left.stage(), 'form');
  assert.equal(left.flow.get().method, 'bank_transfer');
  const kept = await paying({ partner: { cancel: false } });
  kept.checkout.emit('change', { verification: { type: 'pin' } });
  await kept.flow.change();
  assert.equal(kept.stage(), 'step');
  assert.equal(kept.flow.get().refused, true);
});

test('any other trouble while paying is “may have gone through”, never “try again”', async () => {
  const thrown = await paying();
  thrown.checkout.fail(new Error('Failed to fetch'));
  await settle();
  assert.equal(thrown.stage(), 'lost');
  const said = await paying();
  said.checkout.emit('processing');
  said.checkout.answer({ error: { message: 'HTTP 500' } });
  await settle();
  await said.advance(3_000);
  assert.equal(said.stage(), 'lost');
  const silent = await paying();
  await silent.advance(120_000);
  assert.equal(silent.stage(), 'lost');
  const offline = await paying();
  offline.flow.offline();
  assert.equal(offline.stage(), 'lost');
});

test('Check again: paid goes to the receipt; not paid opens the same payment again', async () => {
  const paid = await paying();
  paid.flow.offline();
  paid.answers.status = NETWORK;
  await paid.flow.check();
  assert.equal(paid.stage(), 'lost');
  paid.answers.status = ok({ state: 'paid' });
  // Back online: checked without a press.
  paid.flow.backOnline();
  await settle();
  assert.deepEqual(paid.went, [RECEIPT]);

  const unpaid = await paying();
  unpaid.flow.offline();
  await unpaid.flow.check();
  await settle();
  assert.equal(unpaid.stage(), 'form');
  assert.equal(unpaid.asked.filter((a) => a.startsWith('init')).length, 2);

  // The partner took it but hasn't told us: nothing more to pay here.
  const taken = await paying();
  taken.flow.offline();
  taken.answers.open = refused(409, 'TIP_NOT_PAYABLE');
  taken.answers.view = ok({
    ...VIEW,
    payment: {
      open: false,
      ui: 'embedded',
      expiresAt: '2026-12-22T10:30:00.000Z',
    },
  });
  await taken.flow.check();
  await settle();
  assert.equal(taken.stage(), 'confirming');
  assert.equal(taken.flow.get().long, true);
});

test('Check again that can’t reopen the payment stays “may have gone through”, and can be pressed again', async () => {
  for (const broken of ['open', 'init']) {
    let down = false;
    const checkout = partner();
    const t = await paying({
      checkout,
      open: () =>
        down && broken === 'open'
          ? NETWORK
          : ok({ ui: 'embedded', clientSecret: 'secret-1', expiresAt: null }),
      init: () => {
        if (down && broken === 'init') throw new Error('Could not load');
        return checkout;
      },
    });
    t.flow.offline();
    down = true;
    await t.flow.check();
    await settle();
    assert.equal(t.stage(), 'lost', broken);
    assert.equal(t.flow.get().busy, false, broken);
    down = false;
    await t.flow.check();
    await settle();
    assert.equal(t.stage(), 'form', broken);
  }
});

test('a refusal in words we don’t know waits a moment for the partner’s own “failed”', async () => {
  const t = await paying();
  t.checkout.emit('processing');
  t.checkout.answer({ error: { message: 'Insufficient funds' } });
  await settle();
  assert.equal(t.stage(), 'working');
  t.checkout.emit('failed');
  await settle();
  assert.equal(t.stage(), 'form');
  assert.equal(t.flow.get().note, 'declined');
  await t.advance(120_000);
  assert.equal(t.stage(), 'form');
});

test('a late answer after the connection was lost can still finish it, never undo it', async () => {
  const t = await paying();
  t.flow.offline();
  t.checkout.answer(DECLINED);
  await settle();
  assert.equal(t.stage(), 'lost');
  t.checkout.emit('succeeded');
  await settle();
  assert.equal(t.stage(), 'confirming');
});

test('a transfer: the details, the time left by the server’s clock, sent, and paid by itself', async () => {
  // This phone's clock is an hour fast.
  const t = await transfer({ now: T0 + 3_600_000 });
  assert.equal(t.stage(), 'transfer');
  const { transfer: details } = t.flow.get();
  assert.equal(details.accountNumber, '0000000000');
  assert.equal(details.until, T0 + 3_600_000 + 30 * 60_000);
  assert.equal(t.flags.value, 'transfer');
  t.flow.sent();
  assert.equal(t.stage(), 'sent');
  t.flow.show();
  assert.equal(t.stage(), 'transfer');
  assert.deepEqual(t.went, []);
  t.answers.status = ok({ state: 'paid' });
  await t.advance(6_000);
  assert.deepEqual(t.went, [RECEIPT]);
});

test('details for another amount, currency or no account are never shown', async () => {
  for (const wrong of [
    { amount: '5001.000000000000000000' },
    { currency: 'USD' },
    { accountNumber: '' },
    { expiresAt: 'soon' },
  ]) {
    const t = await ready();
    t.flow.choose('bank_transfer');
    await settle();
    void t.flow.pay('tobi@example.com');
    await settle();
    t.checkout.answer({ instructions: { ...DETAILS, ...wrong } });
    await settle();
    assert.equal(t.stage(), 'hold', JSON.stringify(wrong));
    assert.equal(t.flow.get().transfer, null);
  }
});

test('a transfer’s time runs out: don’t send now, and it is still watched', async () => {
  const t = await transfer();
  await t.advance(30 * 60_000);
  assert.equal(t.stage(), 'expired');
  t.answers.status = ok({ state: 'paid' });
  await t.advance(20_000);
  assert.deepEqual(t.went, [RECEIPT]);
  const failed = await transfer();
  failed.checkout.emit('failed', {});
  assert.equal(failed.stage(), 'expired');
});

test('another way to pay asks first; the account is dropped only once the partner cancelled it', async () => {
  const t = await transfer();
  t.flow.ask();
  assert.equal(t.stage(), 'ask');
  assert.equal(t.checkout.calls.includes('cancel'), false);
  t.flow.keep();
  assert.equal(t.stage(), 'transfer');
  t.flow.ask();
  t.checkout.instructions = null;
  await t.flow.change();
  await settle();
  assert.equal(t.stage(), 'form');
  assert.equal(t.flow.get().method, 'card');
  assert.equal(t.flags.value, null);

  for (const cancel of [false, undefined, new Error('refused')]) {
    const kept = await transfer({ partner: { cancel } });
    kept.flow.ask();
    await kept.flow.change();
    assert.equal(kept.stage(), 'transfer', String(cancel));
    assert.equal(kept.flow.get().refused, true);
    assert.ok(kept.flow.get().transfer);
  }
});

test('from a transfer to a card, the bank’s step has its place again, before the card boxes', async () => {
  const reloaded = await ready({
    flag: 'transfer',
    partner: { email: 'tobi@example.com', instructions: DETAILS },
  });
  for (const t of [await transfer(), reloaded]) {
    t.asked.length = 0;
    t.flow.ask();
    t.checkout.instructions = null;
    await t.flow.change();
    await settle();
    assert.equal(t.stage(), 'form');
    assert.deepEqual(
      t.asked.filter((a) => a === 'bank' || a === 'boxes'),
      ['bank', 'boxes'],
    );
    assert.equal(t.flow.get().boxes, true);
  }
});

test('a reload during a transfer shows the same account, without a new confirm', async () => {
  const t = await ready({
    flag: 'transfer',
    partner: { email: 'tobi@example.com', instructions: DETAILS },
  });
  assert.equal(t.stage(), 'transfer');
  assert.equal(t.flow.get().transfer.accountNumber, '0000000000');
  assert.equal(t.checkout.calls.includes('confirm'), false);
});

test('a reload where the partner hands no details back asks it for them again', async () => {
  const t = await ready({
    flag: 'transfer',
    partner: { email: 'tobi@example.com' },
  });
  assert.equal(t.stage(), 'getting');
  t.checkout.answer({ instructions: DETAILS });
  await settle();
  assert.equal(t.stage(), 'transfer');
});

test('a reload after it was accepted waits for the receipt, and opens nothing', async () => {
  const t = await ready({ flag: 'accepted' });
  assert.equal(t.stage(), 'confirming');
  assert.equal(
    t.asked.some((a) => a.startsWith('open')),
    false,
  );
});

test('a payment closed at the partner: past its time it is over, or its account expired', async () => {
  const closed = (expiresAt) =>
    ok({ ...VIEW, payment: { open: false, ui: 'embedded', expiresAt } });
  const past = '2026-12-22T09:00:00.000Z';
  assert.equal((await ready({ view: closed(past) })).stage(), 'old');
  assert.equal(
    (await ready({ view: closed(past), flag: 'transfer' })).stage(),
    'expired',
  );
  assert.equal(
    (await ready({ view: closed('2026-12-22T10:20:00.000Z') })).stage(),
    'confirming',
  );
});

test('coming back to the tab: paid in another one says so; while waiting it goes to the receipt', async () => {
  const idle = await ready({ status: ok({ state: 'paid' }) });
  idle.flow.visible();
  await settle();
  assert.equal(idle.stage(), 'paid');
  assert.deepEqual(idle.went, []);
  const waiting = await transfer();
  waiting.answers.status = ok({ state: 'paid' });
  waiting.flow.visible();
  await settle();
  assert.deepEqual(waiting.went, [RECEIPT]);
});

// Tips from abroad (ADR-0018): charged in dollars, by card, and only on this page.
const ABROAD = {
  ...VIEW,
  amountMinor: '1485000',
  totalMinor: '1485000',
  methods: ['card'],
  charge: {
    currency: 'USD',
    tipMinor: '1000',
    cardFeeMinor: '116',
    totalMinor: '1116',
  },
};

test('a dollar charge: dollars, the partner’s one card box, and today’s way to the receipt', async () => {
  const t = await paying({ view: ok(ABROAD) });
  assert.deepEqual(t.asked.slice(-3), ['bank', 'clear', 'one box']);
  assert.deepEqual(t.checkout.calls, [
    'currency:USD',
    'method:card',
    'email',
    'confirm',
  ]);
  t.checkout.answer({ paymentIntent: { status: 'succeeded' } });
  await settle();
  assert.equal(t.stage(), 'confirming');
  assert.deepEqual(t.went, []);
  t.answers.status = ok({ state: 'paid' });
  await t.advance(5_000);
  assert.deepEqual(t.went, [RECEIPT]);
});

test('a dollar charge never leaves for the partner’s page', async () => {
  const lost = await ready({
    view: ok(ABROAD),
    script: () => Promise.reject(new Error('blocked')),
  });
  assert.equal(lost.stage(), 'net');
  assert.deepEqual(lost.asked, ['view', `script:${VIEW.scriptUrl}`]);
  for (const o of [
    { view: ok({ ...ABROAD, scriptUrl: null }) },
    { view: ok({ ...ABROAD, methods: ['bank_transfer'] }) },
    {
      view: ok({
        ...ABROAD,
        payment: { open: true, ui: 'hosted', expiresAt: null },
      }),
    },
    {
      view: ok(ABROAD),
      open: ok({ ui: 'hosted', checkoutUrl: 'https://partner.test/pay' }),
    },
  ]) {
    const t = await ready(o);
    assert.equal(t.stage(), 'hold');
    assert.deepEqual(t.went, []);
    assert.equal(t.asked.includes('open:hosted'), false);
  }
});

test('a dollar charge is never shown an account to send naira to', async () => {
  const t = await paying({ view: ok({ ...ABROAD, totalMinor: '500000' }) });
  t.checkout.answer({ status: 'requires_action', instructions: DETAILS });
  await settle();
  assert.equal(t.stage(), 'hold');
});

test('stopped, it does nothing more', async () => {
  const t = await transfer();
  t.flow.stop();
  const asked = t.asked.length;
  t.answers.status = ok({ state: 'paid' });
  await t.advance(60 * 60_000);
  assert.equal(t.asked.length, asked);
  assert.deepEqual(t.went, []);
});
