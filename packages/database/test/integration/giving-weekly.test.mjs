import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEMO_PROFILES,
  mailSealing,
  openSecret,
  sendGivingWeeklySummaries,
} from '../../dist/index.js';
import { seedGift, seedOrganisation } from './giving-fixtures.mjs';
import { useDatabase } from './helpers.mjs';

// TipMe Giving, Task 15 (spec §6.6): the weekly summary email. Monday 07:00 Lagos, for Pro
// organisations that turned it on, to the owner only: last Lagos week's total, count and top
// category. Never a giver's name or email. Once per organisation and week.

const sealing = mailSealing(Buffer.alloc(32, 7));
// Monday 23 November 2026, 07:00 in Lagos: the week before is Monday 16 to Sunday 22 November.
const NOW = new Date('2026-11-23T06:00:00Z');
const [ADA, TOBI] = DEMO_PROFILES;

/** Mail goes only to a verified address. */
async function emailOwners(pool) {
  await pool.query(
    `UPDATE users SET email = 'owner.' || id::text || '@example.com', email_verified_at = now()
      WHERE id = ANY($1)`,
    [[ADA.userId, TOBI.userId]],
  );
}

test('giving weekly summaries', async (t) => {
  const database = await useDatabase(t);
  const { db, pool } = database;

  await t.test(
    'two Pro organisations, one with the summary on: queued 1, then nothing the same week',
    async () => {
      await database.fresh();
      await emailOwners(pool);
      const on = await seedOrganisation(pool, {
        ownerId: ADA.userId,
        plan: 'pro',
        name: 'Grace Assembly',
      });
      const off = await seedOrganisation(pool, {
        ownerId: TOBI.userId,
        plan: 'pro',
        name: 'Hope Chapel',
      });
      // Free with the switch left on after a lapse: no summary.
      const lapsed = await seedOrganisation(pool, {
        ownerId: TOBI.userId,
        plan: 'free',
        name: 'Light House',
      });
      await pool.query(
        `UPDATE giving_organisations SET weekly_summary = true WHERE id = ANY($1)`,
        [[on.organisationId, lapsed.organisationId]],
      );
      for (const org of [on, off, lapsed]) {
        const base = { organisationId: org.organisationId };
        // Sunday 22 November, 23:30 Lagos: in the week.
        await seedGift(pool, {
          ...base,
          categoryId: org.categories.tithe,
          amountMinor: 500_000n,
          createdAt: new Date('2026-11-22T22:30:00Z'),
          giverName: 'Named Giver',
        });
        // Monday 16 November, 00:30 Lagos: in the week.
        await seedGift(pool, {
          ...base,
          categoryId: org.categories.offering,
          amountMinor: 1_200_000n,
          createdAt: new Date('2026-11-15T23:30:00Z'),
        });
        await seedGift(pool, {
          ...base,
          categoryId: org.categories.tithe,
          amountMinor: 300_000n,
          createdAt: new Date('2026-11-18T10:00:00Z'),
        });
        // Failed, and outside the week (Monday 23rd in Lagos): neither counts.
        await seedGift(pool, {
          ...base,
          categoryId: org.categories.welfare,
          amountMinor: 9_000_000n,
          status: 'failed',
          createdAt: new Date('2026-11-18T11:00:00Z'),
        });
        await seedGift(pool, {
          ...base,
          categoryId: org.categories.welfare,
          amountMinor: 9_000_000n,
          createdAt: new Date('2026-11-22T23:30:00Z'),
        });
      }

      assert.deepEqual(await sendGivingWeeklySummaries(db, sealing, NOW), {
        queued: 1,
      });
      const mail = await pool.query(
        `SELECT type, user_id, dedupe_key, data_sealed FROM mail_messages WHERE type = 'giving_weekly_summary'`,
      );
      assert.equal(mail.rows.length, 1);
      const [row] = mail.rows;
      assert.equal(row.user_id, ADA.userId);
      assert.equal(
        row.dedupe_key,
        `giving_weekly:${on.organisationId}:2026-W47`,
      );
      const data = JSON.parse(openSecret(sealing.key, row.data_sealed));
      assert.deepEqual(data, {
        organisationName: 'Grace Assembly',
        organisationId: on.organisationId,
        isoWeek: '2026-W47',
        totalMinor: '2000000',
        giftCount: 3,
        topCategory: 'Offering',
      });
      assert.equal(JSON.stringify(data).includes('Named Giver'), false);

      // The same week again (a retried job): nothing more.
      assert.deepEqual(
        await sendGivingWeeklySummaries(
          db,
          sealing,
          new Date(NOW.getTime() + 3_600_000),
        ),
        { queued: 0 },
      );
      const again = await pool.query(
        `SELECT count(*)::int AS n FROM mail_messages WHERE type = 'giving_weekly_summary'`,
      );
      assert.equal(again.rows[0].n, 1);
    },
  );

  await t.test(
    'a week with no gifts sends nothing; a suspended organisation gets none',
    async () => {
      await database.fresh();
      await emailOwners(pool);
      const quiet = await seedOrganisation(pool, {
        ownerId: ADA.userId,
        plan: 'pro',
      });
      const suspended = await seedOrganisation(pool, {
        ownerId: TOBI.userId,
        plan: 'pro',
      });
      await pool.query(
        `UPDATE giving_organisations SET status = 'suspended', suspended_at = now(), suspended_reason = 'Test' WHERE id = $1`,
        [suspended.organisationId],
      );
      await pool.query(
        `UPDATE giving_organisations SET weekly_summary = true WHERE id = ANY($1)`,
        [[quiet.organisationId, suspended.organisationId]],
      );
      await seedGift(pool, {
        organisationId: suspended.organisationId,
        categoryId: suspended.categories.tithe,
        createdAt: new Date('2026-11-18T10:00:00Z'),
      });
      assert.deepEqual(await sendGivingWeeklySummaries(db, sealing, NOW), {
        queued: 0,
      });
    },
  );
});
