import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { startTelemetry } from '../../packages/observability/dist/index.js';
import { InMemorySpanExporter } from '../../packages/observability/dist/testing.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import * as ops from '../../packages/database/dist/index.js';
import {
  WEB,
  browserHeaders,
  opsSignIn,
  setSwitch,
  signIn,
  startStack,
} from './helpers.mjs';

// TipMe Giving, Task 5 (spec §6.2, §6.7): verification through the API. The owner sends details and
// documents; staff read the queue and an organisation (masked, `search.view`), verify it (a serious
// action on `giving.manage`), ask for more, suspend and restore it (`giving.manage`, a reason), and
// open a document (`private.view`, a fresh code and a reason: ruling G-R2).
startTelemetry({
  serviceName: 'tipme-integration',
  sampleRatio: 1,
  spanExporter: new InMemorySpanExporter(),
});

const [ADA] = ops.DEMO_PROFILES;
const REASON = 'Checked the certificate against the registry today';
const PDF = Buffer.from('%PDF-1.4\n% a test certificate\n');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]);

let database;
let stack;
let ada;
let revalidateServer;
const revalidations = [];
const q = (text, values = []) =>
  database.pool.query(text, values).then((result) => result.rows);

before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await ops.seedDemoProfiles(database.db);
  await ops.ensureOwnerRole(database.db);
  ops.registerRealSeriousActions();
  await q(
    `UPDATE users SET email = 'ada@example.com', email_verified_at = now() WHERE id = $1`,
    [ADA.userId],
  );
  revalidateServer = createServer((request, response) => {
    let raw = '';
    request.on('data', (chunk) => (raw += chunk));
    request.on('end', () => {
      revalidations.push(JSON.parse(raw));
      response.writeHead(200).end('{}');
    });
  });
  await new Promise((resolve) =>
    revalidateServer.listen(0, '127.0.0.1', resolve),
  );
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: {
      WEB_REVALIDATE_URL: `http://127.0.0.1:${revalidateServer.address().port}/api/revalidate`,
      WEB_ORIGIN: WEB,
      RATE_LIMIT_AUTH_PER_HOUR: '1000',
      RATE_LIMIT_OPS_REQUEST_PER_HOUR: '1000',
      RATE_LIMIT_AVATARS_PER_HOUR: '1000',
    },
  });
  // The switch, not the GIVING variable, so the last test can turn it off.
  await setSwitch(database.pool, 'giving', true);
  ada = await signIn(stack.api, ADA.phone);
});
after(async () => {
  await stack.stop();
  await database.close();
  revalidateServer.close();
});

