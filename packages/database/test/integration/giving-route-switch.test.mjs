import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  confirmGift,
  givingRouteFacts,
  givingRouteSwitchHistory,
  mailSealing,
  startGift,
  switchGivingRoute,
} from '../../dist/index.js';
import {
  seedOrganisation,
  seedOrganisationAccount,
  seedOrganisationBank,
  seedUser,
} from './giving-fixtures.mjs';
import { useDatabase } from './helpers.mjs';

// Giving phase 2, slice 2 (§6, Task 8): the work of the serious action giving_route.switch, with the
// real readiness check and fixtures seeding the accounts. Fake collections only.

const sealing = mailSealing(Buffer.alloc(32, 7));
const WEB = 'http://localhost:3000';
const MIN = 60_000;
const REASON = 'The organisation asked to move';
const tokenOf = (giftId) => `token-for-${giftId}-padded-to-twenty`;

const fakeCollection = (name) => ({
  name,
  async start(input) {
    const providerReference = `${name}:fake_${input.giftId}`;
    return {
      providerReference,
      checkoutUrl: `/pay/${providerReference}`,
      expiresAt: new Date(Date.now() + 30 * MIN),
    };
  },
  async verify() {
    throw new Error('this test passes every read-back itself');
  },
});

test('switching an organisation between routes', async (t) => {
  const database = await useDatabase(t);
  const { db } = database;
  const q = (text, values) =>
    database.pool.query(text, values).then((result) => result.rows);
  const collectSwitch = (on) =>
    q(
      `INSERT INTO feature_switches (key, enabled, source, changed_at, reason)
       VALUES ('giving_collect', $1, 'staff', now(), 'Set by a test')
       ON CONFLICT (key) DO UPDATE SET enabled = $1`,
      [on],
    );

  const setUp = async (options = {}) => {
    await database.fresh();
    await collectSwitch(true);
    const ownerId = await seedUser(database.pool);
    await q(
      `UPDATE users SET email = 'owner.example@example.com', email_verified_at = now() WHERE id = $1`,
      [ownerId],
    );
    const staff = await seedUser(database.pool);
    const org = await seedOrganisation(database.pool, {
      ownerId,
      route: 'collect',
      ...options,
    });
    // Slice 3a merged after this suite: You collect is ready only with a receive-only account and
    // a checked bank on it, so every organisation here can be switched (back) to You collect.
    const receiveOnly = await seedOrganisationAccount(
      database.pool,
      org.organisationId,
      { receiveOnly: true },
    );
    await seedOrganisationBank(database.pool, org.organisationId, {
      paymentAccountId: receiveOnly,
    });
    return { ...org, staff };
  };
  const doSwitch = (org, to, extra = {}) =>
    db.transaction((tx) =>
      switchGivingRoute(tx, {
        organisationId: org.organisationId,
        to,
        provider: 'mock',
        staffUserId: org.staff,
        approverId: null,
        requestId: null,
        reason: REASON,
        now: new Date(),
        sealing,
        ...extra,
      }),
    );
  const routeOf = async (org) =>
    (
      await q(`SELECT giving_route FROM giving_organisations WHERE id = $1`, [
        org.organisationId,
      ])
    )[0].giving_route;
  const counts = async (org) => ({
    switches: (
      await q(
        `SELECT count(*)::int n FROM giving_route_switches WHERE organisation_id = $1`,
        [org.organisationId],
      )
    )[0].n,
    notices: (
      await q(
        `SELECT count(*)::int n FROM notifications WHERE kind = 'giving_route_switched'`,
      )
    )[0].n,
    mail: (
      await q(
        `SELECT count(*)::int n FROM mail_messages WHERE type = 'giving_route_switched'`,
      )
    )[0].n,
    audits: (
      await q(
        `SELECT count(*)::int n FROM giving_audit_events WHERE organisation_id = $1 AND action = 'route.switched'`,
        [org.organisationId],
      )
    )[0].n,
  });

  await t.test(
    'a switch changes the route, records one row, tells the owner and audits it',
    async () => {
      const org = await setUp();
      const done = await doSwitch(org, 'direct');
      assert.equal(await routeOf(org), 'direct');
      const rows = await q(`SELECT * FROM giving_route_switches`);
      assert.equal(rows.length, 1);
      assert.equal(rows[0].id, done.switchId);
      assert.equal(rows[0].from_route, 'collect');
      assert.equal(rows[0].to_route, 'direct');
      assert.equal(rows[0].reason, REASON);
      assert.equal(rows[0].requested_by, org.staff);
      assert.equal(rows[0].approved_by, null);
      assert.deepEqual(await counts(org), {
        switches: 1,
        notices: 1,
        mail: 1,
        audits: 1,
      });
      const [notice] = await q(
        `SELECT user_id, title FROM notifications WHERE kind = 'giving_route_switched'`,
      );
      assert.equal(notice.user_id, org.ownerId);
      assert.equal(
        notice.title,
        'Grace Assembly now receives gifts into its own account with our payment partner',
      );
      const [mail] = await q(
        `SELECT dedupe_key FROM mail_messages WHERE type = 'giving_route_switched'`,
      );
      assert.equal(mail.dedupe_key, `giving_route_switched.${done.switchId}`);
    },
  );

  await t.test('switching back and forth keeps each switch', async () => {
    const org = await setUp();
    const pins = [await givingRouteFacts(db, org.organisationId)];
    for (const to of ['direct', 'collect', 'direct']) {
      await doSwitch(org, to);
      pins.push(await givingRouteFacts(db, org.organisationId));
    }
    const history = await givingRouteSwitchHistory(db, org.organisationId);
    assert.equal(history.length, 3);
    assert.deepEqual(
      history.map((row) => row.to),
      ['direct', 'collect', 'direct'],
    );
    assert.equal(new Set(pins.map((pin) => pin.lastSwitchId)).size, 4);
    assert.equal((await counts(org)).switches, 3);
  });

  const refusals = [
    [
      'a switch to the route it is on',
      () => setUp(),
      'collect',
      'GIVING_ROUTE_UNCHANGED',
    ],
    [
      'You collect while giving_collect is off',
      async () => {
        const org = await setUp({ route: 'direct' });
        await collectSwitch(false);
        return org;
      },
      'collect',
      'GIVING_ROUTE_UNAVAILABLE',
    ],
    [
      'direct without a ready merchant account',
      () => setUp({ merchantAccount: false }),
      'direct',
      'GIVING_ROUTE_NOT_READY',
    ],
    [
      'direct with a restricted merchant account',
      async () => {
        const org = await setUp({ merchantAccount: false });
        await seedOrganisationAccount(database.pool, org.organisationId, {
          status: 'RESTRICTED',
        });
        return org;
      },
      'direct',
      'GIVING_ROUTE_NOT_READY',
    ],
    [
      'a pending organisation',
      () => setUp({ status: 'pending' }),
      'direct',
      'GIVING_ROUTE_NOT_READY',
    ],
  ];
  for (const [name, make, to, code] of refusals)
    await t.test(`${name} is refused and leaves nothing`, async () => {
      const org = await make();
      const before = await routeOf(org);
      await assert.rejects(
        () => doSwitch(org, to),
        (error) => error.code === code,
      );
      assert.equal(await routeOf(org), before);
      assert.deepEqual(await counts(org), {
        switches: 0,
        notices: 0,
        mail: 0,
        audits: 0,
      });
    });

  await t.test(
    'a gift started before a switch finishes and is booked on the route it started on',
    async () => {
      const org = await setUp();
      // The direct stand-in collection is named 'fake': a ready account at that provider too.
      await seedOrganisationAccount(database.pool, org.organisationId, {
        provider: 'fake',
      });
      const [{ slug }] = await q(
        `SELECT slug FROM giving_organisations WHERE id = $1`,
        [org.organisationId],
      );
      const collections = {
        direct: fakeCollection('fake'),
        collect: fakeCollection('mock'),
      };
      const start = () =>
        startGift(db, collections, sealing, {
          organisation: slug,
          category: 'offering',
          amountMinor: '600000',
          totalMinor: '600000',
          shareContact: false,
          source: 'link',
          idempotencyKey: randomUUID(),
          email: 'giver.example@example.com',
          collectOn: true,
          urls: { webOrigin: WEB },
          receiptTokenOf: tokenOf,
        });
      const before = await start();
      await doSwitch(org, 'direct', { provider: 'fake' });
      assert.equal(await routeOf(org), 'direct');
      await confirmGift(db, {
        giftId: before.giftId,
        verified: {
          status: 'succeeded',
          amountMinor: 600_000n,
          currency: 'NGN',
          feeMinor: 9_000n,
          method: 'NGN_CARD',
          chargeReference: 'ch_1',
        },
        sealing,
        now: new Date(),
      });
      const [gift] = await q(
        `SELECT route, status FROM giving_gifts WHERE id = $1`,
        [before.giftId],
      );
      assert.deepEqual(gift, { route: 'collect', status: 'successful' });
      const lines = await q(
        `SELECT a.code FROM ledger_entries e
           JOIN ledger_accounts a ON a.id = e.account_id
           JOIN ledger_transactions t ON t.id = e.transaction_id
          WHERE t.gift_id = $1 AND t.operation_type = 'gift_payment'`,
        [before.giftId],
      );
      const codes = lines.map((line) => line.code);
      assert.ok(codes.includes('held_for_recipients'));
      assert.ok(!codes.includes('provider_clearing'));
      const after = await start();
      const [later] = await q(`SELECT route FROM giving_gifts WHERE id = $1`, [
        after.giftId,
      ]);
      assert.equal(later.route, 'direct');
    },
  );

  await t.test(
    'a waiting request refuses another switch; one that has expired does not',
    async () => {
      const org = await setUp();
      const ask = (expiresAt) =>
        q(
          `INSERT INTO approval_requests (id, action, payload, summary, permission, requested_by, reason, status, created_at, expires_at)
           VALUES ($1, 'giving_route.switch', $2, 'A switch', 'giving.route', $3, $4, 'pending', now() - interval '2 hours', $5)`,
          [
            randomUUID(),
            JSON.stringify({
              organisationId: org.organisationId,
              to: 'direct',
            }),
            org.staff,
            REASON,
            expiresAt,
          ],
        );
      await ask(new Date(Date.now() + 30 * MIN));
      await assert.rejects(
        doSwitch(org, 'direct'),
        (error) => error.code === 'GIVING_ROUTE_SWITCH_PENDING',
      );
      assert.equal(await routeOf(org), 'collect');
      await q(`DELETE FROM approval_requests`);
      await ask(new Date(Date.now() - MIN));
      await doSwitch(org, 'direct');
      assert.equal(await routeOf(org), 'direct');
    },
  );
});
