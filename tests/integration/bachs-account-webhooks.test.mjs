import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { DependencyUnavailableError } from '../../apps/api/dist/http/api-exception.filter.js';
import { PaymentAccountsController } from '../../apps/api/dist/profiles/payment-accounts.controller.js';
import { BachsWebhookController } from '../../apps/api/dist/webhooks/bachs-webhook.controller.js';
import { AccountSetupInFlightError } from '../../apps/api/dist/webhooks/retryable.js';
import { WebhookService } from '../../apps/api/dist/webhooks/webhook.service.js';
import {
  archiveUnusedPaymentSetup,
  bankAccountHash,
  beginPaymentAccountCreation,
  DEMO_PROFILES,
  legalNameDigest,
  mailSealing,
  paymentSetupUsed,
  runIssueDetectors,
  seedDemoProfiles,
  setPayoutDestination,
  updatePaymentAccountStatus,
} from '../../packages/database/dist/index.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import { createBachsProvider } from '../../packages/payments/dist/index.js';
import {
  ADA,
  TOBI,
} from '../../packages/database/test/integration/helpers.mjs';
import {
  seedOrganisation,
  seedOrganisationAccount,
} from '../../packages/database/test/integration/giving-fixtures.mjs';

// An account or capability event only triggers a fresh read from Bachs; what Bachs then
// reports decides readiness, so a later restriction stops new checkouts.

async function activeAccount(t) {
  const database = await openTestDatabase();
  t.after(() => database.close());
  await database.reset();
  await seedDemoProfiles(database.db);
  await beginPaymentAccountCreation(database.db, {
    profileId: ADA,
    provider: 'bachs',
    environment: 'sandbox',
  });
  await updatePaymentAccountStatus(database.db, {
    profileId: ADA,
    provider: 'bachs',
    environment: 'sandbox',
    providerAccountReference: 'acct_ada123',
    status: 'ACTIVE',
    chargesEnabled: true,
    payoutsEnabled: false,
    feeCollector: 'platform',
    requirementsDue: [],
  });
  return database;
}

const restricted = {
  environment: 'sandbox',
  async getRecipientAccount(reference) {
    return {
      accountReference: reference,
      active: true,
      ngnCardCollectionStatus: 'restricted',
      bankTransferStatus: 'active',
      feeCollector: 'platform',
      requirementsDue: ['individual.id_number'],
    };
  },
};

const event = (eventId, accountReference = 'acct_ada123') => ({
  kind: 'account',
  eventId,
  eventType: 'capability.updated',
  accountReference,
});

test('a capability event re-reads the account and a restriction stops checkouts, even when repeated', async (t) => {
  const database = await activeAccount(t);
  const webhooks = new WebhookService({ db: database.db });
  assert.equal(
    await webhooks.applyBachs(event('evt_cap_1'), restricted),
    'account_refreshed',
  );
  assert.equal(
    await webhooks.applyBachs(event('evt_cap_1'), restricted),
    'account_refreshed',
  );
  const account = (
    await database.pool.query(
      `SELECT status, charges_enabled, requirements_due FROM payment_accounts WHERE profile_id = $1`,
      [ADA],
    )
  ).rows[0];
  assert.deepEqual(account, {
    status: 'RESTRICTED',
    charges_enabled: false,
    requirements_due: ['individual.id_number'],
  });
});

