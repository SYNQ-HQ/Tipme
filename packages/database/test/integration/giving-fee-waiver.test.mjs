import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  checkedFeeWaiverPayload,
  currentGiftTotalOf,
  givingFeeWaiver,
  mailSealing,
  startGift,
} from '../../dist/index.js';
import { seedBusiness } from './business-fixtures.mjs';
import { seedOrganisation, seedUser } from './giving-fixtures.mjs';
import { useDatabase } from './helpers.mjs';

// TipMe Giving, Task 19: fee waivers for gifts (fee waivers spec §8, W1). Giving has kind-wide rules
// only: who pays the gift fee is the `giving`/`tip` rule in force when the gift starts. A TipMe-pays
// rule keeps the giver's total equal to the amount, is recorded on the gift (`fee_waiver_id`) and
// leaves TipMe nothing on it, so the checkout offers bank transfer only (profit guards, 27 Nov 2026).
// What a waived gift costs TipMe is O2 and its booking O1; neither is decided here.

const sealing = mailSealing(Buffer.alloc(32, 9));
const WEB = 'http://localhost:3000';
const MIN = 60_000;
const HOUR = 60 * MIN;
// Passed through today and ignored: per-organisation waiver rows are slice 3's (SEAM in fee-waivers.ts).
const ORGANISATION = randomUUID();
const tokenOf = (giftId) => `token-for-${giftId}-padded-to-twenty`;

/** The pretend boundary, by hand: records every call. */
function fakeCollection() {
  const calls = [];
  return {
    name: 'mock',
    calls,
    async start(input) {
      calls.push(input);
      const providerReference = `fake_gift_${input.giftId}`;
      return {
        providerReference,
        checkoutUrl: `/pay/${providerReference}`,
        expiresAt: new Date(Date.now() + 30 * MIN),
      };
    },
    async verify() {
      return { status: 'pending', amountMinor: 0n, currency: 'NGN' };
    },
  };
}

