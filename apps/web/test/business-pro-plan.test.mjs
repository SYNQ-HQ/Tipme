import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  endedAs,
  keptLine,
  keptOutcome,
  lapseCopy,
  limitCopy,
  planView,
  thanksLine,
} from '../src/lib/business/pro-plan.ts';

// Business Pro's Plan screen (board BP1, 13 states) and the moments when Free is full (BP2), approved
// 22 Dec 2026: what each says, from `GET /v1/me/businesses/:id/pro` alone. The price here is ₦7,500 on
// purpose: neither the old plan's nor today's, so nothing can be written into the code.

const NOW = Date.parse('2027-01-15T12:00:00Z');
const PRICE = { amountMinor: '750000', currency: 'NGN', interval: 'month' };
const usage = (plan, staff, places) => ({
  plan,
  staff: { used: staff, limit: plan === 'pro' ? 25 : 3 },
  locations: { used: places, limit: plan === 'pro' ? 25 : 1 },
});
const FREE = {
  plan: 'free',
  usage: usage('free', 3, 1),
  current: null,
  next: null,
  openPurchase: null,
  paymentUnderReview: false,
  price: PRICE,
  methods: ['card'],
  balanceMinor: null,
  billingOn: true,
  canBuy: true,
  autoRenew: {
    available: { card: false, balance: false },
    on: false,
    refused: false,
    source: null,
  },
  lapsedAt: null,
  ownerName: null,
};
const month = (endsAt, graceEndsAt) => ({
  startsAt: '2026-12-15T09:00:00Z',
  endsAt,
  graceEndsAt,
  paidBy: 'card',
});
const ON = {
  ...FREE,
  plan: 'pro',
  usage: usage('pro', 12, 4),
  current: month('2027-02-15T09:00:00Z', '2027-02-18T09:00:00Z'),
};
const GRACE = {
  ...ON,
  current: month('2027-01-15T09:00:00Z', '2027-01-18T09:00:00Z'),
};
const ENDED = {
  ...FREE,
  usage: usage('free', 12, 4),
  lapsedAt: '2027-01-15T09:00:00Z',
};
const MANAGER = {
  ...FREE,
  price: null,
  methods: [],
  canBuy: false,
  ownerName: 'Ada',
};
const OPEN = {
  purchaseId: 'p1',
  status: 'PENDING',
  amountMinor: '750000',
  currency: 'NGN',
  checkoutUrl: 'https://pay.example/x',
  expiresAt: null,
  paidAt: null,
  startsAutoRenew: false,
};
const RENEWS = {
  ...FREE.autoRenew,
  on: true,
  source: 'saved_card',
};

const view = (pro, over = {}) =>
  planView({
    name: 'Example Café',
    role: 'owner',
    status: 'verified',
    pro,
    followed: null,
    online: true,
    resumeHref: null,
    now: NOW,
    ...over,
  });
const say = (v) => v.say.map((part) => part.text).join('');
const strong = (v) => v.say.filter((part) => part.em).map((part) => part.text);
const labels = (v) => v.acts.map((act) => act.label);
const slips = (v) => v.slips.map((slip) => slip.title);
const everyWord = (v) => JSON.stringify(v);

test('with the extras on, the list says what each new thing is', () => {
  const list = view(FREE, { extras: true }).stamps;
  assert.deepEqual(
    list.map(({ title, line }) => [title, line]),
    [
      ['25 staff', 'Free has 3'],
      ['25 places', 'Free has 1'],
      ['A report every month', 'And your accountant can get it'],
      ['Your own look for customers', 'Cover, colour and welcome'],
      ['More to print', 'Folding cards, stickers and your colour'],
      ['More for developers', 'Higher limits for the TipMe API'],
    ],
  );
});