test("an organisation's merchant account event re-reads it and tells the page", async (t) => {
  const database = await activeAccount(t);
  const { organisationId } = await seedOrganisation(database.pool, {
    merchantAccount: false,
  });
  const [{ slug }] = (
    await database.pool.query(
      `SELECT slug FROM giving_organisations WHERE id = $1`,
      [organisationId],
    )
  ).rows;
  await seedOrganisationAccount(database.pool, organisationId, {
    provider: 'bachs',
    reference: 'acct_org77',
    status: 'ONBOARDING',
    chargesEnabled: false,
    manualPayouts: false,
  });
  await seedOrganisationAccount(database.pool, organisationId, {
    provider: 'bachs',
    reference: 'acct_org77_recv',
    receiveOnly: true,
  });
  const accountRow = () =>
    database.pool
      .query(
        `SELECT status, charges_enabled, manual_payouts_at FROM payment_accounts
          WHERE organisation_id = $1 AND NOT receive_only`,
        [organisationId],
      )
      .then((result) => result.rows[0]);
  const reads = [];
  const revalidated = [];
  const webhooks = new WebhookService(
    { db: database.db },
    SEALING,
    quietLogger(),
    undefined,
    { revalidate() {}, revalidateGiving: (value) => revalidated.push(value) },
  );
  const adapter = {
    environment: 'sandbox',
    async getRecipientAccount(reference) {
      reads.push(reference);
      return {
        accountReference: reference,
        active: true,
        ngnCardCollectionStatus: 'active',
        bankTransferStatus: 'active',
        feeCollector: 'platform',
        requirementsDue: [],
        holdsLocalCurrency: true,
      };
    },
    async holdLocalCurrency() {
      throw new Error('already holds naira');
    },
    async payoutCapability() {
      return { status: 'active' };
    },
    async requestPayoutCapabilities() {},
    async setManualPayouts() {},
  };
  assert.equal(
    await webhooks.applyBachs(event('evt_org_1', 'acct_org77'), adapter),
    'giving_account_refreshed',
  );
  assert.deepEqual(reads, ['acct_org77']);
  const row = await accountRow();
  assert.equal(row.status, 'ACTIVE');
  assert.equal(row.charges_enabled, true);
  assert.notEqual(row.manual_payouts_at, null);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(revalidated, [slug]);
  assert.deepEqual(await unmatchedRows(database), []);
  // A receive-only reference is still ignored, with no read.
  assert.equal(
    await webhooks.applyBachs(event('evt_org_2', 'acct_org77_recv'), adapter),
    'ignored',
  );
  assert.deepEqual(reads, ['acct_org77']);
  assert.deepEqual(await unmatchedRows(database), []);
  // A handle that cannot read accounts is ignored too, never parked as unmatched.
  assert.equal(
    await webhooks.applyBachs(event('evt_org_3', 'acct_org77'), {
      environment: 'sandbox',
    }),
    'ignored',
  );
  assert.deepEqual(await unmatchedRows(database), []);
});

test("a person's account event is handled exactly as before", async (t) => {
  const database = await activeAccount(t);
  const { organisationId } = await seedOrganisation(database.pool, {
    merchantAccount: false,
  });
  await seedOrganisationAccount(database.pool, organisationId, {
    provider: 'bachs',
    reference: 'acct_org78',
  });
  const webhooks = new WebhookService({ db: database.db });
  assert.equal(
    await webhooks.applyBachs(event('evt_cap_9'), restricted),
    'account_refreshed',
  );
  const account = (
    await database.pool.query(
      `SELECT status, charges_enabled FROM payment_accounts WHERE profile_id = $1`,
      [ADA],
    )
  ).rows[0];
  assert.deepEqual(account, { status: 'RESTRICTED', charges_enabled: false });
});

test('an event for an account TipMe does not know is kept as unmatched and reads nothing', async (t) => {
  const database = await activeAccount(t);
  let reads = 0;
  const webhooks = new WebhookService({ db: database.db });
  assert.equal(
    await webhooks.applyBachs(event('evt_cap_2', 'acct_stranger'), {
      environment: 'sandbox',
      async getRecipientAccount() {
        reads += 1;
        throw new Error('must not be called');
      },
    }),
    'unmatched',
  );
  assert.equal(reads, 0);
});

const TOBI_USER = '00000000-0000-7000-8000-000000007b11';

/** A fake of Bachs live: records every request, and nothing reaches https://api.bachs.io. */
function fakeLiveBachs(requests) {
  return async (url, init) => {
    requests.push({ url, init });
    const json = (body, status = 200) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      });
    const account = {
      id: 'acct_live_tobi',
      country: 'NG',
      balance_currencies: ['USD', 'NGN'],
      is_active: false,
      capabilities: { ngn_card_collection: { status: 'pending' } },
      responsibilities: { fees: { collector: 'platform' } },
      requirements: { currently_due: ['individual.id_number'] },
    };
    if (url.pathname === '/v1/accounts') return json(account, 201);
    if (url.pathname === '/v1/balance_settings')
      return json({ schedule_by_currency: { NGN: { interval: 'manual' } } });
    if (url.pathname.endsWith('/account-links'))
      return json({ url: 'https://connect.bachs.io/onboarding/live' });
    return json(account);
  };
}