test('giving fee waivers', async (t) => {
  const database = await useDatabase(t);
  const { db } = database;
  const q = (text, values) =>
    database.pool.query(text, values).then((result) => result.rows);

  /** One rule row straight into the append-only table; `createdAt` is its start unless given. */
  const rule = async ({
    scope = 'kind',
    kind = 'giving',
    businessId = null,
    fee = 'tip',
    payer = 'tipme',
    startsAt,
    endsAt = null,
    createdAt = startsAt,
  }) => {
    const id = randomUUID();
    await q(
      `INSERT INTO fee_waivers (id, scope, kind, profile_id, business_id, fee, payer, starts_at,
         ends_at, reason, created_at)
       VALUES ($1, $2, $3, NULL, $4, $5, $6, $7, $8, 'Test fixture: a Giving waiver', $9)`,
      [id, scope, kind, businessId, fee, payer, startsAt, endsAt, createdAt],
    );
    return id;
  };

  const setUp = async () => {
    await database.fresh();
    const ownerId = await seedUser(database.pool);
    const org = await seedOrganisation(database.pool, { ownerId });
    const [{ slug }] = await q(
      `SELECT slug FROM giving_organisations WHERE id = $1`,
      [org.organisationId],
    );
    return { ...org, slug };
  };
  const gift = (org, extra = {}) => ({
    organisation: org.slug,
    category: 'offering',
    amountMinor: '500000',
    // What the summary showed: the amount, as the organisation pays the fee (P2-5).
    totalMinor: '500000',
    shareContact: false,
    source: 'link',
    idempotencyKey: randomUUID(),
    ...extra,
  });
  const start = (collection, input, now, extra = {}) =>
    startGift(db, { direct: collection, collect: collection }, sealing, {
      collectOn: true,
      ...input,
      urls: { webOrigin: WEB },
      receiptTokenOf: tokenOf,
      now,
      ...extra,
    });
  const gifts = () => q(`SELECT * FROM giving_gifts ORDER BY created_at`);
  const refused = (promise, code) =>
    assert.rejects(promise, (error) => {
      assert.equal(error.code, code);
      return true;
    });

  await t.test(
    'givingFeeWaiver reads the giving kind rule for that fee only, and nothing else',
    async () => {
      await setUp();
      const now = new Date();
      assert.deepEqual(
        await givingFeeWaiver(db, {
          fee: 'tip',
          organisationId: ORGANISATION,
          now,
        }),
        {
          payer: 'default',
          ruleId: null,
          endsAt: null,
        },
      );
      // Which organisation asks changes nothing until slice 3 reads per-organisation rows.
      assert.deepEqual(
        await givingFeeWaiver(db, {
          fee: 'tip',
          organisationId: randomUUID(),
          now,
        }),
        await givingFeeWaiver(db, {
          fee: 'tip',
          organisationId: ORGANISATION,
          now,
        }),
      );
      // Another kind's tip rule and Giving's withdrawal rule say nothing about the gift fee.
      await rule({ kind: 'individual', startsAt: new Date(now - HOUR) });
      const withdrawal = await rule({
        fee: 'withdrawal',
        startsAt: new Date(now - HOUR),
      });
      assert.equal(
        (
          await givingFeeWaiver(db, {
            fee: 'tip',
            organisationId: ORGANISATION,
            now,
          })
        ).payer,
        'default',
      );
      assert.equal(
        (
          await givingFeeWaiver(db, {
            fee: 'withdrawal',
            organisationId: ORGANISATION,
            now,
          })
        ).ruleId,
        withdrawal,
      );
      const endsAt = new Date(now.getTime() + 24 * HOUR);
      const id = await rule({ startsAt: new Date(now - HOUR), endsAt });
      assert.deepEqual(
        await givingFeeWaiver(db, {
          fee: 'tip',
          organisationId: ORGANISATION,
          now,
        }),
        {
          payer: 'tipme',
          ruleId: id,
          endsAt,
        },
      );
      // At its end it is over (W2): the end instant is not covered.
      assert.equal(
        (
          await givingFeeWaiver(db, {
            fee: 'tip',
            organisationId: ORGANISATION,
            now: endsAt,
          })
        ).payer,
        'default',
      );
    },
  );

  await t.test(
    'a gift started under a giving/tip/tipme rule records it; the giver pays the amount; bank transfer only',
    async () => {
      const org = await setUp();
      const now = new Date();
      const id = await rule({ startsAt: new Date(now - HOUR) });
      const collection = fakeCollection();
      await start(collection, gift(org), now);
      const [row] = await gifts();
      assert.equal(row.fee_waiver_id, id);
      assert.equal(row.amount_minor, '500000');
      assert.equal(collection.calls.length, 1);
      assert.equal(collection.calls[0].amountMinor, 500_000n);
      // TipMe keeps nothing on a waived gift, so card is never offered (profit guards).
      assert.deepEqual(collection.calls[0].paymentMethods, ['bank_transfer']);
    },
  );

  await t.test(
    'a waived gift stores no fee and is offered bank transfer only, even at ₦12,000',
    async () => {
      const org = await setUp();
      const now = new Date();
      await rule({ startsAt: new Date(now - HOUR) });
      const collection = fakeCollection();
      await start(
        collection,
        gift(org, { amountMinor: '1200000', totalMinor: '1200000' }),
        now,
      );
      const [row] = await gifts();
      assert.equal(row.fee_bps, 0);
      assert.equal(row.fee_minor, '0');
      assert.equal(row.organisation_minor, '1200000');
      assert.deepEqual(collection.calls[0].paymentMethods, ['bank_transfer']);
    },
  );

  await t.test(
    'an ended rule, an upcoming one, or a TipMe-pays rule replaced by "normal rules" records nothing',
    async () => {
      const org = await setUp();
      const now = new Date();
      await rule({
        startsAt: new Date(now - 3 * HOUR),
        endsAt: new Date(now - HOUR),
      });
      await start(fakeCollection(), gift(org), now);
      await rule({ startsAt: new Date(now.getTime() + HOUR) });
      await start(fakeCollection(), gift(org), now);
      await rule({ startsAt: new Date(now - 30 * MIN) });
      await rule({ payer: 'account', startsAt: new Date(now - 10 * MIN) });
      await start(fakeCollection(), gift(org), now);
      const rows = await gifts();
      assert.equal(rows.length, 3);
      for (const row of rows) assert.equal(row.fee_waiver_id, null);
    },
  );

  await t.test(
    'a waiver that starts or ends after the summary: the total the giver saw still stands, so the gift starts under the rule in force at the start',
    async () => {
      const org = await setUp();
      const summaryAt = new Date(Date.now() - 2 * MIN);
      const startAt = new Date();
      // Started between the summary and Give: recorded, and the giver still pays the amount.
      const started = await rule({ startsAt: new Date(startAt - MIN) });
      assert.equal(
        (
          await givingFeeWaiver(db, {
            fee: 'tip',
            organisationId: ORGANISATION,
            now: summaryAt,
          })
        ).payer,
        'default',
      );
      const collection = fakeCollection();
      await start(collection, gift(org), startAt);
      assert.equal((await gifts())[0].fee_waiver_id, started);
      assert.equal(collection.calls[0].amountMinor, 500_000n);
      // Ended between the summary and Give: not recorded, the same total.
      await database.fresh();
      const org2 = await (async () => {
        const ownerId = await seedUser(database.pool);
        const seeded = await seedOrganisation(database.pool, { ownerId });
        const [{ slug }] = await q(
          `SELECT slug FROM giving_organisations WHERE id = $1`,
          [seeded.organisationId],
        );
        return { ...seeded, slug };
      })();
      await rule({
        startsAt: new Date(startAt - HOUR),
        endsAt: new Date(startAt - MIN),
      });
      assert.equal(
        (
          await givingFeeWaiver(db, {
            fee: 'tip',
            organisationId: ORGANISATION,
            now: summaryAt,
          })
        ).payer,
        'tipme',
      );
      const after = fakeCollection();
      await start(after, gift(org2), startAt);
      assert.equal((await gifts())[0].fee_waiver_id, null);
      assert.equal(after.calls[0].amountMinor, 500_000n);
    },
  );

  await t.test(
    'a total the giver did not see is refused (as WITHDRAWAL_FEE_CHANGED): nothing stored, the partner never asked',
    async () => {
      const org = await setUp();
      const now = new Date();
      await rule({ startsAt: new Date(now - HOUR) });
      for (const totalMinor of ['500001', '499999', '0']) {
        const collection = fakeCollection();
        await refused(
          start(collection, gift(org, { totalMinor }), now),
          'GIVING_TOTAL_CHANGED',
        );
        assert.equal(collection.calls.length, 0, totalMinor);
      }
      assert.equal((await gifts()).length, 0);
    },
  );

  await t.test(
    'GIVING_TOTAL_CHANGED carries the total the server charges now, for the summary to show',
    async () => {
      const org = await setUp();
      await assert.rejects(
        start(
          fakeCollection(),
          gift(org, { totalMinor: '507500' }),
          new Date(),
        ),
        (error) => {
          assert.equal(error.code, 'GIVING_TOTAL_CHANGED');
          assert.equal(currentGiftTotalOf(error), 500_000n);
          return true;
        },
      );
      assert.equal(currentGiftTotalOf(new Error('other')), null);
    },
  );

  await t.test(
    'a repeat start of a gift that already has its checkout still checks the total against the gift’s own price',
    async () => {
      const org = await setUp();
      const collection = fakeCollection();
      const input = gift(org);
      await start(collection, input, new Date());
      await refused(
        start(collection, { ...input, totalMinor: '500001' }, new Date()),
        'GIVING_TOTAL_CHANGED',
      );
      // The matching total is the same gift and checkout, still.
      const again = await start(collection, input, new Date());
      assert.equal(again.giftId, (await gifts())[0].id);
      assert.equal(collection.calls.length, 1);
      assert.equal((await gifts()).length, 1);
    },
  );

  await t.test(
    'a repeat start keeps the waiver the gift was made under, even after the rule ended',
    async () => {
      const org = await setUp();
      // Made a little while ago, so the repeat start doesn't wait for the first one's checkout.
      const now = new Date(Date.now() - 10_000);
      const id = await rule({ startsAt: new Date(now - HOUR) });
      const collection = fakeCollection();
      const input = gift(org);
      // The first start never got its checkout (a lost answer): the gift is pending with no URL.
      const failing = {
        ...collection,
        async start() {
          throw new Error('lost answer');
        },
      };
      await assert.rejects(start(failing, input, now), /lost answer/);
      await rule({ payer: 'account', startsAt: new Date(now - 1) });
      const later = new Date(now.getTime() + 10 * MIN);
      assert.equal(
        (
          await givingFeeWaiver(db, {
            fee: 'tip',
            organisationId: ORGANISATION,
            now: later,
          })
        ).payer,
        'default',
      );
      await start(collection, input, later);
      const rows = await gifts();
      assert.equal(rows.length, 1);
      assert.equal(rows[0].fee_waiver_id, id);
      assert.deepEqual(collection.calls[0].paymentMethods, ['bank_transfer']);
    },
  );

  await t.test(
    'an organisation-scope Giving rule stays refused: by the payload check and by the table',
    async () => {
      await setUp();
      const organisationId = randomUUID();
      for (const account of [
        { businessId: organisationId },
        { profileId: organisationId },
      ])
        assert.throws(
          () =>
            checkedFeeWaiverPayload({
              scope: 'account',
              kind: 'giving',
              ...account,
              fee: 'tip',
              payer: 'tipme',
            }),
          (error) => {
            assert.equal(error.code, 'INVALID_INPUT');
            return true;
          },
        );
      // A kind-wide Giving rule is a valid payload.
      assert.equal(
        checkedFeeWaiverPayload({
          scope: 'kind',
          kind: 'giving',
          fee: 'tip',
          payer: 'tipme',
          confirmCost: true,
          costEstimateMinor: '0',
        }).kind,
        'giving',
      );
      // Not even with a real account's id: the table has no Giving account rule.
      const { businessId } = await seedBusiness(db);
      await assert.rejects(
        rule({ scope: 'account', businessId, startsAt: new Date() }),
        (error) => {
          assert.equal(error.code, '23514');
          assert.equal(error.constraint, 'fee_waivers_account');
          return true;
        },
      );
    },
  );

  await t.test(
    'fee_waiver_id names a real rule: an unknown id is refused by the table',
    async () => {
      const org = await setUp();
      await start(fakeCollection(), gift(org), new Date());
      const [row] = await gifts();
      await assert.rejects(
        q(`UPDATE giving_gifts SET fee_waiver_id = $1 WHERE id = $2`, [
          randomUUID(),
          row.id,
        ]),
        (error) => {
          assert.equal(error.code, '23503');
          return true;
        },
      );
    },
  );
});
