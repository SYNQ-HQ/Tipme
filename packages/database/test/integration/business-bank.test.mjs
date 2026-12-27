import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  approveBusinessBankNameReview,
  bankNameReviewsForStaff,
  businessWithdrawalQuote,
  createPaymentIntent,
  createQuote,
  DEMO_PROFILES,
  mailSealing,
  markAttemptInitiated,
  recordProviderEvent,
  refuseBusinessBankNameReview,
  requestBusinessWithdrawal,
  resolveIssue,
  setBusinessBank,
  updateBusiness,
} from '../../dist/index.js';
import {
  seedAgreement,
  seedBusiness,
  seedManager,
  seedMember,
} from './business-fixtures.mjs';
import { useDatabase } from './helpers.mjs';

// A business's bank (owner, 27 Dec 2026): its account name is checked against the business's name, and
// a bank that replaces another waits 24 hours before withdrawals go to it, as an organisation's.

const [ADA, TOBI] = DEMO_PROFILES;
const OWNER = ADA.userId;
const STAFF = '00000000-0000-7000-8000-00000000f00d';
const sealing = mailSealing(Buffer.alloc(32, 7));
const HOUR = 3_600_000;
const GROSS = 4000000n;
const BPS = 5000;
const NAME = 'THE YELLOW CHILLI LTD';

const provider = () => ({
  name: 'mock',
  capabilities: { connectedAccounts: false },
  payoutCapability: async () => ({ status: 'active', requirementsDue: [] }),
  payoutBalance: async () => ({ availableMinor: 200000000n }),
  quotePayoutFee: async () => ({ feeMinor: 5000n, exact: false }),
});

