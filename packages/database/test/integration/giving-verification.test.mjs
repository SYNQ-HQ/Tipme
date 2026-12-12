import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { newTotpSecret, totpAt } from '@tipme/domain';
import {
  DEMO_PROFILES,
  addVerificationDocument,
  approveRequest,
  ensureOwnerRole,
  givingRequiredDocuments,
  givingDocumentForOwner,
  givingSettingsInForce,
  listNotifications,
  mailSealing,
  openGivingDocument,
  opsGivingOrganisation,
  opsGivingVerificationQueue,
  organisationDetail,
  registerOrganisation,
  registerRealSeriousActions,
  requestMoreVerification,
  requestSeriousAction,
  restoreGivingOrganisation,
  revealGivingContact,
  saveVerification,
  sealSecret,
  submitVerification,
  suspendGivingOrganisation,
  updateOrganisation,
} from '../../dist/index.js';
import { queuedMail } from '../../dist/test-support.js';
import { useDatabase } from './helpers.mjs';

// TipMe Giving, Task 5 (spec §6.2, §6.7, §9a): an organisation's owner sends its verification
// details and documents; staff verify it (a serious action, `giving.verify`), ask for more,
// suspend or restore it, and open a document (`private.view`, a reason, audited: ruling G-R2).

/** What a copy can take gifts on, as the API reads it for staff. */
const READY = {
  wired: { direct: true, collect: true },
  collectOn: true,
  providers: { direct: 'mock', collect: 'mock' },
};
const sealing = mailSealing(Buffer.alloc(32, 7));
const key = Buffer.alloc(32, 9);
const [ADA] = DEMO_PROFILES;
const REASON = 'Checked the certificate against the registry today';
const PDF = Buffer.from('%PDF-1.4\n% a test certificate\n');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]);
const errorOf = async (promise) => {
  try {
    await promise;
  } catch (error) {
    return error.code;
  }
  return 'resolved';
};
const registration = (overrides = {}) => ({
  name: 'Grace Assembly',
  slug: `grace-${randomUUID().slice(0, 8)}`,
  type: 'church',
  contactName: 'Test Contact',
  contactEmail: 'contact.person@example.com',
  ...overrides,
});
const details = {
  registeredName: 'Example Giving Trust Ltd',
  registrationNumber: 'IT-000000',
  contactPerson: 'Test Contact',
  authorityNote: 'The board minutes name the contact as a signatory.',
};

