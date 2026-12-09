import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  checkExistingBankNames,
  DEMO_PROFILES,
  mailSealing,
} from '../../dist/index.js';
import { queuedMail } from '../../dist/test-support.js';
import { seedBusiness } from './business-fixtures.mjs';
import { ADA, TOBI, useDatabase } from './helpers.mjs';

// You collect bank-name check, Task 9: the one-off check of banks saved before TipMe checked names
// itself. A stand-in partner answers every read; nothing reaches a real one. Made-up names only.

const sealing = mailSealing(Buffer.alloc(32, 7));
const LEGAL = { first: 'Tobi', last: 'Adeyemi' };
const TOBI_USER = DEMO_PROFILES[1].userId;
const NUMBER = '0123456789';
const VERIFIED_AT = new Date('2026-12-01T09:00:00Z');

/** A stand-in partner: `details` is an answer, or a function of the destination ref (may throw). */
function partner({ details, resolve = null }) {
  const reads = [];
  const resolves = [];
  return {
    reads,
    resolves,
    name: 'mock',
    payoutDestinationDetails: async (accountRef, destinationRef) => {
      reads.push({ accountRef, destinationRef });
      return typeof details === 'function' ? details(destinationRef) : details;
    },
    resolveBankAccount: async (input) => {
      resolves.push(input);
      return resolve;
    },
  };
}

const named = (accountName, accountNumber = NUMBER) => ({
  status: 'usable',
  accountName,
  accountNumber,
});

const rateLimited = () =>
  Object.assign(new Error('Too many requests'), { statusCode: 429 });

/** Tobi on You collect, verified, with one bank saved before names were checked. */
async function setUp(t) {
  const database = await useDatabase(t);
  await database.fresh();
  const { db, pool } = database;
  const q = (text, values = []) =>
    pool.query(text, values).then((result) => result.rows);
  const one = async (text, values) => (await q(text, values))[0];
  const collector = async (profileId, legal = LEGAL) =>
    q(
      `UPDATE profiles SET collection_mode = 'collect', collect_legal_name = $2,
              collect_verified_at = $3
        WHERE id = $1`,
      [profileId, JSON.stringify(legal), VERIFIED_AT],
    );
  /** A bank row as saved before the check: no name_check. */
  const bankRow = (profileId, extra = {}) => {
    const row = {
      profile_id: profileId,
      business_id: null,
      provider: 'mock',
      destination_reference: `dest_${randomUUID().slice(0, 8)}`,
      account_last4: '6789',
      status: 'usable',
      name_check: null,
      replaced_at: null,
      ...extra,
    };
    return q(
      `INSERT INTO payout_destinations (id, profile_id, business_id, provider, destination_reference,
              bank_code, bank_name, account_last4, status, name_check, replaced_at, created_at)
       VALUES (gen_random_uuid(), $1, $2, $3, $4, '058', 'Guaranty Trust Bank', $5, $6, $7, $8, now())`,
      [
        row.profile_id,
        row.business_id,
        row.provider,
        row.destination_reference,
        row.account_last4,
        row.status,
        row.name_check,
        row.replaced_at,
      ],
    );
  };
  /** Another You collect person with a bank waiting to be checked. */
  const person = async (n) => {
    const userId = randomUUID();
    const profileId = randomUUID();
    await q(`INSERT INTO users (id, phone_e164) VALUES ($1, $2)`, [
      userId,
      `+23482000${String(n).padStart(5, '0')}`,
    ]);
    await q(
      `INSERT INTO profiles (id, user_id, handle, handle_lower, display_name, page_state, plan)
       VALUES ($1, $2, $3, $3, 'Grace Nwosu', 'live', 'free')`,
      [profileId, userId, `grace${n}`],
    );
    await collector(profileId, { first: 'Grace', last: 'Nwosu' });
    await bankRow(profileId);
    return profileId;
  };

  await collector(TOBI);
  await q(
    `UPDATE users SET email = $2, email_verified_at = now() WHERE id = $1`,
    [TOBI_USER, `tobi.${randomUUID().slice(0, 6)}@example.com`],
  );
  await bankRow(TOBI);
  const logs = [];
  const run = (provider, extra = {}) =>
    checkExistingBankNames(db, {
      provider,
      sealing,
      now: new Date(),
      log: (entry) => logs.push(entry),
      ...extra,
    });
  return {
    db,
    q,
    one,
    run,
    logs,
    bankRow,
    person,
    row: () =>
      one(
        `SELECT * FROM payout_destinations WHERE profile_id = $1 AND replaced_at IS NULL`,
        [TOBI],
      ),
    reviews: () =>
      q(`SELECT * FROM collect_bank_name_reviews WHERE profile_id = $1`, [
        TOBI,
      ]),
    holds: () =>
      q(
        `SELECT * FROM withdrawal_holds WHERE profile_id = $1 AND reason = 'bank_name'`,
        [TOBI],
      ),
    notices: () =>
      q(`SELECT kind, title FROM notifications WHERE user_id = $1`, [
        TOBI_USER,
      ]),
    mail: async () =>
      (await queuedMail(db, sealing, { limit: 50 })).map((m) => m.type),
    verifiedAt: async () =>
      (
        await one(`SELECT collect_verified_at FROM profiles WHERE id = $1`, [
          TOBI,
        ])
      ).collect_verified_at,
  };
}