test("a business's bank: name check and 24 hours after a change", async (t) => {
  const database = await useDatabase(t);
  const { db } = database;
  const q = (sql, params) =>
    database.pool.query(sql, params).then((r) => r.rows);
  const codeOf = async (promise) => {
    try {
      await promise;
      return null;
    } catch (error) {
      return error.code ?? String(error);
    }
  };

  /** The Yellow Chilli with money to withdraw: half of a ₦40,000 tip to Tobi. */
  const funded = async () => {
    await database.fresh();
    const { businessId, locations } = await seedBusiness(database);
    const { memberId } = await seedMember(database, {
      locationId: locations[0].id,
      profileId: TOBI.id,
    });
    const { agreementId } = await seedAgreement(database, {
      memberId,
      businessBps: BPS,
    });
    const quote = await createQuote(db, {
      handle: 'tobi',
      tipMinor: GROSS,
      currency: 'NGN',
    });
    const intent = await createPaymentIntent(db, {
      quoteId: quote.quoteId,
      idempotencyKey: randomUUID(),
      businessMemberId: memberId,
    });
    const [{ net }] = await q(
      `SELECT q.recipient_net_minor::text AS net FROM tips t JOIN payment_intents i ON i.id = t.intent_id
         JOIN tip_quotes q ON q.id = i.quote_id WHERE t.id = $1`,
      [intent.tipId],
    );
    await q(
      `INSERT INTO tip_business_shares (tip_id, agreement_id, business_id, business_bps, share_minor)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        intent.tipId,
        agreementId,
        businessId,
        BPS,
        ((BigInt(net) * BigInt(BPS)) / 10000n).toString(),
      ],
    );
    const reference = `mock_pay_${randomUUID()}`;
    await markAttemptInitiated(db, {
      attemptId: intent.attemptId,
      provider: 'mock',
      providerReference: reference,
    });
    await recordProviderEvent(db, {
      provider: 'mock',
      providerEventId: `evt_${randomUUID()}`,
      eventType: 'payment.succeeded',
      attemptId: intent.attemptId,
      providerReference: reference,
      amountMinor: GROSS,
      currency: 'NGN',
      providerFeeMinor: 6000n,
      signatureVerified: true,
      payload: {},
    });
    return { businessId, locationId: locations[0].id };
  };

  const save = (businessId, extra = {}) =>
    setBusinessBank(db, {
      businessId,
      userId: OWNER,
      provider: 'mock',
      destinationRef: 'dest_one',
      bankCode: '058',
      bankName: 'Guaranty Trust Bank',
      last4: '6789',
      status: 'usable',
      bankAccountName: NAME,
      changeId: randomUUID(),
      sealing,
      ...extra,
    });
  const quoteOf = (businessId, now = new Date()) =>
    businessWithdrawalQuote(db, {
      businessId,
      providers: { active: provider(), withdrawOnly: [] },
      now,
    });
  const withdraw = (businessId, now = new Date()) =>
    requestBusinessWithdrawal(db, {
      businessId,
      userId: OWNER,
      amountMinor: 500000n,
      idempotencyKey: randomUUID(),
      providers: { active: provider(), withdrawOnly: [] },
      now,
    });
  const reviews = (businessId) =>
    q(
      `SELECT r.id, r.status, r.outcome, r.bank_name_sealed AS sealed, r.destination_reference AS ref,
              i.status AS issue, i.kind, i.summary
         FROM collect_bank_name_reviews r JOIN issues i ON i.id = r.issue_id
        WHERE r.business_id = $1 ORDER BY r.created_at, r.id`,
      [businessId],
    );
  const approve = (reviewId) =>
    db.transaction((tx) =>
      approveBusinessBankNameReview(tx, {
        reviewId,
        staffUserId: STAFF,
        reason: 'Checked with the owner',
        now: new Date(),
      }),
    );

  await t.test(
    'a first bank in the business’s name can be withdrawn to at once',
    async () => {
      const { businessId } = await funded();
      assert.deepEqual(await save(businessId), {
        replaced: false,
        nameCheck: 'matched',
      });
      assert.equal((await quoteOf(businessId)).state, 'ready');
      assert.equal((await withdraw(businessId)).status, 'REQUESTED');
      assert.deepEqual(await reviews(businessId), []);
    },
  );

  await t.test(
    'a bank that replaces another waits 24 hours, then can be withdrawn to',
    async () => {
      const { businessId } = await funded();
      const start = new Date();
      await save(businessId, { now: new Date(start.getTime() - HOUR) });
      await save(businessId, {
        destinationRef: 'dest_two',
        last4: '1111',
        now: start,
      });
      const until = new Date(start.getTime() + 24 * HOUR);
      assert.deepEqual(await quoteOf(businessId, start), {
        state: 'destination_pending',
        reason: 'new_bank',
        until: until.toISOString(),
      });
      const almost = new Date(until.getTime() - 1000);
      assert.equal(
        await codeOf(withdraw(businessId, almost)),
        'PAYOUT_DESTINATION_NEEDED',
      );
      assert.equal((await q('SELECT id FROM payouts')).length, 0);
      assert.equal((await quoteOf(businessId, until)).state, 'ready');
      assert.equal((await withdraw(businessId, until)).status, 'REQUESTED');
    },
  );

  await t.test('the same bank sent again starts no wait', async () => {
    const { businessId } = await funded();
    await save(businessId, { now: new Date(Date.now() - 48 * HOUR) });
    assert.equal((await save(businessId)).replaced, false);
    assert.equal((await quoteOf(businessId)).state, 'ready');
  });

  await t.test(
    'sending the new bank again during its wait does not end or restart the wait',
    async () => {
      const { businessId } = await funded();
      const start = new Date();
      await save(businessId, { now: new Date(start.getTime() - HOUR) });
      await save(businessId, { destinationRef: 'dest_two', now: start });
      const later = new Date(start.getTime() + 5 * HOUR);
      await save(businessId, { destinationRef: 'dest_two', now: later });
      assert.equal(
        (await quoteOf(businessId, later)).until,
        new Date(start.getTime() + 24 * HOUR).toISOString(),
      );
    },
  );

  await t.test(
    'a bank our partner refused is not a change to wait for',
    async () => {
      const { businessId } = await funded();
      await save(businessId, { status: 'rejected' });
      await save(businessId, { destinationRef: 'dest_two' });
      assert.equal((await quoteOf(businessId)).state, 'ready');
    },
  );

  for (const [outcome, bankAccountName] of [
    ['partial', 'YELLOW CHILLI FOODS'],
    ['none', 'FUNKE ADEYEMI'],
  ])
    await t.test(
      `a name that is a ${outcome} match waits for staff, and nothing can be withdrawn`,
      async () => {
        const { businessId } = await funded();
        assert.equal(
          (await save(businessId, { bankAccountName })).nameCheck,
          'review',
        );
        assert.deepEqual(await quoteOf(businessId), {
          state: 'destination_pending',
          reason: 'name_check',
        });
        assert.equal(
          await codeOf(withdraw(businessId)),
          'PAYOUT_DESTINATION_NEEDED',
        );
        const [review] = await reviews(businessId);
        assert.equal(review.status, 'open');
        assert.equal(review.outcome, outcome);
        assert.equal(review.issue, 'open');
        assert.equal(review.kind, 'business_bank_name');
        // The bank's name is sealed, and never in the issue staff see in the inbox.
        assert.ok(!review.sealed.includes(bankAccountName));
        assert.ok(!review.summary.includes(bankAccountName));
        const [row] = await bankNameReviewsForStaff(db, { sealing });
        assert.equal(row.kind, 'business');
        assert.equal(row.businessId, businessId);
        assert.equal(row.businessName, 'The Yellow Chilli');
        assert.equal(row.bankAccountName, bankAccountName);
        assert.equal(row.withdrawalsHeld, true);
      },
    );

  await t.test(
    'staff approve: withdrawals open, each owner is told once, and the name is wiped',
    async () => {
      const { businessId } = await funded();
      await seedManager(database, {
        businessId,
        userId: TOBI.userId,
        role: 'owner',
      });
      await save(businessId, { bankAccountName: 'FUNKE ADEYEMI' });
      const [open] = await reviews(businessId);
      await approve(open.id);
      const [review] = await reviews(businessId);
      assert.equal(review.status, 'approved');
      assert.equal(review.sealed, null);
      assert.equal(review.issue, 'resolved');
      assert.equal((await quoteOf(businessId)).state, 'ready');
      const told = await q(
        `SELECT user_id FROM notifications WHERE kind = 'business_bank_approved' AND business_id = $1`,
        [businessId],
      );
      assert.deepEqual(
        told.map((r) => r.user_id).sort(),
        [OWNER, TOBI.userId].sort(),
      );
      assert.equal(await codeOf(approve(open.id)), 'COLLECT_ACTION_REFUSED');
    },
  );

  await t.test('an approved bank sent again stays approved', async () => {
    const { businessId } = await funded();
    await save(businessId, { bankAccountName: 'FUNKE ADEYEMI' });
    await approve((await reviews(businessId))[0].id);
    await save(businessId, { bankAccountName: 'FUNKE ADEYEMI' });
    assert.equal((await reviews(businessId)).length, 1);
    assert.equal((await quoteOf(businessId)).state, 'ready');
  });

  await t.test(
    'an approved name does not cut short the 24 hours after a change',
    async () => {
      const { businessId } = await funded();
      const start = new Date();
      await save(businessId, { now: new Date(start.getTime() - HOUR) });
      await save(businessId, {
        destinationRef: 'dest_two',
        bankAccountName: 'FUNKE ADEYEMI',
        now: start,
      });
      const [open] = await reviews(businessId);
      await approve(open.id);
      assert.equal((await quoteOf(businessId, start)).reason, 'new_bank');
    },
  );

  await t.test(
    'staff refuse: the bank is removed and owners told',
    async () => {
      const { businessId } = await funded();
      await save(businessId, { bankAccountName: 'FUNKE ADEYEMI' });
      const [open] = await reviews(businessId);
      await refuseBusinessBankNameReview(db, {
        reviewId: open.id,
        staffUserId: STAFF,
        reason: 'Not theirs',
      });
      assert.equal((await reviews(businessId))[0].status, 'refused');
      assert.equal(
        (
          await q(
            `SELECT id FROM payout_destinations WHERE business_id = $1 AND replaced_at IS NULL`,
            [businessId],
          )
        ).length,
        0,
      );
      assert.equal(
        (
          await q(
            `SELECT id FROM notifications WHERE kind = 'business_bank_refused' AND business_id = $1`,
            [businessId],
          )
        ).length,
        1,
      );
      // A refused bank was never one they were paid to: the next one doesn't wait.
      await save(businessId, { destinationRef: 'dest_two' });
      assert.equal((await quoteOf(businessId)).state, 'ready');
    },
  );

  await t.test(
    'a new bank replaces an open review, and the old one can no longer be decided',
    async () => {
      const { businessId } = await funded();
      await save(businessId, { bankAccountName: 'FUNKE ADEYEMI' });
      await save(businessId, {
        destinationRef: 'dest_two',
        bankAccountName: 'FUNKE A ADEYEMI',
      });
      const [first, second] = await reviews(businessId);
      assert.equal(first.status, 'superseded');
      assert.equal(first.sealed, null);
      assert.equal(first.issue, 'resolved');
      assert.equal(second.status, 'open');
      assert.equal(second.ref, 'dest_two');
      assert.equal(await codeOf(approve(first.id)), 'COLLECT_ACTION_REFUSED');
      await save(businessId, { destinationRef: 'dest_three' });
      assert.equal((await reviews(businessId))[1].status, 'superseded');
    },
  );

  await t.test(
    'one change saved at two providers opens one review',
    async () => {
      const { businessId } = await funded();
      const both = {
        bankAccountName: 'FUNKE ADEYEMI',
        changeId: randomUUID(),
      };
      await save(businessId, both);
      await save(businessId, {
        ...both,
        provider: 'bachs',
        destinationRef: 'dest_bachs',
      });
      const all = await reviews(businessId);
      assert.equal(all.length, 1);
      await approve(all[0].id);
      assert.deepEqual(
        await q(
          `SELECT DISTINCT name_check FROM payout_destinations WHERE business_id = $1 AND replaced_at IS NULL`,
          [businessId],
        ),
        [{ name_check: 'approved' }],
      );
    },
  );

  await t.test(
    'a business renamed after its bank was checked has to add the bank again',
    async () => {
      const { businessId } = await funded();
      await q(
        `UPDATE businesses SET status = 'pending', verified_at = NULL, verified_by = NULL WHERE id = $1`,
        [businessId],
      );
      await save(businessId);
      await updateBusiness(db, OWNER, businessId, { name: 'Funke Adeyemi' });
      assert.deepEqual(await quoteOf(businessId), {
        state: 'destination_pending',
        reason: 'name_changed',
      });
      await save(businessId, { bankAccountName: 'FUNKE ADEYEMI' });
      assert.equal((await quoteOf(businessId)).state, 'ready');
    },
  );

  await t.test(
    'renamed while its bank is with staff, a business is told to add the bank again',
    async () => {
      const { businessId } = await funded();
      await save(businessId, { bankAccountName: 'FUNKE ADEYEMI' });
      await q(`UPDATE businesses SET name = 'Mama Put' WHERE id = $1`, [
        businessId,
      ]);
      // Staff can no longer approve it, so "we're checking it" would never end.
      assert.deepEqual(await quoteOf(businessId), {
        state: 'destination_pending',
        reason: 'name_changed',
      });
    },
  );

  await t.test(
    'a different bank waits 24 hours even where another provider is first given one',
    async () => {
      const { businessId } = await funded();
      const weekAgo = new Date(Date.now() - 7 * 24 * HOUR);
      await save(businessId, { provider: 'bachs', now: weekAgo });
      // The pretend provider has no bank yet: this is its first, and a change all the same.
      const changeId = randomUUID();
      const other = { destinationRef: 'dest_two', last4: '4321', changeId };
      await save(businessId, other);
      const quote = await quoteOf(businessId);
      assert.equal(quote.state, 'destination_pending');
      assert.equal(quote.reason, 'new_bank');
      assert.equal(
        await codeOf(withdraw(businessId)),
        'PAYOUT_DESTINATION_NEEDED',
      );
      await save(businessId, { ...other, provider: 'bachs' });
      assert.equal((await quoteOf(businessId)).reason, 'new_bank');
      const later = new Date(Date.now() + 25 * HOUR);
      assert.equal((await quoteOf(businessId, later)).state, 'ready');
    },
  );

  await t.test(
    'the bank in use, saved at another provider, starts no wait',
    async () => {
      const { businessId } = await funded();
      const at = (days) => new Date(Date.now() - days * 24 * HOUR);
      await save(businessId, {
        provider: 'bachs',
        destinationRef: 'dest_old',
        last4: '1111',
        now: at(60),
      });
      await save(businessId, { provider: 'bachs', now: at(30) });
      await save(businessId);
      assert.equal((await quoteOf(businessId)).state, 'ready');
    },
  );

  await t.test('going back to an old bank waits too', async () => {
    const { businessId } = await funded();
    const at = (days) => new Date(Date.now() - days * 24 * HOUR);
    await save(businessId, { now: at(9) });
    await save(businessId, {
      destinationRef: 'dest_two',
      last4: '4321',
      now: at(5),
    });
    await save(businessId);
    assert.equal((await quoteOf(businessId)).reason, 'new_bank');
  });

  await t.test(
    'staff can’t close the issue without deciding the bank',
    async () => {
      const { businessId } = await funded();
      await save(businessId, { bankAccountName: 'FUNKE ADEYEMI' });
      const [{ id: issueId }] = await q(
        `SELECT id FROM issues WHERE kind = 'business_bank_name'`,
      );
      await assert.rejects(
        resolveIssue(db, {
          issueId,
          staffUserId: STAFF,
          reason: 'Closing it here',
          outcome: 'other',
        }),
        (error) => error.detail === 'use_bank_name_decide',
      );
      assert.equal((await reviews(businessId))[0].issue, 'open');
    },
  );

  await t.test('a bank saved before this check keeps working', async () => {
    const { businessId } = await funded();
    await save(businessId);
    await q(
      `UPDATE payout_destinations SET name_check = NULL, name_digest = NULL WHERE business_id = $1`,
      [businessId],
    );
    assert.equal((await quoteOf(businessId)).state, 'ready');
    assert.equal((await withdraw(businessId)).status, 'REQUESTED');
  });

  await t.test('only an owner saves the business’s bank', async () => {
    const { businessId, locationId } = await funded();
    await seedManager(database, {
      businessId,
      userId: TOBI.userId,
      locationId,
    });
    assert.equal(
      await codeOf(save(businessId, { userId: TOBI.userId })),
      'OWNER_REQUIRED',
    );
    assert.equal(
      await codeOf(save(businessId, { bankAccountName: ' . ' })),
      'INVALID_INPUT',
    );
    assert.equal((await q('SELECT id FROM payout_destinations')).length, 0);
  });
});
