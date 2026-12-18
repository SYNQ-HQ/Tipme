import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PaymentAccountsController } from '../../apps/api/dist/profiles/payment-accounts.controller.js';
import { randomUUID } from 'node:crypto';
import {
  beginPaymentAccountCreation,
  createQuote,
  mailSealing,
  openIssue,
  seedDemoProfiles,
  updatePaymentAccountStatus,
} from '../../packages/database/dist/index.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import { TOBI } from '../../packages/database/test/integration/helpers.mjs';
import { setSwitch } from './helpers.mjs';

/*
 * You collect (plan Task 14, re-review 1 point 3): GET /v1/me/payment-account says whether the
 * recipient is on You collect (`collecting`), the same way the balance decides it, so the dashboard
 * shell needs no read of its own to leave out payment set-up notices. Undecided (null) is direct.
 */

const TOBI_USER = '00000000-0000-7000-8000-000000007b11';
const sealing = mailSealing(Buffer.alloc(32, 7));
const logger = { info() {}, warn() {}, error() {} };

const controller = (db, config, provider) =>
  new PaymentAccountsController(
    { WEB_ORIGIN: 'http://127.0.0.1:3000', ...config },
    { db },
    provider,
    logger,
    { revalidate() {} },
    sealing,
  );

test('the payment account read says whether the recipient is on You collect, with or without a partner account', async (t) => {
  const database = await openTestDatabase();
  t.after(() => database.close());
  await database.reset();
  await seedDemoProfiles(database.db);
  await setSwitch(database.pool, 'you_collect', false);
  const views = [
    // A partner that needs an account of the recipient's own.
    controller(
      database.db,
      { PAYMENT_PROVIDER: 'bachs-sandbox' },
      { environment: 'sandbox' },
    ),
    // Test payments: no account to set up.
    controller(database.db, { PAYMENT_PROVIDER: 'mock' }, null),
  ];
  const collecting = async () =>
    Promise.all(
      views.map(
        async (view) =>
          (await view.status({ userId: TOBI_USER })).data.collecting,
      ),
    );
  const mode = (value) =>
    database.pool.query(
      `UPDATE profiles SET collection_mode = $1 WHERE id = $2`,
      [value, TOBI],
    );

  // Undecided reads as direct, as does direct.
  await mode(null);
  assert.deepEqual(await collecting(), [false, false]);
  await mode('direct');
  assert.deepEqual(await collecting(), [false, false]);
  // On You collect: true, so the shell leaves out payment set-up notices.
  await mode('collect');
  assert.deepEqual(await collecting(), [true, true]);
});

test('with the switch on, an undecided recipient whose first quote would go to collect reads as collecting, and nothing is written', async (t) => {
  const database = await openTestDatabase();
  t.after(async () => {
    await setSwitch(database.pool, 'you_collect', false);
    await database.close();
  });
  await database.reset();
  await seedDemoProfiles(database.db);
  const partner = controller(
    database.db,
    { PAYMENT_PROVIDER: 'bachs-sandbox' },
    { environment: 'sandbox' },
  );
  const pretend = controller(database.db, { PAYMENT_PROVIDER: 'mock' }, null);
  const read = async () => [
    (await partner.status({ userId: TOBI_USER })).data.collecting,
    (await pretend.status({ userId: TOBI_USER })).data.collecting,
  ];
  const stored = async () =>
    (
      await database.pool.query(
        `SELECT collection_mode FROM profiles WHERE id = $1`,
        [TOBI],
      )
    ).rows[0].collection_mode;
  await database.pool.query(
    `UPDATE profiles SET collection_mode = NULL WHERE id = $1`,
    [TOBI],
  );

  // Switch off: undecided is direct, as today.
  await setSwitch(database.pool, 'you_collect', false);
  assert.deepEqual(await read(), [false, false]);
  // Switch on, no payment account: the next quote would put them on collect (P22), so they read as
  // collecting now. The preview writes nothing: the row stays undecided.
  await setSwitch(database.pool, 'you_collect', true);
  assert.deepEqual(await read(), [true, true]);
  assert.equal(await stored(), null);

  // An active account of their own on this partner: the next quote would keep them direct.
  await beginPaymentAccountCreation(database.db, {
    profileId: TOBI,
    provider: 'bachs',
    environment: 'sandbox',
  });
  await updatePaymentAccountStatus(database.db, {
    sealing,
    profileId: TOBI,
    provider: 'bachs',
    environment: 'sandbox',
    providerAccountReference: 'acct_tobi_active',
    status: 'ACTIVE',
    chargesEnabled: true,
    payoutsEnabled: true,
    feeCollector: 'platform',
    requirementsDue: [],
  });
  // Test payments route through no account of theirs, so that copy would still put them on collect.
  assert.deepEqual(await read(), [false, true]);
  assert.equal(await stored(), null);
});