test('1 Free: the price the API gave, and only what Business Pro does today', () => {
  const v = view(FREE);
  assert.equal(v.state, 'free');
  assert.equal(v.hi, 'Room for your whole team.');
  assert.deepEqual(v.big, {
    kind: 'price',
    amountMinor: '750000',
    oldAmountMinor: null,
  });
  assert.equal(
    say(v),
    'Bring more staff in and open more places. Your staff’s tip fees don’t change.',
  );
  assert.deepEqual(strong(v), ['Your staff’s tip fees don’t change.']);
  assert.deepEqual(labels(v), ['Get Business Pro']);
  assert.deepEqual(v.slips, []);
  assert.deepEqual(v.stamps, [
    { label: 'Unlocks', title: '25 staff', line: 'Free has 3' },
    {
      label: 'Unlocks',
      title: '25 places',
      line: 'Free has 1. Each has its own page and QR code',
    },
    {
      label: 'Unlocks',
      title: 'More for developers',
      line: 'Higher limits for the TipMe API',
    },
  ]);
  assert.deepEqual(v.usage, [
    {
      label: 'Staff',
      used: 3,
      limit: 3,
      note: 'Includes open invitations.',
    },
    { label: 'Places', used: 1, limit: 1, note: null },
  ]);
  assert.doesNotMatch(everyWord(v), /analytic|statement|brand|location/i);
});

test('the old price is struck only when one is set and higher', () => {
  const old = (oldAmountMinor) =>
    view({ ...FREE, price: { ...PRICE, oldAmountMinor } }).big.oldAmountMinor;
  assert.equal(old('1200000'), '1200000');
  assert.equal(old('750000'), null);
  assert.equal(old('500000'), null);
  assert.equal(old(undefined), null);
});

test('3 Payment being confirmed: no buy button, the way back to the checkout, never "On."', () => {
  const v = view(
    { ...FREE, openPurchase: OPEN },
    { resumeHref: OPEN.checkoutUrl },
  );
  assert.equal(v.state, 'pending');
  assert.deepEqual(v.acts, []);
  assert.deepEqual(v.slips, [
    {
      id: 'pending',
      tone: 'waiting',
      title: 'We’re confirming your payment',
      body: 'This page updates by itself. Business Pro starts only once the payment is confirmed.',
      acts: [{ kind: 'continue', label: 'Continue to payment' }],
    },
  ]);
  assert.equal(v.big.kind, 'price');
  // Taken by the partner already: nothing to continue.
  assert.deepEqual(
    view({ ...FREE, openPurchase: { ...OPEN, status: 'COLLECTING' } }).slips[0]
      .acts,
    [],
  );
  // Back from the checkout before the first read said anything about it: still only confirming.
  assert.equal(view(FREE, { followed: 'confirming' }).state, 'pending');
});

test('4 Payment failed or timed out: the plan hasn’t changed', () => {
  const failed = view(FREE, { followed: 'failed' });
  assert.equal(failed.state, 'failed');
  assert.deepEqual(failed.slips[0], {
    id: 'failed',
    tone: 'error',
    title: 'The payment didn’t go through',
    body: 'Your plan hasn’t changed. You can try again.',
    acts: [],
  });
  assert.deepEqual(labels(failed), ['Get Business Pro']);
  assert.deepEqual(slips(view(FREE, { followed: 'expired' })), [
    'This payment timed out',
  ]);
  const quiet = view({ ...FREE, openPurchase: OPEN }, { followed: 'gave-up' });
  assert.deepEqual(quiet.acts, []);
  assert.deepEqual(
    quiet.slips[0].acts.map((act) => act.kind),
    ['check-again'],
  );
  // Never paid, and the checkout is still open: the way back to it stays.
  const unpaid = view(
    { ...FREE, openPurchase: OPEN },
    { followed: 'gave-up', resumeHref: OPEN.checkoutUrl },
  );
  assert.deepEqual(
    unpaid.slips[0].acts.map((act) => act.label),
    ['Continue to payment', 'Check again'],
  );
});

test('a payment that turns auto-renew on says so beside its button, whoever opened it', () => {
  const renewing = { ...OPEN, startsAutoRenew: true };
  const body = (over, pro = {}) =>
    view(
      { ...FREE, openPurchase: renewing, ...pro },
      { resumeHref: OPEN.checkoutUrl, ...over },
    ).slips[0].body;
  const says =
    /Paying by card also turns on auto-renew\. It renews every month from the card you pay with, at the current price \(₦7,500 today\)\. You can turn it off any time\.$/;
  assert.match(body({}), says);
  assert.match(body({ followed: 'gave-up' }), says);
  assert.match(body({}, { ...ON, openPurchase: renewing }), says);
  // Nothing to continue, or a payment for one month only: not said.
  assert.doesNotMatch(body({ resumeHref: null }), /auto-renew/);
  assert.doesNotMatch(body({}, { openPurchase: OPEN }), /auto-renew/);
});