test('giving verification and staff review', async (t) => {
  const database = await useDatabase(t);
  const { db } = database;
  const q = (text, values) =>
    database.pool.query(text, values).then((result) => result.rows);
  const people = new Map();
  registerRealSeriousActions();

  /** A staff member (the Owner role) with an authenticator and a fresh ops session. */
  const staff = async (existing) => {
    const id =
      existing ??
      (
        await q(
          `INSERT INTO users (id, email, email_verified_at) VALUES (gen_random_uuid(), $1, now()) RETURNING id`,
          [`staff.${randomUUID().slice(0, 8)}@example.com`],
        )
      )[0].id;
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
  const ask = (actorId, organisationId) =>
    requestSeriousAction(db, {
      name: 'giving.verify',
      payload: { organisationId },
      actorId,
      grantId: people.get(actorId).grantId,
      reason: REASON,
      services: services(),
    });
  const approve = (requestId, actorId) =>
    approveRequest(db, {
      requestId,
      actorId,
      code: totpAt(
        people.get(actorId).secret,
        BigInt(Math.floor(Date.now() / 30_000)),
      ),
      key,
      services: services(),
    });

  const setUp = async (overrides) => {
    await database.fresh();
    await ensureOwnerRole(db);
    people.clear();
    await q(
      `UPDATE users SET email = 'ada@example.com', email_verified_at = now() WHERE id = $1`,
      [ADA.userId],
    );
    return registerOrganisation(db, ADA.userId, registration(overrides));
  };
  /** A complete verification, sent: the details and both default documents. */
  const submitted = async (overrides) => {
    const org = await setUp(overrides);
    await saveVerification(db, ADA.userId, org.id, details);
    await addVerificationDocument(db, ADA.userId, org.id, {
      kind: 'registration_certificate',
      contentType: 'application/pdf',
      bytes: PDF,
    });
    await addVerificationDocument(db, ADA.userId, org.id, {
      kind: 'proof_of_authority',
      contentType: 'image/png',
      bytes: PNG,
    });
    await submitVerification(db, ADA.userId, org.id);
    return org;
  };
  const organisationRow = async (id) =>
    (
      await q(
        `SELECT status, slug, verified_at, verified_by, suspended_at, suspended_reason FROM giving_organisations WHERE id = $1`,
        [id],
      )
    )[0];
  const verificationRow = async (id) =>
    (
      await q(
        `SELECT id, state, staff_note, decided_by, submitted_at FROM giving_verifications WHERE organisation_id = $1 ORDER BY submitted_at DESC NULLS LAST`,
        [id],
      )
    )[0];
  const waitingIssue = async (id) =>
    q(
      `SELECT status FROM issues WHERE kind = 'giving_waiting' AND subject->>'organisationId' = $1`,
      [id],
    );
  const outcomeMail = async () =>
    (await queuedMail(db, sealing, { limit: 50 })).filter(
      (mail) => mail.type === 'giving_verification_outcome',
    );

  await t.test(
    'the settings in force: the coded defaults with no rows, then the latest row in force (G-R7, G-R41)',
    async () => {
      await database.fresh();
      await q(`DELETE FROM giving_settings`).catch(() => undefined);
      assert.deepEqual(await givingSettingsInForce(db), {
        graceDays: 14,
        maxGiftMinor: null,
        defaultRoute: 'collect',
      });
      assert.deepEqual(await givingRequiredDocuments(db), [
        'registration_certificate',
        'proof_of_authority',
      ]);
      await q(
        `INSERT INTO giving_settings (id, grace_days, max_gift_minor, required_documents, effective_from, reason)
         VALUES (gen_random_uuid(), 20, 50000000, '{registration_certificate}', now() - interval '1 day', 'Test row in force'),
                (gen_random_uuid(), 30, NULL, '{proof_of_authority}', now() + interval '1 day', 'Test row not yet in force')`,
      );
      assert.deepEqual(await givingSettingsInForce(db), {
        graceDays: 20,
        maxGiftMinor: 50_000_000n,
        defaultRoute: 'collect',
      });
      assert.deepEqual(await givingRequiredDocuments(db), [
        'registration_certificate',
      ]);
      const later = new Date(Date.now() + 2 * 86_400_000);
      assert.deepEqual(await givingSettingsInForce(db, later), {
        graceDays: 30,
        maxGiftMinor: null,
        defaultRoute: 'collect',
      });
      assert.deepEqual(await givingRequiredDocuments(db, later), [
        'proof_of_authority',
      ]);
    },
  );

  await t.test(
    'only the owner sends verification; anyone else reads as an unknown organisation',
    async () => {
      const org = await setUp();
      const hq = randomUUID();
      await q(`INSERT INTO users (id) VALUES ($1)`, [hq]);
      await q(
        `INSERT INTO giving_admins (id, organisation_id, user_id, role, added_by) VALUES (gen_random_uuid(), $1, $2, 'hq_admin', $3)`,
        [org.id, hq, ADA.userId],
      );
      const stranger = randomUUID();
      await q(`INSERT INTO users (id) VALUES ($1)`, [stranger]);
      for (const userId of [hq, stranger]) {
        assert.equal(
          await errorOf(saveVerification(db, userId, org.id, details)),
          'NOT_A_GIVING_ADMIN',
        );
        assert.equal(
          await errorOf(
            addVerificationDocument(db, userId, org.id, {
              kind: 'other',
              contentType: 'application/pdf',
              bytes: PDF,
            }),
          ),
          'NOT_A_GIVING_ADMIN',
        );
        assert.equal(
          await errorOf(submitVerification(db, userId, org.id)),
          'NOT_A_GIVING_ADMIN',
        );
      }
      assert.equal(
        await q(`SELECT 1 FROM giving_documents`).then((r) => r.length),
        0,
      );
    },
  );

  await t.test(
    'submitting with a document missing is GIVING_DOCUMENTS_MISSING; complete, it is submitted and the issue stays open',
    async () => {
      const org = await setUp();
      const draft = await saveVerification(db, ADA.userId, org.id, details);
      assert.equal(draft.state, 'draft');
      assert.deepEqual(draft.requiredDocuments, [
        'registration_certificate',
        'proof_of_authority',
      ]);
      assert.deepEqual(draft.missing, [
        'registration_certificate',
        'proof_of_authority',
      ]);
      await addVerificationDocument(db, ADA.userId, org.id, {
        kind: 'registration_certificate',
        contentType: 'application/pdf',
        bytes: PDF,
      });
      assert.equal(
        await errorOf(submitVerification(db, ADA.userId, org.id)),
        'GIVING_DOCUMENTS_MISSING',
      );
      assert.equal((await verificationRow(org.id)).state, 'draft');
      await addVerificationDocument(db, ADA.userId, org.id, {
        kind: 'proof_of_authority',
        contentType: 'image/png',
        bytes: PNG,
      });
      const sent = await submitVerification(db, ADA.userId, org.id);
      assert.equal(sent.state, 'submitted');
      assert.deepEqual(sent.missing, []);
      assert.equal(sent.documents.length, 2);
      assert.ok(sent.submittedAt);
      assert.equal(
        (await organisationDetail(db, ADA.userId, org.id)).verification,
        'submitted',
      );
      assert.deepEqual(await waitingIssue(org.id), [{ status: 'open' }]);
      const audit = await q(
        `SELECT action, actor_user_id FROM giving_audit_events WHERE organisation_id = $1 AND action = 'verification.submit'`,
        [org.id],
      );
      assert.deepEqual(audit, [
        { action: 'verification.submit', actor_user_id: ADA.userId },
      ]);
      // While TipMe checks it, nothing about it changes.
      assert.equal(
        await errorOf(saveVerification(db, ADA.userId, org.id, details)),
        'GIVING_VERIFICATION_CLOSED',
      );
      assert.equal(
        await errorOf(
          addVerificationDocument(db, ADA.userId, org.id, {
            kind: 'other',
            contentType: 'application/pdf',
            bytes: PDF,
          }),
        ),
        'GIVING_VERIFICATION_CLOSED',
      );
    },
  );

  await t.test(
    'the registered name and contact person are needed too',
    async () => {
      const org = await setUp();
      for (const kind of ['registration_certificate', 'proof_of_authority'])
        await addVerificationDocument(db, ADA.userId, org.id, {
          kind,
          contentType: 'application/pdf',
          bytes: PDF,
        });
      assert.equal(
        await errorOf(submitVerification(db, ADA.userId, org.id)),
        'GIVING_DETAILS_MISSING',
      );
    },
  );

  const givingNotices = (userId, kind = 'giving_%') =>
    q(
      `SELECT kind, giving_organisation_id, title, body FROM notifications WHERE user_id = $1 AND kind LIKE $2 ORDER BY created_at, body`,
      [userId, kind],
    );

  await t.test(
    'verifying tells the owner in the app once, naming the organisation',
    async () => {
      const org = await submitted();
      const requester = await staff();
      const approver = await staff();
      const outcome = await ask(requester, org.id);
      await approve(outcome.requestId, approver);
      const rows = await q(
        `SELECT kind, giving_organisation_id, title, body FROM notifications WHERE user_id = $1 AND kind = 'giving_verified'`,
        [ADA.userId],
      );
      assert.equal(rows.length, 1);
      assert.equal(rows[0].giving_organisation_id, org.id);
      assert.equal(rows[0].title, 'Grace Assembly is verified');
      assert.equal(rows[0].body, GIVING_COPY.notices.verifiedBody);
      const listed = (await listNotifications(db, ADA.userId, {})).find(
        (n) => n.kind === 'giving_verified',
      );
      assert.equal(listed.givingOrganisationId, org.id);
    },
  );

  await t.test(
    'asking for more tells the owner in the app with TipMe’s note, once per round',
    async () => {
      const org = await submitted();
      const requester = await staff();
      await requestMoreVerification(db, {
        organisationId: org.id,
        staffUserId: requester,
        note: 'Please send a clearer certificate.',
        reason: REASON,
        sealing,
      });
      let rows = await givingNotices(ADA.userId, 'giving_more_needed');
      assert.equal(rows.length, 1);
      assert.equal(
        rows[0].body,
        'TipMe’s note: Please send a clearer certificate.',
      );
      assert.equal(rows[0].giving_organisation_id, org.id);
      assert.equal(rows[0].title, 'TipMe needs more for Grace Assembly');
      await submitVerification(db, ADA.userId, org.id);
      await requestMoreVerification(db, {
        organisationId: org.id,
        staffUserId: requester,
        note: 'One more page, please.',
        reason: REASON,
        sealing,
      });
      rows = await givingNotices(ADA.userId, 'giving_more_needed');
      assert.equal(rows.length, 2);
      assert.deepEqual(rows.map((r) => r.body).sort(), [
        'TipMe’s note: One more page, please.',
        'TipMe’s note: Please send a clearer certificate.',
      ]);
    },
  );

  await t.test('only the owner gets the notice', async () => {
    const org = await submitted();
    const hq = randomUUID();
    await q(`INSERT INTO users (id) VALUES ($1)`, [hq]);
    await q(
      `INSERT INTO giving_admins (id, organisation_id, user_id, role, added_by) VALUES (gen_random_uuid(), $1, $2, 'hq_admin', $3)`,
      [org.id, hq, ADA.userId],
    );
    const requester = await staff();
    const approver = await staff();
    const outcome = await ask(requester, org.id);
    await approve(outcome.requestId, approver);
    assert.equal((await givingNotices(hq)).length, 0);
    assert.equal((await givingNotices(ADA.userId)).length, 1);
  });

  await t.test(
    'documents follow the settings in force and stop at the limit',
    async () => {
      const org = await setUp();
      await q(
        `INSERT INTO giving_settings (id, grace_days, required_documents, effective_from, reason)
         VALUES (gen_random_uuid(), 14, '{registration_certificate}', now() - interval '1 minute', 'Test: one document')`,
      );
      await saveVerification(db, ADA.userId, org.id, details);
      await addVerificationDocument(db, ADA.userId, org.id, {
        kind: 'registration_certificate',
        contentType: 'image/jpeg',
        bytes: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1]),
      });
      assert.equal(
        (await submitVerification(db, ADA.userId, org.id)).state,
        'submitted',
      );
      const other = await setUp();
      for (let n = 0; n < 10; n += 1)
        await addVerificationDocument(db, ADA.userId, other.id, {
          kind: 'other',
          contentType: 'application/pdf',
          bytes: PDF,
        });
      assert.equal(
        await errorOf(
          addVerificationDocument(db, ADA.userId, other.id, {
            kind: 'other',
            contentType: 'application/pdf',
            bytes: PDF,
          }),
        ),
        'GIVING_DOCUMENT_LIMIT',
      );
    },
  );

  await t.test(
    'giving.verify with a second staff member waits; approving verifies it, resolves the issue and mails once',
    async () => {
      const org = await submitted();
      const requester = await staff();
      const approver = await staff();
      const outcome = await ask(requester, org.id);
      assert.equal(outcome.state, 'pending');
      assert.equal((await organisationRow(org.id)).status, 'pending');
      const [request] = await q(
        `SELECT summary FROM approval_requests WHERE id = $1`,
        [outcome.requestId],
      );
      assert.equal(
        request.summary,
        `Verify Grace Assembly (usetipme.xyz/give/${org.slug}) so it can take gifts.`,
      );
      const approved = await approve(outcome.requestId, approver);
      assert.equal(approved.status, 'approved', JSON.stringify(approved));
      // Task 8: the approval also names the page to refresh.
      assert.deepEqual(approved.result, {
        slug: org.slug,
        revalidateGiving: org.slug,
      });
      const row = await organisationRow(org.id);
      assert.equal(row.status, 'verified');
      assert.ok(row.verified_at);
      assert.equal(row.verified_by, requester);
      const verification = await verificationRow(org.id);
      assert.equal(verification.state, 'approved');
      assert.equal(verification.decided_by, requester);
      assert.equal(
        (await organisationDetail(db, ADA.userId, org.id)).verification,
        'approved',
      );
      assert.deepEqual(
        await q(
          `SELECT actor_user_id FROM giving_audit_events WHERE organisation_id = $1 AND action = 'verification.decided'`,
          [org.id],
        ),
        [{ actor_user_id: null }],
      );
      assert.deepEqual(await waitingIssue(org.id), [{ status: 'resolved' }]);
      const mail = await outcomeMail();
      assert.equal(mail.length, 1);
      assert.equal(mail[0].userId, ADA.userId);
      assert.equal(mail[0].to, 'ada@example.com');
      assert.deepEqual(mail[0].data, {
        organisationName: 'Grace Assembly',
        outcome: 'verified',
        staffRequest: null,
      });
      // The slug, name and type are locked now (G-R27).
      assert.equal(
        await errorOf(
          updateOrganisation(db, ADA.userId, org.id, { type: 'ngo_charity' }),
        ),
        'GIVING_TYPE_LOCKED',
      );
      // Verifying again is refused at asking (a dry run), and nothing more is mailed.
      assert.equal(await errorOf(ask(requester, org.id)), 'INVALID_INPUT');
      assert.equal((await outcomeMail()).length, 1);
    },
  );

  await t.test('a lone admin acts alone', async () => {
    const org = await submitted();
    const requester = await staff();
    const outcome = await ask(requester, org.id);
    assert.equal(outcome.state, 'ran');
    assert.equal(outcome.aloneReason, 'no_second_person');
    assert.equal((await organisationRow(org.id)).status, 'verified');
    assert.equal((await outcomeMail()).length, 1);
  });

  await t.test(
    "an organisation's own admin who is staff can neither ask nor decide",
    async () => {
      const org = await submitted();
      // Ada owns it: as staff she can't ask, alone or with someone else to decide.
      await staff(ADA.userId);
      assert.equal(await errorOf(ask(ADA.userId, org.id)), 'APPROVAL_SUBJECT');
      await staff();
      assert.equal(await errorOf(ask(ADA.userId, org.id)), 'APPROVAL_SUBJECT');
      assert.equal((await organisationRow(org.id)).status, 'pending');
      // An HQ admin of it who is staff doesn't count as a second person, so it runs alone.
      const other = await submitted();
      const requester = await staff();
      const hq = await staff();
      await q(
        `INSERT INTO giving_admins (id, organisation_id, user_id, role, added_by) VALUES (gen_random_uuid(), $1, $2, 'hq_admin', $3)`,
        [other.id, hq, ADA.userId],
      );
      const outcome = await ask(requester, other.id);
      assert.equal(outcome.state, 'ran');
    },
  );

  await t.test(
    'a slug or type changed after asking makes the approval stale',
    async () => {
      for (const patch of [
        { slug: `fixed-${randomUUID().slice(0, 6)}` },
        { type: 'other_religious' },
      ]) {
        const org = await submitted();
        const requester = await staff();
        const approver = await staff();
        const outcome = await ask(requester, org.id);
        assert.equal(outcome.state, 'pending');
        await updateOrganisation(db, ADA.userId, org.id, patch);
        const approved = await approve(outcome.requestId, approver);
        assert.equal(approved.status, 'stale', JSON.stringify(patch));
        assert.equal((await organisationRow(org.id)).status, 'pending');
        assert.equal((await outcomeMail()).length, 0);
      }
    },
  );

  await t.test(
    'fix round 1 (I1): a resubmission after more was asked for makes an earlier approval stale',
    async () => {
      const org = await submitted();
      const requester = await staff();
      const reviewer = await staff();
      const outcome = await ask(requester, org.id);
      assert.equal(outcome.state, 'pending');
      // Someone asks for more; the owner swaps a document and the registered name, and sends again.
      await requestMoreVerification(db, {
        organisationId: org.id,
        staffUserId: reviewer,
        note: 'Please send the certificate again.',
        reason: REASON,
        sealing,
      });
      await saveVerification(db, ADA.userId, org.id, {
        ...details,
        registeredName: 'Example Other Trust Ltd',
      });
      await addVerificationDocument(db, ADA.userId, org.id, {
        kind: 'registration_certificate',
        contentType: 'application/pdf',
        bytes: Buffer.from('%PDF-1.4\n% another certificate\n'),
      });
      assert.equal(
        (await submitVerification(db, ADA.userId, org.id)).state,
        'submitted',
      );
      const approved = await approve(outcome.requestId, reviewer);
      assert.equal(approved.status, 'stale', JSON.stringify(approved));
      assert.equal((await organisationRow(org.id)).status, 'pending');
      assert.equal((await verificationRow(org.id)).state, 'submitted');
    },
  );

  await t.test(
    'fix round 1 (I1): a document added after asking makes the approval stale',
    async () => {
      const org = await submitted();
      const requester = await staff();
      const approver = await staff();
      const outcome = await ask(requester, org.id);
      assert.equal(outcome.state, 'pending');
      // Straight in the database: the owner can't add one while submitted, but nothing else may either.
      const [{ id: verificationId }] = await q(
        `SELECT id FROM giving_verifications WHERE organisation_id = $1`,
        [org.id],
      );
      await q(
        `INSERT INTO giving_documents (id, verification_id, kind, content_type, size_bytes, bytes, uploaded_by)
         VALUES (gen_random_uuid(), $1, 'other', 'application/pdf', 4, '\\x25504446', $2)`,
        [verificationId, ADA.userId],
      );
      const approved = await approve(outcome.requestId, approver);
      assert.equal(approved.status, 'stale', JSON.stringify(approved));
    },
  );

  await t.test(
    'final review A (M1): the request never keeps the contact person or authority note in plain text, yet a change to either makes it stale',
    async () => {
      for (const column of ['contact_person', 'authority_note']) {
        const org = await submitted();
        const requester = await staff();
        const approver = await staff();
        const outcome = await ask(requester, org.id);
        assert.equal(outcome.state, 'pending');
        // Private (G-R28): nothing about the request, its pin included, holds either in plain text.
        const [request] = await q(
          `SELECT row_to_json(r)::text AS text FROM approval_requests r WHERE id = $1`,
          [outcome.requestId],
        );
        assert.ok(!request.text.includes(details.contactPerson), column);
        assert.ok(!request.text.includes(details.authorityNote), column);
        assert.ok(!request.text.includes('board minutes'), column);
        // Straight in the database, as nobody may change them while submitted.
        await q(
          `UPDATE giving_verifications SET ${column} = 'Changed after asking' WHERE organisation_id = $1`,
          [org.id],
        );
        const approved = await approve(outcome.requestId, approver);
        assert.equal(approved.status, 'stale', column);
        assert.equal((await organisationRow(org.id)).status, 'pending');
      }
    },
  );

  await t.test(
    "fix round 1 (M3): staff who are the organisation's people can't ask for more, suspend, restore or open its documents",
    async () => {
      const org = await submitted();
      await staff(ADA.userId);
      const certificate = (await opsGivingOrganisation(db, org.id, READY))
        .verification.documents[0];
      assert.equal(
        await errorOf(
          requestMoreVerification(db, {
            organisationId: org.id,
            staffUserId: ADA.userId,
            note: 'More, please.',
            reason: REASON,
            sealing,
          }),
        ),
        'APPROVAL_SUBJECT',
      );
      assert.equal(
        await errorOf(
          openGivingDocument(db, {
            organisationId: org.id,
            documentId: certificate.id,
            staffUserId: ADA.userId,
            reason: REASON,
          }),
        ),
        'APPROVAL_SUBJECT',
      );
      assert.equal(
        await errorOf(
          revealGivingContact(db, {
            organisationId: org.id,
            staffUserId: ADA.userId,
            reason: REASON,
          }),
        ),
        'APPROVAL_SUBJECT',
      );
      await q(
        `UPDATE giving_organisations SET status = 'verified', verified_at = now() WHERE id = $1`,
        [org.id],
      );
      assert.equal(
        await errorOf(
          suspendGivingOrganisation(db, {
            organisationId: org.id,
            staffUserId: ADA.userId,
            reason: REASON,
          }),
        ),
        'APPROVAL_SUBJECT',
      );
      await q(
        `UPDATE giving_organisations SET status = 'suspended', suspended_at = now(), suspended_reason = 'Test pause' WHERE id = $1`,
        [org.id],
      );
      assert.equal(
        await errorOf(
          restoreGivingOrganisation(db, {
            organisationId: org.id,
            staffUserId: ADA.userId,
            reason: REASON,
          }),
        ),
        'APPROVAL_SUBJECT',
      );
      // Someone sharing a mailbox with one of its people counts as them.
      const [{ id: twin }] = await q(
        `INSERT INTO users (id, email, email_verified_at, recovery_email, recovery_email_verified_at)
         VALUES (gen_random_uuid(), $1, now(), 'ada@example.com', now()) RETURNING id`,
        [`twin.${randomUUID().slice(0, 8)}@example.com`],
      );
      await staff(twin);
      assert.equal(
        await errorOf(
          restoreGivingOrganisation(db, {
            organisationId: org.id,
            staffUserId: twin,
            reason: REASON,
          }),
        ),
        'APPROVAL_SUBJECT',
      );
      assert.equal((await organisationRow(org.id)).status, 'suspended');
      assert.equal(
        (
          await q(
            `SELECT 1 FROM audit_events WHERE subject_id IN ($1, $2) AND action LIKE 'giving%'`,
            [org.id, certificate.id],
          )
        ).length,
        0,
      );
    },
  );

  await t.test(
    'fix round 1 (I2): the detail leaves out the contact person and authority note; the reveal returns them, audited',
    async () => {
      const org = await submitted();
      const staffer = await staff();
      const detail = await opsGivingOrganisation(db, org.id, READY);
      assert.equal(detail.verification.registeredName, details.registeredName);
      assert.equal(
        detail.verification.registrationNumber,
        details.registrationNumber,
      );
      assert.ok(!('contactPerson' in detail.verification));
      assert.ok(!('authorityNote' in detail.verification));
      const text = JSON.stringify(detail);
      assert.ok(!text.includes(details.authorityNote));
      assert.ok(!text.includes('Test Contact'));
      const revealed = await revealGivingContact(db, {
        organisationId: org.id,
        staffUserId: staffer,
        reason: REASON,
      });
      assert.deepEqual(revealed, {
        contactName: 'Test Contact',
        contactEmail: 'contact.person@example.com',
        contactPerson: details.contactPerson,
        authorityNote: details.authorityNote,
      });
      assert.deepEqual(
        await q(
          `SELECT staff_user_id, permission, subject_type, reason FROM audit_events WHERE action = 'giving.reveal' AND subject_id = $1`,
          [org.id],
        ),
        [
          {
            staff_user_id: staffer,
            permission: 'private.view',
            subject_type: 'giving_organisation',
            reason: REASON,
          },
        ],
      );
    },
  );

  await t.test(
    'verifying an organisation that has not sent its verification is refused at asking',
    async () => {
      const org = await setUp();
      const requester = await staff();
      await staff();
      assert.equal(await errorOf(ask(requester, org.id)), 'INVALID_INPUT');
      assert.equal(
        (
          await q(
            `SELECT 1 FROM approval_requests WHERE payload->>'organisationId' = $1`,
            [org.id],
          )
        ).length,
        0,
      );
    },
  );

  await t.test(
    'asking for more: more_needed with the note, mailed, and the organisation sends again',
    async () => {
      const org = await submitted();
      const requester = await staff();
      const note =
        'The certificate photo is blurred. Please send a clearer copy.';
      await requestMoreVerification(db, {
        organisationId: org.id,
        staffUserId: requester,
        note,
        reason: REASON,
        sealing,
      });
      const row = await verificationRow(org.id);
      assert.equal(row.state, 'more_needed');
      assert.equal(row.staff_note, note);
      assert.equal((await organisationRow(org.id)).status, 'pending');
      assert.deepEqual(await waitingIssue(org.id), [{ status: 'open' }]);
      const mail = await outcomeMail();
      assert.equal(mail.length, 1);
      assert.deepEqual(mail[0].data, {
        organisationName: 'Grace Assembly',
        outcome: 'more_needed',
        staffRequest: note,
      });
      const [audit] = await q(
        `SELECT permission, reason FROM audit_events WHERE action = 'giving.more_requested' AND subject_id = $1`,
        [org.id],
      );
      assert.deepEqual(audit, { permission: 'giving.manage', reason: REASON });
      // Asking twice for one submission is refused: it isn't waiting any more.
      assert.equal(
        await errorOf(
          requestMoreVerification(db, {
            organisationId: org.id,
            staffUserId: requester,
            note,
            reason: REASON,
            sealing,
          }),
        ),
        'GIVING_NOT_WAITING',
      );
      // The owner sees the note, adds a document and sends it again.
      const back = await saveVerification(db, ADA.userId, org.id, details);
      assert.equal(back.state, 'more_needed');
      assert.equal(back.staffNote, note);
      await addVerificationDocument(db, ADA.userId, org.id, {
        kind: 'registration_certificate',
        contentType: 'application/pdf',
        bytes: PDF,
      });
      assert.equal(
        (await submitVerification(db, ADA.userId, org.id)).state,
        'submitted',
      );
      const queue = await opsGivingVerificationQueue(db, {});
      assert.deepEqual(
        queue.map((r) => r.organisationId),
        [org.id],
      );
      // A second round mails again.
      await requestMoreVerification(db, {
        organisationId: org.id,
        staffUserId: requester,
        note: 'And the signed minutes, please.',
        reason: REASON,
        sealing,
      });
      assert.equal((await outcomeMail()).length, 2);
    },
  );

  await t.test(
    'suspend and restore: restore returns it to verified; a pending organisation is refused',
    async () => {
      const pending = await setUp();
      const staffer = await staff();
      assert.equal(
        await errorOf(
          suspendGivingOrganisation(db, {
            organisationId: pending.id,
            staffUserId: staffer,
            reason: REASON,
          }),
        ),
        'GIVING_NOT_VERIFIED',
      );
      assert.equal(
        await errorOf(
          restoreGivingOrganisation(db, {
            organisationId: pending.id,
            staffUserId: staffer,
            reason: REASON,
          }),
        ),
        'GIVING_NOT_VERIFIED',
      );
      const org = await submitted();
      const requester = await staff();
      await ask(requester, org.id);
      const why = 'Reports of a page using someone else’s name';
      assert.deepEqual(
        await suspendGivingOrganisation(db, {
          organisationId: org.id,
          staffUserId: requester,
          reason: why,
        }),
        { slug: org.slug, changed: true },
      );
      const suspended = await organisationRow(org.id);
      assert.equal(suspended.status, 'suspended');
      assert.ok(suspended.suspended_at && suspended.verified_at);
      assert.equal(suspended.suspended_reason, why);
      assert.deepEqual(
        await suspendGivingOrganisation(db, {
          organisationId: org.id,
          staffUserId: requester,
          reason: why,
        }),
        { slug: org.slug, changed: false },
      );
      assert.deepEqual(
        await restoreGivingOrganisation(db, {
          organisationId: org.id,
          staffUserId: requester,
          reason: REASON,
        }),
        { slug: org.slug, changed: true },
      );
      const restored = await organisationRow(org.id);
      assert.equal(restored.status, 'verified');
      assert.equal(restored.suspended_at, null);
      assert.equal(restored.suspended_reason, null);
      assert.ok(restored.verified_at);
      assert.deepEqual(
        await restoreGivingOrganisation(db, {
          organisationId: org.id,
          staffUserId: requester,
          reason: REASON,
        }),
        { slug: org.slug, changed: false },
      );
      const actions = await q(
        `SELECT action, permission, reason FROM audit_events WHERE subject_id = $1 AND action IN ('giving.suspended', 'giving.restored') ORDER BY seq`,
        [org.id],
      );
      assert.deepEqual(actions, [
        {
          action: 'giving.suspended',
          permission: 'giving.manage',
          reason: why,
        },
        {
          action: 'giving.restored',
          permission: 'giving.manage',
          reason: REASON,
        },
      ]);
    },
  );

  await t.test(
    'opening a document returns its bytes, audits the reason, and never changes the verification',
    async () => {
      const org = await submitted();
      const staffer = await staff();
      const detail = await opsGivingOrganisation(db, org.id, READY);
      const certificate = detail.verification.documents.find(
        (doc) => doc.kind === 'registration_certificate',
      );
      const before = await verificationRow(org.id);
      const opened = await openGivingDocument(db, {
        organisationId: org.id,
        documentId: certificate.id,
        staffUserId: staffer,
        reason: REASON,
      });
      assert.equal(opened.contentType, 'application/pdf');
      assert.deepEqual(opened.bytes, PDF);
      assert.deepEqual(
        await q(
          `SELECT staff_user_id, permission, subject_type, subject_id, reason FROM audit_events WHERE action = 'giving_document.open'`,
        ),
        [
          {
            staff_user_id: staffer,
            permission: 'private.view',
            subject_type: 'giving_document',
            subject_id: certificate.id,
            reason: REASON,
          },
        ],
      );
      assert.deepEqual(await verificationRow(org.id), before);
      // Another organisation's id with this document reads as not found, and audits nothing.
      const other = await registerOrganisation(db, ADA.userId, registration());
      assert.equal(
        await errorOf(
          openGivingDocument(db, {
            organisationId: other.id,
            documentId: certificate.id,
            staffUserId: staffer,
            reason: REASON,
          }),
        ),
        'GIVING_DOCUMENT_NOT_FOUND',
      );
      assert.equal(
        (
          await q(
            `SELECT 1 FROM audit_events WHERE action = 'giving_document.open'`,
          )
        ).length,
        1,
      );
    },
  );

  await t.test(
    'documents kept in the private bucket open the same way',
    async () => {
      const org = await setUp();
      const objects = new Map();
      const store = {
        endpoint: 'https://r2.test',
        put: async (k, bytes) => void objects.set(k, Buffer.from(bytes)),
        get: async (k) => objects.get(k) ?? null,
        remove: async (k) => void objects.delete(k),
      };
      const { documentId } = await addVerificationDocument(
        db,
        ADA.userId,
        org.id,
        { kind: 'other', contentType: 'application/pdf', bytes: PDF },
        store,
      );
      const [row] = await q(
        `SELECT bytes, object_key FROM giving_documents WHERE id = $1`,
        [documentId],
      );
      assert.equal(row.bytes, null);
      assert.match(row.object_key, new RegExp(`^giving-documents/${org.id}/`));
      const opened = await openGivingDocument(
        db,
        {
          organisationId: org.id,
          documentId,
          staffUserId: await staff(),
          reason: REASON,
        },
        store,
      );
      assert.deepEqual(opened.bytes, PDF);
    },
  );

  await t.test(
    'the owner reads their own document back as sent; no one else can, and nothing is audited',
    async () => {
      const org = await setUp();
      const objects = new Map();
      const store = {
        endpoint: 'https://r2.test',
        put: async (k, bytes) => void objects.set(k, Buffer.from(bytes)),
        get: async (k) => objects.get(k) ?? null,
        remove: async (k) => void objects.delete(k),
      };
      const inPostgres = await addVerificationDocument(db, ADA.userId, org.id, {
        kind: 'other',
        contentType: 'application/pdf',
        bytes: PDF,
      });
      const inBucket = await addVerificationDocument(
        db,
        ADA.userId,
        org.id,
        { kind: 'other', contentType: 'application/pdf', bytes: PDF },
        store,
      );
      const audits = async () => [
        (await q(`SELECT count(*)::int AS n FROM audit_events`))[0].n,
        (await q(`SELECT count(*)::int AS n FROM giving_audit_events`))[0].n,
      ];
      const before = await audits();
      assert.deepEqual(
        await givingDocumentForOwner(db, {
          userId: ADA.userId,
          organisationId: org.id,
          documentId: inPostgres.documentId,
        }),
        { contentType: 'application/pdf', bytes: PDF },
      );
      assert.deepEqual(
        await givingDocumentForOwner(
          db,
          {
            userId: ADA.userId,
            organisationId: org.id,
            documentId: inBucket.documentId,
          },
          store,
        ),
        { contentType: 'application/pdf', bytes: PDF },
      );
      const hq = randomUUID();
      await q(`INSERT INTO users (id) VALUES ($1)`, [hq]);
      await q(
        `INSERT INTO giving_admins (id, organisation_id, user_id, role, added_by) VALUES (gen_random_uuid(), $1, $2, 'hq_admin', $3)`,
        [org.id, hq, ADA.userId],
      );
      assert.equal(
        await errorOf(
          givingDocumentForOwner(db, {
            userId: hq,
            organisationId: org.id,
            documentId: inPostgres.documentId,
          }),
        ),
        'NOT_A_GIVING_ADMIN',
      );
      const other = await registerOrganisation(db, ADA.userId, registration());
      assert.equal(
        await errorOf(
          givingDocumentForOwner(db, {
            userId: ADA.userId,
            organisationId: other.id,
            documentId: inPostgres.documentId,
          }),
        ),
        'GIVING_DOCUMENT_NOT_FOUND',
      );
      assert.equal(
        await errorOf(
          givingDocumentForOwner(db, {
            userId: ADA.userId,
            organisationId: org.id,
            documentId: 'not-a-uuid',
          }),
        ),
        'GIVING_DOCUMENT_NOT_FOUND',
      );
      assert.deepEqual(await audits(), before);
    },
  );

  await t.test(
    'the queue and the detail answer no contact email in full',
    async () => {
      const org = await submitted();
      await registerOrganisation(db, ADA.userId, registration()); // a draft: not in the queue
      const queue = await opsGivingVerificationQueue(db, {});
      assert.equal(queue.length, 1);
      assert.equal(queue[0].organisationId, org.id);
      assert.equal(queue[0].state, 'submitted');
      assert.equal(queue[0].documents, 2);
      assert.deepEqual(
        await opsGivingVerificationQueue(db, { state: 'more_needed' }),
        [],
      );
      assert.deepEqual(
        await opsGivingVerificationQueue(db, {
          cursor: queue[0].verificationId,
        }),
        [],
      );
      const detail = await opsGivingOrganisation(db, org.id, READY);
      assert.equal(detail.status, 'pending');
      assert.equal(detail.verification.state, 'submitted');
      assert.equal(detail.verification.registeredName, details.registeredName);
      assert.equal(detail.admins.length, 1);
      assert.equal(detail.admins[0].role, 'owner');
      const text = JSON.stringify({ queue, detail });
      for (const email of ['contact.person@example.com', 'ada@example.com'])
        assert.ok(!text.includes(email), `${email} in full`);
      assert.equal(queue[0].contactEmailMasked, detail.contactEmailMasked);
      assert.equal(detail.contactEmailMasked, 'c•••@example.com');
      assert.equal(
        await errorOf(opsGivingOrganisation(db, randomUUID())),
        'GIVING_ORGANISATION_NOT_FOUND',
      );
    },
  );
});
