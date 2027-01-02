import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  askTipRefund,
  createPaymentIntent,
  createQuote,
  DEMO_PROFILES,
  freezeWithdrawals,
  markAttemptInitiated,
  readOpsMoney,
  readOpsMoneyPartner,
  reconcileAttempts,
  recordPayoutOutcome,
  recordProviderEvent,
  requestWithdrawal,
  reverseTip,
  setWithdrawalsPaused,
  withdrawalBlockOf,
  withdrawalQuote,
} from '../../dist/index.js';
import {
  seedAgreement,
  seedBusiness,
  seedManager,
  seedMember,
} from './business-fixtures.mjs';
import { AT_12_NOV_PLAN_FEES, useDatabase } from './helpers.mjs';

/*
 * One person's money (board batch 54): whether they can withdraw and why not, where it all went, and
 * the same figure at the payment partner. Reading only.
 */
const [ADA, TOBI] = DEMO_PROFILES;
const NET = 4_650_000n; // a ₦50,000 tip on Free at 7%

/** The payment partner as staff read it: an account each, and no write at all. */
function partner(overrides = {}) {
  const reads = [];
  return {
    name: 'bachs-sandbox',
    capabilities: { connectedAccounts: true },
    reads,
    async payoutCapability() {
      return { status: 'active', requirementsDue: [] };
    },
    async payoutBalance() {
      return { availableMinor: overrides.availableMinor ?? NET };
    },
    async quotePayoutFee() {
      return { feeMinor: 5000n, exact: false };
    },
    async readPayoutAccount(accountRef, destinationRef) {
      reads.push([accountRef, destinationRef]);
      if (overrides.down) throw new Error('partner down');
      return {
        country: 'NG',
        paysOut: true,
        bank: destinationRef && { currency: 'NGN', status: 'usable' },
        availableMinor: NET,
        pendingMinor: 0n,
        ...overrides,
      };
    },
  };
}
const only = (active) => ({ active, withdrawOnly: [] });

async function setup(t) {
  const database = await useDatabase(t, AT_12_NOV_PLAN_FEES);
  await database.fresh();
  const { db, pool } = database;
  const sql = (text, params) => pool.query(text, params).then((r) => r.rows);
  const tip = async (handle, { tipMinor = 5_000_000n, sharing = {} } = {}) => {
    const quote = await createQuote(db, {
      handle,
      tipMinor,
      currency: 'NGN',
      ...sharing,
    });
    const intent = await createPaymentIntent(db, {
      quoteId: quote.quoteId,
      idempotencyKey: randomUUID(),
      ...sharing,
    });
    const reference = `pay_${randomUUID()}`;
    await markAttemptInitiated(db, {
      attemptId: intent.attemptId,
      provider: 'bachs',
      providerReference: reference,
    });
    return { ...intent, reference, tipMinor };
  };
  const paid = async (handle, options) => {
    const made = await tip(handle, options);
    await recordProviderEvent(db, {
      provider: 'bachs',
      providerEventId: `evt_${randomUUID()}`,
      eventType: 'payment.succeeded',
      attemptId: made.attemptId,
      providerReference: made.reference,
      amountMinor: made.tipMinor,
      currency: 'NGN',
      providerFeeMinor: 3000n,
      signatureVerified: true,
      payload: {},
    });
    return made;
  };
  const account = (owner, reference = 'acct_ada') =>
    sql(
      `INSERT INTO payment_accounts
         (id, profile_id, business_id, provider, environment, provider_account_reference, status,
          charges_enabled, payouts_enabled, fee_collector, manual_payouts_at)
       VALUES ($1, $2, $3, 'bachs', 'sandbox', $4, 'ACTIVE', true, true, 'platform', now())`,
      [
        randomUUID(),
        owner.profileId ?? null,
        owner.businessId ?? null,
        reference,
      ],
    );
  const bank = (owner, { status = 'usable', nameCheck = null } = {}) =>
    sql(
      `INSERT INTO payout_destinations
         (id, profile_id, business_id, provider, destination_reference, bank_code, bank_name,
          account_last4, status, name_check)
       VALUES ($1, $2, $3, 'bachs', 'pd_ada', '058', 'GTBank', '0457', $4, $5)`,
      [
        randomUUID(),
        owner.profileId ?? null,
        owner.businessId ?? null,
        status,
        nameCheck,
      ],
    );
  const ready = async (profile = ADA) => {
    await account({ profileId: profile.id });
    await bank({ profileId: profile.id });
  };
  const money = (subject = { userId: ADA.userId }, active = partner()) =>
    readOpsMoney(db, { subject, providers: only(active), now: new Date() });
  return { ...database, sql, tip, paid, account, bank, ready, money };
}