test('what an old payment came to is forgotten once the paid months change', () => {
  assert.equal(keptOutcome('failed', FREE, FREE), 'failed');
  assert.equal(keptOutcome('failed', FREE, ON), null);
  assert.equal(keptOutcome('expired', GRACE, ON), null);
  assert.equal(
    keptOutcome('failed', ON, {
      ...ON,
      next: { startsAt: ON.current.endsAt, endsAt: '2027-03-15T09:00:00Z' },
    }),
    null,
  );
  assert.equal(keptOutcome('failed', null, FREE), 'failed');
});

test('5 On, no auto-renew: paid until the API’s date', () => {
  const v = view(ON);
  assert.equal(v.state, 'on');
  assert.equal(v.hi, 'Example Café is on Pro.');
  assert.deepEqual(v.big, { kind: 'word', text: 'On.' });
  assert.equal(
    say(v),
    'Paid until 15 February 2027. It doesn’t renew by itself.',
  );
  assert.deepEqual(strong(v), ['15 February 2027']);
  assert.deepEqual(labels(v), ['Pay for next month', 'See staff']);
  assert.equal(v.stamps[0].label, 'Unlocked');
  assert.deepEqual(v.usage[0], {
    label: 'Staff',
    used: 12,
    limit: 25,
    note: 'Includes open invitations.',
  });
});

test('on with the next month paid: until that one ends, and nothing more to pay', () => {
  const v = view({
    ...ON,
    next: { startsAt: '2027-02-15T09:00:00Z', endsAt: '2027-03-15T09:00:00Z' },
  });
  assert.match(say(v), /^Paid until 15 March 2027\./);
  assert.deepEqual(labels(v), ['See staff']);
  assert.equal(v.acts[0].tone, 'white');
});

test('on while buying is switched off: no way to pay is offered', () => {
  assert.deepEqual(labels(view({ ...ON, billingOn: false })), ['See staff']);
});

test('6 On, auto-renew: the day before the month ends, at the API’s price', () => {
  const v = view({
    ...ON,
    autoRenew: RENEWS,
  });
  assert.equal(v.state, 'auto');
  assert.equal(
    say(v),
    'Renews on 14 February 2027 for ₦7,500, from the saved card.',
  );
  assert.deepEqual(labels(v), ['Turn off auto-renew', 'See staff']);
});

test('no renewal is promised when none will run', () => {
  const on = { ...ON, autoRenew: RENEWS };
  const off = view({ ...on, billingOn: false });
  assert.equal(
    say(off),
    'Paid until 15 February 2027. It may not renew by itself while buying is switched off.',
  );
  assert.deepEqual(labels(off), ['Turn off auto-renew', 'See staff']);
  const paused = view({ ...on, canBuy: false }, { status: 'suspended' });
  assert.equal(
    say(paused),
    'Paid until 15 February 2027. It won’t renew while TipMe has paused Example Café.',
  );
  // The last day too, when no date is named.
  const lastDay = Date.parse('2027-02-15T00:00:00Z');
  assert.match(
    say(view(on, { now: lastDay })),
    /It renews from the saved card/,
  );
  assert.doesNotMatch(
    say(view({ ...on, billingOn: false }, { now: lastDay })),
    /renews from/,
  );
});

test('a refused card says so, with the way to pay, on the last day and in the days to pay', () => {
  const refused = { ...RENEWS, refused: true };
  const lastDay = view(
    { ...ON, autoRenew: refused },
    { now: Date.parse('2027-02-14T20:00:00Z') },
  );
  assert.equal(say(lastDay), 'Paid until 15 February 2027.');
  assert.deepEqual(labels(lastDay), [
    'Pay for next month',
    'Turn off auto-renew',
    'See staff',
  ]);
  assert.deepEqual(lastDay.slips, [
    {
      id: 'refused',
      tone: 'error',
      title: 'The saved card was refused',
      body: 'We won’t try it again for this month. Pay for next month yourself to keep Business Pro.',
      acts: [],
    },
  ]);
  const grace = view({ ...GRACE, autoRenew: refused });
  assert.deepEqual(slips(grace), [
    'The saved card was refused',
    'Pay by 18 January 2027',
  ]);
  assert.deepEqual(labels(grace), [
    'Renew Business Pro',
    'Turn off auto-renew',
  ]);
  // Then paid by hand, and that failed or timed out too: both are said. A payment under way speaks alone.
  for (const [followed, title] of [
    ['failed', 'The payment didn’t go through'],
    ['expired', 'This payment timed out'],
  ])
    assert.deepEqual(slips(view({ ...ON, autoRenew: refused }, { followed })), [
      title,
      'The saved card was refused',
    ]);
  assert.doesNotMatch(
    say(view({ ...ON, autoRenew: refused, openPurchase: OPEN })),
    /renews/,
  );
  assert.deepEqual(
    slips(view({ ...ON, autoRenew: refused, openPurchase: OPEN })),
    ['We’re confirming your payment'],
  );
  // Nothing to pay with: no button is named.
  assert.equal(
    view({ ...ON, autoRenew: refused, billingOn: false }).slips[0].body,
    'We won’t try it again for this month.',
  );
});

