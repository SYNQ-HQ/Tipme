import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  createPaymentIntent,
  createQuote,
  DEMO_PROFILES,
} from '../../dist/index.js';
import {
  seedGift,
  seedOrganisation,
  seedOrganisationAccount,
} from './giving-fixtures.mjs';
import { ADA, useDatabase } from './helpers.mjs';

// Giving phase 2, slice 3a Task 1: what the database itself refuses about an organisation's
// settlement, so no later task can write a gift transfer, a bank or a setting wrongly.

const ADA_USER = DEMO_PROFILES[0].userId;
const TOBI_USER = DEMO_PROFILES[1].userId;
const refused = (promise, name) =>
  assert.rejects(promise, (error) => {
    assert.match(String(error.constraint ?? error.message), name);
    return true;
  });

test('giving settlement schema', async (t) => {
  const database = await useDatabase(t);
  const q = (text, values = []) =>
    database.pool.query(text, values).then((result) => result.rows);

  const giftOf = async (seed = {}) => {
    const { organisationId, categories } = await seedOrganisation(
      database.pool,
      seed,
    );
    const { giftId } = await seedGift(database.pool, {
      organisationId,
      categoryId: categories.offering,
    });
    return { organisationId, giftId };
  };
  const giftTransfer = (values) =>
    q(
      `INSERT INTO collect_transfers (id, kind, tip_id, profile_id, gift_id, organisation_id, account_reference,
         provider, environment, amount_minor, currency, status, idempotency_key)
       VALUES ($1, $2, NULL, $3, $4, $5, 'acct_org', 'mock', 'sandbox', 475000, 'NGN', 'ready', $6)`,
      [
        randomUUID(),
        values.kind ?? 'share',
        values.profileId ?? null,
        values.giftId,
        values.organisationId,
        values.key ?? `tipme-gift-transfer-${values.giftId}`,
      ],
    );
  const tip = async () => {
    const quote = await createQuote(database.db, {
      handle: 'ada',
      tipMinor: 1_000_000n,
      currency: 'NGN',
    });
    return createPaymentIntent(database.db, {
      quoteId: quote.quoteId,
      idempotencyKey: randomUUID(),
    });
  };
  const tipTransfer = (values) =>
    q(
      `INSERT INTO collect_transfers (id, kind, tip_id, profile_id, account_reference, provider, environment,
         amount_minor, currency, status, idempotency_key)
       VALUES ($1, 'share', $2, $3, 'acct_ada', 'mock', 'sandbox', 950000, 'NGN', 'ready', $4)`,
      [
        randomUUID(),
        values.tipId,
        values.profileId ?? ADA,
        values.key ?? `tipme-collect-${values.tipId}`,
      ],
    );
  const destination = (values) =>
    q(
      `INSERT INTO payout_destinations (id, profile_id, organisation_id, payment_account_id, provider,
         destination_reference, bank_code, bank_name, account_last4, status)
       VALUES ($1, $2, $3, $4, $5, $6, '058', 'Pretend Guaranty Bank', '1234', 'usable')`,
      [
        randomUUID(),
        values.profileId ?? null,
        values.organisationId ?? null,
        values.paymentAccountId ?? null,
        values.provider ?? 'mock',
        `dest_${randomUUID()}`,
      ],
    );
  const issue = async () => {
    const id = randomUUID();
    await q(
      `INSERT INTO issues (id, dedupe_key, kind, severity, subject, summary, opened_at)
       VALUES ($1, $2, 'giving_bank_name', 'account', '{}', 'An organisation''s bank name needs a check', now())`,
      [id, `giving_bank_name:${id}`],
    );
    return id;
  };
  const review = (values) =>
    q(
      `INSERT INTO collect_bank_name_reviews (id, profile_id, organisation_id, issue_id, destination_reference,
         source, outcome, legal_name_digest, status, decided_at)
       VALUES ($1, $2, $3, $4, 'dest_x', 'add', 'partial', repeat('a', 64), $5, CASE WHEN $5 = 'open' THEN NULL ELSE now() END)`,
      [
        randomUUID(),
        values.profileId ?? null,
        values.organisationId ?? null,
        values.issueId,
        values.status ?? 'open',
      ],
    );

  await t.test(
    'a gift share names its gift and organisation and nothing else',
    async () => {
      await database.fresh();
      const { organisationId, giftId } = await giftOf();
      await refused(
        giftTransfer({
          giftId,
          organisationId,
          key: `tipme-collect-${giftId}`,
        }),
        /collect_transfers_key/,
      );
      await refused(
        giftTransfer({ giftId, organisationId, profileId: ADA }),
        /collect_transfers_owner/,
      );
      await refused(
        giftTransfer({ giftId, organisationId, kind: 'back' }),
        /collect_transfers_/,
      );
      await giftTransfer({ giftId, organisationId });
      await refused(
        giftTransfer({ giftId, organisationId }),
        /collect_transfers_one_gift_share|collect_transfers_idempotency_key_unique/,
      );
      // The one-share index itself, with a key the unique key would not catch.
      assert.equal(
        (
          await q(
            `SELECT 1 FROM pg_indexes WHERE indexname = 'collect_transfers_one_gift_share'`,
          )
        ).length,
        1,
      );
    },
  );

  await t.test('tip transfers are unchanged', async () => {
    await database.fresh();
    const { tipId } = await tip();
    await refused(
      tipTransfer({ tipId: null, key: `tipme-collect-${randomUUID()}` }),
      /collect_transfers_(key|owner)/,
    );
    await tipTransfer({ tipId });
    await refused(tipTransfer({ tipId }), /collect_transfers_/);
  });

  await t.test(
    "an organisation's bank is one per partner account",
    async () => {
      await database.fresh();
      const { organisationId } = await seedOrganisation(database.pool, {
        merchantAccount: false,
      });
      const first = await seedOrganisationAccount(
        database.pool,
        organisationId,
      );
      const second = await seedOrganisationAccount(
        database.pool,
        organisationId,
        { receiveOnly: true },
      );
      await destination({ organisationId, paymentAccountId: first });
      await refused(
        destination({ organisationId, paymentAccountId: first }),
        /payout_destinations_organisation_account_active/,
      );
      await destination({ organisationId, paymentAccountId: second });
      // A bank before any partner account exists: one per organisation and provider.
      await destination({ organisationId, provider: 'bachs' });
      await refused(
        destination({ organisationId, provider: 'bachs' }),
        /payout_destinations_organisation_accountless_active/,
      );
      await refused(
        destination({ profileId: ADA, paymentAccountId: first }),
        /payout_destinations_account_owner|payout_destinations_owner/,
      );
      await refused(
        destination({ profileId: ADA, organisationId }),
        /payout_destinations_owner/,
      );
    },
  );

  await t.test('an organisation has one open bank-name review', async () => {
    await database.fresh();
    const { organisationId } = await seedOrganisation(database.pool);
    await review({ organisationId, issueId: await issue() });
    await refused(
      review({ organisationId, issueId: await issue() }),
      /collect_bank_name_reviews_organisation_open/,
    );
    await review({
      organisationId,
      issueId: await issue(),
      status: 'refused',
    });
    await refused(
      review({ issueId: await issue() }),
      /collect_bank_name_reviews_owner/,
    );
    await refused(
      review({ profileId: ADA, organisationId, issueId: await issue() }),
      /collect_bank_name_reviews_owner/,
    );
  });

  await t.test('fees stay within 150 to 1000 bps', async () => {
    await database.fresh();
    const { organisationId } = await seedOrganisation(database.pool);
    const setFee = (bps) =>
      q(`UPDATE giving_organisations SET custom_fee_bps = $2 WHERE id = $1`, [
        organisationId,
        bps,
      ]);
    for (const bps of [149, 1001])
      await refused(setFee(bps), /giving_organisations_custom_fee/);
    for (const bps of [150, 1000, null]) await setFee(bps);
    const rate = (free, pro, reason = 'Agreed with the owner') =>
      q(
        `INSERT INTO giving_fee_rates (id, free_bps, pro_bps, effective_from, staff_user_id, approved_by, reason)
         VALUES ($1, $2, $3, now(), $4, $5, $6)`,
        [randomUUID(), free, pro, ADA_USER, TOBI_USER, reason],
      );
    for (const [free, pro] of [
      [149, 300],
      [1001, 300],
      [500, 149],
      [500, 1001],
    ])
      await refused(rate(free, pro), /giving_fee_rates_/);
    await refused(rate(500, 300, ''), /giving_fee_rates_reason/);
    await rate(150, 1000);
    await rate(1000, 150);
  });

  await t.test('limits keep to their bounds', async () => {
    await database.fresh();
    const limits = (daily, first, allowance, delay) =>
      q(
        `INSERT INTO giving_limit_settings (id, daily_limit_minor, first_withdrawal_cap_minor, allowance_minor,
           delay_hours, effective_from, staff_user_id, approved_by, reason)
         VALUES ($1, $2, $3, $4, $5, now(), $6, NULL, 'Agreed with the owner')`,
        [randomUUID(), daily, first, allowance, delay, ADA_USER],
      );
    await limits('200000000', '50000000', '20000000', 24);
    await limits('1000000', '1000000', '0', 0);
    await limits('5000000000', '5000000000', '5000000000', 168);
    await refused(
      limits('999999', '500000', '0', 24),
      /giving_limit_settings_/,
    );
    await refused(
      limits('5000000001', '500000', '0', 24),
      /giving_limit_settings_/,
    );
    await refused(
      limits('1000000', '1000001', '0', 24),
      /giving_limit_settings_/,
    );
    await refused(limits('1000000', '0', '0', 24), /giving_limit_settings_/);
    await refused(
      limits('1000000', '500000', '5000000001', 24),
      /giving_limit_settings_/,
    );
    await refused(
      limits('1000000', '500000', '0', 169),
      /giving_limit_settings_/,
    );
  });
});