const freeze = (s, profileId = ADA.id) =>
  freezeWithdrawals(s.db, {
    staffUserId: TOBI.userId,
    profileId,
    reason: 'They told us someone else has their phone.',
  });
const pause = (s) =>
  setWithdrawalsPaused(s.db, {
    paused: true,
    staffUserId: TOBI.userId,
    reason: 'The partner is down.',
  });
const askForPins = (s) =>
  s.sql(
    `INSERT INTO feature_switches (key, enabled, source, changed_at, reason)
       VALUES ('withdrawal_pin', true, 'default', now(), 'Test')
       ON CONFLICT (key) DO UPDATE SET enabled = true`,
  );
const givePin = (s, userId, { failures = 0, waitUntil = null } = {}) =>
  s.sql(
    `INSERT INTO withdrawal_pins
       (user_id, pin_hash, version, failures, locked_at, wait_until, set_at)
     VALUES ($1, 'scrypt$test', $2, $3, CASE WHEN $3 = 5 THEN now() END, $4, now())
     ON CONFLICT (user_id) DO UPDATE SET failures = $3,
       locked_at = CASE WHEN $3 = 5 THEN now() END, wait_until = $4`,
    [userId, randomUUID(), failures, waitUntil],
  );

const check = (read, key) => read.checks.find((one) => one.key === key);
const stops = (read) =>
  read.checks.filter((one) => !one.ok).map((one) => [one.key, one.why]);
const minor = (read) =>
  Object.fromEntries(
    Object.entries(read.sums)
      .map(([key, value]) => [key, Number(value)])
      .filter(([, value]) => value !== 0),
  );
/** The lines always add up to what is theirs now. */
const addsUp = ({ sums, readyMinor, arrivingMinor, onHoldMinor }) => {
  const n = (key) => BigInt(sums[key]);
  assert.equal(
    n('inMinor') -
      n('feesMinor') -
      n('sharedMinor') -
      n('givenBackMinor') -
      n('withdrawnMinor') -
      n('sendingMinor') -
      n('withdrawalFeesMinor') -
      n('proMinor') +
      n('otherMinor'),
    n('nowMinor'),
  );
  assert.equal(
    n('nowMinor'),
    BigInt(readyMinor) + BigInt(arrivingMinor) + BigInt(onHoldMinor),
  );
};

test('someone who can withdraw: every rule passes, as the withdrawal itself finds', async (t) => {
  const s = await setup(t);
  await s.ready();
  await s.paid('ada');
  const read = await s.money();
  assert.deepEqual(stops(read), []);
  assert.deepEqual(read.owner, {
    kind: 'person',
    name: ADA.displayName,
    handle: 'ada',
    profileId: ADA.id,
    businessId: null,
    plan: 'free',
    collection: 'direct',
  });
  assert.equal(read.readyMinor, String(NET));
  assert.deepEqual(minor(read), {
    inMinor: 5_000_000,
    feesMinor: 350_000,
    nowMinor: Number(NET),
  });
  addsUp(read);
  assert.equal(read.bank.last4, '0457');
  assert.deepEqual(read.account, { ready: true });
  assert.equal(
    (
      await withdrawalQuote(s.db, {
        profileId: ADA.id,
        providers: only(partner()),
      })
    ).state,
    'ready',
  );
});

