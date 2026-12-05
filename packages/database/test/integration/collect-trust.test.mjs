import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  COLLECT_DEFAULTS,
  DEMO_PROFILES,
  cleanTipDays,
  confirmAccountReset,
  latestBadEventAt,
  mailSealing,
  openIssue,
  openSecret,
  startAccountReset,
  tipWaitHours,
} from '../../dist/index.js';
import { ADA, TOBI, useDatabase } from './helpers.mjs';

// You collect trust limits, Task 2 (spec 2026-12-05 §4.2, §4.3): a recipient's clean Lagos tip days
// since their latest bad event, and the wait they give. Every time here is pinned: Lagos day 0 is
// 1 Nov 2026 (Lagos is UTC+1 all year), and each test passes its own `now`.

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const DAY0 = Date.UTC(2026, 9, 31, 23); // 1 Nov 2026 00:00 in Lagos
/** `hour` hours (and `minute` minutes) into Lagos day `day`. */
const at = (day, hour = 0, minute = 0) =>
  new Date(DAY0 + day * DAY + hour * HOUR + minute * 60_000);

const ADA_USER = DEMO_PROFILES[0].userId;
const DEFAULTS = { ...COLLECT_DEFAULTS };

/** Rows written as they are, with triggers bypassed (as other tests place states). */
async function raw(pool, write) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL session_replication_role = replica');
    await write((text, params) => client.query(text, params));
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

/** A fresh database where Ada's page was made at 10:00 on Lagos day `createdDay`. */
async function setup(t, { createdDay = 0 } = {}) {
  const database = await useDatabase(t);
  await database.fresh();
  await raw(database.pool, (q) =>
    q(`UPDATE profiles SET created_at = $2 WHERE id = $1`, [
      ADA,
      at(createdDay, 10),
    ]),
  );
  const { db } = database;
  return {
    database,
    pool: database.pool,
    wait: (now, settings = DEFAULTS, profileId = ADA) =>
      db.transaction((tx) => tipWaitHours(tx, profileId, now, settings)),
    clean: (now, cap = 100, profileId = ADA) =>
      db.transaction((tx) => cleanTipDays(tx, profileId, now, cap)),
    badAt: (before, profileId = ADA) =>
      db.transaction((tx) => latestBadEventAt(tx, profileId, before)),
  };
}

/** A tip to `profileId` completed at `completedAt` (quote, intent, attempt and tip). */
async function tipAt(
  pool,
  completedAt,
  { profileId = ADA, status = 'SUCCEEDED' } = {},
) {
  const quoteId = randomUUID();
  const intentId = randomUUID();
  const attemptId = randomUUID();
  const tipId = randomUUID();
  await raw(pool, async (q) => {
    await q(
      `INSERT INTO tip_quotes (id, profile_id, currency, tip_minor, platform_fee_minor,
         provider_fee_minor, payer_total_minor, recipient_net_minor, fee_policy_version, expires_at)
       VALUES ($1, $2, 'NGN', 100000, 0, 0, 100000, 100000, 'test', $3)`,
      [quoteId, profileId, completedAt],
    );
    await q(
      `INSERT INTO payment_intents (id, quote_id, profile_id, idempotency_key, request_fingerprint,
         status, expires_at)
       VALUES ($1, $2, $3, $4, 'fp', 'SUCCEEDED', $5)`,
      [intentId, quoteId, profileId, randomUUID(), completedAt],
    );
    await q(
      `INSERT INTO payment_attempts (id, intent_id, attempt_number, status, created_at)
       VALUES ($1, $2, 1, 'VERIFIED_SUCCEEDED', $3)`,
      [attemptId, intentId, completedAt],
    );
    await q(
      `INSERT INTO tips (id, intent_id, profile_id, currency, gross_minor, status, completed_at,
         created_at)
       VALUES ($1, $2, $3, 'NGN', 100000, $4, $5, $5)`,
      [tipId, intentId, profileId, status, completedAt],
    );
  });
  return { tipId, attemptId };
}

/** One tip at noon on each Lagos day in `days`; returns them by day. */
async function tipsOn(pool, days, options) {
  const byDay = {};
  for (const day of days) byDay[day] = await tipAt(pool, at(day, 12), options);
  return byDay;
}

