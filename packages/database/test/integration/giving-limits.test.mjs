import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { GIVING_LIMIT_DEFAULTS } from '@tipme/domain';
import {
  giftAllowanceUsedMinor,
  giftWaitHours,
  givingLimitsInForce,
  latestOrganisationSuspensionAt,
  restoreGivingOrganisation,
  setGivingLimits,
  suspendGivingOrganisation,
} from '../../dist/index.js';
import { seedGift, seedOrganisation, seedUser } from './giving-fixtures.mjs';
import { useDatabase } from './helpers.mjs';

// TipMe Giving slice 3a, Task 3: the organisation limits are a staff setting, and a new gift's share
// waits `delayHours` halved once per clean Lagos day (call S7), counted like You collect's.

const DAY = 86_400_000;
const NOW = new Date('2026-12-11T12:00:00+01:00');
const REASON = 'The owner’s new Giving limits, agreed today';
const dayAgo = (days, hours = 10) =>
  new Date(
    new Date('2026-12-11T00:00:00+01:00').getTime() -
      days * DAY +
      hours * 3_600_000,
  );

test('giving limits and the release wait', async (t) => {
  const database = await useDatabase(t);
  const { db } = database;
  const q = (text, values) =>
    database.pool.query(text, values).then((result) => result.rows);

  /** An organisation created `createdDaysAgo` days ago, with a successful gift on each day in `giftDays`. */
  const setUp = async ({ createdDaysAgo = 10, giftDays = [] } = {}) => {
    await database.fresh();
    const ownerId = await seedUser(database.pool);
    const org = await seedOrganisation(database.pool, { ownerId });
    await q(`UPDATE giving_organisations SET created_at = $2 WHERE id = $1`, [
      org.organisationId,
      dayAgo(createdDaysAgo, 0),
    ]);
    const gifts = [];
    for (const days of giftDays)
      gifts.push(
        await seedGift(database.pool, {
          organisationId: org.organisationId,
          categoryId: Object.values(org.categories)[0],
          createdAt: dayAgo(days),
        }),
      );
    return { ...org, gifts };
  };
  const wait = (org, limits = GIVING_LIMIT_DEFAULTS) =>
    db.transaction((tx) => giftWaitHours(tx, org.organisationId, NOW, limits));

  await t.test('with no setting the spec’s defaults apply', async () => {
    await database.fresh();
    const limits = await givingLimitsInForce(db, NOW);
    assert.deepEqual(
      { ...limits, rowId: undefined },
      { ...GIVING_LIMIT_DEFAULTS, rowId: undefined },
    );
    assert.equal(limits.rowId, null);
  });

  await t.test(
    'a stored setting applies from its time and a repeat is refused',
    async () => {
      await database.fresh();
      const staffUserId = await seedUser(database.pool);
      const next = {
        dailyLimitMinor: 300_000_000n,
        firstWithdrawalCapMinor: 60_000_000n,
        allowanceMinor: 0n,
        delayHours: 48,
      };
      const set = (limits, now) =>
        db.transaction((tx) =>
          setGivingLimits(tx, {
            ...limits,
            staffUserId,
            approvedBy: null,
            reason: REASON,
            now,
          }),
        );
      const { id } = await set(next, new Date(NOW.getTime() - DAY));
      const inForce = await givingLimitsInForce(db, NOW);
      assert.equal(inForce.rowId, id);
      assert.deepEqual(
        { ...inForce, rowId: undefined },
        { ...next, rowId: undefined },
      );
      // Before it took effect the defaults still apply.
      assert.equal(
        (await givingLimitsInForce(db, new Date(NOW.getTime() - 2 * DAY)))
          .rowId,
        null,
      );
      await assert.rejects(() => set(next, NOW), { code: 'INVALID_INPUT' });
      await assert.rejects(
        () => set({ ...next, firstWithdrawalCapMinor: 400_000_000n }, NOW),
        { code: 'INVALID_INPUT' },
      );
      const [audit] = await q(
        `SELECT action, permission FROM audit_events WHERE subject_id = $1`,
        [id],
      );
      assert.deepEqual(audit, {
        action: 'giving_limits.changed',
        permission: 'giving.fees',
      });
    },
  );

  await t.test('the wait halves per clean gift day', async () => {
    for (const [days, hours] of [
      [[], 24],
      [[1], 12],
      [[1, 2], 6],
      [[1, 2, 3], 3],
      [[1, 2, 3, 4], 1],
      [[1, 2, 3, 4, 5], 0],
    ]) {
      const org = await setUp({ giftDays: days });
      assert.equal(await wait(org), hours, `${days.length} gift days`);
    }
  });

  await t.test(
    'a day without gifts doesn’t count and today doesn’t count',
    async () => {
      // Gifts on days 1, 3 and today: two clean days (1 and 3), not three.
      const org = await setUp({ giftDays: [1, 3, 0] });
      assert.equal(await wait(org), 6);
      // Only today's gift: none yet.
      const today = await setUp({ giftDays: [0] });
      assert.equal(await wait(today), 24);
      // Two gifts on one day are one day.
      const twice = await setUp({ giftDays: [2, 2] });
      assert.equal(await wait(twice), 12);
    },
  );

  await t.test(
    'days before the organisation was created don’t count',
    async () => {
      const org = await setUp({ createdDaysAgo: 2, giftDays: [1, 4] });
      assert.equal(await wait(org), 12);
    },
  );

  await t.test('a failed gift isn’t a clean day', async () => {
    const org = await setUp({ giftDays: [1] });
    await seedGift(database.pool, {
      organisationId: org.organisationId,
      categoryId: Object.values(org.categories)[0],
      status: 'failed',
      createdAt: dayAgo(2),
    });
    assert.equal(await wait(org), 12);
  });

  await t.test('a suspension starts the count again', async () => {
    const org = await setUp({ giftDays: [1, 2, 3, 4, 5] });
    assert.equal(await wait(org), 0);
    await q(
      `UPDATE giving_organisations SET status = 'suspended', suspended_at = $2, suspended_reason = 'test' WHERE id = $1`,
      [org.organisationId, dayAgo(1)],
    );
    // The day after the suspension is today, so none of the earlier days count.
    assert.equal(await wait(org), 24);
  });

  /** Staff suspend the organisation at `at`, then restore it (the real operations). */
  const suspendAndRestore = async (org, at) => {
    const staffUserId = await seedUser(database.pool);
    const input = {
      organisationId: org.organisationId,
      staffUserId,
      reason: REASON,
    };
    await suspendGivingOrganisation(db, { ...input, now: at });
    await restoreGivingOrganisation(db, { ...input, now: at });
  };
  const suspension = async (org) =>
    (
      await q(
        `SELECT suspended_at, last_suspended_at FROM giving_organisations WHERE id = $1`,
        [org.organisationId],
      )
    )[0];

  await t.test(
    'the latest suspension: none, then its time while suspended and after a restore',
    async () => {
      const org = await setUp({ giftDays: [] });
      const latest = (before) =>
        latestOrganisationSuspensionAt(db, org.organisationId, before);
      assert.equal(await latest(NOW), null);
      const staffUserId = await seedUser(database.pool);
      const input = {
        organisationId: org.organisationId,
        staffUserId,
        reason: REASON,
      };
      const at = dayAgo(2, 12);
      await suspendGivingOrganisation(db, { ...input, now: at });
      assert.equal((await latest(NOW))?.getTime(), at.getTime());
      await restoreGivingOrganisation(db, { ...input, now: dayAgo(1, 9) });
      assert.equal((await latest(NOW))?.getTime(), at.getTime());
      // Read as of before it happened, there was none.
      assert.equal(await latest(dayAgo(3)), null);
    },
  );

  await t.test(
    'a restored organisation starts again with the full wait',
    async () => {
      // Clean days 3 and 4 ago: 6 hours. Suspended and restored 2 days ago at noon.
      const org = await setUp({ giftDays: [3, 4] });
      assert.equal(await wait(org), 6);
      await suspendAndRestore(org, dayAgo(2, 12));
      const row = await suspension(org);
      assert.equal(row.suspended_at, null);
      assert.ok(row.last_suspended_at, 'the last suspension is kept');
      // The gift days before the suspension never count.
      assert.equal(await wait(org), 24);
      // A clean gift day after the restore counts again.
      await seedGift(database.pool, {
        organisationId: org.organisationId,
        categoryId: Object.values(org.categories)[0],
        createdAt: dayAgo(1),
      });
      assert.equal(await wait(org), 12);
    },
  );

  await t.test('a suspension doesn’t refill the allowance', async () => {
    const org = await setUp({ giftDays: [] });
    const { giftId } = await seedGift(database.pool, {
      organisationId: org.organisationId,
      categoryId: Object.values(org.categories)[0],
      amountMinor: 7_000_000n,
    });
    await q(
      `INSERT INTO collect_transfers (id, kind, gift_id, organisation_id, account_reference, provider,
           environment, amount_minor, currency, status, idempotency_key)
         VALUES ($1, 'share', $2, $3, 'acct_org', 'mock', 'sandbox', 1000, 'NGN', 'waiting', $4)`,
      [
        randomUUID(),
        giftId,
        org.organisationId,
        `tipme-gift-transfer-${giftId}`,
      ],
    );
    const used = () =>
      db.transaction((tx) => giftAllowanceUsedMinor(tx, org.organisationId));
    assert.equal(await used(), 7_000_000n);
    await suspendAndRestore(org, dayAgo(0, 2));
    assert.equal(await used(), 7_000_000n);
  });

  await t.test(
    'a refused bank name review starts the count again',
    async () => {
      const org = await setUp({ giftDays: [1, 2, 3, 4, 6] });
      assert.equal(await wait(org), 0);
      const issueId = randomUUID();
      await q(
        `INSERT INTO issues (id, dedupe_key, kind, severity, subject, summary, opened_at)
       VALUES ($1, $2, 'giving_bank_name', 'account', '{}', 'An organisation''s bank name needs a check', $3)`,
        [issueId, `giving_bank_name:${issueId}`, dayAgo(3)],
      );
      await q(
        `INSERT INTO collect_bank_name_reviews (id, organisation_id, issue_id, destination_reference, source,
         outcome, legal_name_digest, status, decided_at)
       VALUES ($1, $2, $3, 'ref', 'add', 'none', $4, 'refused', $5)`,
        [randomUUID(), org.organisationId, issueId, 'a'.repeat(64), dayAgo(3)],
      );
      // Counting restarts the day after the refusal: days 2 and 1 had gifts.
      assert.equal(await wait(org), 6);
    },
  );

  await t.test(
    'a wait of zero stays zero and a longer wait needs more days',
    async () => {
      const org = await setUp({ giftDays: [1, 2, 3] });
      assert.equal(await wait(org, { delayHours: 0 }), 0);
      assert.equal(await wait(org, { delayHours: 72 }), 9);
    },
  );

  await t.test(
    'the allowance counts what givers gave on gifts with a share',
    async () => {
      const org = await setUp({ giftDays: [] });
      const categoryId = Object.values(org.categories)[0];
      const gift = (amountMinor, status = 'successful') =>
        seedGift(database.pool, {
          organisationId: org.organisationId,
          categoryId,
          amountMinor,
          status,
        });
      const withShare = async (giftId, status) => {
        await q(
          `INSERT INTO collect_transfers (id, kind, gift_id, organisation_id, account_reference, provider,
           environment, amount_minor, currency, status, idempotency_key)
         VALUES ($1, 'share', $2, $3, 'acct_org', 'mock', 'sandbox', 1000, 'NGN', $4, $5)`,
          [
            randomUUID(),
            giftId,
            org.organisationId,
            status,
            `tipme-gift-transfer-${giftId}`,
          ],
        );
      };
      const { giftId: a } = await gift(15_000_000n);
      const { giftId: b } = await gift(6_000_000n);
      await gift(9_000_000n); // no share row: not counted
      await withShare(a, 'waiting');
      await withShare(b, 'cancelled');
      const used = await db.transaction((tx) =>
        giftAllowanceUsedMinor(tx, org.organisationId),
      );
      assert.equal(used, 21_000_000n);
      const other = await setUp({});
      assert.equal(
        await db.transaction((tx) =>
          giftAllowanceUsedMinor(tx, other.organisationId),
        ),
        0n,
      );
    },
  );
});