test('a live provider creates accounts recorded as environment live', async (t) => {
  const database = await openTestDatabase();
  t.after(() => database.close());
  await database.reset();
  await seedDemoProfiles(database.db);
  await database.pool.query(
    `UPDATE users SET email = $1, email_verified_at = now() WHERE id = $2`,
    ['live-recipient@example.test', TOBI_USER],
  );
  const requests = [];
  const live = createBachsProvider({
    apiKey: 'sk_live_fake_for_tests',
    environment: 'live',
    webhookSecrets: ['l'.repeat(32)],
    fetchImpl: fakeLiveBachs(requests),
  });
  const sealing = mailSealing(Buffer.alloc(32, 7));
  const accounts = new PaymentAccountsController(
    { PAYMENT_PROVIDER: 'bachs-live', WEB_ORIGIN: 'https://usetipme.xyz' },
    { db: database.db },
    live,
    { info() {}, warn() {}, error() {} },
    { revalidate() {} },
    sealing,
  );

  const result = await accounts.onboard(
    { userId: TOBI_USER },
    { country: 'NG', entityType: 'individual' },
  );
  assert.equal(result.data.status, 'ONBOARDING');
  assert.equal(
    result.data.onboardingUrl,
    'https://connect.bachs.io/onboarding/live',
  );
  assert.ok(requests.length >= 2);
  for (const { url, init } of requests) {
    assert.equal(url.origin, 'https://api.bachs.io');
    assert.equal(init.headers.authorization, 'Bearer sk_live_fake_for_tests');
  }
  const rows = (
    await database.pool.query(
      `SELECT provider, environment, provider_account_reference, status
         FROM payment_accounts WHERE profile_id = $1`,
      [TOBI],
    )
  ).rows;
  assert.deepEqual(rows, [
    {
      provider: 'bachs',
      environment: 'live',
      provider_account_reference: 'acct_live_tobi',
      status: 'ONBOARDING',
    },
  ]);
  const status = await accounts.status({ userId: TOBI_USER });
  assert.equal(status.data.enabled, true);
  assert.equal(status.data.environment, 'live');
  assert.equal(status.data.status, 'ONBOARDING');

  // A live account event refreshes the live row; the same event through a sandbox adapter
  // matches nothing and reads nothing.
  const webhooks = new WebhookService({ db: database.db }, sealing);
  assert.equal(
    await webhooks.applyBachs(event('evt_live_1', 'acct_live_tobi'), live),
    'account_refreshed',
  );
  let sandboxReads = 0;
  assert.equal(
    await webhooks.applyBachs(event('evt_live_2', 'acct_live_tobi'), {
      environment: 'sandbox',
      async getRecipientAccount() {
        sandboxReads += 1;
        throw new Error('must not be called');
      },
    }),
    'unmatched',
  );
  assert.equal(sandboxReads, 0);

  // A sandbox copy's account page never shows the live row.
  const sandboxView = await new PaymentAccountsController(
    { PAYMENT_PROVIDER: 'bachs-sandbox', WEB_ORIGIN: 'https://usetipme.xyz' },
    { db: database.db },
    { environment: 'sandbox' },
    { info() {}, warn() {}, error() {} },
    { revalidate() {} },
    sealing,
  ).status({ userId: TOBI_USER });
  assert.equal(sandboxView.data.environment, 'sandbox');
  assert.equal(sandboxView.data.status, null);
});

test('an account page fails closed when the adapter is not the configured environment', async (t) => {
  const database = await openTestDatabase();
  t.after(() => database.close());
  await database.reset();
  await seedDemoProfiles(database.db);
  const controller = new PaymentAccountsController(
    { PAYMENT_PROVIDER: 'bachs-live', WEB_ORIGIN: 'https://usetipme.xyz' },
    { db: database.db },
    { environment: 'sandbox' },
    { info() {}, warn() {}, error() {} },
    { revalidate() {} },
    mailSealing(Buffer.alloc(32, 7)),
  );
  await assert.rejects(
    controller.status({ userId: TOBI_USER }),
    /does not match PAYMENT_PROVIDER/,
  );
});

// Setup in flight: the onboarding request claims the row (CREATING, no reference) and saves the
// partner's reference only after its calls return, while the partner already sends account events.

async function setupInFlight(t, environment = 'sandbox') {
  const database = await openTestDatabase();
  t.after(() => database.close());
  await database.reset();
  await seedDemoProfiles(database.db);
  await beginPaymentAccountCreation(database.db, {
    profileId: ADA,
    provider: 'bachs',
    environment,
  });
  return database;
}