async function issueAt(pool, { kind, subject, openedAt, severity = 'money' }) {
  const id = randomUUID();
  await raw(pool, (q) =>
    q(
      `INSERT INTO issues (id, dedupe_key, kind, severity, subject, summary, opened_at)
       VALUES ($1, $2, $3, $4, $5::jsonb, 'Test fixture', $6)`,
      [id, `test.${id}`, kind, severity, JSON.stringify(subject), openedAt],
    ),
  );
  return id;
}

async function auditAt(pool, { action, subjectType, subjectId, createdAt }) {
  await raw(pool, (q) =>
    q(
      `INSERT INTO audit_events (id, action, subject_type, subject_id, reason, created_at)
       VALUES ($1, $2, $3, $4, 'Test fixture', $5)`,
      [randomUUID(), action, subjectType, subjectId, createdAt],
    ),
  );
}

async function transferFor(pool, { tipId, profileId = ADA }) {
  const id = randomUUID();
  await raw(pool, (q) =>
    q(
      `INSERT INTO collect_transfers (id, kind, tip_id, profile_id, provider, environment,
         amount_minor, currency, status, review_reason, idempotency_key)
       VALUES ($1, 'share', $2::uuid, $3, 'mock', 'sandbox', 95000, 'NGN', 'review', 'staff',
               'tipme-collect-' || $2::text)`,
      [id, tipId, profileId],
    ),
  );
  return id;
}

/**
 * The shape every bad-event test shares: tips on Lagos days 0 to 5, the bad event written at noon
 * on day 2 by `place`, and `now` early on day 6. Days 3, 4 and 5 are clean, so the wait is 3 hours
 * (24 halved three times); without the event all six days would count and it would be 0.
 */
async function resetsAtDayTwo(t, place) {
  const context = await setup(t);
  const tips = await tipsOn(context.pool, [0, 1, 2, 3, 4, 5]);
  const now = at(6, 1);
  assert.equal(await context.wait(now), 0, 'six clean days before the event');
  const eventAt = at(2, 12);
  await place({ ...context, tips, eventAt });
  assert.deepEqual(await context.badAt(now), eventAt);
  assert.equal(await context.clean(now), 3);
  assert.equal(await context.wait(now), 3);
  return context;
}

test('five clean tip days give 0', async (t) => {
  const { pool, wait, clean } = await setup(t);
  await tipsOn(pool, [0, 1, 2, 3, 4]);
  const ladder = [];
  for (let day = 0; day <= 5; day += 1) ladder.push(await wait(at(day, 0, 1)));
  assert.deepEqual(ladder, [24, 12, 6, 3, 1, 0]);
  // The count stops at the cap it is given.
  assert.equal(await clean(at(5, 0, 1), 3), 3);
  assert.equal(await clean(at(5, 0, 1), 0), 0);
});

test('a day with no tips does not count', async (t) => {
  const { pool, wait, clean } = await setup(t);
  await tipsOn(pool, [0, 2]);
  // Day 1 has only a tip that failed, and a tip to someone else.
  await tipAt(pool, at(1, 12), { status: 'FAILED' });
  await tipAt(pool, at(1, 12), { profileId: TOBI });
  assert.equal(await clean(at(3, 1)), 2);
  assert.equal(await wait(at(3, 1)), 6);
});

test('today never counts', async (t) => {
  const { pool, wait, clean } = await setup(t);
  await tipsOn(pool, [0, 1]);
  await tipAt(pool, at(2, 0, 30));
  // Late on day 2, with a tip on it: still two clean days.
  assert.equal(await clean(at(2, 23, 59)), 2);
  assert.equal(await wait(at(2, 23, 59)), 6);
  // A minute into day 3, day 2 is complete and counts.
  assert.equal(await clean(at(3, 0, 1)), 3);
});

