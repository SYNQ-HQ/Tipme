import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  GIVING_BANK_CHANGE_HOLD_MS,
  mailSealing,
  OperationError,
  openIssue,
  openOrganisationBankNameReviewIn,
  organisationBankView,
  refreshPendingOrganisationBanks,
  registeredNameOf,
  setOrganisationBank,
  settlePendingPayoutDestination,
  sweepPayoutSetup,
} from '../../dist/index.js';
import { queuedMail } from '../../dist/test-support.js';
import {
  seedAdmin,
  seedOrganisation,
  seedOrganisationAccount,
  seedUser,
} from './giving-fixtures.mjs';
import { ADA, useDatabase } from './helpers.mjs';

// TipMe Giving slice 3a, Task 6: an organisation's bank, saved on every account it has at a
// provider, checked against its registered name. Made-up names only.

const sealing = mailSealing(Buffer.alloc(32, 7));
const REGISTERED = 'Grace Assembly Ltd';
const AT_BANK = 'GRACE ASSEMBLY LEKKI';
const T0 = new Date('2026-12-11T12:00:00+01:00');
const hours = (n) => new Date(T0.getTime() + n * 3_600_000);
const codeIs = (code) => (error) =>
  error instanceof OperationError && error.code === code;

test('an organisation’s bank', async (t) => {
  const database = await useDatabase(t);
  const { db, pool } = database;
  const q = (text, values) =>
    pool.query(text, values).then((result) => result.rows);

  /** A verified organisation (registered name approved) with a receive-only and a merchant account. */
  const setUp = async ({ registered = REGISTERED } = {}) => {
    await database.fresh();
    const ownerId = await seedUser(pool);
    await q(
      `UPDATE users SET email = 'owner@example.com', email_verified_at = now() WHERE id = $1`,
      [ownerId],
    );
    const org = await seedOrganisation(pool, {
      ownerId,
      merchantAccount: false,
    });
    if (registered)
      await q(
        `INSERT INTO giving_verifications (id, organisation_id, state, registered_name, decided_at)
         VALUES ($1, $2, 'approved', $3, $4)`,
        [randomUUID(), org.organisationId, registered, T0],
      );
    const receiveOnly = await seedOrganisationAccount(
      pool,
      org.organisationId,
      {
        receiveOnly: true,
      },
    );
    const merchant = await seedOrganisationAccount(pool, org.organisationId);
    return { ...org, ownerId, receiveOnly, merchant };
  };

  /** One account's save of a bank; the second save of a change passes the same `changeId`. */
  const save = (org, overrides = {}) =>
    setOrganisationBank(db, {
      organisationId: org.organisationId,
      userId: org.ownerId,
      provider: 'mock',
      paymentAccountId: org.receiveOnly,
      destinationRef: `dest_${org.organisationId.slice(0, 4)}`,
      bankCode: '058',
      bankName: 'Guaranty Trust Bank',
      last4: '6789',
      nameCheck: 'matched',
      changeId: randomUUID(),
      sealing,
      now: T0,
      ...overrides,
    });
  const rows = (org) =>
    q(
      `SELECT d.bank_code, d.bank_name, d.account_last4, d.name_check, d.payment_account_id,
              d.destination_reference, d.replaced_at, d.created_at, d.status
         FROM payout_destinations d
        WHERE d.organisation_id = $1 ORDER BY d.created_at, d.payment_account_id`,
      [org.organisationId],
    );
  const current = async (org) =>
    (await rows(org)).filter((row) => row.replaced_at === null);
  const reviews = (org) =>
    q(
      `SELECT id, status, outcome, destination_reference, bank_name_sealed FROM collect_bank_name_reviews
        WHERE organisation_id = $1 ORDER BY created_at, id`,
      [org.organisationId],
    );
  const audits = (org) =>
    q(
      `SELECT action, subject_id, actor_user_id FROM giving_audit_events
        WHERE organisation_id = $1 AND action = 'giving.bank_saved'`,
      [org.organisationId],
    );

  await t.test(
    'a matching bank is saved on every account of the organisation',
    async () => {
      const org = await setUp();
      const changeId = randomUUID();
      await save(org, { paymentAccountId: org.receiveOnly, changeId });
      await save(org, {
        paymentAccountId: org.merchant,
        destinationRef: 'dest_merchant',
        changeId,
      });
      const saved = await current(org);
      assert.equal(saved.length, 2);
      assert.deepEqual(
        saved.map((row) => row.name_check),
        ['matched', 'matched'],
      );
      assert.deepEqual(
        new Set(saved.map((row) => `${row.bank_name}|${row.account_last4}`)),
        new Set(['Guaranty Trust Bank|6789']),
      );
      assert.deepEqual(
        new Set(saved.map((row) => row.payment_account_id)),
        new Set([org.receiveOnly, org.merchant]),
      );
      // One change: one audit row and no email (nothing was replaced).
      assert.equal((await audits(org)).length, 1);
      assert.equal((await audits(org))[0].actor_user_id, org.ownerId);
      assert.equal(
        (await queuedMail(db, sealing, { limit: 100 })).filter(
          (mail) => mail.type === 'payout_destination_changed',
        ).length,
        0,
      );
      assert.deepEqual(await reviews(org), []);
    },
  );

  await t.test(
    'a partner account of its own is optional (accountless)',
    async () => {
      const org = await setUp();
      await save(org, { paymentAccountId: null });
      const [row] = await current(org);
      assert.equal(row.payment_account_id, null);
      assert.equal(row.name_check, 'matched');
    },
  );

  await t.test('a partial match is saved for review', async () => {
    const org = await setUp();
    const changeId = randomUUID();
    const review = { bankAccountName: AT_BANK, registeredName: REGISTERED };
    await save(org, { nameCheck: 'review', review, changeId });
    // The other account's save of the same add joins the review it opened.
    await save(org, {
      paymentAccountId: org.merchant,
      destinationRef: 'dest_merchant',
      nameCheck: 'review',
      changeId,
    });
    const open = await reviews(org);
    assert.equal(open.length, 1);
    assert.equal(open[0].status, 'open');
    assert.equal(open[0].outcome, 'partial');
    assert.deepEqual(
      (await current(org)).map((row) => row.name_check),
      ['review', 'review'],
    );
    // The bank's account name is sealed, not stored in the clear.
    assert.doesNotMatch(JSON.stringify(open), /GRACE ASSEMBLY LEKKI/);
  });

  await t.test(
    'a save that joins a review with none open is refused, and nothing is written',
    async () => {
      const org = await setUp();
      await assert.rejects(
        save(org, { nameCheck: 'review' }),
        codeIs('INVALID_INPUT'),
      );
      assert.deepEqual(await rows(org), []);
    },
  );

  await t.test(
    'a bank whose name has nothing in common is refused before anything is written',
    async () => {
      const org = await setUp();
      await assert.rejects(
        save(org, {
          nameCheck: 'review',
          review: {
            bankAccountName: 'PETER OKORO',
            registeredName: REGISTERED,
          },
        }),
        codeIs('GIVING_BANK_NAME_MISMATCH'),
      );
      assert.deepEqual(await rows(org), []);
      assert.deepEqual(await reviews(org), []);
      assert.deepEqual(await audits(org), []);
    },
  );

  await t.test(
    'the name a review is opened against is the approved registered name, not what the caller sends',
    async () => {
      const org = await setUp();
      // The caller's registered name matches its bank name, but the approved one does not.
      await assert.rejects(
        save(org, {
          nameCheck: 'review',
          review: {
            bankAccountName: 'PETER OKORO',
            registeredName: 'Peter Okoro',
          },
        }),
        codeIs('INVALID_INPUT'),
      );
      assert.deepEqual(await rows(org), []);
      // A draft submission's name is never the registered name.
      await q(
        `INSERT INTO giving_verifications (id, organisation_id, state, registered_name)
         VALUES ($1, $2, 'draft', 'Peter Okoro Ministries')`,
        [randomUUID(), org.organisationId],
      );
      assert.equal(await registeredNameOf(db, org.organisationId), REGISTERED);
    },
  );

  await t.test(
    'an organisation with no approved registered name has no bank',
    async () => {
      const org = await setUp({ registered: null });
      assert.equal(await registeredNameOf(db, org.organisationId), null);
      await assert.rejects(save(org), codeIs('GIVING_REGISTERED_NAME_MISSING'));
      assert.deepEqual(await rows(org), []);
    },
  );

  await t.test(
    'a new bank supersedes an open review and is held 24 hours',
    async () => {
      const org = await setUp();
      const review = { bankAccountName: AT_BANK, registeredName: REGISTERED };
      // The first bank ever: not held.
      await save(org, {
        nameCheck: 'review',
        review,
        destinationRef: 'dest_first',
      });
      const [first] = await reviews(org);
      assert.equal(first.status, 'open');
      assert.equal(
        (
          await organisationBankView(db, {
            organisationId: org.organisationId,
            provider: 'mock',
            now: T0,
          })
        ).heldUntil,
        null,
      );
      // A new bank, partial again: the old review is superseded and a new one opens.
      const replaced = await save(org, {
        nameCheck: 'review',
        review,
        destinationRef: 'dest_second',
        bankName: 'Providus Bank',
        last4: '1111',
        now: hours(1),
      });
      assert.deepEqual(replaced, { replaced: true });
      const [old, fresh] = await reviews(org);
      assert.equal(old.status, 'superseded');
      assert.equal(old.bank_name_sealed, null);
      assert.equal(fresh.status, 'open');
      assert.equal(fresh.destination_reference, 'dest_second');
      const [row] = await current(org);
      const view = await organisationBankView(db, {
        organisationId: org.organisationId,
        provider: 'mock',
        now: hours(2),
      });
      assert.deepEqual(view, {
        bankName: 'Providus Bank',
        last4: '1111',
        nameCheck: 'review',
        heldUntil: new Date(
          row.created_at.getTime() + GIVING_BANK_CHANGE_HOLD_MS,
        ).toISOString(),
        settingUp: false,
      });
      assert.equal(GIVING_BANK_CHANGE_HOLD_MS, 24 * 3_600_000);
      // After the 24 hours it is not held any more.
      assert.equal(
        (
          await organisationBankView(db, {
            organisationId: org.organisationId,
            provider: 'mock',
            now: hours(26),
          })
        ).heldUntil,
        null,
      );
      // The security email went to the owner, once.
      const mails = (await queuedMail(db, sealing, { limit: 100 })).filter(
        (mail) => mail.type === 'payout_destination_changed',
      );
      assert.deepEqual(
        mails.map((mail) => [
          mail.to,
          mail.data.organisationName,
          mail.data.last4,
        ]),
        [['owner@example.com', 'Grace Assembly', '1111']],
      );
    },
  );

  await t.test(
    'a matching bank replacing a bank under review closes the review',
    async () => {
      const org = await setUp();
      await save(org, {
        nameCheck: 'review',
        review: { bankAccountName: AT_BANK, registeredName: REGISTERED },
      });
      await save(org, { destinationRef: 'dest_other', now: hours(1) });
      assert.deepEqual(
        (await reviews(org)).map((review) => review.status),
        ['superseded'],
      );
      assert.deepEqual(
        (await current(org)).map((row) => row.name_check),
        ['matched'],
      );
    },
  );

  await t.test('only the owner sets the bank', async () => {
    const org = await setUp();
    const hqAdmin = await seedAdmin(pool, org.organisationId, 'hq_admin');
    await assert.rejects(
      save(org, { userId: hqAdmin }),
      codeIs('GIVING_SETTLEMENT_NOT_ALLOWED'),
    );
    // Someone with no seat reads it as an unknown organisation, as everywhere in Giving.
    await assert.rejects(
      save(org, { userId: await seedUser(pool) }),
      codeIs('NOT_A_GIVING_ADMIN'),
    );
    assert.deepEqual(await rows(org), []);
    await save(org);
    assert.equal((await current(org)).length, 1);
  });

  await t.test('an organisation that is not verified has no bank', async () => {
    const org = await setUp();
    await q(
      `UPDATE giving_organisations
          SET status = 'suspended', suspended_at = now(), suspended_reason = 'Under review'
        WHERE id = $1`,
      [org.organisationId],
    );
    await assert.rejects(save(org), codeIs('GIVING_NOT_VERIFIED'));
    assert.deepEqual(await rows(org), []);
  });

  await t.test(
    'the bank is saved again for the same destination without a hold or an email',
    async () => {
      const org = await setUp();
      await save(org, { destinationRef: 'dest_same' });
      const again = await save(org, {
        destinationRef: 'dest_same',
        now: hours(1),
      });
      assert.deepEqual(again, { replaced: false });
      assert.equal((await rows(org)).length, 1);
      assert.equal(
        (
          await organisationBankView(db, {
            organisationId: org.organisationId,
            provider: 'mock',
            now: hours(2),
          })
        ).heldUntil,
        null,
      );
    },
  );

  await t.test('invalid input writes nothing', async () => {
    const org = await setUp();
    for (const bad of [
      { last4: '12' },
      { destinationRef: ' ' },
      { bankName: '' },
      { nameCheck: 'approved' },
      {
        nameCheck: 'matched',
        review: { bankAccountName: AT_BANK, registeredName: REGISTERED },
      },
    ])
      await assert.rejects(save(org, bad), codeIs('INVALID_INPUT'));
    assert.deepEqual(await rows(org), []);
  });

  await t.test(
    'a review is opened only for a partial match, on a bank the organisation holds',
    async () => {
      const org = await setUp();
      const open = (overrides) =>
        db.transaction((tx) =>
          openOrganisationBankNameReviewIn(tx, {
            organisationId: org.organisationId,
            destinationRef: 'dest_held',
            registeredName: REGISTERED,
            bankAccountName: AT_BANK,
            sealing,
            now: T0,
            ...overrides,
          }),
        );
      // No bank row yet: the reference is not one of the organisation's.
      await assert.rejects(open(), codeIs('INVALID_INPUT'));
      await save(org, { destinationRef: 'dest_held' });
      // A name with nothing in common is the save's refusal, a full match needs no review.
      await assert.rejects(
        open({ bankAccountName: 'PETER OKORO' }),
        codeIs('GIVING_BANK_NAME_MISMATCH'),
      );
      await assert.rejects(
        open({ bankAccountName: REGISTERED }),
        codeIs('INVALID_INPUT'),
      );
      // A reference that is not one of the organisation's current banks.
      await assert.rejects(
        open({ destinationRef: 'dest_elsewhere' }),
        codeIs('INVALID_INPUT'),
      );
      assert.deepEqual(await reviews(org), []);
      assert.equal((await open()).reviewId.length > 0, true);
    },
  );
  await t.test(
    'an owner whose own page is frozen as a suspected takeover cannot move the bank',
    async () => {
      await database.fresh();
      const [{ user_id: ownerId }] = await q(
        `SELECT user_id FROM profiles WHERE id = $1`,
        [ADA],
      );
      await q(
        `UPDATE users SET email = 'owner@example.com', email_verified_at = now() WHERE id = $1`,
        [ownerId],
      );
      const org = await seedOrganisation(pool, {
        ownerId,
        merchantAccount: false,
      });
      await q(
        `INSERT INTO giving_verifications (id, organisation_id, state, registered_name, decided_at)
         VALUES ($1, $2, 'approved', $3, $4)`,
        [randomUUID(), org.organisationId, REGISTERED, T0],
      );
      const receiveOnly = await seedOrganisationAccount(
        pool,
        org.organisationId,
        { receiveOnly: true },
      );
      const full = { ...org, ownerId, receiveOnly };
      await save(full, { destinationRef: 'dest_before' });
      const issue = await db.transaction((tx) =>
        openIssue(tx, {
          kind: 'account_takeover_reported',
          subject: { profileId: ADA },
          dedupeKey: `takeover.${randomUUID()}`,
          note: 'Reported by the owner',
          now: T0,
        }),
      );
      await q(
        `INSERT INTO withdrawal_holds (id, profile_id, reason, issue_id)
         VALUES (gen_random_uuid(), $1, 'account_takeover', $2)`,
        [ADA, issue.id],
      );
      await assert.rejects(
        save(full, { destinationRef: 'dest_after', now: hours(1) }),
        codeIs('WITHDRAWALS_PAUSED'),
      );
      assert.deepEqual(
        (await current(full)).map((row) => row.destination_reference),
        ['dest_before'],
      );
      // Released, the owner can change it again.
      await q(`UPDATE withdrawal_holds SET released_at = now()`);
      await save(full, { destinationRef: 'dest_after', now: hours(2) });
    },
  );
  const view = (org, extra = {}) =>
    organisationBankView(db, {
      organisationId: org.organisationId,
      provider: 'mock',
      now: T0,
      ...extra,
    });

  await t.test(
    'a bank the partner hasn’t accepted reads as still being set up, until it does',
    async () => {
      const org = await setUp();
      await save(org, {
        destinationRef: 'dest_wait',
        status: 'pending_review',
      });
      assert.deepEqual(await view(org), {
        bankName: 'Guaranty Trust Bank',
        last4: '6789',
        nameCheck: 'matched',
        heldUntil: null,
        settingUp: true,
      });
      const [row] = await q(
        `SELECT id FROM payout_destinations WHERE organisation_id = $1`,
        [org.organisationId],
      );
      assert.equal(
        await settlePendingPayoutDestination(db, {
          id: row.id,
          status: 'usable',
        }),
        true,
      );
      assert.equal((await view(org)).settingUp, false);
    },
  );

  await t.test(
    'the partner’s word moves an organisation’s pending bank even under a name review',
    async () => {
      const org = await setUp();
      await save(org, {
        destinationRef: 'dest_review',
        status: 'pending_review',
        nameCheck: 'review',
        review: { bankAccountName: AT_BANK, registeredName: REGISTERED },
      });
      const [row] = await current(org);
      // For an organisation the name check is the hold: the status is the partner's alone.
      assert.equal(
        await settlePendingPayoutDestination(db, {
          id: (
            await q(
              `SELECT id FROM payout_destinations WHERE organisation_id = $1`,
              [org.organisationId],
            )
          )[0].id,
          status: 'usable',
        }),
        true,
      );
      const [after] = await current(org);
      assert.equal(row.status, 'pending_review');
      assert.deepEqual([after.status, after.name_check], ['usable', 'review']);
      // Still checking by name: the card says so, not "being set up".
      assert.equal((await view(org)).nameCheck, 'review');
      assert.equal((await view(org)).settingUp, false);
    },
  );

  /** A Bachs receive-only account of the organisation, with one bank row on it. */
  const bachsBank = async (org, { environment, reference, ref, nameCheck }) => {
    const account = await seedOrganisationAccount(pool, org.organisationId, {
      provider: 'bachs',
      environment,
      reference,
      receiveOnly: true,
    });
    const id = randomUUID();
    await q(
      `INSERT INTO payout_destinations (id, organisation_id, payment_account_id, provider,
         destination_reference, bank_code, bank_name, account_last4, status, name_check)
       VALUES ($1, $2, $3, 'bachs', $4, '058', 'Guaranty Trust Bank', '6789', 'pending_review', $5)`,
      [id, org.organisationId, account, ref, nameCheck],
    );
    return id;
  };
  const statusOf = async (id) =>
    (await q(`SELECT status FROM payout_destinations WHERE id = $1`, [id]))[0]
      .status;
  const partner = (answer) => {
    const read = [];
    return {
      read,
      provider: {
        name: 'bachs-sandbox',
        environment: 'sandbox',
        setManualPayouts: async () => {},
        payoutCapability: async () => ({ status: 'active' }),
        requestPayoutCapabilities: async () => {},
        payoutDestinationStatus: async (account, destinationRef) => {
          read.push(`${account}/${destinationRef}`);
          return answer(destinationRef);
        },
      },
    };
  };

  await t.test(
    'the sweep reads an organisation’s pending banks by their own account, in its environment',
    async () => {
      const org = await setUp();
      const sandbox = await bachsBank(org, {
        environment: 'sandbox',
        reference: 'acct_org_sandbox',
        ref: 'dest_org_sandbox',
        nameCheck: 'review',
      });
      const live = await bachsBank(org, {
        environment: 'live',
        reference: 'acct_org_live',
        ref: 'dest_org_live',
        nameCheck: 'matched',
      });
      const { read, provider } = partner(() => 'usable');
      const result = await sweepPayoutSetup(db, { provider });
      assert.deepEqual(read, ['acct_org_sandbox/dest_org_sandbox']);
      assert.equal(result.destinationsSettled, 1);
      assert.equal(await statusOf(sandbox), 'usable');
      // The live account's bank is not this copy's to read.
      assert.equal(await statusOf(live), 'pending_review');
    },
  );

  await t.test(
    'reading one organisation’s pending banks is bounded, and a failed read is logged, not thrown',
    async () => {
      const org = await setUp();
      const ok = await bachsBank(org, {
        environment: 'sandbox',
        reference: 'acct_org_a',
        ref: 'dest_org_a',
        nameCheck: 'matched',
      });
      const merchant = await seedOrganisationAccount(pool, org.organisationId, {
        provider: 'bachs',
        reference: 'acct_org_m',
      });
      const failing = randomUUID();
      await q(
        `INSERT INTO payout_destinations (id, organisation_id, payment_account_id, provider,
           destination_reference, bank_code, bank_name, account_last4, status, name_check)
         VALUES ($1, $2, $3, 'bachs', 'dest_org_m', '058', 'Guaranty Trust Bank', '6789',
           'pending_review', 'matched')`,
        [failing, org.organisationId, merchant],
      );
      const logged = [];
      const { read, provider } = partner((ref) => {
        if (ref === 'dest_org_m')
          throw Object.assign(new Error('not found'), { statusCode: 404 });
        return 'usable';
      });
      const settled = await refreshPendingOrganisationBanks(db, provider, {
        organisationId: org.organisationId,
        environment: 'sandbox',
        limit: 4,
        log: (entry) => logged.push(entry),
      });
      assert.equal(settled, 1);
      assert.equal(await statusOf(ok), 'usable');
      assert.equal(await statusOf(failing), 'pending_review');
      assert.equal(read.length, 2);
      assert.deepEqual(logged, [
        {
          event: 'payout_destination.read_failed',
          provider: 'bachs',
          error: 'Error',
        },
      ]);
      // Nothing pending any more but the one that failed: a second read asks for that one only,
      // and a limit of one reads one.
      read.length = 0;
      await refreshPendingOrganisationBanks(db, provider, {
        organisationId: org.organisationId,
        environment: 'sandbox',
        limit: 1,
      });
      assert.deepEqual(read, ['acct_org_m/dest_org_m']);
    },
  );

  await t.test(
    'on the pretend provider the organisation itself stands in for the account',
    async () => {
      const org = await setUp();
      await save(org, {
        destinationRef: 'dest_pretend',
        status: 'pending_review',
        paymentAccountId: null,
      });
      const { read, provider } = partner(() => 'usable');
      provider.name = 'mock';
      const settled = await refreshPendingOrganisationBanks(db, provider, {
        organisationId: org.organisationId,
        environment: null,
        limit: 4,
      });
      assert.equal(settled, 1);
      assert.deepEqual(read, [`${org.organisationId}/dest_pretend`]);
    },
  );
});
