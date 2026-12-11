import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { newTotpSecret, totpAt } from '../../packages/domain/dist/index.js';
import {
  approveRequest,
  bookGiftPayment,
  ensureOwnerRole,
  mailSealing,
  registerRealSeriousActions,
  releaseWaitingTransfers,
  requestSeriousAction,
  sealSecret,
} from '../../packages/database/dist/index.js';
import {
  seedGift,
  seedOrganisation,
  seedOrganisationAccount,
  seedOrganisationBank,
} from '../../packages/database/test/integration/giving-fixtures.mjs';
import { useDatabase } from '../../packages/database/test/integration/helpers.mjs';

// Giving phase 2, behaviour that exists only once slices 2 and 3a are both in (split plan §4). Each
// test drives the real serious action `giving_route.switch` (slice 2), requested by one staff member
// and approved by another, against slice 3a's real rules. Pretend provider and made-up partner
// accounts only: nothing here reaches the payment partner.
//
// 3b: "a withdrawal spanning a real merchant account" (split plan §4, third item) belongs to slice
// 3b, which builds withdrawals (ruling R24). 3a has none, so that test is added with 3b.

const sealing = mailSealing(Buffer.alloc(32, 7));
const key = Buffer.alloc(32, 9);
const REASON = 'The organisation asked to move';
const DAY = 24 * 3_600_000;