test('a dispute resets clean days', async (t) => {
  await resetsAtDayTwo(t, async ({ pool, tips, eventAt }) => {
    // On a tip from day 0, later decided in the recipient's favour (D11: counted when opened).
    await raw(pool, (q) =>
      q(
        `INSERT INTO disputes (id, provider, partner_dispute_id, tip_id, amount_minor, currency,
           status, held_minor, last_event_at, created_at, decided_at, settled_at)
         VALUES (gen_random_uuid(), 'mock', $1, $2, 100000, 'NGN', 'won', 0, $4, $3, $4, $4)`,
        [`dsp_${randomUUID()}`, tips[0].tipId, eventAt, at(3, 9)],
      ),
    );
  });
});

test('a chargeback or partner refund resets clean days', async (t) => {
  await resetsAtDayTwo(t, async ({ database, pool, tips, eventAt }) => {
    // Through the real openIssue, with only the attempt (as payouts.ts opens it): it fills the
    // subject's profileId, which is what the bad-event query reads.
    const { id } = await database.db.transaction((tx) =>
      openIssue(tx, {
        dedupeKey: `test.reversed.${randomUUID()}`,
        kind: 'payment_reversed',
        subject: { attemptId: tips[1].attemptId, refundState: 'pending' },
        now: eventAt,
      }),
    );
    const {
      rows: [issue],
    } = await pool.query(`SELECT subject FROM issues WHERE id = $1`, [id]);
    assert.equal(issue.subject.profileId, ADA);
    assert.equal(issue.subject.tipId, tips[1].tipId);
    // One on someone else's tip, later, changes nothing for Ada.
    const tobi = await tipAt(pool, at(1, 12), { profileId: TOBI });
    await database.db.transaction((tx) =>
      openIssue(tx, {
        dedupeKey: `test.reversed.${randomUUID()}`,
        kind: 'payment_reversed',
        subject: { attemptId: tobi.attemptId },
        now: at(4, 12),
      }),
    );
  });
});

test('a refund over what was received (no attempt) resets clean days too', async (t) => {
  await resetsAtDayTwo(t, async ({ tips, pool, eventAt }) => {
    // reversals.ts's refund_over_net shape: tipId and profileId, no attemptId.
    await issueAt(pool, {
      kind: 'payment_reversed',
      subject: { tipId: tips[1].tipId, profileId: ADA },
      openedAt: eventAt,
    });
  });
});

test('a staff refund resets clean days', async (t) => {
  await resetsAtDayTwo(t, async ({ pool, tips, eventAt }) => {
    const refund = (tipId, status, createdAt) =>
      raw(pool, (q) =>
        q(
          `INSERT INTO tip_refunds (id, tip_id, status, amount_minor, currency, provider,
             provider_reference, failure, requested_by, reason, created_at, updated_at)
           VALUES (gen_random_uuid(), $1, $2, 100000, 'NGN', 'mock', $3, $4, $5,
                   'Test fixture', $6, $6)`,
          [
            tipId,
            status,
            `ref_${randomUUID()}`,
            status === 'FAILED' ? 'refused' : null,
            ADA_USER,
            createdAt,
          ],
        ),
      );
    await refund(tips[1].tipId, 'PAID', eventAt);
    // A failed one, later, is not a bad event.
    await refund(tips[3].tipId, 'FAILED', at(4, 12));
  });
});

test('a page suspension resets clean days', async (t) => {
  await resetsAtDayTwo(t, async ({ pool, eventAt }) => {
    await auditAt(pool, {
      action: 'page.suspended',
      subjectType: 'profile',
      subjectId: ADA,
      createdAt: eventAt,
    });
    // Lifted the next day: the suspension still counts for its day.
    await auditAt(pool, {
      action: 'page.unsuspended',
      subjectType: 'profile',
      subjectId: ADA,
      createdAt: at(3, 9),
    });
    // Someone else's suspension, later, changes nothing for Ada.
    await auditAt(pool, {
      action: 'page.suspended',
      subjectType: 'profile',
      subjectId: TOBI,
      createdAt: at(4, 12),
    });
  });
});