test('a payment under review is always said, with nothing to buy beside it', () => {
  const REVIEW = {
    id: 'review',
    tone: 'unsure',
    title: 'We’re checking a payment',
    body: 'Something about it needs a person to look, so you can’t start another one yet. We’ll email you when it’s sorted.',
    acts: [],
  };
  const checked = (pro) => view({ ...pro, paymentUnderReview: true });
  const refused = { ...RENEWS, refused: true };
  for (const pro of [
    FREE,
    ON,
    GRACE,
    ENDED,
    { ...ON, autoRenew: RENEWS },
    { ...ON, autoRenew: refused },
    { ...GRACE, autoRenew: refused },
  ]) {
    const v = checked(pro);
    assert.deepEqual(v.slips[0], REVIEW);
    assert.ok(!v.acts.some((act) => act.kind === 'buy'));
    assert.doesNotMatch(everyWord(v), /yourself|Pay by|Pay for/);
  }
  // The refusal is still said beside it.
  assert.deepEqual(slips(checked({ ...ON, autoRenew: refused })), [
    'We’re checking a payment',
    'The saved card was refused',
  ]);
  assert.deepEqual(slips(checked({ ...GRACE, autoRenew: refused })), [
    'We’re checking a payment',
    'The saved card was refused',
    'The days to pay end on 18 January 2027',
  ]);
  // Nothing is charged by itself either while it is checked, the last day included.
  for (const now of [NOW, Date.parse('2027-02-15T00:00:00Z')])
    assert.equal(
      say(
        view({ ...ON, autoRenew: RENEWS, paymentUnderReview: true }, { now }),
      ),
      'Paid until 15 February 2027. It won’t renew by itself while we’re checking a payment.',
    );
  // Settled: everything is offered again, whatever this tab followed.
  assert.deepEqual(labels(view(FREE)), ['Get Business Pro']);
  assert.deepEqual(labels(view({ ...ON, autoRenew: refused })), [
    'Pay for next month',
    'Turn off auto-renew',
    'See staff',
  ]);
  // The home's notice doesn't ask for a payment either.
  const lapse = (pro) =>
    lapseCopy({
      lapsedAt: ENDED.lapsedAt,
      usage: ENDED.usage,
      owner: true,
      pro,
    }).act;
  assert.equal(
    lapse({ ...ENDED, paymentUnderReview: true }),
    'See Business Pro',
  );
  assert.equal(lapse(ENDED), 'Renew · ₦7,500');
});

test('how a followed payment ended: the automatic charge refused is said once, a payment by hand always', () => {
  assert.equal(endedAs('FAILED', { byHand: true, refused: true }), 'failed');
  assert.equal(endedAs('FAILED', { byHand: false, refused: true }), null);
  assert.equal(endedAs('FAILED', { byHand: false, refused: false }), 'failed');
  assert.equal(endedAs('EXPIRED', { byHand: true, refused: true }), 'expired');
  // The plan itself says these two; not found says nothing.
  for (const status of ['PAID', 'REVIEW', null])
    assert.equal(endedAs(status, { byHand: true, refused: false }), null);
});

test('the kept email: after an upgrade only when one can be bought', () => {
  const line = (act, pro) => keptLine('bola@example.com', act, pro);
  assert.equal(
    line('plan', FREE),
    'We’ve kept bola@example.com. You can send the invitation after you upgrade.',
  );
  const room =
    'We’ve kept bola@example.com. You can send the invitation once there’s room.';
  assert.equal(line('plan', { ...FREE, billingOn: false }), room);
  assert.equal(line('plan', { ...FREE, canBuy: false }), room);
  assert.equal(line('plan', { ...FREE, price: null }), room);
  assert.equal(line('plan', null), room);
  assert.equal(line(null, ON), room);
  // Still reading the plan: nothing that may turn out untrue.
  assert.equal(line('plan', undefined), 'We’ve kept bola@example.com.');
});