async function unmatchedRows(database) {
  return (
    await database.pool.query(
      `SELECT provider_event_id, reason FROM unmatched_provider_events ORDER BY provider_event_id`,
    )
  ).rows;
}

async function unmatchedIssues(database) {
  await runIssueDetectors(database.db, new Date());
  return (
    await database.pool.query(
      `SELECT id FROM issues WHERE kind = 'unmatched_event'`,
    )
  ).rows.length;
}

test('an account event during account setup asks for a redelivery, then matches once the reference is saved', async (t) => {
  const database = await setupInFlight(t);
  const webhooks = new WebhookService({ db: database.db });
  await assert.rejects(
    webhooks.applyBachs(event('evt_setup_1'), restricted),
    (error) => error instanceof AccountSetupInFlightError,
  );
  assert.deepEqual(await unmatchedRows(database), []);
  assert.equal(await unmatchedIssues(database), 0);

  // The onboarding request finishes and saves the partner's reference; the redelivery matches.
  await updatePaymentAccountStatus(database.db, {
    profileId: ADA,
    provider: 'bachs',
    environment: 'sandbox',
    providerAccountReference: 'acct_ada123',
    status: 'ONBOARDING',
    chargesEnabled: false,
    payoutsEnabled: false,
    feeCollector: 'platform',
    requirementsDue: [],
  });
  assert.equal(
    await webhooks.applyBachs(event('evt_setup_1'), restricted),
    'account_refreshed',
  );
  assert.deepEqual(await unmatchedRows(database), []);
});

test('the webhook endpoint answers 503 for an account event during account setup, so the partner retries', async (t) => {
  const database = await setupInFlight(t);
  const webhooks = new WebhookService({ db: database.db });
  const logs = [];
  const controller = new BachsWebhookController(
    {
      environment: 'sandbox',
      verifyWebhook: () => ({ ok: true, event: event('evt_setup_http') }),
      getRecipientAccount: restricted.getRecipientAccount,
    },
    { info: (entry) => logs.push(entry), warn: (entry) => logs.push(entry) },
    webhooks,
  );
  await assert.rejects(
    controller.receive({ rawBody: Buffer.from('{}'), headers: {} }),
    (error) => error instanceof DependencyUnavailableError,
  );
  assert.ok(logs.some((entry) => entry.event === 'webhook.deferred'));
  assert.deepEqual(await unmatchedRows(database), []);
});

test('a setup in the other environment does not hold back an event for an unknown account', async (t) => {
  const database = await setupInFlight(t, 'live');
  const webhooks = new WebhookService({ db: database.db });
  assert.equal(
    await webhooks.applyBachs(
      event('evt_setup_2', 'acct_stranger'),
      restricted,
    ),
    'unmatched',
  );
});

test('a setup claimed more than ten minutes ago no longer holds events back', async (t) => {
  const database = await setupInFlight(t);
  await database.pool.query(
    `UPDATE payment_accounts SET updated_at = now() - interval '11 minutes' WHERE profile_id = $1`,
    [ADA],
  );
  const webhooks = new WebhookService({ db: database.db });
  assert.equal(
    await webhooks.applyBachs(event('evt_setup_3'), restricted),
    'unmatched',
  );
  assert.deepEqual(await unmatchedRows(database), [
    { provider_event_id: 'evt_setup_3', reason: 'unknown_account' },
  ]);
  assert.equal(await unmatchedIssues(database), 0);
});

test('an account event for an account TipMe never had is kept for audit but is not a staff issue', async (t) => {
  const database = await activeAccount(t);
  const webhooks = new WebhookService({ db: database.db });
  assert.equal(
    await webhooks.applyBachs(
      event('evt_foreign_1', 'acct_stranger'),
      restricted,
    ),
    'unmatched',
  );
  assert.deepEqual(await unmatchedRows(database), [
    { provider_event_id: 'evt_foreign_1', reason: 'unknown_account' },
  ]);
  assert.equal(await unmatchedIssues(database), 0);
});

test('an unmatched payment event still raises a staff issue', async (t) => {
  const database = await activeAccount(t);
  const webhooks = new WebhookService({ db: database.db });
  assert.equal(
    await webhooks.applyBachs(
      {
        kind: 'payment',
        eventId: 'evt_pay_unknown',
        eventType: 'charge.succeeded',
        accountReference: 'acct_ada123',
        operationReference: '00000000-0000-7000-8000-00000000dead',
        providerReference: 'ch_unknown',
        status: 'succeeded',
        feePaidBy: 'unknown',
      },
      restricted,
    ),
    'unmatched',
  );
  assert.deepEqual(await unmatchedRows(database), [
    { provider_event_id: 'evt_pay_unknown', reason: 'unknown_attempt' },
  ]);
  assert.equal(await unmatchedIssues(database), 1);
});

