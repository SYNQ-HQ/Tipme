import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startTelemetry } from '../../packages/observability/dist/index.js';
import { InMemorySpanExporter } from '../../packages/observability/dist/testing.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  DEMO_PROFILES,
  mailSealing,
  sealSecret,
  seedDemoProfiles,
} from '../../packages/database/dist/index.js';
import {
  seedGift,
  seedOrganisation,
} from '../../packages/database/test/integration/giving-fixtures.mjs';
import {
  MAIL_SEAL_KEY,
  WEB,
  browserHeaders,
  signIn,
  startStack,
} from './helpers.mjs';

// TipMe Giving, Task 11: the dashboard's money views through the API, with the `giving` switch on.
// Whoever may not see a thing gets exactly an unknown organisation's answer.
startTelemetry({
  serviceName: 'tipme-integration',
  sampleRatio: 1,
  spanExporter: new InMemorySpanExporter(),
});

const [ADA] = DEMO_PROFILES;
const BRANCH_PHONE = '+2348031295011';
const VIEWER_PHONE = '+2348031295012';
const sealing = mailSealing(Buffer.from(MAIL_SEAL_KEY, 'base64'));
const EMAIL = 'giver.example@example.com';
let database;
let stack;
let ada;
let branchAdmin;
let viewer;
let org;
let gifts;

const userOf = async (phone) =>
  (
    await database.pool.query(`SELECT id FROM users WHERE phone_e164 = $1`, [
      phone,
    ])
  ).rows[0].id;
const at = (day) =>
  new Date(`2026-11-${String(day).padStart(2, '0')}T10:00:00Z`);

before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await seedDemoProfiles(database.db);
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: {
      WEB_ORIGIN: WEB,
      GIVING: 'on',
      RATE_LIMIT_AUTH_PER_HOUR: '1000',
      RATE_LIMIT_HANDLES_PER_MIN: '1000',
    },
  });
  ada = await signIn(stack.api, ADA.phone);
  branchAdmin = await signIn(stack.api, BRANCH_PHONE);
  viewer = await signIn(stack.api, VIEWER_PHONE);
  const { pool } = database;
  org = await seedOrganisation(pool, {
    ownerId: ADA.userId,
    plan: 'pro',
    branchesOn: true,
    branches: [
      { slug: 'ikeja', name: 'Ikeja' },
      { slug: 'lekki', name: 'Lekki' },
    ],
  });
  await pool.query(
    `INSERT INTO giving_admins (id, organisation_id, user_id, role, branch_id)
     VALUES (gen_random_uuid(), $1, $2, 'branch_admin', $3),
            (gen_random_uuid(), $1, $4, 'viewer', NULL)`,
    [
      org.organisationId,
      await userOf(BRANCH_PHONE),
      org.branches.ikeja,
      await userOf(VIEWER_PHONE),
    ],
  );
  const base = {
    organisationId: org.organisationId,
    categoryId: org.categories.tithe,
  };
  gifts = {
    five: await seedGift(pool, {
      ...base,
      amountMinor: 500_000n,
      branchId: org.branches.ikeja,
      createdAt: at(3),
    }),
    ten: await seedGift(pool, {
      ...base,
      amountMinor: 1_000_000n,
      branchId: org.branches.lekki,
      createdAt: at(4),
      receiptEmailSealed: sealSecret(sealing.key, EMAIL),
      receiptEmailHint: 'g***@example.com',
      shareContact: false,
    }),
    fifteen: await seedGift(pool, {
      ...base,
      amountMinor: 1_500_000n,
      branchId: org.branches.lekki,
      createdAt: at(5),
    }),
    failed: await seedGift(pool, {
      ...base,
      amountMinor: 700_000n,
      status: 'failed',
      createdAt: at(6),
    }),
  };
});
after(async () => {
  await stack.stop();
  await database.close();
});

const call = async (path, cookie = ada.cookie) => {
  const response = await fetch(`${stack.api}${path}`, {
    headers: browserHeaders(cookie),
  });
  const text = await response.text();
  const json = response.headers.get('content-type')?.includes('json');
  return {
    status: response.status,
    cache: response.headers.get('cache-control'),
    type: response.headers.get('content-type'),
    disposition: response.headers.get('content-disposition'),
    text,
    body: json && text ? JSON.parse(text) : null,
  };
};
const withoutReference = ({ error }) => ({
  error: { code: error.code, message: error.message },
});
const base = () => `/v1/me/giving/organisations/${org.organisationId}`;
const NOV = 'from=2026-11-01&to=2026-11-30';
/** What an organisation the caller can't see answers. */
const unknownShape = async () =>
  withoutReference(
    (
      await call(
        `/v1/me/giving/organisations/00000000-0000-7000-8000-000000000009/gifts`,
      )
    ).body,
  );