test('paid during the days to pay: on, the new date, and nothing to renew', () => {
  const paid = {
    ...ON,
    current: {
      startsAt: GRACE.current.endsAt,
      endsAt: '2027-02-15T09:00:00Z',
      graceEndsAt: '2027-02-18T09:00:00Z',
      paidBy: 'card',
    },
  };
  const v = view(paid);
  assert.equal(v.big.text, 'On.');
  assert.match(say(v), /^Paid until 15 February 2027\./);
  assert.ok(!labels(v).some((label) => /Renew/.test(label)));
  assert.match(thanksLine('Example Café', paid), /until 15 February 2027\.$/);
});

test('7 Grace: the days left and the last day to pay, from the API’s dates', () => {
  const v = view(GRACE);
  assert.equal(v.state, 'grace');
  assert.equal(v.hi, 'Your month has ended.');
  assert.equal(say(v), 'Everything still works for 3 more days.');
  assert.deepEqual(labels(v), ['Renew Business Pro']);
  assert.deepEqual(v.slips, [
    {
      id: 'grace',
      tone: 'waiting',
      title: 'Pay by 18 January 2027',
      body: 'After that Example Café goes back to Free. Nobody is removed and nothing is deleted.',
      acts: [],
    },
  ]);
  assert.equal(v.stamps[0].label, 'Unlocked');
  assert.match(
    say(view(GRACE, { now: Date.parse('2027-01-17T12:00:00Z') })),
    /for 1 more day\.$/,
  );
});

test('8 Ended: everyone keeps taking tips, and over the limit says so', () => {
  const v = view(ENDED);
  assert.equal(v.state, 'ended');
  assert.equal(v.hi, 'Business Pro has ended.');
  assert.equal(
    say(v),
    'Your staff and 4 places keep taking tips. You can’t add more until you renew.',
  );
  assert.deepEqual(labels(v), ['Renew Business Pro']);
  assert.equal(
    v.usage[0].note,
    'Includes open invitations. Everyone keeps working. You can’t add more on Free.',
  );
  assert.equal(
    v.usage[1].note,
    'All 4 keep working. You can’t add more on Free.',
  );
  assert.equal(v.stamps[0].label, 'Unlocks');
  // Within Free after it ended: "you can't add more" would be untrue.
  assert.equal(
    say(view({ ...ENDED, usage: usage('free', 2, 1) })),
    'Your staff and 1 place keep taking tips. Free includes 3 staff and 1 place.',
  );
});

test('9 Buying switched off: the price, "Ask for Business Pro" and no way to pay', () => {
  for (const pro of [FREE, ENDED, GRACE]) {
    const v = view({ ...pro, billingOn: false });
    assert.deepEqual(labels(v), ['Ask for Business Pro']);
    assert.deepEqual(slips(v), ['Buying opens soon']);
    assert.equal(v.big.kind, 'price');
  }
  assert.equal(view({ ...FREE, billingOn: false }).state, 'closed');
  // Owner, 22 Dec 2026: no help is promised, now or at Business Pro's own limit.
  assert.equal(view({ ...FREE, billingOn: false }).slips[0].body, null);
  // No price set yet: never a made-up one.
  const none = view({ ...FREE, price: null });
  assert.deepEqual(none.big, { kind: 'soon' });
  assert.deepEqual(labels(none), ['Ask for Business Pro']);
});

test('a business TipMe hasn’t verified, or has paused, can’t buy, and the screen says why', () => {
  const waiting = view({ ...FREE, canBuy: false }, { status: 'pending' });
  assert.deepEqual(waiting.acts, []);
  assert.deepEqual(slips(waiting), ['You can’t get Business Pro yet']);
  const paused = view({ ...FREE, canBuy: false }, { status: 'suspended' });
  assert.deepEqual(slips(paused), ['TipMe has paused Example Café']);
});