test('a clean match is marked and nothing else changes', async (t) => {
  const s = await setUp(t);
  const provider = partner({ details: named('TOBI ADEYEMI') });
  assert.deepEqual(await s.run(provider), {
    checked: 1,
    matched: 1,
    review: 0,
    failed: 0,
    left: 0,
  });
  assert.deepEqual(
    provider.reads.map((r) => r.accountRef),
    [TOBI],
  );
  const row = await s.row();
  assert.equal(row.status, 'usable');
  assert.equal(row.name_check, 'matched');
  assert.equal((await s.holds()).length, 0);
  assert.equal((await s.reviews()).length, 0);
  assert.equal((await s.notices()).length, 0);
  assert.deepEqual(await s.mail(), []);
  assert.equal((await s.verifiedAt()).getTime(), VERIFIED_AT.getTime());
  assert.deepEqual(s.logs[0], {
    event: 'collect_bank.name_check',
    outcome: 'match',
    source: 'backfill',
  });
});

test('a partial match pauses withdrawals for staff', async (t) => {
  const s = await setUp(t);
  const result = await s.run(partner({ details: named('TOBI NWOSU') }));
  assert.equal(result.review, 1);
  const row = await s.row();
  assert.equal(row.status, 'pending_review');
  assert.equal(row.name_check, 'review');
  const [review, ...more] = await s.reviews();
  assert.equal(more.length, 0);
  assert.equal(review.source, 'backfill');
  assert.equal(review.outcome, 'partial');
  assert.equal(review.status, 'open');
  assert.equal(review.destination_reference, row.destination_reference);
  assert.ok(review.bank_name_sealed, 'the bank name is kept, sealed');
  const holds = await s.holds();
  assert.equal(holds.length, 1);
  assert.equal(holds[0].issue_id, review.issue_id);
  assert.deepEqual(await s.notices(), [
    { kind: 'collect_bank_review', title: 'We’re checking your bank details' },
  ]);
  assert.deepEqual(await s.mail(), ['collect_bank_review']);
});

test('no words in common goes to staff, never refused automatically', async (t) => {
  const s = await setUp(t);
  await s.run(partner({ details: named('GRACE NWOSU') }));
  const [review] = await s.reviews();
  assert.equal(review.outcome, 'none');
  const row = await s.row();
  assert.ok(row, 'the bank stays current');
  assert.equal(row.replaced_at, null);
  assert.equal(row.name_check, 'review');
});

test('a missing name falls back to resolving the returned number', async (t) => {
  const s = await setUp(t);
  const provider = partner({
    details: named(null),
    resolve: { accountName: 'TOBI ADEYEMI' },
  });
  const result = await s.run(provider);
  assert.equal(result.matched, 1);
  assert.deepEqual(provider.resolves, [
    { accountNumber: NUMBER, bankCode: '058' },
  ]);
  assert.equal((await s.row()).name_check, 'matched');
});

