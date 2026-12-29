import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  approveBankNameReview,
  approveOrganisationBankNameReview,
  bankAccountHash,
  bankNameReviewsForStaff,
  legalNameDigest,
  mailSealing,
  openBankName,
  openOrganisationBankNameReviewIn,
  OperationError,
  refuseBankNameReview,
  refuseOrganisationBankNameReview,
  resolveIssue,
  setPayoutDestination,
  supersedeOrganisationBankNameReviewIn,
} from '../../dist/index.js';
import { seedOrganisation, seedUser } from './giving-fixtures.mjs';
import { TOBI, useDatabase } from './helpers.mjs';

// TipMe Giving slice 3a, Task 5: an organisation's bank name check, and its rows in the staff Bank
// names queue. Made-up names only.

const sealing = mailSealing(Buffer.alloc(32, 7));
const NOW = new Date('2026-12-11T12:00:00+01:00');
const REGISTERED = 'Grace Assembly Ltd';
const AT_BANK = 'GRACE ASSEMBLY LEKKI';
const refused = (error) =>
  error instanceof OperationError && error.code === 'COLLECT_ACTION_REFUSED';

test('an organisation’s bank name check', async (t) => {
  const database = await useDatabase(t);
  const { db, pool } = database;
  const q = (text, values) =>
    pool.query(text, values).then((result) => result.rows);

  /** A verified organisation with a current bank and an open review on it. */
  const setUp = async ({ review = true } = {}) => {
    await database.fresh();
    const ownerId = await seedUser(pool);
    const org = await seedOrganisation(pool, { ownerId });
    await q(
      `INSERT INTO giving_verifications (id, organisation_id, state, registered_name)
       VALUES ($1, $2, 'approved', $3)`,
      [randomUUID(), org.organisationId, REGISTERED],
    );
    const destinationRef = `dest_${randomUUID().slice(0, 8)}`;
    await q(
      `INSERT INTO payout_destinations (id, organisation_id, provider, destination_reference, bank_code,
         bank_name, account_last4, status, name_check)
       VALUES ($1, $2, 'mock', $3, '058', 'Guaranty Trust Bank', '6789', 'usable', NULL)`,
      [randomUUID(), org.organisationId, destinationRef],
    );
    let reviewId = null;
    if (review)
      ({ reviewId } = await db.transaction((tx) =>
        openOrganisationBankNameReviewIn(tx, {
          organisationId: org.organisationId,
          destinationRef,
          registeredName: REGISTERED,
          bankAccountName: AT_BANK,
          sealing,
          now: NOW,
        }),
      ));
    return { ...org, ownerId, destinationRef, reviewId };
  };
  const destinations = (org) =>
    q(
      `SELECT status, name_check, replaced_at FROM payout_destinations WHERE organisation_id = $1`,
      [org.organisationId],
    );
  const reviewRow = async (reviewId) =>
    (
      await q(`SELECT * FROM collect_bank_name_reviews WHERE id = $1`, [
        reviewId,
      ])
    )[0];
  const issueRow = async (issueId) =>
    (await q(`SELECT * FROM issues WHERE id = $1`, [issueId]))[0];
  const notices = (org, kind) =>
    q(`SELECT * FROM notifications WHERE user_id = $1 AND kind = $2`, [
      org.ownerId,
      kind,
    ]);
  await t.test(
    'the generic close refuses it: its withdrawals would stay held',
    async () => {
      const org = await setUp();
      const { issue_id: issueId } = await reviewRow(org.reviewId);
      await assert.rejects(
        resolveIssue(db, {
          issueId,
          staffUserId: org.staffId,
          reason: 'Closing this one by hand today',
        }),
        (error) => error.detail === 'use_bank_name_decide',
      );
      assert.equal((await issueRow(issueId)).status, 'open');
    },
  );

  const approve = (reviewId, org) =>
    db.transaction((tx) =>
      approveOrganisationBankNameReview(tx, {
        reviewId,
        staffUserId: org.staffId,
        reason: 'Checked the bank’s answer against the papers',
        now: NOW,
      }),
    );

  await t.test(
    'opening a review holds the bank and seals its name',
    async () => {
      const org = await setUp();
      const review = await reviewRow(org.reviewId);
      assert.equal(review.status, 'open');
      assert.equal(review.organisation_id, org.organisationId);
      assert.equal(review.profile_id, null);
      assert.equal(review.outcome, 'partial');
      assert.equal(review.destination_reference, org.destinationRef);
      assert.equal(openBankName(sealing, review.bank_name_sealed), AT_BANK);
      // Only a digest of the registered name stays, never the words.
      assert.match(review.legal_name_digest, /^[0-9a-f]{64}$/);
      assert.deepEqual(
        (await destinations(org)).map((d) => d.name_check),
        ['review'],
      );
      const issue = await issueRow(review.issue_id);
      assert.equal(issue.kind, 'giving_bank_name');
      assert.equal(issue.status, 'open');
      assert.equal(issue.subject.organisationId, org.organisationId);
      assert.doesNotMatch(
        JSON.stringify(issue),
        /GRACE ASSEMBLY LEKKI|Grace Assembly Ltd/,
      );
    },
  );

  await t.test('a match opens no review', async () => {
    const org = await setUp({ review: false });
    await assert.rejects(
      db.transaction((tx) =>
        openOrganisationBankNameReviewIn(tx, {
          organisationId: org.organisationId,
          destinationRef: org.destinationRef,
          registeredName: 'Grace Assembly',
          bankAccountName: 'GRACE ASSEMBLY',
          sealing,
          now: NOW,
        }),
      ),
      (error) =>
        error instanceof OperationError && error.code === 'INVALID_INPUT',
    );
  });

  await t.test(
    'approving an organisation’s review lifts its hold and tells the owner',
    async () => {
      const org = await setUp();
      org.staffId = await seedUser(pool);
      await approve(org.reviewId, org);
      assert.deepEqual(
        (await destinations(org)).map((d) => [
          d.status,
          d.name_check,
          d.replaced_at,
        ]),
        [['usable', 'approved', null]],
      );
      const review = await reviewRow(org.reviewId);
      assert.equal(review.status, 'approved');
      assert.equal(review.bank_name_sealed, null);
      assert.equal(review.decided_by, org.staffId);
      assert.equal((await issueRow(review.issue_id)).status, 'resolved');
      const told = await notices(org, 'giving_bank_approved');
      assert.equal(told.length, 1);
      assert.equal(told[0].giving_organisation_id, org.organisationId);
      assert.doesNotMatch(`${told[0].title} ${told[0].body}`, /bachs/i);
      const audit = await q(
        `SELECT * FROM giving_audit_events WHERE organisation_id = $1 AND action = 'giving.bank_review_decided'`,
        [org.organisationId],
      );
      assert.equal(audit.length, 1);
      assert.equal(audit[0].subject_id, org.reviewId);
      // Deciding it twice is refused, and tells no one twice.
      await assert.rejects(approve(org.reviewId, org), refused);
      assert.equal((await notices(org, 'giving_bank_approved')).length, 1);
    },
  );

  await t.test('refusing it rejects the bank and tells the owner', async () => {
    const org = await setUp();
    org.staffId = await seedUser(pool);
    await refuseOrganisationBankNameReview(db, {
      reviewId: org.reviewId,
      staffUserId: org.staffId,
      reason: 'The account is a person’s, not the organisation’s',
      now: NOW,
    });
    assert.deepEqual(
      (await destinations(org)).map((d) => [d.status, d.replaced_at !== null]),
      [['rejected', true]],
    );
    const review = await reviewRow(org.reviewId);
    assert.equal(review.status, 'refused');
    assert.equal(review.bank_name_sealed, null);
    const issue = await issueRow(review.issue_id);
    assert.equal(issue.status, 'resolved');
    const told = await notices(org, 'giving_bank_refused');
    assert.equal(told.length, 1);
    assert.equal(told[0].giving_organisation_id, org.organisationId);
    await assert.rejects(
      refuseOrganisationBankNameReview(db, {
        reviewId: org.reviewId,
        staffUserId: org.staffId,
        reason: 'Again',
      }),
      refused,
    );
    assert.equal((await notices(org, 'giving_bank_refused')).length, 1);
    // Staff's own trail, as a page's refusal writes: ids only, never a name or the staff's words.
    const audit = await q(
      `SELECT * FROM audit_events WHERE action = 'giving_bank_name.refused' AND subject_id = $1`,
      [org.organisationId],
    );
    assert.equal(audit.length, 1);
    assert.equal(audit[0].staff_user_id, org.staffId);
    assert.equal(audit[0].permission, 'bank_names.review');
    assert.equal(audit[0].subject_type, 'giving_organisation');
    assert.deepEqual(JSON.parse(audit[0].reason), {
      reviewId: org.reviewId,
      organisationId: org.organisationId,
    });
    assert.doesNotMatch(
      JSON.stringify(audit),
      /GRACE ASSEMBLY LEKKI|Grace Assembly Ltd|person’s/,
    );
  });

  await t.test(
    'a newer submission waiting for a check doesn’t change the name a bank is checked against',
    async () => {
      const org = await setUp();
      org.staffId = await seedUser(pool);
      // The organisation resubmits with another name; TipMe hasn't checked it yet.
      await q(
        `INSERT INTO giving_verifications (id, organisation_id, state, registered_name)
         VALUES ($1, $2, 'submitted', 'Grace Assembly Church')`,
        [randomUUID(), org.organisationId],
      );
      // The queue shows the approved name the bank was compared with...
      const [row] = (await bankNameReviewsForStaff(db, { sealing })).filter(
        (r) => r.kind === 'organisation',
      );
      assert.equal(row.registeredName, REGISTERED);
      // ...and approving it is not refused as "the name changed".
      await approve(org.reviewId, org);
      assert.equal((await reviewRow(org.reviewId)).status, 'approved');
    },
  );

  await t.test('a newer bank supersedes an open review', async () => {
    const org = await setUp();
    await db.transaction((tx) =>
      supersedeOrganisationBankNameReviewIn(tx, {
        organisationId: org.organisationId,
        now: NOW,
      }),
    );
    const review = await reviewRow(org.reviewId);
    assert.equal(review.status, 'superseded');
    assert.equal(review.bank_name_sealed, null);
    assert.equal((await issueRow(review.issue_id)).status, 'resolved');
    // Nothing open: a second call changes nothing.
    await db.transaction((tx) =>
      supersedeOrganisationBankNameReviewIn(tx, {
        organisationId: org.organisationId,
        now: NOW,
      }),
    );
  });

  await t.test(
    'a bank that is no longer current cannot be approved',
    async () => {
      const org = await setUp();
      org.staffId = await seedUser(pool);
      await q(
        `UPDATE payout_destinations SET replaced_at = now() WHERE organisation_id = $1`,
        [org.organisationId],
      );
      await assert.rejects(approve(org.reviewId, org), refused);
    },
  );

  await t.test(
    'a page’s approval never touches an organisation’s review, nor the other way round',
    async () => {
      const org = await setUp();
      org.staffId = await seedUser(pool);
      // A page with its own open review.
      await q(`UPDATE profiles SET collection_mode = 'collect' WHERE id = $1`, [
        TOBI,
      ]);
      const digest = legalNameDigest({ first: 'Tobi', last: 'Adeyemi' });
      await q(`UPDATE profiles SET collect_legal_name = $2 WHERE id = $1`, [
        TOBI,
        JSON.stringify({ first: 'Tobi', last: 'Adeyemi' }),
      ]);
      await setPayoutDestination(db, {
        sealing,
        profileId: TOBI,
        provider: 'bachs',
        destinationRef: 'dest_tobi_1',
        bankCode: '058',
        bankName: 'Guaranty Trust Bank',
        last4: '4401',
        status: 'usable',
        accountHash: bankAccountHash(sealing, '058', '4444444401'),
        nameDigest: digest,
        nameCheck: 'review',
        nameReview: {
          outcome: 'partial',
          legalNameDigest: digest,
          bankAccountName: 'TOBI NWOSU',
        },
      });
      const [page] = await q(
        `SELECT id FROM collect_bank_name_reviews WHERE profile_id = $1 AND status = 'open'`,
        [TOBI],
      );
      // The page's functions leave an organisation's review alone (and refuse it).
      await assert.rejects(
        db.transaction((tx) =>
          approveBankNameReview(tx, {
            reviewId: org.reviewId,
            staffUserId: org.staffId,
            reason: 'Wrong kind',
            now: NOW,
          }),
        ),
        refused,
      );
      assert.equal(
        await refuseBankNameReview(db, {
          reviewId: org.reviewId,
          staffUserId: org.staffId,
          reason: 'Wrong kind',
          now: NOW,
        }),
        false,
      );
      assert.equal((await reviewRow(org.reviewId)).status, 'open');
      // And the organisation's functions leave the page's alone.
      await assert.rejects(approve(page.id, org), refused);
      await assert.rejects(
        refuseOrganisationBankNameReview(db, {
          reviewId: page.id,
          staffUserId: org.staffId,
          reason: 'Wrong kind',
        }),
        refused,
      );
      assert.equal((await reviewRow(page.id)).status, 'open');
    },
  );

  await t.test('the staff queue lists both kinds', async () => {
    const org = await setUp();
    await q(`UPDATE profiles SET collection_mode = 'collect' WHERE id = $1`, [
      TOBI,
    ]);
    const digest = legalNameDigest({ first: 'Tobi', last: 'Adeyemi' });
    await setPayoutDestination(db, {
      sealing,
      profileId: TOBI,
      provider: 'bachs',
      destinationRef: 'dest_tobi_2',
      bankCode: '058',
      bankName: 'Guaranty Trust Bank',
      last4: '4402',
      status: 'usable',
      accountHash: bankAccountHash(sealing, '058', '4444444402'),
      nameDigest: digest,
      nameCheck: 'review',
      nameReview: {
        outcome: 'partial',
        legalNameDigest: digest,
        bankAccountName: 'TOBI NWOSU',
      },
    });
    const rows = await bankNameReviewsForStaff(db, { sealing });
    assert.equal(rows.length, 2);
    const organisation = rows.find((row) => row.kind === 'organisation');
    const page = rows.find((row) => row.kind === 'page');
    assert.ok(page && organisation);
    assert.equal(page.handle !== undefined, true);
    assert.equal(page.bankAccountName, 'TOBI NWOSU');
    assert.equal(organisation.reviewId, org.reviewId);
    assert.equal(organisation.organisationId, org.organisationId);
    assert.equal(organisation.organisationName, 'Grace Assembly');
    assert.equal(organisation.registeredName, REGISTERED);
    assert.equal(organisation.bankAccountName, AT_BANK);
    assert.equal(organisation.bankName, 'Guaranty Trust Bank');
    assert.equal(organisation.last4, '6789');
    assert.equal(organisation.outcome, 'partial');
    assert.equal(organisation.withdrawalsHeld, true);
  });
});