/** Sign-ups pause (PR #532): an open collect_invariant_broken issue. Returns a function lifting it. */
async function pauseSignups(database) {
  const { id } = await openIssue(database.db, {
    dedupeKey: `collect_invariant_broken.NGN.${randomUUID()}`,
    kind: 'collect_invariant_broken',
    subject: {},
    now: new Date(),
  });
  return () =>
    database.pool.query(
      `UPDATE issues SET status = 'resolved', resolved_at = now() WHERE id = $1`,
      [id],
    );
}

const modeOf = async (database) =>
  (
    await database.pool.query(
      `SELECT collection_mode FROM profiles WHERE id = $1`,
      [TOBI],
    )
  ).rows[0].collection_mode;

// S4 gap 2 (owner, 18 Dec 2026): during the sign-ups pause an undecided recipient's first direct
// payment step fixes them on direct, once, so the screens don't flip to "add bank" when it lifts.
test('during the sign-ups pause, an undecided recipient’s first quote fixes them on direct, and lifting the pause keeps them direct', async (t) => {
  const database = await openTestDatabase();
  t.after(async () => {
    await setSwitch(database.pool, 'you_collect', false);
    await database.close();
  });
  await database.reset();
  await seedDemoProfiles(database.db);
  await setSwitch(database.pool, 'you_collect', true);
  await database.pool.query(
    `UPDATE profiles SET collection_mode = NULL WHERE id = $1`,
    [TOBI],
  );
  const partner = controller(
    database.db,
    { PAYMENT_PROVIDER: 'bachs-sandbox' },
    { environment: 'sandbox' },
  );
  const screen = async () => {
    const { data } = await partner.status({ userId: TOBI_USER });
    return {
      collecting: data.collecting,
      paused: data.paused,
      bank: data.bank,
    };
  };
  const lift = await pauseSignups(database);
  // Paused: the screens offer the direct setup, and nothing is written by reading them.
  const during = await screen();
  assert.equal(during.collecting, false);
  assert.equal(await modeOf(database), null);
  // The first quote is the first direct payment step: direct is written, in its transaction.
  const quote = await createQuote(database.db, {
    handle: 'tobi',
    tipMinor: 1_000_000n,
    currency: 'NGN',
    youCollectOn: true,
    provider: 'bachs',
    environment: 'sandbox',
    activeProvider: 'bachs-sandbox',
  });
  assert.equal(quote.collectionMode, 'direct');
  assert.equal(await modeOf(database), 'direct');
  // The pause lifts: still direct, with the same screens (no flip to "add bank").
  await lift();
  assert.deepEqual(await screen(), during);
  assert.equal(await modeOf(database), 'direct');
  const later = await createQuote(database.db, {
    handle: 'tobi',
    tipMinor: 1_000_000n,
    currency: 'NGN',
    youCollectOn: true,
    provider: 'bachs',
    environment: 'sandbox',
    activeProvider: 'bachs-sandbox',
  });
  assert.equal(later.collectionMode, 'direct');
});