test("last four that don't line up go to staff", async (t) => {
  const s = await setUp(t);
  await s.run(partner({ details: named('TOBI ADEYEMI', '0123450000') }));
  const [review] = await s.reviews();
  assert.equal(review.outcome, 'unavailable');
  assert.equal(review.bank_name_sealed, null);
  assert.equal((await s.row()).name_check, 'review');
});

test('a failed read is retried, then sent to staff after five', async (t) => {
  const s = await setUp(t);
  const provider = partner({
    details: () => {
      throw new Error('partner down');
    },
  });
  for (let run = 1; run <= 4; run += 1) {
    const result = await s.run(provider);
    assert.equal(result.failed, 1);
    assert.equal(result.left, 1);
  }
  const row = await s.row();
  assert.equal(row.name_check_tries, 4);
  assert.equal(row.name_check, null);
  assert.equal((await s.reviews()).length, 0);

  const fifth = await s.run(provider);
  assert.equal(fifth.failed, 1);
  assert.equal(fifth.review, 1);
  assert.equal(fifth.left, 0);
  const [review, ...more] = await s.reviews();
  assert.equal(more.length, 0);
  assert.equal(review.outcome, 'unavailable');
  assert.equal(review.bank_name_sealed, null);
  assert.equal((await s.holds()).length, 1);
  assert.deepEqual(await s.mail(), ['collect_bank_review']);
});

test('at most maxReads partner reads per run', async (t) => {
  const s = await setUp(t);
  await s.person(1);
  await s.person(2);
  const provider = partner({ details: named('TOBI ADEYEMI') });
  const result = await s.run(provider, { maxReads: 2 });
  assert.equal(provider.reads.length, 2);
  assert.equal(result.checked, 2);
  assert.equal(result.left, 1);
});

test('checked, replaced, direct and business rows are never read', async (t) => {
  const s = await setUp(t);
  // Tobi's current bank is already checked; an older one was replaced before the check existed.
  await s.q(
    `UPDATE payout_destinations SET name_check = 'matched' WHERE profile_id = $1`,
    [TOBI],
  );
  await s.bankRow(TOBI, { replaced_at: new Date('2026-11-01') });
  // Ada takes tips directly: her bank is not this check's.
  await s.bankRow(ADA);
  const { businessId } = await seedBusiness(s.db);
  await s.bankRow(null, { business_id: businessId });

  const provider = partner({ details: named('GRACE NWOSU') });
  assert.deepEqual(await s.run(provider), {
    checked: 0,
    matched: 0,
    review: 0,
    failed: 0,
    left: 0,
  });
  assert.equal(provider.reads.length, 0);
});

test('three rate-limited reads in a row stop the run', async (t) => {
  const s = await setUp(t);
  for (let n = 1; n <= 3; n += 1) await s.person(n);
  const provider = partner({
    details: () => {
      throw rateLimited();
    },
  });
  const result = await s.run(provider);
  assert.equal(provider.reads.length, 3);
  assert.equal(result.failed, 3);
  assert.equal(result.left, 4);
  // The partner's limit says nothing about the bank: it never counts towards sending it to staff.
  const tries = await s.q(
    `SELECT name_check_tries FROM payout_destinations WHERE replaced_at IS NULL`,
  );
  assert.ok(tries.every((row) => row.name_check_tries === 0));
  assert.ok(
    s.logs.some(
      (entry) =>
        entry.event === 'collect_bank.name_check_stopped' &&
        entry.error === 'rate_limited',
    ),
  );
});

test('a bank the partner refused is never read', async (t) => {
  const s = await setUp(t);
  await s.q(
    `UPDATE payout_destinations SET status = 'rejected' WHERE profile_id = $1`,
    [TOBI],
  );
  const provider = partner({ details: named('GRACE NWOSU') });
  assert.deepEqual(await s.run(provider), {
    checked: 0,
    matched: 0,
    review: 0,
    failed: 0,
    left: 0,
  });
  assert.equal(provider.reads.length, 0);
  const row = await s.row();
  assert.equal(row.status, 'rejected');
  assert.equal(row.name_check, null);
  assert.equal((await s.reviews()).length, 0);
  assert.equal((await s.holds()).length, 0);
  assert.equal((await s.notices()).length, 0);
  assert.deepEqual(await s.mail(), []);
});

