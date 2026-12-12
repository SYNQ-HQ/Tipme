import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  giftFeeRatesFor,
  givingFeeRatesInForce,
  mailSealing,
  setGivingFeeRates,
  setOrganisationFee,
  startGift,
} from '../../dist/index.js';
import { seedOrganisation, seedUser } from './giving-fixtures.mjs';
import { useDatabase } from './helpers.mjs';

// TipMe Giving slice 3a, Task 2: the gift fee per plan is a staff setting, and an organisation can
// have a fee of its own (P2-6, P2-7). `giftFeeRatesFor` stays the only place a gift's rate is decided;
// the rate is snapshotted on the gift (`fee_bps`) when it starts and a repeat start keeps it.

const sealing = mailSealing(Buffer.alloc(32, 9));
const WEB = 'http://localhost:3000';
const MIN = 60_000;
const tokenOf = (giftId) => `token-for-${giftId}-padded-to-twenty`;
const REASON = 'The owner’s new Giving rates, agreed today';

/** The pretend boundary, by hand. */
function fakeCollection() {
  return {
    name: 'mock',
    async start(input) {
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

test('giving fee settings', async (t) => {
  const database = await useDatabase(t);
  const { db } = database;
  const q = (text, values) =>
    database.pool.query(text, values).then((result) => result.rows);
  const collection = fakeCollection();

  const setUp = async (seed = {}) => {
    await database.fresh();
    const ownerId = await seedUser(database.pool);
    const org = await seedOrganisation(database.pool, { ownerId, ...seed });
    const [{ slug }] = await q(
      `SELECT slug FROM giving_organisations WHERE id = $1`,
      [org.organisationId],
    );
    const staffUserId = await seedUser(database.pool);
    return { ...org, slug, staffUserId };
  };
  const rates = (org, freeBps, proBps, now) =>
    db.transaction((tx) =>
      setGivingFeeRates(tx, {
        freeBps,
        proBps,
        staffUserId: org.staffUserId,
        approvedBy: null,
        reason: REASON,
        now,
      }),
    );
  const ownFee = (org, customBps, now) =>
    db.transaction((tx) =>
      setOrganisationFee(tx, {
        organisationId: org.organisationId,
        customBps,
        staffUserId: org.staffUserId,
        approvedBy: null,
        reason: REASON,
        now,
      }),
    );
  const gift = (org, extra = {}) => ({
    organisation: org.slug,
    category: 'offering',
    amountMinor: '500000',
    totalMinor: '500000',
    shareContact: false,
    source: 'link',
    idempotencyKey: randomUUID(),
    ...extra,
  });
  const start = (input, now) =>
    startGift(db, { direct: collection, collect: collection }, sealing, {
      collectOn: true,
      ...input,
      urls: { webOrigin: WEB },
      receiptTokenOf: tokenOf,
      now,
    });
  const feeOf = async (key) =>
    (
      await q(
        `SELECT fee_bps, fee_minor::text AS fee_minor FROM giving_gifts WHERE idempotency_key = $1`,
        [key],
      )
    ).map((row) => [row.fee_bps, row.fee_minor]);
  const refused = (promise, code) =>
    assert.rejects(promise, (error) => {
      assert.equal(error.code, code);
      return true;
    });

  await t.test(
    'with no setting, gifts are priced at 300 and 250 bps',
    async () => {
      const org = await setUp();
      const now = new Date();
      assert.deepEqual(
        await giftFeeRatesFor(db, { organisationId: org.organisationId, now }),
        {
          freeBps: 300n,
          proBps: 250n,
          customBps: null,
        },
      );
      assert.deepEqual(await givingFeeRatesInForce(db, now), {
        freeBps: 300n,
        proBps: 250n,
        rowId: null,
      });
    },
  );

  await t.test('a new rate applies to gifts started after it', async () => {
    const org = await setUp();
    const t0 = new Date(Date.now() - 10 * MIN);
    const before = gift(org);
    await start(before, t0);
    assert.deepEqual(await feeOf(before.idempotencyKey), [[300, '15000']]);

    const changedAt = new Date(Date.now() - 5 * MIN);
    const { id } = await rates(org, 400n, 300n, changedAt);
    assert.deepEqual(await givingFeeRatesInForce(db, new Date()), {
      freeBps: 400n,
      proBps: 300n,
      rowId: id,
    });
    const [audit] = await q(
      `SELECT permission, subject_id FROM audit_events WHERE action = 'giving_fees.changed'`,
    );
    assert.deepEqual(audit, { permission: 'giving.fees', subject_id: id });

    const after = gift(org);
    await start(after, new Date());
    assert.deepEqual(await feeOf(after.idempotencyKey), [[400, '20000']]);
    // The gift started before keeps its 300 when it is started again.
    await start(before, new Date());
    assert.deepEqual(await feeOf(before.idempotencyKey), [[300, '15000']]);
  });

  await t.test(
    'an organisation’s own fee wins on Free and Pro and outlives a plan change',
    async () => {
      const org = await setUp();
      await ownFee(org, 200n, new Date());
      const onFree = gift(org);
      await start(onFree, new Date());
      assert.deepEqual(await feeOf(onFree.idempotencyKey), [[200, '10000']]);

      await q(`UPDATE giving_organisations SET plan = 'pro' WHERE id = $1`, [
        org.organisationId,
      ]);
      const onPro = gift(org);
      await start(onPro, new Date());
      assert.deepEqual(await feeOf(onPro.idempotencyKey), [[200, '10000']]);
    },
  );

  await t.test(
    'clearing an organisation’s fee goes back to the plan rate',
    async () => {
      const org = await setUp({ plan: 'pro' });
      await ownFee(org, 200n, new Date(Date.now() - MIN));
      assert.deepEqual(await ownFee(org, null, new Date()), {
        customBps: null,
      });
      const proGift = gift(org);
      await start(proGift, new Date());
      assert.deepEqual(await feeOf(proGift.idempotencyKey), [[250, '12500']]);
      const audits = await q(
        `SELECT action, permission FROM audit_events WHERE action = 'giving_fee.set'`,
      );
      assert.equal(audits.length, 2);
      assert.ok(audits.every((row) => row.permission === 'giving.fees'));
    },
  );

  await t.test(
    'a fee outside 150 to 1000 is refused before anything is written',
    async () => {
      const org = await setUp();
      for (const bps of [149n, 1001n, -1n]) {
        await refused(rates(org, bps, 250n, new Date()), 'INVALID_INPUT');
        await refused(rates(org, 300n, bps, new Date()), 'INVALID_INPUT');
        await refused(ownFee(org, bps, new Date()), 'INVALID_INPUT');
      }
      assert.deepEqual(await q(`SELECT id FROM giving_fee_rates`), []);
      assert.deepEqual(
        await q(
          `SELECT custom_fee_bps FROM giving_organisations WHERE id = $1`,
          [org.organisationId],
        ),
        [{ custom_fee_bps: null }],
      );
      assert.deepEqual(
        await q(`SELECT id FROM audit_events WHERE action LIKE 'giving_fee%'`),
        [],
      );
    },
  );

  await t.test(
    'a fee for an organisation that does not exist is refused',
    async () => {
      const org = await setUp();
      await refused(
        ownFee({ ...org, organisationId: randomUUID() }, 300n, new Date()),
        'GIVING_ORGANISATION_NOT_FOUND',
      );
    },
  );

  await t.test(
    'an organisation’s own 400 bps fee is stored on the gift and a repeat start keeps it',
    async () => {
      const org = await setUp();
      await ownFee(org, 400n, new Date(Date.now() - 10 * MIN));
      const first = gift(org);
      const started = await start(first, new Date(Date.now() - 5 * MIN));
      assert.deepEqual(await feeOf(first.idempotencyKey), [[400, '20000']]);

      // The rate and the organisation's fee both change; the gift's snapshot does not.
      await rates(org, 500n, 350n, new Date(Date.now() - 2 * MIN));
      await ownFee(org, 600n, new Date(Date.now() - MIN));
      assert.equal(
        (
          await giftFeeRatesFor(db, {
            organisationId: org.organisationId,
            now: new Date(),
          })
        ).customBps,
        600n,
      );
      const again = await start(first, new Date());
      assert.deepEqual(await feeOf(first.idempotencyKey), [[400, '20000']]);
      assert.equal(again.giftId ?? again.id, started.giftId ?? started.id);
      assert.equal(
        (
          await q(`SELECT id FROM giving_gifts WHERE idempotency_key = $1`, [
            first.idempotencyKey,
          ])
        ).length,
        1,
      );
    },
  );
});
