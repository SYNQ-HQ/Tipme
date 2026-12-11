import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { startTelemetry } from '../../packages/observability/dist/index.js';
import { InMemorySpanExporter } from '../../packages/observability/dist/testing.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  DEMO_PROFILES,
  organisationHeld,
  seedDemoProfiles,
} from '../../packages/database/dist/index.js';
import {
  seedOrganisation,
  seedOrganisationBank,
} from '../../packages/database/test/integration/giving-fixtures.mjs';
import { WEB, browserHeaders, signIn, startStack } from './helpers.mjs';

// TipMe Giving phase 2, slice 1 (plan Task 10): the giver's journey end to end over HTTP, on the
// pretend provider with `giving` and `giving_collect` on. The page takes gifts, a gift of ₦6,000 is
// started, paid by card on the pretend checkout, receipted, listed on the owner's dashboard and
// booked once on TipMe's ledger. No partner is called.
startTelemetry({
  serviceName: 'tipme-integration',
  sampleRatio: 1,
  spanExporter: new InMemorySpanExporter(),
});

const [ADA] = DEMO_PROFILES;
let database;
let stack;
let owner;
let org;

before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await seedDemoProfiles(database.db);
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: {
      WEB_ORIGIN: WEB,
      GIVING: 'on',
      GIVING_COLLECT: 'on',
      RATE_LIMIT_AUTH_PER_HOUR: '1000',
    },
  });
  owner = await signIn(stack.api, ADA.phone);
  org = await seedOrganisation(database.pool, {
    ownerId: ADA.userId,
    slug: 'grace-collect',
    route: 'collect',
  });
  await seedOrganisationBank(database.pool, org.organisationId);
});
after(async () => {
  await stack.stop();
  await database.close();
});

const json = async (response) => {
  const text = await response.text();
  return text ? JSON.parse(text) : null;
};

test('a You collect gift goes from the giving page to a booked, receipted gift on the dashboard', async () => {
  // 1. The giving page takes gifts.
  const page = await json(await fetch(`${stack.api}/v1/give/grace-collect`));
  assert.equal(page.data.organisation.takingGifts, true);

  // 2. The giver starts a gift of ₦6,000 to Offering.
  const started = await fetch(`${stack.api}/v1/gifts`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: WEB,
      'x-tipme-device': `device-${randomUUID()}`,
    },
    body: JSON.stringify({
      organisation: 'grace-collect',
      category: 'offering',
      amountMinor: '600000',
      totalMinor: '600000',
      shareContact: false,
      source: 'link',
      idempotencyKey: randomUUID(),
    }),
  });
  assert.equal(started.status, 201);
  const { giftId, receiptToken, checkoutUrl } = (await json(started)).data;
  const reference = decodeURIComponent(checkoutUrl.split('/').pop());
  assert.match(reference, /^platform:mock_collect_/);

  // 3. They pay by card on the pretend checkout.
  const paid = await fetch(
    `${stack.api}/v1/mock-provider/checkout/${encodeURIComponent(reference)}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: WEB },
      body: JSON.stringify({ outcome: 'succeed', method: 'card' }),
    },
  );
  assert.equal(paid.status, 201);

  // 4. The receipt reads successful.
  const receipt = await json(
    await fetch(`${stack.api}/v1/gifts/${giftId}/receipt`, {
      headers: { authorization: `Bearer ${receiptToken}` },
    }),
  );
  assert.equal(receipt.data.status, 'successful');

  // 5. The owner's gifts list carries the gift's reference.
  const list = await json(
    await fetch(
      `${stack.api}/v1/me/giving/organisations/${org.organisationId}/gifts`,
      { headers: browserHeaders(owner.cookie) },
    ),
  );
  assert.ok(
    list.data.rows.some((row) => row.reference === receipt.data.reference),
    'the gift is on the owner’s list',
  );

  // 6. One gift_payment on the ledger; the organisation holds ₦6,000 less TipMe's 3% (₦180) and
  // nothing for the mock's ₦90 fee, which is TipMe's own cost.
  const bookings = await database.pool.query(
    `SELECT operation_key FROM ledger_transactions WHERE gift_id = $1 AND operation_type = 'gift_payment'`,
    [giftId],
  );
  assert.equal(bookings.rowCount, 1);
  assert.equal(
    await organisationHeld(database.db, org.organisationId),
    582000n,
  );
});