test('switching routes against slice 3a’s rules', async (t) => {
  const database = await useDatabase(t);
  const { db } = database;
  const q = (text, values) =>
    database.pool.query(text, values).then((result) => result.rows);
  registerRealSeriousActions();
  const people = new Map();

  /** A staff member (the Owner role) with an authenticator and a fresh ops session. */
  const staff = async () => {
    const [{ id }] = await q(
      `INSERT INTO users (id, email, email_verified_at) VALUES (gen_random_uuid(), $1, now()) RETURNING id`,
      [`staff.${randomUUID().slice(0, 8)}@example.com`],
    );
    await q(
      `INSERT INTO staff (user_id, role_id, granted_at, enrolled_at) VALUES ($1, 'owner', now(), now())`,
      [id],
    );
    const secret = newTotpSecret();
    await q(
      `INSERT INTO staff_totp (user_id, secret_enc, confirmed_at) VALUES ($1, $2, now())`,
      [id, sealSecret(key, secret)],
    );
    const [{ id: sessionId }] = await q(
      `INSERT INTO sessions (id, user_id, token_sha256, created_at, last_seen_at, expires_at)
       VALUES (gen_random_uuid(), $1, $2, now(), now(), now() + interval '1 day') RETURNING id`,
      [id, randomBytes(32).toString('hex')],
    );
    const [{ id: grantId }] = await q(
      `INSERT INTO ops_sessions (id, user_id, session_id, token_sha256, created_at, last_seen_at, expires_at, last_totp_at)
       VALUES (gen_random_uuid(), $1, $2, $3, now(), now(), now() + interval '1 hour', now()) RETURNING id`,
      [id, sessionId, randomBytes(32).toString('hex')],
    );
    people.set(id, { secret, grantId });
    return id;
  };
  const services = () => ({
    sealing,
    authCodeSecret: 'test-auth-code-secret-of-enough-length',
  });

  /**
   * The real switch: one person asks, a second (new each time, so no code is reused) approves.
   * Resolves to the approval's outcome; a refusal at the ask rejects with its code.
   */
  const switchRoute = async (organisationId, to, provider) => {
    const asker = await staff();
    const asked = await requestSeriousAction(db, {
      name: 'giving_route.switch',
      payload: { organisationId, to, provider },
      actorId: asker,
      grantId: people.get(asker).grantId,
      reason: REASON,
      services: services(),
    });
    assert.equal(asked.state, 'pending');
    const approver = await staff();
    return approveRequest(db, {
      requestId: asked.requestId,
      actorId: approver,
      code: totpAt(
        people.get(approver).secret,
        BigInt(Math.floor(Date.now() / 30_000)),
      ),
      key,
      services: services(),
    });
  };
  const routeOf = async (organisationId) =>
    (
      await q(`SELECT giving_route FROM giving_organisations WHERE id = $1`, [
        organisationId,
      ])
    )[0].giving_route;
  const switchesOf = async (organisationId) =>
    (
      await q(
        `SELECT count(*)::int n FROM giving_route_switches WHERE organisation_id = $1`,
        [organisationId],
      )
    )[0].n;

  const setUp = async () => {
    await database.fresh();
    await ensureOwnerRole(db);
    await q(
      `INSERT INTO feature_switches (key, enabled, source, changed_at, reason)
       VALUES ('giving_collect', true, 'staff', now(), 'Set by a test')
       ON CONFLICT (key) DO UPDATE SET enabled = true`,
    );
    // A second staff member exists from the start, so every switch needs two people.
    await staff();
  };

  await t.test(
    '(a) a switch to You collect is refused by the real collectAccountReady until the receive-only account and a checked bank exist',
    async () => {
      await setUp();
      // On the direct route, with its own (made-up) partner merchant account.
      const org = await seedOrganisation(database.pool, { route: 'direct' });
      const toCollect = () =>
        switchRoute(org.organisationId, 'collect', 'bachs-sandbox');
      const refused = async (why) => {
        await assert.rejects(
          toCollect(),
          (error) => error.code === 'GIVING_ROUTE_NOT_READY',
          why,
        );
        assert.equal(await routeOf(org.organisationId), 'direct', why);
        assert.equal(await switchesOf(org.organisationId), 0, why);
      };

      await refused('no receive-only account and no bank');
      // A checked bank, but no receive-only account to hold it.
      await seedOrganisationBank(database.pool, org.organisationId, {
        provider: 'bachs',
      });
      await refused('a checked bank but no receive-only account');
      // The receive-only account, its bank still under the name check.
      const receiveOnly = await seedOrganisationAccount(
        database.pool,
        org.organisationId,
        {
          provider: 'bachs',
          environment: 'sandbox',
          receiveOnly: true,
        },
      );
      await q(
        `UPDATE payout_destinations SET replaced_at = now()
          WHERE organisation_id = $1 AND replaced_at IS NULL`,
        [org.organisationId],
      );
      await seedOrganisationBank(database.pool, org.organisationId, {
        provider: 'bachs',
        paymentAccountId: receiveOnly,
        nameCheck: 'review',
      });
      await refused('a receive-only account whose bank is still being checked');

      // Both ready: the bank on the receive-only account passed the name check.
      await q(
        `UPDATE payout_destinations SET name_check = 'matched'
          WHERE organisation_id = $1 AND replaced_at IS NULL`,
        [org.organisationId],
      );
      const approved = await toCollect();
      assert.equal(approved.status, 'approved');
      assert.equal(await routeOf(org.organisationId), 'collect');
      assert.equal(await switchesOf(org.organisationId), 1);
    },
  );

  await t.test(
    '(b) a switch to direct releases held You collect money through slice 3’s due rule (F1)',
    async () => {
      await setUp();
      const org = await seedOrganisation(database.pool, { route: 'collect' });
      await seedOrganisationBank(database.pool, org.organisationId);
      // A booked ₦6,000 You collect gift at 3%: its share waits for the organisation.
      const amountMinor = 600_000n;
      const feeMinor = 18_000n;
      const { giftId } = await seedGift(database.pool, {
        organisationId: org.organisationId,
        categoryId: org.categories.tithe,
        amountMinor,
        // Paid ten minutes ago, so the share is due to be looked at now (its next try is then).
        createdAt: new Date(Date.now() - 10 * 60_000),
      });
      await q(
        `UPDATE giving_gifts SET route = 'collect', fee_bps = 300, fee_minor = $2,
                organisation_minor = $3, charge_reference = 'ch_' || id::text WHERE id = $1`,
        [giftId, String(feeMinor), String(amountMinor - feeMinor)],
      );
      await db.transaction((tx) =>
        bookGiftPayment(
          tx,
          {
            id: giftId,
            organisationId: org.organisationId,
            route: 'collect',
            amountMinor,
            currency: 'NGN',
            feeMinor,
            organisationMinor: amountMinor - feeMinor,
          },
          0n,
        ),
      );
      // Its release is tomorrow, whatever the allowance decided.
      const tomorrow = new Date(Date.now() + DAY);
      await q(
        `UPDATE collect_transfers SET release_after = $2 WHERE gift_id = $1`,
        [giftId, tomorrow],
      );
      const share = async () =>
        (
          await q(
            `SELECT status, release_after FROM collect_transfers WHERE gift_id = $1`,
            [giftId],
          )
        )[0];
      assert.equal((await share()).status, 'waiting');
      // Still on You collect: the sweep leaves it waiting.
      assert.equal(await releaseWaitingTransfers(db, { now: new Date() }), 0);
      assert.equal((await share()).status, 'waiting');

      // The real switch to direct, on the organisation's ready (pretend) merchant account.
      const approved = await switchRoute(org.organisationId, 'direct', 'mock');
      assert.equal(approved.status, 'approved');
      assert.equal(await routeOf(org.organisationId), 'direct');
      // The switch itself moves no money: the share waits for the next sweep.
      assert.equal((await share()).status, 'waiting');

      // The next sweep releases it a day early, by the due rule alone.
      assert.equal(await releaseWaitingTransfers(db, { now: new Date() }), 1);
      const released = await share();
      assert.equal(released.status, 'ready');
      assert.equal(released.release_after.getTime(), tomorrow.getTime());
    },
  );
});