test('money out: what was withdrawn, its fee, what is being sent and what went back', async (t) => {
  const s = await setup(t);
  await s.ready();
  await s.paid('ada');
  const back = await s.paid('ada');
  const ask = (amountMinor) =>
    requestWithdrawal(s.db, {
      profileId: ADA.id,
      amountMinor,
      currency: 'NGN',
      idempotencyKey: randomUUID(),
      providers: only(partner({ availableMinor: 2n * NET })),
    });
  const first = await ask(1_000_000n);
  await recordPayoutOutcome(s.db, {
    payoutId: first.payoutId,
    provider: 'bachs-sandbox',
    providerEventId: `evt_${randomUUID()}`,
    providerReference: 'po_1',
    outcome: 'paid',
    signatureVerified: true,
    payload: {},
  });
  await ask(500_000n);
  await s.db.transaction((tx) =>
    reverseTip(tx, {
      tipId: back.tipId,
      partnerReversalId: `dispute.${randomUUID()}`,
      refundedMinor: 5_000_000n,
    }),
  );
  const read = await s.money();
  addsUp(read);
  assert.equal(read.sums.otherMinor, '0');
  assert.equal(read.sums.inMinor, '10000000');
  assert.equal(read.sums.withdrawnMinor, '995000');
  assert.equal(read.sums.withdrawalFeesMinor, '5000');
  assert.equal(read.sums.sendingMinor, '500000');
  assert.ok(BigInt(read.sums.givenBackMinor) >= NET);
  assert.deepEqual(
    read.latest.map((row) => row.kind),
    ['withdrawals', 'withdrawals', 'tips', 'tips'],
  );
});

test('nobody has tipped them, and there is no bank', async (t) => {
  const s = await setup(t);
  const read = await s.money();
  assert.deepEqual(stops(read), [
    ['money', 'never_tipped'],
    ['bank', 'none'],
  ]);
  assert.equal(read.account, null);
  assert.equal(read.bank, null);
  assert.deepEqual(read.latest, []);
  addsUp(read);
});

test('You collect with no bank: the money waits for them to add one', async (t) => {
  const s = await setup(t);
  await s.sql(`UPDATE profiles SET collection_mode = 'collect' WHERE id = $1`, [
    ADA.id,
  ]);
  const made = await s.tip('ada');
  const done = await reconcileAttempts({
    db: s.db,
    provider: {
      environment: 'sandbox',
      verifyTransaction: async () => ({
        status: 'succeeded',
        amountMinor: 5_000_000n,
        currency: 'NGN',
        feeMinor: 20_000n,
        feePaidBy: 'platform',
        method: 'NGN_CARD',
        chargeReference: 'ch_1',
      }),
    },
    now: new Date(),
    minAgeMs: 0,
    attemptId: made.attemptId,
  });
  assert.equal(done.applied, 1);
  const read = await s.money();
  assert.equal(read.owner.collection, 'collect');
  assert.equal(read.readyMinor, '0');
  assert.equal(read.arrivingMinor, String(NET));
  assert.deepEqual(stops(read), [
    ['money', 'needs_bank'],
    ['bank', 'none'],
  ]);
  addsUp(read);
});

test('a stop by staff, said as staff’s, with its issue and when', async (t) => {
  const s = await setup(t);
  await s.ready();
  await s.paid('ada');
  const { issueId } = await freeze(s);
  const read = await s.money();
  assert.deepEqual(stops(read), [['hold', 'staff']]);
  assert.equal(check(read, 'hold').issueId, issueId);
  assert.ok(check(read, 'hold').at);
});

test('a bank being checked, refused, or whose account isn’t ready', async (t) => {
  const s = await setup(t);
  await s.paid('ada');
  await s.bank({ profileId: ADA.id }, { status: 'pending_review' });
  await s.account({ profileId: ADA.id });
  assert.deepEqual(stops(await s.money()), [['bank', 'being_checked']]);
  await s.sql(`UPDATE payout_destinations SET status = 'rejected'`);
  assert.deepEqual(stops(await s.money()), [['bank', 'refused']]);
  await s.sql(`UPDATE payout_destinations SET status = 'usable'`);
  await s.sql(`UPDATE payment_accounts SET manual_payouts_at = NULL`);
  const read = await s.money();
  assert.deepEqual(stops(read), [['account', 'not_ready']]);
  assert.deepEqual(read.account, { ready: false });
});