// Account reset (plan 2026-11-27, Task 6, spec §4.3): a never-used account is archived. The
// partner may still send updates for it; they are ignored, and none parks as an unknown account.

const ARCHIVE_SECRET = 'archive-secret-0123456789';

/** Ada's never-used account `acct_old`, archived by a reset, as the confirm would do it. */
async function archivedAccount(t) {
  const database = await setupInFlight(t);
  await updatePaymentAccountStatus(database.db, {
    profileId: ADA,
    provider: 'bachs',
    environment: 'sandbox',
    providerAccountReference: 'acct_old',
    status: 'ONBOARDING',
    chargesEnabled: false,
    payoutsEnabled: false,
    feeCollector: 'platform',
    requirementsDue: [],
  });
  const resetId = randomUUID();
  await database.pool.query(
    `INSERT INTO account_resets (id, profile_id, user_id, requested_by, reason, email, token_sha256,
            created_at, expires_at)
     VALUES ($1, $2, $3, $4, 'Asked by email to start again', 'ada@example.com', $5,
             now(), now() + interval '1 day')`,
    [
      resetId,
      ADA,
      DEMO_PROFILES[0].userId,
      DEMO_PROFILES[1].userId,
      randomUUID(),
    ],
  );
  await database.db.transaction(async (tx) =>
    archiveUnusedPaymentSetup(tx, {
      profileId: ADA,
      resetId,
      now: new Date(),
      used: await paymentSetupUsed(tx, ADA),
    }),
  );
  assert.equal(
    (
      await database.pool.query(
        `SELECT count(*)::int AS n FROM payment_account_archive`,
      )
    ).rows[0].n,
    1,
  );
  return database;
}

test('an account event for an archived account is ignored and writes nothing', async (t) => {
  const database = await archivedAccount(t);
  const adapter = createBachsProvider({
    apiKey: 'sk_sandbox_test',
    environment: 'sandbox',
    webhookSecrets: [ARCHIVE_SECRET],
    fetchImpl: async () => {
      throw new Error('no request expected');
    },
  });
  const logs = [];
  const logger = {
    info: (entry) => logs.push(entry),
    warn: (entry) => logs.push(entry),
  };
  const controller = new BachsWebhookController(
    adapter,
    logger,
    new WebhookService(
      { db: database.db },
      mailSealing(Buffer.alloc(32, 7)),
      logger,
    ),
  );
  const rawBody = Buffer.from(
    JSON.stringify({
      id: 'evt_archived_1',
      type: 'account.updated',
      account: 'acct_old',
      data: {},
    }),
  );
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac('sha256', ARCHIVE_SECRET)
    .update(Buffer.concat([Buffer.from(`${timestamp}.`), rawBody]))
    .digest('hex');

  const answer = await controller.receive({
    rawBody,
    headers: { 'x-bachs-signature-v2': `t=${timestamp},v1=${signature}` },
  });

  assert.deepEqual(answer, { data: { outcome: 'ignored' } });
  assert.deepEqual(await unmatchedRows(database), []);
  assert.equal(
    (
      await database.pool.query(
        `SELECT count(*)::int AS n FROM payment_accounts`,
      )
    ).rows[0].n,
    0,
  );
  await runIssueDetectors(database.db, new Date());
  assert.deepEqual(
    (await database.pool.query(`SELECT kind FROM issues`)).rows,
    [],
  );
  const archivedLogs = logs.filter(
    (entry) => entry.event === 'payment_account.archived_event',
  );
  assert.deepEqual(archivedLogs, [{ event: 'payment_account.archived_event' }]);
  // The old reference is not written to any log line.
  assert.ok(!JSON.stringify(logs).includes('acct_old'));
});

// Partner event gaps (spec 2026-12-11, "Handling"): a payout destination review event is only a
// trigger for the read-back, and app.deauthorized opens one staff issue.

const SEALING = mailSealing(Buffer.alloc(32, 7));