test('10 Location manager: the plan, the limits and whom to ask; never a price or a way to buy', () => {
  const states = [
    MANAGER,
    { ...MANAGER, usage: usage('free', 2, 1) },
    { ...MANAGER, usage: usage('free', 12, 4), lapsedAt: ENDED.lapsedAt },
    { ...ON, price: null, canBuy: false, ownerName: 'Ada' },
    { ...GRACE, price: null, canBuy: false, ownerName: 'Ada' },
    // Even if a price or a purchase slipped into the answer.
    { ...MANAGER, price: PRICE, canBuy: true, openPurchase: OPEN },
  ];
  for (const pro of states) {
    const v = view(pro, {
      role: 'location_manager',
      resumeHref: 'https://pay.example/x',
    });
    assert.equal(v.state, 'manager');
    assert.deepEqual(labels(v), ['See staff']);
    assert.equal(v.stamps, null);
    assert.equal(v.big.kind, 'word');
    assert.deepEqual(v.slips, []);
    assert.doesNotMatch(everyWord(v), /₦|750000|pay\.example/);
  }
  const v = view(MANAGER, { role: 'location_manager' });
  assert.equal(v.hi, 'Example Café is on Free.');
  assert.deepEqual(v.big, { kind: 'word', text: 'Free.' });
  assert.equal(
    say(v),
    'It has used all 3 staff spots on Free, including invitations. Ask the owner, Ada, about Business Pro.',
  );
  assert.deepEqual(strong(v), ['Ada']);
  assert.equal(
    say(view(states[1], { role: 'location_manager' })),
    'It has used 2 of the 3 staff spots on Free, including invitations. Ask the owner, Ada, about Business Pro.',
  );
  assert.match(
    say(view(states[2], { role: 'location_manager' })),
    /^It has used 12 staff spots, including invitations, and Free allows 3\./,
  );
});

test('13 Offline: what we last had, and nothing that needs a connection can be pressed', () => {
  const v = view(FREE, { online: false });
  assert.deepEqual(v.slips[0], {
    id: 'offline',
    tone: 'unsure',
    title: 'You’re offline',
    body: 'Paying needs a connection. This is what we last had.',
    acts: [],
  });
  assert.equal(v.acts[0].disabled, true);
  // Seeing the staff still works.
  assert.equal(view(ON, { online: false }).acts[1].disabled, false);
});

test('the thanks line names the date the API gave', () => {
  assert.equal(
    thanksLine('Example Café', ON),
    'Thank you. Example Café is on Business Pro until 15 February 2027.',
  );
});

const limit = (over) =>
  limitCopy({
    kind: 'staff',
    owner: true,
    usage: usage('free', 3, 1),
    pro: FREE,
    places: ['Lekki'],
    ...over,
  });

test('BP2: inviting past Free, for the owner', () => {
  assert.deepEqual(limit({}), {
    title: 'Free includes 3 staff',
    body: 'Business Pro allows up to 25, for ₦7,500 a month. 3 of 3 staff spots are used, including invitations. Everyone on your team stays.',
    act: 'plan',
  });
  // The price unread, or none set: the sentence without one.
  assert.equal(
    limit({ pro: null }).body,
    'Business Pro allows up to 25. 3 of 3 staff spots are used, including invitations. Everyone on your team stays.',
  );
});

test('BP2: a second place, for the owner', () => {
  assert.deepEqual(limit({ kind: 'place' }), {
    title: 'Free includes one place',
    body: 'With Business Pro you can open up to 25, each with its own QR code and page. Lekki keeps taking tips as it does now.',
    act: 'plan',
  });
  assert.match(
    limit({ kind: 'place', places: ['Lekki', 'Yaba'] }).body,
    /Your 2 places keep taking tips as they do now\.$/,
  );
});

test('BP2: a location manager hears whom to ask, and no price', () => {
  const copy = limit({ owner: false, pro: MANAGER });
  assert.deepEqual(copy, {
    title: 'Free includes 3 staff',
    body: 'Ask the owner, Ada, about Business Pro.',
    act: null,
  });
  assert.equal(
    limit({ owner: false, pro: null }).body,
    'Ask the owner about Business Pro.',
  );
  assert.doesNotMatch(JSON.stringify(limit({ owner: false, pro: FREE })), /₦/);
});

test('BP2: at Business Pro’s own limit', () => {
  assert.deepEqual(limit({ usage: usage('pro', 25, 4), pro: ON }), {
    title: 'All 25 staff spots are used',
    body: 'That includes open invitations, and it’s the most Business Pro allows. You can still invite an owner or a location manager.',
    act: null,
  });
  assert.deepEqual(
    limit({ kind: 'place', usage: usage('pro', 9, 25), pro: ON }),
    {
      title: 'You have 25 places',
      body: 'That’s the most Business Pro allows.',
      act: null,
    },
  );
});

