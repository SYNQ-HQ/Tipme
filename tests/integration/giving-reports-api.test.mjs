import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { crc32 } from 'node:zlib';
import { startTelemetry } from '../../packages/observability/dist/index.js';
import { InMemorySpanExporter } from '../../packages/observability/dist/testing.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import { randomUUID } from 'node:crypto';
import {
  DEMO_PROFILES,
  bookGiftPayment,
  mailSealing,
  requestOrganisationWithdrawal,
  sealSecret,
  seedDemoProfiles,
} from '../../packages/database/dist/index.js';
import {
  seedGift,
  seedOrganisation,
  seedOrganisationBank,
} from '../../packages/database/test/integration/giving-fixtures.mjs';
import {
  MAIL_SEAL_KEY,
  WEB,
  browserHeaders,
  signIn,
  startStack,
} from './helpers.mjs';

// TipMe Giving, Task 15: Pro reports through the API, with the `giving` switch on. Review Focus 4:
// an unshared email is in no report; a shared one is only in the Excel summary's transactions.
startTelemetry({
  serviceName: 'tipme-integration',
  sampleRatio: 1,
  spanExporter: new InMemorySpanExporter(),
});

const [ADA] = DEMO_PROFILES;
const BRANCH_PHONE = '+2348031295021';
const VIEWER_PHONE = '+2348031295022';
const HQ_PHONE = '+2348031295023';
const sealing = mailSealing(Buffer.from(MAIL_SEAL_KEY, 'base64'));
const UNSHARED = 'quiet.giver@example.com';
const SHARED = 'open.giver@example.com';
const NOV = 'from=2026-11-01&to=2026-11-30';
let database;
let stack;
let ada;
let branchAdmin;
let viewer;
let hq;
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