test('an account that isn’t ready is said even when there is too little to withdraw', async (t) => {
  const s = await setup(t);
  await s.ready();
  await s.sql(`UPDATE payment_accounts SET manual_payouts_at = NULL`);
  await s.paid('ada', { tipMinor: 200_000n });
  assert.deepEqual(stops(await s.money()), [
    ['money', 'too_little'],
    ['account', 'not_ready'],
  ]);
});

test('no rule of a withdrawal is ever missing from the list', async (t) => {
  const s = await setup(t);
  await s.paid('ada');
  const states = [
    async () => undefined,
    () => s.account({ profileId: ADA.id }),
    () => s.bank({ profileId: ADA.id }, { status: 'pending_review' }),
    () => s.sql(`UPDATE payout_destinations SET status = 'rejected'`),
    () => s.sql(`UPDATE payout_destinations SET status = 'usable'`),
    () => freeze(s),
    () => pause(s),
  ];
  const seen = new Set();
  for (const change of states) {
    await change();
    const block = await withdrawalBlockOf(s.db, {
      owner: { profileId: ADA.id },
      active: partner(),
      now: new Date(),
    });
    const said = stops(await s.money()).filter(([key]) => key !== 'money');
    assert.equal(said.length > 0, block !== null, block?.state);
    seen.add(block && `${block.state}:${block.reason ?? ''}`);
  }
  assert.ok(seen.has(null));
  assert.ok(seen.size >= 6, [...seen].join(' '));
});

test('below the smallest withdrawal, they have money but not enough', async (t) => {
  const s = await setup(t);
  await s.ready();
  await s.paid('ada', { tipMinor: 200_000n });
  const read = await s.money();
  assert.deepEqual(stops(read), [['money', 'too_little']]);
  assert.equal(check(read, 'money').minimumMinor, '200000');
});

test('a business: its share of tips, no fee line, and what is still coming from its staff', async (t) => {
  const s = await setup(t);
  const { businessId, locations } = await seedBusiness(s);
  const { memberId } = await seedMember(s, {
    locationId: locations[0].id,
    profileId: TOBI.id,
  });
  await seedAgreement(s, { memberId, businessBps: 2000 });
  await s.paid('tobi', {
    sharing: { businessMemberId: memberId, sharesOn: true },
  });
  const read = await s.money({ businessId });
  const share = NET / 5n;
  assert.equal(read.owner.kind, 'business');
  assert.equal(read.owner.name, 'The Yellow Chilli');
  assert.equal(read.owner.collection, null);
  assert.deepEqual(minor(read), {
    inMinor: Number(share),
    nowMinor: Number(share),
  });
  // Paid to the staff member's account first, so it isn't the business's to withdraw yet.
  assert.equal(read.arrivingMinor, String(share));
  assert.equal(read.readyMinor, '0');
  addsUp(read);
  const staff = await s.money({ userId: TOBI.userId });
  assert.equal(staff.sums.sharedMinor, String(share));
  addsUp(staff);
});

test('the withdrawal PIN: none, set, locked, just reset, and not asked for', async (t) => {
  const s = await setup(t);
  await s.ready();
  await s.paid('ada');
  assert.equal(check(await s.money(), 'pin'), undefined);
  await askForPins(s);
  assert.deepEqual(stops(await s.money()), [['pin', 'none']]);
  await givePin(s, ADA.userId);
  assert.equal(check(await s.money(), 'pin').why, 'set');
  await givePin(s, ADA.userId, { failures: 5 });
  assert.deepEqual(stops(await s.money()), [['pin', 'locked']]);
  const until = new Date(Date.now() + 3_600_000);
  await givePin(s, ADA.userId, { waitUntil: until });
  const reset = await s.money();
  assert.deepEqual(stops(reset), [['pin', 'just_reset']]);
  assert.equal(check(reset, 'pin').until, until.toISOString());
});