/** Ada's active account with a bank `pd_9xY` under the partner's review. */
async function pendingDestination(t) {
  const database = await activeAccount(t);
  await setPayoutDestination(database.db, {
    sealing: SEALING,
    profileId: ADA,
    provider: 'bachs',
    destinationRef: 'pd_9xY',
    bankCode: '058',
    bankName: 'Guaranty Trust Bank',
    last4: '6789',
    status: 'pending_review',
  });
  return database;
}

/** A Bachs stand-in whose destination read answers `answer` (or throws it), counting reads. */
function destinationReader(answer) {
  const reads = [];
  return {
    reads,
    bachs: {
      environment: 'sandbox',
      name: 'bachs-sandbox',
      async payoutDestinationStatus(accountRef, destinationRef) {
        reads.push({ accountRef, destinationRef });
        if (answer instanceof Error) throw answer;
        return answer;
      },
    },
  };
}

const destinationEvent = (
  eventId,
  destinationReference = 'pd_9xY',
  accountReference = 'acct_ada123',
) => ({
  kind: 'payout_destination',
  eventId,
  eventType: 'payout_destination.rejected',
  accountReference,
  destinationReference,
});

async function destinationStatus(database) {
  return (
    await database.pool.query(
      `SELECT status FROM payout_destinations WHERE profile_id = $1 AND replaced_at IS NULL`,
      [ADA],
    )
  ).rows[0].status;
}

async function rejectedNotices(database) {
  return (
    await database.pool.query(
      `SELECT count(*)::int AS n FROM notifications WHERE kind = 'payout_bank_rejected'`,
    )
  ).rows[0].n;
}

function quietLogger(logs = []) {
  return {
    info: (entry) => logs.push(entry),
    warn: (entry) => logs.push(entry),
    error: (entry) => logs.push(entry),
  };
}

test('a payout destination review event reads the bank back and settles it once, even when repeated', async (t) => {
  const database = await pendingDestination(t);
  const published = [];
  const webhooks = new WebhookService(
    { db: database.db },
    SEALING,
    quietLogger(),
    async (signal) => published.push(signal),
  );
  const { reads, bachs } = destinationReader('rejected');
  assert.equal(
    await webhooks.applyBachs(destinationEvent('evt_pd_1'), bachs),
    'destination_refreshed',
  );
  assert.deepEqual(reads, [
    { accountRef: 'acct_ada123', destinationRef: 'pd_9xY' },
  ]);
  assert.equal(await destinationStatus(database), 'rejected');
  assert.equal(await rejectedNotices(database), 1);
  assert.deepEqual(published, [
    { to: { profile: ADA }, type: 'payments.changed' },
  ]);

  assert.equal(
    await webhooks.applyBachs(destinationEvent('evt_pd_1'), bachs),
    'destination_refreshed',
  );
  assert.equal(await destinationStatus(database), 'rejected');
  assert.equal(await rejectedNotices(database), 1);
  assert.deepEqual(await unmatchedRows(database), []);
});

test('a review event for a bank that is not the current one is ignored and reads nothing', async (t) => {
  const database = await pendingDestination(t);
  const webhooks = new WebhookService(
    { db: database.db },
    SEALING,
    quietLogger(),
  );
  const { reads, bachs } = destinationReader('rejected');
  assert.equal(
    await webhooks.applyBachs(destinationEvent('evt_pd_2', 'pd_OTHER'), bachs),
    'ignored',
  );
  assert.deepEqual(reads, []);
  assert.equal(await destinationStatus(database), 'pending_review');
  assert.equal(await rejectedNotices(database), 0);
});

test("a review event for a business's account is ignored", async (t) => {
  const database = await activeAccount(t);
  const businessId = randomUUID();
  await database.pool.query(
    `INSERT INTO businesses (id, slug, name, contact_name, contact_email, created_by)
     VALUES ($1, 'mama-put', 'Mama Put', 'Ada', 'ada@example.com', $2)`,
    [businessId, DEMO_PROFILES[0].userId],
  );
  await database.pool.query(
    `INSERT INTO payment_accounts (id, business_id, provider, environment, provider_account_reference,
       status, receive_only)
     VALUES ($1, $2, 'bachs', 'sandbox', 'acct_biz42', 'ACTIVE', true)`,
    [randomUUID(), businessId],
  );
  const webhooks = new WebhookService(
    { db: database.db },
    SEALING,
    quietLogger(),
  );
  const { reads, bachs } = destinationReader('rejected');
  assert.equal(
    await webhooks.applyBachs(
      destinationEvent('evt_pd_3', 'pd_biz', 'acct_biz42'),
      bachs,
    ),
    'ignored',
  );
  assert.deepEqual(reads, []);
  assert.deepEqual(await unmatchedRows(database), []);
});