test('BP2: the lapse notice, with a renew button for owners only', () => {
  const lapse = (over) =>
    lapseCopy({
      lapsedAt: '2027-01-15T09:00:00Z',
      usage: usage('free', 12, 4),
      owner: true,
      pro: ENDED,
      ...over,
    });
  assert.deepEqual(lapse({}), {
    title: 'Business Pro ended on 15 January 2027',
    body: 'Your staff and 4 places keep working and taking tips. Until you renew, you can’t add more.',
    act: 'Renew · ₦7,500',
  });
  assert.equal(lapse({ owner: false }).act, null);
  assert.doesNotMatch(JSON.stringify(lapse({ owner: false })), /₦/);
  // Nothing to renew with: the screen that says so, not a price.
  assert.equal(
    lapse({ pro: { ...ENDED, billingOn: false } }).act,
    'See Business Pro',
  );
  assert.equal(lapse({ pro: null }).act, 'See Business Pro');
});

test('no words call an open invitation staff', () => {
  const words = [
    view(FREE),
    view(ENDED),
    view(MANAGER, { role: 'location_manager' }),
    limit({}),
    limit({ usage: usage('pro', 25, 4), pro: ON }),
    lapseCopy({
      lapsedAt: '2027-01-15T09:00:00Z',
      usage: usage('free', 12, 4),
      owner: true,
      pro: ENDED,
    }),
  ];
  for (const said of words)
    assert.doesNotMatch(
      JSON.stringify(said),
      /Your \d+ staff|You have \d+ staff/,
    );
});

// business_free_limits (owner, 24 Dec 2026): when Business Pro ends, only what Free covers can take tips.
const LIMITED = {
  applies: true,
  startsAt: '2027-01-15T09:00:00Z',
  overLimit: true,
  staffLimit: 3,
  locationLimit: 1,
  chosen: false,
  locationId: 'l1',
  memberIds: ['a', 'b', 'c'],
  emptySeats: 0,
  pausedLocationIds: ['l2', 'l3', 'l4'],
  pausedMemberIds: ['d', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l'],
  canChange: true,
  canChangeFrom: null,
};

test('Free’s limits on: no plan words say everyone keeps taking tips', () => {
  const v = view(ENDED, { free: LIMITED });
  assert.equal(
    say(v),
    'Free covers 3 staff at one place, so 9 of your staff can’t take tips here now. Everyone is still on your team.',
  );
  assert.equal(
    v.usage[0].note,
    'Includes open invitations. You can’t add more on Free.',
  );
  assert.equal(v.usage[1].note, 'You can’t add more on Free.');
  assert.equal(
    view(GRACE, { free: { ...LIMITED, applies: false } }).slips[0].body,
    'After that Example Café goes back to Free, and only 3 staff at one place can take tips here. Nobody leaves your team.',
  );
  // Told, but not started yet: the day it starts, never "now".
  assert.equal(
    say(
      view(ENDED, {
        free: { ...LIMITED, applies: false, startsAt: '2027-01-22T09:00:00Z' },
      }),
    ),
    'From 22 January 2027, only 3 staff at one place can take tips here. Everyone is still on your team.',
  );
  const lapsed = lapseCopy({
    lapsedAt: '2027-01-15T09:00:00Z',
    usage: usage('free', 12, 4),
    owner: true,
    pro: ENDED,
    free: LIMITED,
  });
  assert.equal(
    lapsed.body,
    'Free covers 3 staff at one place, so 9 of your staff can’t take tips here now. Everyone is still on your team.',
  );
  assert.equal(
    limit({ kind: 'place', places: ['Lekki', 'Yaba'], free: LIMITED }).body,
    'With Business Pro you can open up to 25, each with its own QR code and page.',
  );
  for (const said of [v, lapsed])
    assert.doesNotMatch(JSON.stringify(said), /keep(s)? (working|taking)/);
});

test('Free’s limits on but within them: the words are today’s', () => {
  const within = { ...LIMITED, overLimit: false, applies: false };
  assert.deepEqual(view(ENDED, { free: within }), view(ENDED));
  assert.deepEqual(view(GRACE, { free: within }), view(GRACE));
});