test('withdrawals switched off for everyone', async (t) => {
  const s = await setup(t);
  await s.ready();
  await s.paid('ada');
  await pause(s);
  assert.deepEqual(stops(await s.money()), [['switch', undefined]]);
});

test('below zero after money went back: nothing ready, and it is said', async (t) => {
  const s = await setup(t);
  await s.ready();
  const tip = await s.paid('ada');
  const { payoutId } = await requestWithdrawal(s.db, {
    profileId: ADA.id,
    amountMinor: 4_000_000n,
    currency: 'NGN',
    idempotencyKey: randomUUID(),
    providers: only(partner()),
  });
  await recordPayoutOutcome(s.db, {
    payoutId,
    provider: 'bachs-sandbox',
    providerEventId: `evt_${randomUUID()}`,
    providerReference: 'po_1',
    outcome: 'paid',
    signatureVerified: true,
    payload: {},
  });
  await s.db.transaction((tx) =>
    reverseTip(tx, {
      tipId: tip.tipId,
      partnerReversalId: `dispute.${randomUUID()}`,
      refundedMinor: 5_000_000n,
    }),
  );
  const read = await s.money();
  assert.ok(BigInt(read.readyMinor) < 0n);
  assert.equal(check(read, 'money').why, 'below_zero');
  addsUp(read);
});

test('a business that can withdraw, and each thing that stops one', async (t) => {
  const s = await setup(t);
  const { businessId, locations } = await seedBusiness(s);
  const { memberId } = await seedMember(s, {
    locationId: locations[0].id,
    profileId: TOBI.id,
  });
  await seedAgreement(s, { memberId, businessBps: 2000 });
  await s.paid('tobi', {
    sharing: { businessMemberId: memberId, sharesOn: true },
  });
  await s.sql(
    `UPDATE share_transfers SET status = 'done', deliver_minor = amount_minor
      WHERE business_id = $1`,
    [businessId],
  );
  await s.account({ businessId }, 'acct_biz');
  await s.bank({ businessId });
  const can = await s.money({ businessId });
  assert.deepEqual(stops(can), []);
  assert.equal(can.readyMinor, String(NET / 5n));
  assert.equal(can.arrivingMinor, '0');

  // Any owner who has a PIN can withdraw; it says so unless none has one.
  await askForPins(s);
  assert.deepEqual(stops(await s.money({ businessId })), [['pin', 'none']]);
  await seedManager(s, { businessId, userId: TOBI.userId });
  await givePin(s, TOBI.userId);
  assert.deepEqual(stops(await s.money({ businessId })), []);

  // Another bank, saved minutes ago, waits its 24 hours.
  await s.sql(
    `UPDATE payout_destinations SET replaced_at = now() WHERE business_id = $1`,
    [businessId],
  );
  await s.sql(
    `INSERT INTO payout_destinations (id, business_id, provider, destination_reference, bank_code,
       bank_name, account_last4, status)
     VALUES ($1, $2, 'bachs', 'pd_two', '044', 'Access Bank', '8127', 'usable')`,
    [randomUUID(), businessId],
  );
  const fresh = await s.money({ businessId });
  assert.deepEqual(stops(fresh), [['bank', 'new_bank']]);
  assert.ok(Date.parse(check(fresh, 'bank').until) > Date.now());

  await s.sql(
    `UPDATE businesses SET status = 'suspended', suspended_at = now(), suspended_reason = 'Test'
      WHERE id = $1`,
    [businessId],
  );
  assert.deepEqual(
    check(await s.money({ businessId }), 'hold').why,
    'suspended',
  );
});

test('a business’s limit for one day, used up', async (t) => {
  const s = await setup(t);
  const { businessId, locations } = await seedBusiness(s);
  const { memberId } = await seedMember(s, {
    locationId: locations[0].id,
    profileId: TOBI.id,
  });
  await seedAgreement(s, { memberId, businessBps: 2000 });
  await s.paid('tobi', {
    sharing: { businessMemberId: memberId, sharesOn: true },
  });
  await s.sql(
    `UPDATE share_transfers SET status = 'done', deliver_minor = amount_minor
      WHERE business_id = $1`,
    [businessId],
  );
  await s.account({ businessId }, 'acct_biz');
  await s.bank({ businessId });
  await s.sql(
    `UPDATE businesses SET daily_withdrawal_limit_minor = 100000 WHERE id = $1`,
    [businessId],
  );
  assert.deepEqual(stops(await s.money({ businessId })), [
    ['money', 'limit_today'],
  ]);
});