test('during the sign-ups pause, starting partner setup fixes an undecided recipient on direct; a decided one keeps theirs, and nothing is written outside the pause', async (t) => {
  const database = await openTestDatabase();
  t.after(async () => {
    await setSwitch(database.pool, 'you_collect', false);
    await database.close();
  });
  await database.reset();
  await seedDemoProfiles(database.db);
  await setSwitch(database.pool, 'you_collect', true);
  const setMode = (value) =>
    database.pool.query(
      `UPDATE profiles SET collection_mode = $1 WHERE id = $2`,
      [value, TOBI],
    );
  const start = () =>
    beginPaymentAccountCreation(database.db, {
      profileId: TOBI,
      provider: 'bachs',
      environment: 'sandbox',
      youCollectOn: true,
    });
  const forget = () =>
    database.pool.query(`DELETE FROM payment_accounts WHERE profile_id = $1`, [
      TOBI,
    ]);

  // No pause: starting setup writes nothing (the next quote decides, as today).
  await setMode(null);
  await start();
  assert.equal(await modeOf(database), null);
  await forget();

  const lift = await pauseSignups(database);
  // Switch off: nothing is decided, pause or not.
  await setSwitch(database.pool, 'you_collect', false);
  await beginPaymentAccountCreation(database.db, {
    profileId: TOBI,
    provider: 'bachs',
    environment: 'sandbox',
    youCollectOn: false,
  });
  assert.equal(await modeOf(database), null);
  await forget();
  await setSwitch(database.pool, 'you_collect', true);

  // Paused, undecided: direct, once.
  await start();
  assert.equal(await modeOf(database), 'direct');
  await forget();
  // Already on collect: never moved.
  await setMode('collect');
  await start();
  assert.equal(await modeOf(database), 'collect');
  await forget();

  // The controller's own setup start passes the switch: a failed partner call still leaves direct.
  await setMode(null);
  await database.pool.query(
    `UPDATE users SET email = 'tobi.setup@example.com', email_verified_at = now()
      WHERE id = $1`,
    [TOBI_USER],
  );
  const failing = controller(
    database.db,
    { PAYMENT_PROVIDER: 'bachs-sandbox' },
    {
      environment: 'sandbox',
      createRecipientAccount: async () => {
        throw new Error('timed out');
      },
    },
  );
  await assert.rejects(
    failing.onboard(
      { userId: TOBI_USER },
      { country: 'NG', entityType: 'individual' },
    ),
  );
  assert.equal(await modeOf(database), 'direct');
  await lift();
  assert.equal(await modeOf(database), 'direct');
});

// S4 gap 3: the shell reads `paused` and `bank` here on every page (not the rate-limited collect read).
test('the payment account read carries a You collect page’s pause and whether a bank is saved', async (t) => {
  const database = await openTestDatabase();
  t.after(async () => {
    await setSwitch(database.pool, 'you_collect', false);
    await database.close();
  });
  await database.reset();
  await seedDemoProfiles(database.db);
  await setSwitch(database.pool, 'you_collect', true);
  const partner = controller(
    database.db,
    { PAYMENT_PROVIDER: 'bachs-sandbox' },
    { environment: 'sandbox' },
  );
  const pretend = controller(database.db, { PAYMENT_PROVIDER: 'mock' }, null);
  const read = async () =>
    Promise.all(
      [partner, pretend].map(async (view) => {
        const { data } = await view.status({ userId: TOBI_USER });
        return [data.paused, data.bank];
      }),
    );
  // Direct: nothing to say.
  await database.pool.query(
    `UPDATE profiles SET collection_mode = 'direct' WHERE id = $1`,
    [TOBI],
  );
  assert.deepEqual(await read(), [
    [false, null],
    [false, null],
  ]);
  // On collect, no bank, waiting 31 days: paused, no bank.
  await database.pool.query(
    `UPDATE profiles SET collection_mode = 'collect',
            collect_waiting_since = now() - interval '31 days' WHERE id = $1`,
    [TOBI],
  );
  assert.deepEqual(await read(), [
    [true, false],
    [true, false],
  ]);
  // A bank saved on this copy's provider, being checked: saved (the to-do clears), still paused
  // until verified. The pretend copy has none of its own.
  await database.pool.query(
    `INSERT INTO payout_destinations (id, profile_id, provider, destination_reference, bank_code,
            bank_name, account_last4, status)
     VALUES ($1, $2, 'bachs', 'dest_tobi', '058', 'Test Bank', '1234', 'usable')`,
    [randomUUID(), TOBI],
  );
  assert.deepEqual(await read(), [
    [true, true],
    [true, false],
  ]);
  // Verified: unpaused (and the clock cleared with it, by verification itself).
  await database.pool.query(
    `UPDATE profiles SET collect_verified_at = now(), collect_waiting_since = NULL WHERE id = $1`,
    [TOBI],
  );
  assert.deepEqual(await read(), [
    [false, true],
    [false, true],
  ]);
});