/** The parts of a stored ZIP, each CRC checked. */
function readStoredZip(bytes) {
  const end = bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = bytes.readUInt16LE(end + 10);
  let at = bytes.readUInt32LE(end + 16);
  const parts = new Map();
  for (let i = 0; i < count; i += 1) {
    const crc = bytes.readUInt32LE(at + 16);
    const size = bytes.readUInt32LE(at + 20);
    const nameLength = bytes.readUInt16LE(at + 28);
    const local = bytes.readUInt32LE(at + 42);
    const name = bytes.subarray(at + 46, at + 46 + nameLength).toString('utf8');
    const start =
      local +
      30 +
      bytes.readUInt16LE(local + 26) +
      bytes.readUInt16LE(local + 28);
    const data = bytes.subarray(start, start + size);
    assert.equal(crc32(data), crc, name);
    parts.set(name, data.toString('utf8'));
    at +=
      46 +
      nameLength +
      bytes.readUInt16LE(at + 30) +
      bytes.readUInt16LE(at + 32);
  }
  return parts;
}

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
  hq = await signIn(stack.api, HQ_PHONE);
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
            (gen_random_uuid(), $1, $4, 'viewer', NULL),
            (gen_random_uuid(), $1, $5, 'hq_admin', NULL)`,
    [
      org.organisationId,
      await userOf(BRANCH_PHONE),
      org.branches.ikeja,
      await userOf(VIEWER_PHONE),
      await userOf(HQ_PHONE),
    ],
  );
  const base = { organisationId: org.organisationId };
  gifts = {
    ikeja: await seedGift(pool, {
      ...base,
      categoryId: org.categories.tithe,
      branchId: org.branches.ikeja,
      amountMinor: 500_000n,
      createdAt: at(3),
      receiptEmailSealed: sealSecret(sealing.key, UNSHARED),
      receiptEmailHint: 'q***@example.com',
      shareContact: false,
    }),
    lekki: await seedGift(pool, {
      ...base,
      categoryId: org.categories.offering,
      branchId: org.branches.lekki,
      amountMinor: 1_500_000n,
      createdAt: at(4),
      receiptEmailSealed: sealSecret(sealing.key, SHARED),
      receiptEmailHint: 'o***@example.com',
      shareContact: true,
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
  const bytes = Buffer.from(await response.arrayBuffer());
  const type = response.headers.get('content-type') ?? '';
  return {
    status: response.status,
    type,
    cache: response.headers.get('cache-control'),
    disposition: response.headers.get('content-disposition'),
    bytes,
    body: type.includes('json') ? JSON.parse(bytes.toString('utf8')) : null,
  };
};
const base = () => `/v1/me/giving/organisations/${org.organisationId}`;

test('reports carry no unshared email: the Excel summary lists the shared one only', async () => {
  const xlsx = await call(`${base()}/reports/summary.xlsx?${NOV}`);
  assert.equal(xlsx.status, 200);
  assert.equal(
    xlsx.type,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  );
  assert.equal(xlsx.cache, 'private, no-store');
  assert.equal(
    xlsx.disposition,
    'attachment; filename="tipme-giving-summary-2026-11-01-to-2026-11-30.xlsx"',
  );
  const parts = readStoredZip(xlsx.bytes);
  const all = [...parts.values()].join('\n');
  assert.equal(all.includes(UNSHARED), false);
  assert.ok(parts.get('xl/worksheets/sheet5.xml').includes(SHARED));
  assert.ok(all.includes(gifts.ikeja.reference));
  assert.doesNotMatch(all, /bachs/i);
  // The other kinds have no transactions, so no email at all.
  for (const kind of ['category', 'branch']) {
    const other = await call(`${base()}/reports/${kind}.xlsx?${NOV}`);
    assert.equal(other.status, 200, kind);
    const text = [...readStoredZip(other.bytes).values()].join('\n');
    assert.doesNotMatch(text, /@example\.com/, kind);
  }
  const pdf = await call(`${base()}/reports/summary.pdf?${NOV}`);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.type, 'application/pdf');
  assert.equal(pdf.bytes.subarray(0, 5).toString('latin1'), '%PDF-');
  assert.match(
    pdf.disposition,
    /tipme-giving-summary-2026-11-01-to-2026-11-30\.pdf/,
  );
  const audit = await database.pool.query(
    `SELECT subject_id FROM giving_audit_events
      WHERE organisation_id = $1 AND action = 'export.report' ORDER BY created_at`,
    [org.organisationId],
  );
  assert.deepEqual(
    audit.rows.map((row) => row.subject_id),
    ['summary', 'category', 'branch', 'summary'],
  );
});

test('contacts need export: a Viewer’s Excel summary has no contact column; an HQ admin’s does', async () => {
  const viewed = await call(
    `${base()}/reports/summary.xlsx?${NOV}`,
    viewer.cookie,
  );
  assert.equal(viewed.status, 200);
  const viewerParts = readStoredZip(viewed.bytes);
  const viewerText = [...viewerParts.values()].join('\n');
  assert.equal(viewerText.includes(SHARED), false);
  assert.doesNotMatch(viewerText, /@example\.com/);
  assert.equal(
    viewerParts.get('xl/worksheets/sheet5.xml').includes('>Contact<'),
    false,
  );
  assert.ok(
    viewerText.includes(gifts.lekki.reference),
    'the gift is still listed',
  );
  const hqFile = await call(`${base()}/reports/summary.xlsx?${NOV}`, hq.cookie);
  assert.equal(hqFile.status, 200);
  const hqSheet = readStoredZip(hqFile.bytes).get('xl/worksheets/sheet5.xml');
  assert.ok(hqSheet.includes('>Contact<'));
  assert.ok(hqSheet.includes(SHARED));
  assert.equal(hqSheet.includes(UNSHARED), false);
});

test('Viewer gets reports (reports true), not CSV', async () => {
  const report = await call(
    `${base()}/reports/category.pdf?${NOV}`,
    viewer.cookie,
  );
  assert.equal(report.status, 200);
  const csv = await call(`${base()}/gifts.csv`, viewer.cookie);
  assert.equal(csv.status, 404);
  assert.equal(csv.body.error.code, 'GIVING_ORGANISATION_NOT_FOUND');
});

test('a branch admin gets their branch only; another branch reads like an unknown organisation', async () => {
  const own = await call(
    `${base()}/reports/summary.xlsx?${NOV}`,
    branchAdmin.cookie,
  );
  assert.equal(own.status, 200);
  const text = [...readStoredZip(own.bytes).values()].join('\n');
  assert.ok(text.includes(gifts.ikeja.reference));
  assert.equal(text.includes(gifts.lekki.reference), false);
  assert.equal(text.includes(SHARED), false);
  const other = await call(
    `${base()}/reports/summary.pdf?${NOV}&branchId=${org.branches.lekki}`,
    branchAdmin.cookie,
  );
  assert.equal(other.status, 404);
  assert.equal(other.body.error.code, 'GIVING_ORGANISATION_NOT_FOUND');
});

test('Free and branches off are 409 GIVING_PRO_REQUIRED as JSON; unknown kinds and bad periods', async () => {
  const unknown = await call(`${base()}/reports/refunds.pdf?${NOV}`);
  assert.equal(unknown.status, 404);
  assert.equal(unknown.body.error.code, 'NOT_FOUND');
  const docx = await call(`${base()}/reports/summary.docx?${NOV}`);
  assert.equal(docx.status, 404);
  const noPeriod = await call(`${base()}/reports/summary.pdf`);
  assert.equal(noPeriod.status, 400);
  await database.pool.query(
    `UPDATE giving_organisations SET branches_on = false WHERE id = $1`,
    [org.organisationId],
  );
  try {
    const branch = await call(`${base()}/reports/branch.pdf?${NOV}`);
    assert.equal(branch.status, 409);
    assert.equal(branch.body.error.code, 'GIVING_PRO_REQUIRED');
    await database.pool.query(
      `UPDATE giving_organisations SET plan = 'free' WHERE id = $1`,
      [org.organisationId],
    );
    const free = await call(`${base()}/reports/summary.xlsx?${NOV}`);
    assert.equal(free.status, 409);
    assert.equal(free.body.error.code, 'GIVING_PRO_REQUIRED');
    assert.match(free.type, /json/);
    assert.equal(free.disposition, null);
  } finally {
    await database.pool.query(
      `UPDATE giving_organisations SET plan = 'pro', branches_on = true WHERE id = $1`,
      [org.organisationId],
    );
  }
});

// Task 16: the Pro settlement report, for the owner, HQ admin and Finance only.
test('the settlement report: PDF and Excel with the withdrawal rows, for the owner and HQ, never a branch admin or Viewer', async () => {
  const { pool, db } = database;
  const own = await seedOrganisation(pool, {
    ownerId: ADA.userId,
    plan: 'pro',
    name: 'Hope Chapel',
    branchesOn: true,
    branches: [{ slug: 'surulere', name: 'Surulere' }],
  });
  await seedOrganisationBank(pool, own.organisationId);
  const amountMinor = 5_000_000n;
  const feeMinor = 150_000n;
  const { giftId } = await seedGift(pool, {
    organisationId: own.organisationId,
    categoryId: own.categories.tithe,
    amountMinor,
    createdAt: new Date(Date.now() - 3_600_000),
  });
  await pool.query(
    `UPDATE giving_gifts SET route = 'direct', fee_bps = 300, fee_minor = $2,
            organisation_minor = $3, charge_reference = 'ch_' || id::text WHERE id = $1`,
    [giftId, String(feeMinor), String(amountMinor - feeMinor)],
  );
  await db.transaction((tx) =>
    bookGiftPayment(
      tx,
      {
        id: giftId,
        organisationId: own.organisationId,
        route: 'direct',
        amountMinor,
        currency: 'NGN',
        feeMinor,
        organisationMinor: amountMinor - feeMinor,
      },
      0n,
    ),
  );
  await requestOrganisationWithdrawal(db, {
    providers: {
      active: {
        name: 'mock',
        capabilities: { connectedAccounts: false },
        payoutCapability: async () => ({
          status: 'active',
          requirementsDue: [],
        }),
        payoutBalance: async () => ({ availableMinor: 900_000_000n }),
        quotePayoutFee: async () => ({ feeMinor: 5_000n, exact: false }),
        initiatePayout: async () => ({
          providerReference: `mock_out_${randomUUID()}`,
          status: 'pending',
        }),
        findPayoutByReference: async () => null,
        fetchPayoutStatus: async () => ({ status: 'not_found' }),
      },
      withdrawOnly: [],
    },
    idempotencyKey: randomUUID(),
    organisationId: own.organisationId,
    userId: ADA.userId,
    amountMinor: 1_000_000n,
  });
  await pool.query(
    `INSERT INTO giving_admins (id, organisation_id, user_id, role, branch_id)
     VALUES (gen_random_uuid(), $1, $2, 'hq_admin', NULL),
            (gen_random_uuid(), $1, $3, 'viewer', NULL),
            (gen_random_uuid(), $1, $4, 'branch_admin', $5)`,
    [
      own.organisationId,
      await userOf(HQ_PHONE),
      await userOf(VIEWER_PHONE),
      await userOf(BRANCH_PHONE),
      own.branches.surulere,
    ],
  );
  const day = (offset) =>
    new Date(Date.now() + 3_600_000 + offset * 86_400_000)
      .toISOString()
      .slice(0, 10);
  const period = `from=${day(-1)}&to=${day(0)}`;
  const path = (kind, format) =>
    `/v1/me/giving/organisations/${own.organisationId}/reports/${kind}.${format}?${period}`;

  const xlsx = await call(path('settlement', 'xlsx'), ada.cookie);
  assert.equal(xlsx.status, 200);
  assert.match(
    xlsx.disposition,
    /^attachment; filename="tipme-giving-settlement-\d{4}-\d{2}-\d{2}-to-\d{4}-\d{2}-\d{2}\.xlsx"$/,
  );
  const parts = readStoredZip(xlsx.bytes);
  const text = [...parts.values()].join('\n');
  assert.match(text, /Withdrawals/);
  assert.match(text, /TMW-[0-9A-F]{4}-[0-9A-F]{4}/);
  assert.match(text, /On its way/);
  assert.doesNotMatch(text, /bachs|@example\.com/i);
  const pdf = await call(path('settlement', 'pdf'), hq.cookie);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.bytes.subarray(0, 5).toString('latin1'), '%PDF-');

  for (const [who, cookie] of [
    ['branch admin', branchAdmin.cookie],
    ['viewer', viewer.cookie],
  ]) {
    const refused = await call(path('settlement', 'pdf'), cookie);
    assert.equal(refused.status, 403, who);
    assert.equal(refused.body.error.code, 'GIVING_SETTLEMENT_NOT_ALLOWED', who);
    assert.equal(refused.disposition, null, who);
  }
  await pool.query(
    `UPDATE giving_organisations SET plan = 'free' WHERE id = $1`,
    [own.organisationId],
  );
  const free = await call(path('settlement', 'xlsx'), ada.cookie);
  assert.equal(free.status, 409);
  assert.equal(free.body.error.code, 'GIVING_PRO_REQUIRED');
});