test('nobody by that id', async (t) => {
  const s = await setup(t);
  assert.equal(await s.money({ userId: randomUUID() }), null);
  assert.equal(await s.money({ businessId: randomUUID() }), null);
});

test('the payment partner: the same amount, more, less, or no answer', async (t) => {
  const s = await setup(t);
  await s.ready();
  await s.paid('ada');
  const ask = async (overrides) => {
    const active = partner(overrides);
    const answer = await readOpsMoneyPartner(s.db, {
      subject: { userId: ADA.userId },
      providers: only(active),
      now: new Date('2027-01-02T08:45:00Z'),
    });
    return { ...answer, reads: active.reads };
  };
  const same = await ask({});
  assert.deepEqual(same.reads, [['acct_ada', 'pd_ada']]);
  assert.equal(same.checkedAt, '2027-01-02T08:45:00.000Z');
  assert.deepEqual(same.reading, {
    amountMinor: String(NET),
    settlingMinor: '0',
    promisedMinor: '0',
    gapMinor: '0',
    matches: true,
    paysOut: true,
    country: 'NG',
    bankCurrency: 'NGN',
  });
  const less = await ask({ availableMinor: NET - 120_000n });
  assert.equal(less.reading.gapMinor, '120000');
  assert.equal(less.reading.matches, false);
  const more = await ask({ availableMinor: NET + 120_000n });
  assert.equal(more.reading.gapMinor, '-120000');
  assert.equal(more.reading.matches, false);
  const close = await ask({ availableMinor: NET - 10_000n });
  assert.equal(close.reading.matches, true);
  // Not settled yet is still theirs.
  const settling = await ask({
    availableMinor: 0n,
    pendingMinor: NET,
  });
  assert.equal(settling.reading.matches, true);
  assert.equal(settling.reading.settlingMinor, String(NET));
  assert.equal(
    (await ask({ bank: { currency: 'USD', status: 'usable' } })).reading
      .bankCurrency,
    'USD',
  );
  assert.equal((await ask({ down: true })).reading, null);
});

test('the payment partner still holds what a queued withdrawal or an open refund will take', async (t) => {
  const s = await setup(t);
  await s.ready();
  const tip = await s.paid('ada');
  await requestWithdrawal(s.db, {
    profileId: ADA.id,
    amountMinor: 500_000n,
    currency: 'NGN',
    idempotencyKey: randomUUID(),
    providers: only(partner()),
  });
  const read = () =>
    readOpsMoneyPartner(s.db, {
      subject: { userId: ADA.userId },
      providers: only(partner()),
      now: new Date(),
    });
  const queued = await read();
  assert.equal(queued.reading.promisedMinor, '500000');
  assert.equal(queued.reading.matches, true);
  await s.db.transaction((tx) =>
    askTipRefund(tx, {
      tipId: tip.tipId,
      staffUserId: TOBI.userId,
      approvedBy: null,
      reason: 'Paid twice.',
      now: new Date(),
    }),
  );
  const refunding = await read();
  assert.equal(refunding.reading.promisedMinor, String(500_000n + NET));
});

test('with no account at the payment partner, it is never asked', async (t) => {
  const s = await setup(t);
  const active = partner();
  assert.equal(
    await readOpsMoneyPartner(s.db, {
      subject: { userId: ADA.userId },
      providers: only(active),
      now: new Date(),
    }),
    null,
  );
  assert.deepEqual(active.reads, []);
  // Nobody at all is not the same answer as somebody with no account.
  assert.equal(
    await readOpsMoneyPartner(s.db, {
      subject: { userId: randomUUID() },
      providers: only(active),
      now: new Date(),
    }),
    undefined,
  );
});