/** An answer with nothing to check by: a failed read, never a review on the spot. */
async function assertEmptyAnswerIsAFailedRead(t, answer) {
  const s = await setUp(t);
  const provider = partner({ details: answer });
  const result = await s.run(provider);
  assert.equal(result.failed, 1);
  assert.equal(result.review, 0);
  assert.equal(result.left, 1);
  assert.equal(provider.resolves.length, 0, 'nothing to resolve');
  const row = await s.row();
  assert.equal(row.name_check_tries, 1);
  assert.equal(row.name_check, null);
  assert.equal(row.status, 'usable');
  assert.equal((await s.reviews()).length, 0);
  assert.equal((await s.holds()).length, 0);
  assert.equal((await s.notices()).length, 0);
  assert.deepEqual(await s.mail(), []);
  assert.ok(
    s.logs.some(
      (entry) =>
        entry.event === 'collect_bank.name_check' &&
        entry.outcome === 'read_failed',
    ),
  );
}

test('an answer with no name and no number is a failed read', async (t) => {
  await assertEmptyAnswerIsAFailedRead(t, named(null, null));
});

test('an answer with no name and a masked number is a failed read', async (t) => {
  await assertEmptyAnswerIsAFailedRead(t, named(null, '******6789'));
});

test('a masked number with a name is still checked by the name', async (t) => {
  const s = await setUp(t);
  const result = await s.run(
    partner({ details: named('TOBI ADEYEMI', '******6789') }),
  );
  assert.equal(result.matched, 1);
  assert.equal((await s.row()).name_check, 'matched');
});

test('three answers in a row with nothing to check by stop the run', async (t) => {
  const s = await setUp(t);
  for (let n = 1; n <= 3; n += 1) await s.person(n);
  const provider = partner({ details: named(null, null) });
  const result = await s.run(provider);
  assert.equal(provider.reads.length, 3);
  assert.equal(result.failed, 3);
  assert.equal(result.left, 4);
  assert.ok(
    s.logs.some(
      (entry) =>
        entry.event === 'collect_bank.name_check_stopped' &&
        entry.error === 'empty_answers',
    ),
  );
});

test('after five answers with nothing to check by the bank goes to staff', async (t) => {
  const s = await setUp(t);
  const provider = partner({ details: named(null, null) });
  for (let run = 1; run <= 4; run += 1) await s.run(provider);
  assert.equal((await s.reviews()).length, 0);
  const fifth = await s.run(provider);
  assert.equal(fifth.review, 1);
  const [review] = await s.reviews();
  assert.equal(review.outcome, 'unavailable');
  assert.equal(review.bank_name_sealed, null);
  assert.equal((await s.holds()).length, 1);
  assert.deepEqual(await s.mail(), ['collect_bank_review']);
});

test('a resolve that gives no name counts a try, then goes to staff at five', async (t) => {
  const s = await setUp(t);
  // Full number, last four right, no name: the lookup is asked and answers nothing (an outage).
  const provider = partner({ details: named(null), resolve: null });
  for (let run = 1; run <= 4; run += 1) {
    const result = await s.run(provider);
    assert.equal(result.failed, 1);
    assert.equal(result.review, 0);
    assert.equal(result.left, 1);
  }
  const row = await s.row();
  assert.equal(row.name_check_tries, 4);
  assert.equal(row.name_check, null);
  assert.equal((await s.reviews()).length, 0);
  assert.equal((await s.holds()).length, 0);
  assert.deepEqual(await s.mail(), []);
  assert.equal(provider.resolves.length, 4);

  const fifth = await s.run(provider);
  assert.equal(fifth.review, 1);
  const [review] = await s.reviews();
  assert.equal(review.outcome, 'unavailable');
  assert.equal((await s.holds()).length, 1);
});

test('three resolves in a row that give no name stop the run', async (t) => {
  const s = await setUp(t);
  for (let n = 1; n <= 3; n += 1) await s.person(n);
  const provider = partner({ details: named(null), resolve: null });
  const result = await s.run(provider);
  assert.equal(provider.reads.length, 3);
  assert.equal(result.failed, 3);
  assert.equal(result.review, 0);
  assert.equal(result.left, 4);
  assert.ok(
    s.logs.some(
      (entry) =>
        entry.event === 'collect_bank.name_check_stopped' &&
        entry.error === 'empty_answers',
    ),
  );
});