test('an account takeover freeze resets clean days', async (t) => {
  await resetsAtDayTwo(t, async ({ pool, eventAt }) => {
    const hold = async (reason, createdAt) => {
      const issueId = await issueAt(pool, {
        kind: 'account_takeover_reported',
        subject: { profileId: ADA },
        openedAt: createdAt,
        severity: 'account',
      });
      await raw(pool, (q) =>
        q(
          `INSERT INTO withdrawal_holds (id, profile_id, reason, issue_id, created_at, released_at)
           VALUES (gen_random_uuid(), $1, $2, $3, $4, $5)`,
          [ADA, reason, issueId, createdAt, at(3, 9)],
        ),
      );
    };
    // Released the next day: it still counts for its day.
    await hold('account_takeover', eventAt);
    // A hold for another reason, later, is not a bad event.
    await hold('in_debt', at(4, 12));
  });
});

test('a staff hold on a transfer resets clean days', async (t) => {
  await resetsAtDayTwo(t, async ({ pool, tips, eventAt }) => {
    const transferId = await transferFor(pool, { tipId: tips[1].tipId });
    await auditAt(pool, {
      action: 'collect_transfer.held',
      subjectType: 'collect_transfer',
      subjectId: transferId,
      createdAt: eventAt,
    });
    // A hold on someone else's transfer, later, changes nothing for Ada.
    const tobi = await tipAt(pool, at(1, 12), { profileId: TOBI });
    const tobiTransfer = await transferFor(pool, {
      tipId: tobi.tipId,
      profileId: TOBI,
    });
    await auditAt(pool, {
      action: 'collect_transfer.held',
      subjectType: 'collect_transfer',
      subjectId: tobiTransfer,
      createdAt: at(4, 12),
    });
  });
});

test('a same-bank flag resets clean days', async (t) => {
  await resetsAtDayTwo(t, async ({ pool, eventAt }) => {
    await issueAt(pool, {
      kind: 'collect_same_bank',
      subject: { profileId: ADA },
      openedAt: eventAt,
    });
    await issueAt(pool, {
      kind: 'collect_same_bank',
      subject: { profileId: TOBI },
      openedAt: at(4, 12),
    });
  });
});

test('a bad event late in a tip day spoils that day', async (t) => {
  const { pool, wait, clean, badAt } = await setup(t);
  await tipsOn(pool, [0, 1, 2, 3, 4]);
  // 23:50 in Lagos on day 3 (22:50 UTC), after that day's noon tip; another tip at 23:55.
  const late = at(3, 23, 50);
  await auditAt(pool, {
    action: 'page.suspended',
    subjectType: 'profile',
    subjectId: ADA,
    createdAt: late,
  });
  await tipAt(pool, at(3, 23, 55));
  assert.deepEqual(await badAt(at(5, 1)), late);
  // Only day 4 counts.
  assert.equal(await clean(at(5, 1)), 1);
  assert.equal(await wait(at(5, 1)), 12);
  // An event after `before` is not read.
  assert.equal(await badAt(at(3, 23, 49)), null);
});

test('a tip at exactly Lagos midnight counts for the day it starts', async (t) => {
  const { pool, clean } = await setup(t);
  // 00:00:00.000 Lagos on days 1 and 2, nothing else.
  await tipAt(pool, at(1));
  await tipAt(pool, at(2));
  // At 00:00:00.000 on day 2 (today's start): only day 1 counts, the tip at today's start does not.
  assert.equal(await clean(at(2)), 1);
  // A millisecond before day 2 starts, day 1 is still today: nothing counts.
  assert.equal(await clean(new Date(at(2).getTime() - 1)), 0);
  assert.equal(await clean(at(3)), 2);
});

test('a bad event in the last millisecond of a day spoils that day, not the next', async (t) => {
  const { pool, clean, badAt } = await setup(t);
  await tipsOn(pool, [0, 1, 2, 3]);
  // 23:59:59.9995 Lagos on day 1 (Postgres keeps microseconds; a JS Date can't say it): it must
  // not round up into day 2. Read back to the millisecond, it is 23:59:59.999.
  await raw(pool, (q) =>
    q(
      `INSERT INTO audit_events (id, action, subject_type, subject_id, reason, created_at)
       VALUES ($1, 'page.suspended', 'profile', $2, 'Test fixture',
               $3::timestamptz - interval '500 microseconds')`,
      [randomUUID(), ADA, at(2)],
    ),
  );
  assert.deepEqual(await badAt(at(4, 1)), new Date(at(2).getTime() - 1));
  // Days 2 and 3 count.
  assert.equal(await clean(at(4, 1)), 2);
});