test('a review event for an account TipMe does not know is kept as unknown_account', async (t) => {
  const database = await pendingDestination(t);
  const webhooks = new WebhookService(
    { db: database.db },
    SEALING,
    quietLogger(),
  );
  const { reads, bachs } = destinationReader('rejected');
  assert.equal(
    await webhooks.applyBachs(
      destinationEvent('evt_pd_4', 'pd_9xY', 'acct_stranger'),
      bachs,
    ),
    'unmatched',
  );
  assert.deepEqual(reads, []);
  assert.deepEqual(await unmatchedRows(database), [
    { provider_event_id: 'evt_pd_4', reason: 'unknown_account' },
  ]);
  assert.equal(await unmatchedIssues(database), 0);
});

test('a failed read-back leaves the bank pending for the sweep and still answers', async (t) => {
  const database = await pendingDestination(t);
  const logs = [];
  const webhooks = new WebhookService(
    { db: database.db },
    SEALING,
    quietLogger(logs),
  );
  const { reads, bachs } = destinationReader(new Error('partner down'));
  assert.equal(
    await webhooks.applyBachs(destinationEvent('evt_pd_5'), bachs),
    'destination_refreshed',
  );
  assert.equal(reads.length, 1);
  assert.equal(await destinationStatus(database), 'pending_review');
  assert.equal(await rejectedNotices(database), 0);
  assert.ok(
    logs.some((entry) => entry.event === 'payout_destination.read_failed'),
  );
  assert.ok(!JSON.stringify(logs).includes('acct_'));
});

/** Ada on You collect, not yet verified, with a name-matched bank under the partner's review. */
async function unverifiedCollect(t) {
  const database = await activeAccount(t);
  const legalName = { first: 'Ada', last: 'Okafor' };
  await database.pool.query(
    `UPDATE profiles SET collection_mode = 'collect', collect_legal_name = $2 WHERE id = $1`,
    [ADA, JSON.stringify(legalName)],
  );
  // As the bank-details route saves it: the keyed hash, the checked name, the name check.
  await setPayoutDestination(database.db, {
    sealing: SEALING,
    profileId: ADA,
    provider: 'bachs',
    destinationRef: 'pd_9xY',
    bankCode: '058',
    bankName: 'Guaranty Trust Bank',
    last4: '6789',
    status: 'pending_review',
    accountHash: bankAccountHash(SEALING, '058', '0123456789'),
    nameDigest: legalNameDigest(legalName),
    nameCheck: 'matched',
  });
  return database;
}

async function collectVerified(database) {
  return (
    await database.pool.query(
      `SELECT collect_verified_at FROM profiles WHERE id = $1`,
      [ADA],
    )
  ).rows[0].collect_verified_at;
}

async function verifiedNotices(database) {
  return (
    await database.pool.query(
      `SELECT count(*)::int AS n FROM notifications WHERE kind = 'collect_verified'`,
    )
  ).rows[0].n;
}

test("an approved bank finishes an unverified You collect person's check, as an account event does", async (t) => {
  const database = await unverifiedCollect(t);
  const webhooks = new WebhookService(
    { db: database.db },
    SEALING,
    quietLogger(),
  );
  const { reads, bachs } = destinationReader('usable');
  bachs.payoutCapability = async () => ({ status: 'active' });
  assert.equal(await collectVerified(database), null);
  assert.equal(
    await webhooks.applyBachs(
      {
        ...destinationEvent('evt_pd_ok'),
        eventType: 'payout_destination.approved',
      },
      bachs,
    ),
    'destination_refreshed',
  );
  assert.equal(reads.length, 1);
  assert.equal(await destinationStatus(database), 'usable');
  assert.ok(await collectVerified(database));
  assert.equal(await verifiedNotices(database), 1);
});

test('a failure finishing the You collect check never fails the delivery', async (t) => {
  const database = await unverifiedCollect(t);
  const logs = [];
  const webhooks = new WebhookService(
    { db: database.db },
    SEALING,
    quietLogger(logs),
  );
  const { bachs } = destinationReader('usable');
  bachs.payoutCapability = async () => {
    throw new Error('partner down');
  };
  assert.equal(
    await webhooks.applyBachs(
      {
        ...destinationEvent('evt_pd_ok2'),
        eventType: 'payout_destination.approved',
      },
      bachs,
    ),
    'destination_refreshed',
  );
  assert.equal(await destinationStatus(database), 'usable');
  assert.equal(await collectVerified(database), null);
  assert.ok(!JSON.stringify(logs).includes('acct_'));
});