test('a blank number with a matching name is checked by the name', async (t) => {
  const s = await setUp(t);
  const result = await s.run(partner({ details: named('TOBI ADEYEMI', '') }));
  assert.equal(result.matched, 1);
  assert.equal(result.review, 0);
  assert.equal((await s.row()).name_check, 'matched');
});

test('a masked number ending in the right four digits with a matching name matches', async (t) => {
  const s = await setUp(t);
  const result = await s.run(
    partner({ details: named('TOBI ADEYEMI', '012345****6789') }),
  );
  assert.equal(result.matched, 1);
  assert.equal((await s.row()).name_check, 'matched');
});

test('a masked number ending in other digits is a different account', async (t) => {
  const s = await setUp(t);
  await s.run(partner({ details: named('TOBI ADEYEMI', '******0000') }));
  const [review] = await s.reviews();
  assert.equal(review.outcome, 'unavailable');
  assert.equal(review.bank_name_sealed, null);
});

test('a masked number ending in stars with a name is checked by the name', async (t) => {
  const s = await setUp(t);
  const result = await s.run(
    partner({ details: named('TOBI ADEYEMI', '012345****') }),
  );
  assert.equal(result.matched, 1);
});

// Final review M6: a bank whose page has no payment account at the partner can't be read, so it is
// not a candidate and does not keep `left` above zero, which the runbook calls "done".
test('a bank with no partner account is not a candidate and is not counted as left', async (t) => {
  const s = await setUp(t);
  const without = await s.person(1);
  const withAccount = await s.person(2);
  await s.q(
    `UPDATE payout_destinations SET provider = 'bachs' WHERE profile_id = ANY($1::uuid[])`,
    [[without, withAccount]],
  );
  await s.q(
    `INSERT INTO payment_accounts (id, profile_id, provider, environment,
            provider_account_reference, status, charges_enabled)
     VALUES (gen_random_uuid(), $1, 'bachs', 'sandbox', 'acct_grace', 'ACTIVE', true)`,
    [withAccount],
  );
  const provider = {
    ...partner({ details: named('GRACE NWOSU') }),
    name: 'bachs-sandbox',
  };
  assert.deepEqual(await s.run(provider), {
    checked: 1,
    matched: 1,
    review: 0,
    failed: 0,
    left: 0,
  });
  assert.equal(provider.reads.length, 1);
  assert.equal(provider.reads[0].accountRef, 'acct_grace');
});

test('a bank re-added during the read is left as the re-add saved it', async (t) => {
  const s = await setUp(t);
  const provider = partner({
    // The person adds a bank (checked as a match) while the partner is being read.
    details: async () => {
      await s.q(
        `UPDATE payout_destinations SET replaced_at = now() WHERE profile_id = $1 AND replaced_at IS NULL`,
        [TOBI],
      );
      await s.bankRow(TOBI, { name_check: 'matched' });
      return named('GRACE NWOSU');
    },
  });
  const result = await s.run(provider);
  assert.equal(result.review, 0);
  assert.equal((await s.reviews()).length, 0);
  assert.equal((await s.holds()).length, 0);
  const row = await s.row();
  assert.equal(row.name_check, 'matched');
  assert.equal(row.status, 'usable');
});

test('nothing about names reaches the log', async (t) => {
  const s = await setUp(t);
  await s.run(partner({ details: named('TOBI NWOSU') }));
  await s.q(
    `UPDATE payout_destinations SET name_check = NULL WHERE profile_id = $1`,
    [TOBI],
  );
  await s.run(
    partner({
      details: () => {
        throw new Error(`no such account ${NUMBER}`);
      },
    }),
  );
  assert.ok(s.logs.length > 0);
  const logged = JSON.stringify(s.logs);
  for (const secret of ['NWOSU', 'Adeyemi', NUMBER, '6789', TOBI])
    assert.ok(!logged.includes(secret), `the log names ${secret}`);
});