test('an anonymous report alone does not reset', async (t) => {
  const { pool, wait, badAt } = await setup(t);
  await tipsOn(pool, [0, 1, 2, 3, 4]);
  await raw(pool, (q) =>
    q(
      `INSERT INTO profile_reports (id, profile_id, reason, at_minute)
       VALUES (gen_random_uuid(), $1, 'scam', $2)`,
      [ADA, at(2, 12)],
    ),
  );
  await issueAt(pool, {
    kind: 'profile_reported',
    subject: { profileId: ADA },
    openedAt: at(2, 12),
    severity: 'account',
  });
  assert.equal(await badAt(at(5, 1)), null);
  assert.equal(await wait(at(5, 1)), 0);
});

test('with delayHours 72 the ladder takes seven clean days', async (t) => {
  const { pool, wait, clean } = await setup(t);
  await tipsOn(pool, [0, 1, 2, 3, 4, 5, 6, 7]);
  const settings = { ...DEFAULTS, delayHours: 72 };
  const ladder = [];
  for (let day = 0; day <= 8; day += 1)
    ladder.push(await wait(at(day, 0, 1), settings));
  assert.deepEqual(ladder, [72, 36, 18, 9, 4, 2, 1, 0, 0]);
  assert.equal(await clean(at(8, 0, 1)), 8);
  // No wait set: nothing to count.
  assert.equal(await wait(at(0, 0, 1), { ...DEFAULTS, delayHours: 0 }), 0);
});

// ---------------------------------------------------------------------------------------------
// Counting starts at the page's created_at, which an account reset keeps (spec §4.2).

const sealing = mailSealing(Buffer.alloc(32, 7));

/** A staff member holding accounts.reset (as account-reset.test.mjs makes one). */
async function resetter(pool) {
  const id = randomUUID();
  await pool.query(
    `INSERT INTO users (id, phone_e164, email, email_verified_at)
     VALUES ($1, '+2348000000777', 'ops.lead@example.com', now())`,
    [id],
  );
  await pool.query(
    `INSERT INTO roles (id, name) VALUES ('resetter', 'resetter') ON CONFLICT DO NOTHING`,
  );
  await pool.query(
    `INSERT INTO role_permissions (role_id, permission) VALUES ('resetter', 'accounts.reset')
     ON CONFLICT DO NOTHING`,
  );
  await pool.query(
    `INSERT INTO staff (user_id, role_id, granted_at, enrolled_at)
     VALUES ($1, 'resetter', now(), now())`,
    [id],
  );
  return id;
}

test('counting starts at created_at, unchanged by an account reset', async (t) => {
  const { database, pool, wait, clean } = await setup(t, { createdDay: 2 });
  await tipsOn(pool, [0, 1, 2, 3, 4]);
  // Days 0 and 1 are before the page was made: only 2, 3 and 4 count.
  assert.equal(await clean(at(5, 1)), 3);
  assert.equal(await wait(at(5, 1)), 3);

  await pool.query(
    `UPDATE users SET email = 'ada@example.com', email_verified_at = now() WHERE id = $1`,
    [ADA_USER],
  );
  const staffUserId = await resetter(pool);
  const started = await startAccountReset(database.db, {
    profileId: ADA,
    staffUserId,
    reason: 'She asked by email to start her page again',
    sealing,
  });
  const {
    rows: [mail],
  } = await pool.query(
    `SELECT data_sealed FROM mail_messages WHERE dedupe_key = $1`,
    [`account_reset_confirm.${started.resetId}`],
  );
  const { token } = JSON.parse(openSecret(sealing.key, mail.data_sealed));
  const result = await confirmAccountReset(database.db, {
    token,
    userId: ADA_USER,
    sealing,
  });
  assert.equal(result.state, 'done', result.refusal);

  const {
    rows: [profile],
  } = await pool.query(`SELECT created_at FROM profiles WHERE id = $1`, [ADA]);
  assert.deepEqual(profile.created_at, at(2, 10));
  assert.equal(await clean(at(5, 1)), 3);
  assert.equal(await wait(at(5, 1)), 3);
});