test('overview: successful gifts only, private; the failed gift is listed', async () => {
  const overview = await call(`${base()}/overview?${NOV}`);
  assert.equal(overview.status, 200);
  assert.equal(overview.cache, 'private, no-store');
  assert.equal(overview.body.data.totalMinor, '3000000');
  assert.equal(overview.body.data.count, 3);
  assert.equal(overview.body.data.averageMinor, '1000000');
  assert.equal(overview.body.data.byBranch.length, 2);
  assert.ok(overview.body.data.byMethod);
  const list = await call(`${base()}/gifts`);
  assert.equal(list.status, 200);
  assert.equal(list.cache, 'private, no-store');
  const failed = list.body.data.rows.find(
    (row) => row.id === gifts.failed.giftId,
  );
  assert.equal(failed.status, 'failed');
  const filtered = await call(`${base()}/gifts?status=failed`);
  assert.deepEqual(
    filtered.body.data.rows.map((row) => row.id),
    [gifts.failed.giftId],
  );
});

test('Free over 92 days is 409 GIVING_PRO_REQUIRED; a malformed query is 400', async () => {
  await database.pool.query(
    `UPDATE giving_organisations SET plan = 'free' WHERE id = $1`,
    [org.organisationId],
  );
  try {
    const long = await call(`${base()}/overview?from=2026-08-01&to=2026-11-01`);
    assert.equal(long.status, 409);
    assert.equal(long.body.error.code, 'GIVING_PRO_REQUIRED');
    const free = await call(`${base()}/overview?${NOV}`);
    assert.equal(free.body.data.byBranch, null);
    assert.equal(free.body.data.byMethod, null);
  } finally {
    await database.pool.query(
      `UPDATE giving_organisations SET plan = 'pro' WHERE id = $1`,
      [org.organisationId],
    );
  }
  assert.equal(
    (await call(`${base()}/overview?from=nope&to=2026-11-01`)).status,
    400,
  );
  assert.equal((await call(`${base()}/gifts?status=lost`)).status, 400);
});

test('a branch admin at Ikeja sees only Ikeja; another branch is the unknown shape', async () => {
  const expected = await unknownShape();
  assert.equal(expected.error.code, 'GIVING_ORGANISATION_NOT_FOUND');
  const overview = await call(`${base()}/overview?${NOV}`, branchAdmin.cookie);
  assert.equal(overview.body.data.totalMinor, '500000');
  assert.equal(overview.body.data.byBranch, null);
  const list = await call(`${base()}/gifts`, branchAdmin.cookie);
  assert.deepEqual(
    list.body.data.rows.map((row) => row.id),
    [gifts.five.giftId],
  );
  for (const path of [
    `${base()}/gifts/${gifts.ten.giftId}`,
    `${base()}/gifts/${gifts.ten.giftId}/receipt`,
    `${base()}/overview?${NOV}&branchId=${org.branches.lekki}`,
    `${base()}/audit`,
  ]) {
    const refused = await call(path, branchAdmin.cookie);
    assert.equal(refused.status, 404, path);
    assert.deepEqual(withoutReference(refused.body), expected, path);
  }
  const own = await call(
    `${base()}/gifts/${gifts.five.giftId}`,
    branchAdmin.cookie,
  );
  assert.equal(own.status, 200);
  assert.equal(own.body.data.branch, 'Ikeja');
  const csv = await call(`${base()}/gifts.csv`, branchAdmin.cookie);
  assert.equal(csv.status, 200);
  assert.ok(csv.text.includes(gifts.five.reference));
  assert.ok(!csv.text.includes(gifts.ten.reference));
});