const call = async (method, path, cookie, body) => {
  const response = await fetch(`${stack.api}${path}`, {
    method,
    headers: method === 'GET' ? { cookie } : browserHeaders(cookie),
    ...(body === undefined || method === 'GET'
      ? {}
      : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: response.status, body: json, text };
};
const upload = (id, kind, type, bytes, cookie = ada.cookie) =>
  fetch(
    `${stack.api}/v1/me/giving/organisations/${id}/verification/documents?kind=${kind}`,
    {
      method: 'POST',
      headers: { ...browserHeaders(cookie), 'content-type': type },
      body: bytes,
    },
  );

let phoneSeq = 0;
/** A staff member signed in to ops; with `permissions`, on a role holding only those. */
async function staffWith(permissions) {
  phoneSeq += 1;
  const phone = `+23480366${String(Date.now()).slice(-3)}${String(phoneSeq).padStart(2, '0')}`;
  const session = await opsSignIn(stack.api, database.db, phone);
  const [{ id }] = await q(`SELECT id FROM users WHERE phone_e164 = $1`, [
    phone,
  ]);
  if (permissions) {
    const roleId = `role_${randomUUID().slice(0, 8)}`;
    await q(`INSERT INTO roles (id, name) VALUES ($1, $1)`, [roleId]);
    for (const permission of permissions)
      await q(
        `INSERT INTO role_permissions (role_id, permission) VALUES ($1, $2)`,
        [roleId, permission],
      );
    await q(`UPDATE staff SET role_id = $2 WHERE user_id = $1`, [id, roleId]);
  }
  return { cookie: session.cookie, id };
}

const registered = () =>
  ops.registerOrganisation(database.db, ADA.userId, {
    name: 'Grace Assembly',
    slug: `grace-${randomUUID().slice(0, 8)}`,
    type: 'church',
    contactName: 'Test Contact',
    contactEmail: 'contact.person@example.com',
  });
const details = {
  registeredName: 'Example Giving Trust Ltd',
  registrationNumber: 'IT-000000',
  contactPerson: 'Test Contact',
};
/** Sent through the routes: details, both default documents, submit. */
async function sent() {
  const org = await registered();
  const base = `/v1/me/giving/organisations/${org.id}/verification`;
  assert.equal((await call('PUT', base, ada.cookie, details)).status, 200);
  assert.equal(
    (await upload(org.id, 'registration_certificate', 'application/pdf', PDF))
      .status,
    201,
  );
  assert.equal(
    (await upload(org.id, 'proof_of_authority', 'image/png', PNG)).status,
    201,
  );
  const submit = await call('POST', `${base}/submit`, ada.cookie, {});
  assert.equal(submit.status, 200, submit.text);
  return org;
}

test('the owner sends verification through the routes; a missing document is 409 GIVING_DOCUMENTS_MISSING', async () => {
  const org = await registered();
  const base = `/v1/me/giving/organisations/${org.id}/verification`;
  const empty = await call('GET', base, ada.cookie);
  assert.equal(empty.status, 200);
  assert.equal(empty.body.data.state, 'not_started');
  assert.deepEqual(empty.body.data.missing, [
    'registration_certificate',
    'proof_of_authority',
  ]);
  // CSRF on every write.
  const noCsrf = await fetch(`${stack.api}${base}`, {
    method: 'PUT',
    headers: { cookie: ada.cookie, 'content-type': 'application/json' },
    body: JSON.stringify(details),
  });
  assert.equal(noCsrf.status, 403);
  const saved = await call('PUT', base, ada.cookie, details);
  assert.equal(saved.status, 200);
  assert.equal(saved.body.data.state, 'draft');
  assert.equal(
    (await call('PUT', base, ada.cookie, { ...details, extra: 1 })).status,
    400,
  );
  const first = await upload(
    org.id,
    'registration_certificate',
    'application/pdf',
    PDF,
  );
  assert.equal(first.status, 201);
  assert.ok((await first.json()).data.documentId);
  const missing = await call('POST', `${base}/submit`, ada.cookie, {});
  assert.equal(missing.status, 409);
  assert.equal(missing.body.error.code, 'GIVING_DOCUMENTS_MISSING');
  assert.doesNotMatch(missing.body.error.message, /bachs/i);
  // Bad uploads: a wrong type, bytes that aren't what they say, too large, an unknown kind.
  assert.equal(
    (await upload(org.id, 'proof_of_authority', 'text/plain', PDF)).status,
    415,
  );
  assert.equal(
    (await upload(org.id, 'proof_of_authority', 'image/png', PDF)).status,
    400,
  );
  assert.equal(
    (
      await upload(
        org.id,
        'proof_of_authority',
        'application/pdf',
        Buffer.concat([PDF, Buffer.alloc(5 * 1024 * 1024)]),
      )
    ).status,
    413,
  );
  assert.equal(
    (await upload(org.id, 'passport', 'application/pdf', PDF)).status,
    400,
  );
  assert.equal(
    (await upload(org.id, 'proof_of_authority', 'image/png', PNG)).status,
    201,
  );
  const submit = await call('POST', `${base}/submit`, ada.cookie, {});
  assert.equal(submit.status, 200);
  assert.equal(submit.body.data.state, 'submitted');
  assert.equal(submit.body.data.documents.length, 2);
  // Someone who isn't its owner reads it as an unknown organisation.
  const stranger = await signIn(stack.api, '+2348031296001');
  for (const [method, path] of [
    ['GET', base],
    ['PUT', base],
    ['POST', `${base}/submit`],
  ]) {
    const response = await call(method, path, stranger.cookie, details);
    assert.equal(response.status, 404, `${method} ${path}`);
    assert.equal(response.body.error.code, 'GIVING_ORGANISATION_NOT_FOUND');
  }
  assert.equal(
    (await upload(org.id, 'other', 'application/pdf', PDF, stranger.cookie))
      .status,
    404,
  );
});

test('the queue and the organisation are search.view and show no contact email in full', async () => {
  const org = await sent();
  const outsider = await staffWith(['issues.view']);
  const reader = await staffWith(['search.view']);
  for (const path of [
    '/v1/ops/giving/verifications',
    `/v1/ops/giving/organisations/${org.id}`,
  ])
    assert.equal((await call('GET', path, outsider.cookie)).status, 403, path);
  const queue = await call(
    'GET',
    '/v1/ops/giving/verifications',
    reader.cookie,
  );
  assert.equal(queue.status, 200);
  const row = queue.body.data.find((r) => r.organisationId === org.id);
  assert.ok(row);
  assert.equal(row.state, 'submitted');
  const detail = await call(
    'GET',
    `/v1/ops/giving/organisations/${org.id}`,
    reader.cookie,
  );
  assert.equal(detail.status, 200);
  assert.equal(detail.body.data.verification.documents.length, 2);
  for (const text of [queue.text, detail.text])
    for (const email of ['contact.person@example.com', 'ada@example.com'])
      assert.ok(!text.includes(email), `${email} in full`);
  assert.equal(
    (
      await call(
        'GET',
        `/v1/ops/giving/organisations/${randomUUID()}`,
        reader.cookie,
      )
    ).status,
    404,
  );
  // search.view can't act.
  assert.equal(
    (
      await call(
        'POST',
        `/v1/ops/giving/organisations/${org.id}/verify`,
        reader.cookie,
        { reason: REASON },
      )
    ).status,
    403,
  );
});

test('opening a document needs private.view and a reason; it returns the bytes and is audited', async () => {
  const org = await sent();
  const reader = await staffWith(['search.view', 'giving.manage']);
  const viewer = await staffWith(['private.view']);
  const detail = await call(
    'GET',
    `/v1/ops/giving/organisations/${org.id}`,
    reader.cookie,
  );
  const doc = detail.body.data.verification.documents.find(
    (d) => d.kind === 'registration_certificate',
  );
  const path = `/v1/ops/giving/organisations/${org.id}/documents/${doc.id}/open`;
  assert.equal(
    (await call('POST', path, reader.cookie, { reason: REASON })).status,
    403,
  );
  assert.equal((await call('POST', path, viewer.cookie, {})).status, 400);
  const before = await q(
    `SELECT state, decided_at FROM giving_verifications WHERE organisation_id = $1`,
    [org.id],
  );
  const opened = await fetch(`${stack.api}${path}`, {
    method: 'POST',
    headers: browserHeaders(viewer.cookie),
    body: JSON.stringify({ reason: REASON }),
  });
  assert.equal(opened.status, 200);
  assert.equal(opened.headers.get('content-type'), 'application/pdf');
  assert.match(opened.headers.get('cache-control'), /no-store/);
  assert.equal(opened.headers.get('x-content-type-options'), 'nosniff');
  assert.match(opened.headers.get('content-disposition'), /^inline/);
  assert.deepEqual(Buffer.from(await opened.arrayBuffer()), PDF);
  assert.deepEqual(
    await q(
      `SELECT staff_user_id, reason FROM audit_events WHERE action = 'giving_document.open' AND subject_id = $1`,
      [doc.id],
    ),
    [{ staff_user_id: viewer.id, reason: REASON }],
  );
  assert.deepEqual(
    await q(
      `SELECT state, decided_at FROM giving_verifications WHERE organisation_id = $1`,
      [org.id],
    ),
    before,
  );
  // Another organisation's path for this document: not found.
  const other = await registered();
  assert.equal(
    (
      await call(
        'POST',
        `/v1/ops/giving/organisations/${other.id}/documents/${doc.id}/open`,
        viewer.cookie,
        { reason: REASON },
      )
    ).status,
    404,
  );
});

test('verify waits for a second person (202); request-more, suspend and restore need giving.manage and a reason', async () => {
  const org = await sent();
  const first = await staffWith();
  await staffWith();
  const verify = await call(
    'POST',
    `/v1/ops/giving/organisations/${org.id}/verify`,
    first.cookie,
    { reason: REASON },
  );
  assert.equal(verify.status, 202, verify.text);
  assert.ok(verify.body.data.requestId);
  assert.equal(
    (
      await q(`SELECT status FROM giving_organisations WHERE id = $1`, [org.id])
    )[0].status,
    'pending',
  );

  // Asking for more on another submission.
  const other = await sent();
  const noted = await call(
    'POST',
    `/v1/ops/giving/organisations/${other.id}/request-more`,
    first.cookie,
    { reason: REASON, note: 'Please send a clearer certificate.' },
  );
  assert.equal(noted.status, 200, noted.text);
  assert.equal(noted.body.data.verification.state, 'more_needed');
  assert.equal(
    noted.body.data.verification.staffNote,
    'Please send a clearer certificate.',
  );
  const again = await call(
    'POST',
    `/v1/ops/giving/organisations/${other.id}/request-more`,
    first.cookie,
    { reason: REASON, note: 'Again.' },
  );
  assert.equal(again.status, 409);
  assert.equal(again.body.error.code, 'GIVING_NOT_WAITING');
  const mine = await call(
    'GET',
    `/v1/me/giving/organisations/${other.id}/verification`,
    ada.cookie,
  );
  assert.equal(mine.body.data.state, 'more_needed');
  assert.equal(mine.body.data.staffNote, 'Please send a clearer certificate.');

  // Suspending a pending organisation is refused; a reason is required.
  const suspendPending = await call(
    'POST',
    `/v1/ops/giving/organisations/${other.id}/suspend`,
    first.cookie,
    { reason: REASON },
  );
  assert.equal(suspendPending.status, 409);
  assert.equal(suspendPending.body.error.code, 'GIVING_NOT_VERIFIED');
  assert.equal(
    (
      await call(
        'POST',
        `/v1/ops/giving/organisations/${other.id}/suspend`,
        first.cookie,
        {},
      )
    ).status,
    400,
  );
  const searcher = await staffWith(['search.view']);
  for (const action of ['request-more', 'suspend', 'restore'])
    assert.equal(
      (
        await call(
          'POST',
          `/v1/ops/giving/organisations/${other.id}/${action}`,
          searcher.cookie,
          { reason: REASON, note: 'x' },
        )
      ).status,
      403,
      action,
    );

  // A verified one (straight in the database, as Task 4's tests do) suspends and restores.
  await q(
    `UPDATE giving_organisations SET status = 'verified', verified_at = now() WHERE id = $1`,
    [other.id],
  );
  const suspended = await call(
    'POST',
    `/v1/ops/giving/organisations/${other.id}/suspend`,
    first.cookie,
    { reason: REASON },
  );
  assert.equal(suspended.status, 200, suspended.text);
  assert.equal(suspended.body.data.status, 'suspended');
  assert.equal(suspended.body.data.suspendedReason, REASON);
  const restored = await call(
    'POST',
    `/v1/ops/giving/organisations/${other.id}/restore`,
    first.cookie,
    { reason: REASON },
  );
  assert.equal(restored.status, 200);
  assert.equal(restored.body.data.status, 'verified');
});

test('a lone admin verifies at once and is told so', async () => {
  for (const table of ['ops_sessions', 'staff_totp', 'staff'])
    await q(`DELETE FROM ${table}`);
  const org = await sent();
  const only = await staffWith();
  const verify = await call(
    'POST',
    `/v1/ops/giving/organisations/${org.id}/verify`,
    only.cookie,
    { reason: REASON },
  );
  assert.equal(verify.status, 200, verify.text);
  assert.equal(verify.body.data.actedAlone, true);
  assert.equal(verify.body.data.status, 'verified');
  assert.equal(verify.body.data.verification.state, 'approved');
  // Task 8: its public page goes live, so the web is told the slug.
  const [{ slug }] = await q(
    `SELECT slug FROM giving_organisations WHERE id = $1`,
    [org.id],
  );
  for (let tries = 0; tries < 50 && revalidations.length === 0; tries += 1)
    await new Promise((resolve) => setTimeout(resolve, 100));
  assert.ok(revalidations.some((body) => body.giving === slug));
});

test('fix round 1 (I2): the contact person is behind a private.view reveal with a reason, audited', async () => {
  const org = await sent();
  const reader = await staffWith(['search.view']);
  const detail = await call(
    'GET',
    `/v1/ops/giving/organisations/${org.id}`,
    reader.cookie,
  );
  assert.equal(detail.status, 200);
  assert.equal(
    detail.body.data.verification.registeredName,
    details.registeredName,
  );
  assert.equal(detail.body.data.verification.contactPerson, undefined);
  assert.ok(!detail.text.includes('Test Contact'));
  const path = `/v1/ops/giving/organisations/${org.id}/reveal`;
  assert.equal(
    (await call('POST', path, reader.cookie, { reason: REASON })).status,
    403,
  );
  const viewer = await staffWith(['private.view']);
  assert.equal((await call('POST', path, viewer.cookie, {})).status, 400);
  const revealed = await call('POST', path, viewer.cookie, { reason: REASON });
  assert.equal(revealed.status, 200, revealed.text);
  assert.equal(revealed.body.data.contactPerson, 'Test Contact');
  assert.equal(revealed.body.data.contactEmail, 'contact.person@example.com');
  assert.deepEqual(
    await q(
      `SELECT staff_user_id, reason FROM audit_events WHERE action = 'giving.reveal' AND subject_id = $1`,
      [org.id],
    ),
    [{ staff_user_id: viewer.id, reason: REASON }],
  );
});

test('fix round 1 (M3): staff who run the organisation are refused on its routes (403 APPROVAL_SUBJECT)', async () => {
  const org = await sent();
  // Ada owns it; as staff she may not act on it.
  const adaStaff = await opsSignIn(stack.api, database.db, ADA.phone);
  for (const [action, body] of [
    ['request-more', { reason: REASON, note: 'More, please.' }],
    ['reveal', { reason: REASON }],
  ]) {
    const refused = await call(
      'POST',
      `/v1/ops/giving/organisations/${org.id}/${action}`,
      adaStaff.cookie,
      body,
    );
    assert.equal(refused.status, 403, action);
    assert.equal(refused.body.error.code, 'APPROVAL_SUBJECT', action);
  }
  assert.equal(
    (
      await q(
        `SELECT state FROM giving_verifications WHERE organisation_id = $1`,
        [org.id],
      )
    )[0].state,
    'submitted',
  );
});

test('fix round 1 (M4): a streamed upload with no length is refused past 5 MB', async () => {
  const org = await registered();
  const chunk = Buffer.alloc(1024 * 1024, 0x20);
  let sentChunks = 0;
  const body = new ReadableStream({
    pull(controller) {
      if (sentChunks === 7) return controller.close();
      controller.enqueue(
        sentChunks === 0 ? Buffer.concat([PDF, chunk]) : chunk,
      );
      sentChunks += 1;
    },
  });
  const response = await fetch(
    `${stack.api}/v1/me/giving/organisations/${org.id}/verification/documents?kind=other`,
    {
      method: 'POST',
      headers: {
        ...browserHeaders(ada.cookie),
        'content-type': 'application/pdf',
      },
      body,
      duplex: 'half',
    },
  ).catch((error) => ({
    status: `failed: ${error.cause?.code ?? error.message}`,
  }));
  // The server answers 413 and closes the connection on an oversize stream. The client may still be
  // writing when that happens and lose the race: a reset or broken pipe is a refusal too (the stream
  // is never read to its end). Either way nothing was kept: the one writer, addVerificationDocument,
  // runs only after the body was read in full under the cap.
  assert.ok(
    response.status === 413 ||
      response.status === 'failed: EPIPE' ||
      response.status === 'failed: ECONNRESET',
    `refused, got ${response.status}`,
  );
  assert.equal(
    (
      await q(
        `SELECT 1 FROM giving_documents d JOIN giving_verifications v ON v.id = d.verification_id WHERE v.organisation_id = $1`,
        [org.id],
      )
    ).length,
    0,
  );
});

test('with giving off, the ops and verification routes answer as an unknown path', async () => {
  const org = await registered();
  const reader = await staffWith();
  await setSwitch(database.pool, 'giving', false);
  try {
    for (const [method, path, cookie] of [
      ['GET', '/v1/ops/giving/verifications', reader.cookie],
      ['GET', `/v1/ops/giving/organisations/${org.id}`, reader.cookie],
      ['POST', `/v1/ops/giving/organisations/${org.id}/verify`, reader.cookie],
      ['GET', `/v1/me/giving/organisations/${org.id}/verification`, ada.cookie],
      [
        'POST',
        `/v1/me/giving/organisations/${org.id}/verification/submit`,
        ada.cookie,
      ],
    ]) {
      const response = await call(method, path, cookie, { reason: REASON });
      assert.equal(response.status, 404, `${method} ${path}`);
      assert.equal(response.body.error.code, 'NOT_FOUND');
    }
  } finally {
    await setSwitch(database.pool, 'giving', true);
  }
});