const deauthorized = (overrides = {}) => ({
  kind: 'app_deauthorized',
  eventId: 'evt_ad_1',
  eventType: 'app.deauthorized',
  authorizationReference: 'cag_7Hq',
  accountReference: 'acct_ada123',
  reason: 'merchant',
  ...overrides,
});

async function deauthorizedIssues(database) {
  return (
    await database.pool.query(
      `SELECT dedupe_key, subject FROM issues WHERE kind = 'partner_app_deauthorized' ORDER BY dedupe_key`,
    )
  ).rows;
}

test('app.deauthorized opens one staff issue about the matching page, even when repeated', async (t) => {
  const database = await activeAccount(t);
  const logs = [];
  const webhooks = new WebhookService(
    { db: database.db },
    SEALING,
    quietLogger(logs),
  );
  const bachs = { environment: 'sandbox' };
  assert.equal(
    await webhooks.applyBachs(deauthorized(), bachs),
    'issue_opened',
  );
  assert.equal(
    await webhooks.applyBachs(deauthorized(), bachs),
    'issue_opened',
  );
  const issues = await deauthorizedIssues(database);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].dedupe_key, 'partner_app_deauthorized.cag_7Hq');
  assert.equal(issues[0].subject.profileId, ADA);
  assert.deepEqual(
    logs.filter((entry) => entry.event === 'webhook.app_deauthorized')[0],
    {
      event: 'webhook.app_deauthorized',
      provider: 'bachs',
      eventId: 'evt_ad_1',
      reason: 'merchant',
    },
  );
  assert.ok(!JSON.stringify(logs).includes('acct_'));
  assert.ok(!JSON.stringify(logs).includes('cag_'));
});

test('app.deauthorized without an authorization id is keyed by its event id', async (t) => {
  const database = await activeAccount(t);
  const webhooks = new WebhookService(
    { db: database.db },
    SEALING,
    quietLogger(),
  );
  assert.equal(
    await webhooks.applyBachs(
      deauthorized({
        eventId: 'evt_ad_2',
        authorizationReference: null,
        accountReference: null,
      }),
      { environment: 'sandbox' },
    ),
    'issue_opened',
  );
  const issues = await deauthorizedIssues(database);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].dedupe_key, 'partner_app_deauthorized.evt_ad_2');
  assert.equal(issues[0].subject.profileId, undefined);
});

test('a signed platform app.deauthorized through the endpoint opens the issue and logs no account', async (t) => {
  const database = await activeAccount(t);
  const secret = 'deauth-secret-0123456789';
  const platformOrganizationId = 'acct_stWbI4933A4WVqkc';
  const adapter = createBachsProvider({
    apiKey: 'sk_sandbox_test',
    environment: 'sandbox',
    webhookSecrets: [secret],
    platformOrganizationId,
    fetchImpl: async () => {
      throw new Error('no request expected');
    },
  });
  const logs = [];
  const logger = quietLogger(logs);
  const controller = new BachsWebhookController(
    adapter,
    logger,
    new WebhookService({ db: database.db }, SEALING, logger),
  );
  const rawBody = Buffer.from(
    JSON.stringify({
      id: 'evt_ad_http',
      type: 'app.deauthorized',
      organization_id: platformOrganizationId,
      data: {
        object: 'app_authorization',
        id: 'cag_7Hq',
        account_id: 'acct_ada123',
        app_id: 'app_1',
        reason: 'merchant',
      },
    }),
  );
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac('sha256', secret)
    .update(Buffer.concat([Buffer.from(`${timestamp}.`), rawBody]))
    .digest('hex');

  const answer = await controller.receive({
    rawBody,
    headers: { 'x-bachs-signature-v2': `t=${timestamp},v1=${signature}` },
  });

  assert.deepEqual(answer, { data: { outcome: 'issue_opened' } });
  const issues = await deauthorizedIssues(database);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].subject.profileId, ADA);
  assert.ok(logs.some((entry) => entry.event === 'webhook.app_deauthorized'));
  assert.ok(!JSON.stringify(logs).includes('acct_'));
});