test('CSV: an attachment with the fixed columns, written to the audit log; a Viewer gets the unknown shape', async () => {
  const csv = await call(`${base()}/gifts.csv`);
  assert.equal(csv.status, 200);
  assert.equal(csv.cache, 'private, no-store');
  assert.match(csv.type, /^text\/csv/);
  assert.match(
    csv.disposition,
    /^attachment; filename="tipme-giving-\d{4}-\d{2}-\d{2}\.csv"$/,
  );
  assert.equal(
    csv.text.replace(/^﻿/, '').split('\r\n')[0],
    'time,reference,category,branch,amount,status,name,contact',
  );
  const audit = await call(`${base()}/audit`);
  assert.equal(audit.status, 200);
  assert.equal(audit.cache, 'private, no-store');
  assert.ok(
    audit.body.data.rows.some((row) => row.action === 'export.csv' && row.you),
  );

  const refused = await call(`${base()}/gifts.csv`, viewer.cookie);
  assert.equal(refused.status, 404);
  assert.deepEqual(withoutReference(refused.body), await unknownShape());
  // A Viewer reads gifts and the audit log.
  assert.equal((await call(`${base()}/gifts`, viewer.cookie)).status, 200);
  assert.equal((await call(`${base()}/audit`, viewer.cookie)).status, 200);
});

test('an unshared email is in no organisation answer or export', async () => {
  const answers = [
    await call(`${base()}/overview?${NOV}`),
    await call(`${base()}/gifts`),
    await call(`${base()}/gifts/${gifts.ten.giftId}`),
    await call(`${base()}/gifts/${gifts.ten.giftId}/receipt`),
    await call(`${base()}/gifts.csv`),
  ];
  for (const answer of answers) {
    assert.equal(answer.status, 200);
    assert.ok(!answer.text.includes(EMAIL));
    assert.ok(!answer.text.includes('g***@example.com'));
  }
  assert.equal(answers[2].body.data.contact, null);
  await database.pool.query(
    `UPDATE giving_gifts SET share_contact = true WHERE id = $1`,
    [gifts.ten.giftId],
  );
  try {
    assert.equal(
      (await call(`${base()}/gifts/${gifts.ten.giftId}`)).body.data.contact,
      EMAIL,
    );
    assert.ok((await call(`${base()}/gifts.csv`)).text.includes(EMAIL));
    // The receipt never carries a contact, shared or not.
    assert.ok(
      !(
        await call(`${base()}/gifts/${gifts.ten.giftId}/receipt`)
      ).text.includes(EMAIL),
    );
  } finally {
    await database.pool.query(
      `UPDATE giving_gifts SET share_contact = false WHERE id = $1`,
      [gifts.ten.giftId],
    );
  }
});

test('gift detail and the admin receipt', async () => {
  const detail = await call(`${base()}/gifts/${gifts.fifteen.giftId}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.body.data.giver, 'Guest');
  assert.equal(detail.body.data.timeline.received, at(5).toISOString());
  assert.ok(detail.body.data.timeline.verified);
  const receipt = await call(`${base()}/gifts/${gifts.fifteen.giftId}/receipt`);
  assert.equal(receipt.status, 200);
  assert.equal(receipt.cache, 'private, no-store');
  assert.deepEqual(Object.keys(receipt.body.data).sort(), [
    'amountMinor',
    'branch',
    'category',
    'createdAt',
    'organisation',
    'paidVia',
    'reference',
    'status',
  ]);
  assert.equal(receipt.body.data.reference, gifts.fifteen.reference);
  assert.equal(receipt.body.data.status, 'successful');
  assert.equal(receipt.body.data.branch, 'Lekki');
  const unknown = await call(`${base()}/gifts/not-a-uuid`);
  assert.equal(unknown.status, 404);
  assert.deepEqual(withoutReference(unknown.body), await unknownShape());
});

test('the admin receipt never opens the giver’s sealed email (fix round 1, review M4)', async () => {
  // A shared contact that can't be opened: reading the receipt must not try.
  const odd = await seedGift(database.pool, {
    organisationId: org.organisationId,
    categoryId: org.categories.offering,
    branchId: org.branches.ikeja,
    createdAt: at(9),
    receiptEmailSealed: 'not-a-sealed-value',
    shareContact: true,
  });
  const receipt = await call(`${base()}/gifts/${odd.giftId}/receipt`);
  assert.equal(receipt.status, 200);
  assert.equal(receipt.body.data.reference, odd.reference);
  // The branch scope still holds: Ikeja's admin reads it, and another branch's gift stays hidden.
  assert.equal(
    (await call(`${base()}/gifts/${odd.giftId}/receipt`, branchAdmin.cookie))
      .status,
    200,
  );
  const hidden = await call(
    `${base()}/gifts/${gifts.ten.giftId}/receipt`,
    branchAdmin.cookie,
  );
  assert.equal(hidden.status, 404);
  assert.deepEqual(withoutReference(hidden.body), await unknownShape());
  await database.pool.query(`DELETE FROM giving_gifts WHERE id = $1`, [
    odd.giftId,
  ]);
});
