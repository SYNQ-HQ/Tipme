import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  archiveUnusedPaymentSetup,
  bankAccountHash,
  deleteAccount,
  DEMO_PROFILES,
  fillBankAccountNames,
  getPayoutDestination,
  legalNameDigest,
  mailSealing,
  openAccountName,
  openBankName,
  OperationError,
  paymentSetupUsed,
  payoutAccountNameOf,
  refuseBankNameReview,
  sealAccountName,
  setPayoutDestination,
} from '../../dist/index.js';
import { ADA, TOBI, useDatabase } from './helpers.mjs';

// The bank account holder's name (owner, 13 Dec 2026): kept sealed on the person's current bank
// row, read only by its owner, wiped when the bank is replaced or the account deleted, and filled for
// older banks by a backfill that only reads from the partner. Made-up names only; no partner is
// called, fakes answer.

const sealing = mailSealing(Buffer.alloc(32, 7));
const HOLDER = 'CHIDI EMEKA OKEKE';
const OTHER_HOLDER = 'NGOZI ADAOBI OKEKE';
// Built at run time, so no account-number-like literal sits in the source.
const accountNumber = (n) => `${'5'.repeat(8)}${String(n).padStart(2, '0')}`;

const rows = async (pool, text, values = []) =>
  (await pool.query(text, values)).rows;

/** A direct page's bank save at the pretend provider, as the bank route makes it. */
const bank = (n, extra = {}) => ({
  sealing,
  profileId: TOBI,
  provider: 'mock',
  destinationRef: `dest_tobi_${n}`,
  bankCode: '058',
  bankName: 'Guaranty Trust Bank',
  last4: accountNumber(n).slice(-4),
  status: 'usable',
  ...extra,
});

const stored = (pool, profileId = TOBI) =>
  rows(
    pool,
    `SELECT destination_reference, account_name_sealed, account_name_tries, replaced_at
       FROM payout_destinations WHERE profile_id = $1 ORDER BY created_at`,
    [profileId],
  );

const invalid = (error) =>
  error instanceof OperationError && error.code === 'INVALID_INPUT';

async function fresh(t) {
  const database = await useDatabase(t);
  await database.fresh();
  return database;
}

test('the holder name is sealed under its own key', () => {
  const sealed = sealAccountName(sealing, HOLDER);
  assert.ok(!sealed.includes('OKEKE'));
  assert.equal(openAccountName(sealing, sealed), HOLDER);
  // Not the bank-name review's key: a review seal and this one never open each other.
  assert.throws(() => openBankName(sealing, sealed));
  assert.throws(() =>
    openAccountName(mailSealing(Buffer.alloc(32, 8)), sealed),
  );
});

test("a person's save keeps the holder name sealed, and only the owner's read opens it", async (t) => {
  const database = await fresh(t);
  const { pool, db } = database;
  await setPayoutDestination(db, bank(1, { accountName: HOLDER }));

  const [row] = await stored(pool);
  assert.ok(row.account_name_sealed);
  assert.ok(!row.account_name_sealed.includes('OKEKE'));
  assert.equal(
    await payoutAccountNameOf(db, {
      profileId: TOBI,
      provider: 'mock',
      sealing,
    }),
    HOLDER,
  );
  // Another person's page, or another provider, has nothing.
  assert.equal(
    await payoutAccountNameOf(db, {
      profileId: ADA,
      provider: 'mock',
      sealing,
    }),
    null,
  );
  assert.equal(
    await payoutAccountNameOf(db, {
      profileId: TOBI,
      provider: 'bachs',
      sealing,
    }),
    null,
  );
  // The shared read (businesses, webhooks, ops) never carries it.
  const shared = await getPayoutDestination(db, {
    profileId: TOBI,
    provider: 'mock',
  });
  assert.ok(!JSON.stringify(shared).includes('OKEKE'));
  assert.ok(!('accountName' in shared));
  // Nowhere else in the database holds it in the clear.
  const everything = JSON.stringify([
    await rows(pool, `SELECT * FROM payout_destinations`),
    await rows(pool, `SELECT * FROM audit_events`),
    await rows(pool, `SELECT * FROM issues`),
    await rows(pool, `SELECT * FROM outbox_events`),
    await rows(pool, `SELECT * FROM mail_messages`),
    await rows(pool, `SELECT * FROM notifications`),
  ]);
  assert.ok(!everything.includes('OKEKE'));
});

test('a wrong key reads as no name, never an error, and says so in a log with no data', async (t) => {
  const database = await fresh(t);
  await setPayoutDestination(database.db, bank(1, { accountName: HOLDER }));
  const logs = [];
  assert.equal(
    await payoutAccountNameOf(database.db, {
      profileId: TOBI,
      provider: 'mock',
      sealing: mailSealing(Buffer.alloc(32, 9)),
      log: (entry) => logs.push(entry),
    }),
    null,
  );
  assert.deepEqual(logs, [{ event: 'payout_account_name.unreadable' }]);
});

test('the same bank saved again keeps or updates its name; a new bank wipes the old one', async (t) => {
  const database = await fresh(t);
  const { pool, db } = database;
  const nameOf = () =>
    payoutAccountNameOf(db, { profileId: TOBI, provider: 'mock', sealing });
  await setPayoutDestination(db, bank(1, { accountName: HOLDER }));
  // Sent again with no name (a resolve that failed): the name stays.
  await setPayoutDestination(db, bank(1));
  assert.equal(await nameOf(), HOLDER);
  // Sent again with the bank's newer name: it moves.
  await setPayoutDestination(db, bank(1, { accountName: OTHER_HOLDER }));
  assert.equal(await nameOf(), OTHER_HOLDER);

  // A new bank with no name: the old row's name is wiped, the new one has none.
  await setPayoutDestination(db, bank(2));
  assert.equal(await nameOf(), null);
  const [old, current] = await stored(pool);
  assert.ok(old.replaced_at);
  assert.equal(old.account_name_sealed, null);
  assert.equal(current.account_name_sealed, null);

  await setPayoutDestination(db, bank(3, { accountName: HOLDER }));
  assert.equal(await nameOf(), HOLDER);
});

test('the database keeps a name only on a current bank row of a person', async (t) => {
  const database = await fresh(t);
  const { pool, db } = database;
  await setPayoutDestination(db, bank(1, { accountName: HOLDER }));
  await assert.rejects(
    pool.query(
      `UPDATE payout_destinations SET replaced_at = now() WHERE profile_id = $1`,
      [TOBI],
    ),
    /payout_destinations_account_name_current/,
  );
  await assert.rejects(
    pool.query(`UPDATE payout_destinations SET account_name_tries = -1`),
    /payout_destinations_account_name_tries/,
  );
});

test('a name is refused for a business, and a blank or overlong one for anyone', async (t) => {
  const database = await fresh(t);
  const { db } = database;
  await assert.rejects(
    setPayoutDestination(db, {
      ...bank(1, { accountName: HOLDER }),
      profileId: undefined,
      businessId: randomUUID(),
      userId: DEMO_PROFILES[1].userId,
    }),
    invalid,
  );
  await assert.rejects(
    setPayoutDestination(db, bank(1, { accountName: '   ' })),
    invalid,
  );
  await assert.rejects(
    setPayoutDestination(db, bank(1, { accountName: 'A'.repeat(201) })),
    invalid,
  );
});

test('staff refusing a name review wipe the holder name with the bank', async (t) => {
  const database = await fresh(t);
  const { pool, db } = database;
  await pool.query(
    `UPDATE profiles SET collection_mode = 'collect' WHERE id = $1`,
    [TOBI],
  );
  const digest = legalNameDigest({ first: 'Chidi', last: 'Okeke' });
  await setPayoutDestination(
    db,
    bank(1, {
      provider: 'bachs',
      accountHash: bankAccountHash(sealing, '058', accountNumber(1)),
      nameDigest: digest,
      nameCheck: 'review',
      nameReview: {
        outcome: 'partial',
        legalNameDigest: digest,
        bankAccountName: HOLDER,
      },
      accountName: HOLDER,
    }),
  );
  const [review] = await rows(pool, `SELECT id FROM collect_bank_name_reviews`);
  assert.equal(
    await refuseBankNameReview(db, {
      reviewId: review.id,
      staffUserId: DEMO_PROFILES[0].userId,
      reason: 'Not their account',
      now: new Date(),
    }),
    true,
  );
  const [row] = await stored(pool);
  assert.ok(row.replaced_at);
  assert.equal(row.account_name_sealed, null);
});

test('an account reset that takes the bank away wipes its name', async (t) => {
  const database = await fresh(t);
  const { pool, db } = database;
  const resetId = randomUUID();
  await pool.query(
    `INSERT INTO account_resets (id, profile_id, user_id, requested_by, reason, email, token_sha256,
            created_at, expires_at)
     VALUES ($1, $2, $3, $4, 'Asked by email to start again', 'tobi@example.com', $5,
             now() - interval '1 hour', now() + interval '1 day')`,
    [
      resetId,
      TOBI,
      DEMO_PROFILES[1].userId,
      DEMO_PROFILES[0].userId,
      randomUUID(),
    ],
  );
  await pool.query(
    `INSERT INTO payment_accounts (id, profile_id, provider, environment,
            provider_account_reference, status, charges_enabled, created_at, updated_at)
     VALUES ($1, $2, 'bachs', 'sandbox', 'acct_tobi', 'ONBOARDING', false, now(), now())`,
    [randomUUID(), TOBI],
  );
  await setPayoutDestination(
    db,
    bank(1, {
      provider: 'bachs',
      accountReference: 'acct_tobi',
      accountName: HOLDER,
    }),
  );
  await db.transaction(async (tx) =>
    archiveUnusedPaymentSetup(tx, {
      profileId: TOBI,
      resetId,
      now: new Date(),
      used: await paymentSetupUsed(tx, TOBI),
    }),
  );
  const [row] = await stored(pool);
  assert.ok(row.replaced_at);
  assert.equal(row.account_name_sealed, null);
});

test('deleting the account wipes every holder name of the page', async (t) => {
  const database = await fresh(t);
  const { pool, db } = database;
  await setPayoutDestination(db, bank(1, { accountName: HOLDER }));
  await setPayoutDestination(
    db,
    bank(1, { provider: 'mock_alt', accountName: HOLDER }),
  );
  await deleteAccount(db, { userId: DEMO_PROFILES[1].userId, sealing });
  const left = await rows(
    pool,
    `SELECT account_name_sealed FROM payout_destinations WHERE profile_id = $1`,
    [TOBI],
  );
  assert.equal(left.length, 2);
  assert.ok(left.every((row) => row.account_name_sealed === null));
});

// The backfill (owner, 13 Dec 2026): older banks get the name only from a bank account lookup
// (review I2): the partner's record of the destination gives the full number, which must be this
// bank's, and that number is resolved. The record's own account_name is never stored: it may echo
// what TipMe sent. Reads only; never a money call.

// What TipMe sent when it created the destination, which a record could echo back.
const SENT = 'TYPED IN THE BROWSER';
// The bank's own answer to a lookup.
const BANK_SAYS = 'ADAEZE NKEM OKEKE';

/** The full number a destination was added with: `..._<n>` is accountNumber(n). */
const numberOf = (destinationRef) =>
  accountNumber(Number(/_(\d+)$/.exec(destinationRef)[1]));

/**
 * A stand-in partner. Each record holds the name TipMe sent and the full number, unless `details`
 * says otherwise (an Error throws). Nothing here can reach a real origin.
 */
function partner(details = {}) {
  const calls = [];
  return {
    calls,
    name: 'mock',
    async payoutDestinationDetails(accountRef, destinationRef) {
      calls.push(['details', accountRef, destinationRef]);
      const answer = details[destinationRef];
      if (answer instanceof Error) throw answer;
      return {
        status: 'usable',
        accountName: SENT,
        accountNumber: numberOf(destinationRef),
        ...answer,
      };
    },
    async resolveBankAccount({ accountNumber: number }) {
      calls.push(['resolve', number.slice(-4)]);
      return { accountName: BANK_SAYS };
    },
  };
}

const rateLimited = () =>
  Object.assign(new Error('limited'), { statusCode: 429 });

const nameOf = (db, profileId) =>
  payoutAccountNameOf(db, { profileId, provider: 'mock', sealing });

async function olderBanks(db) {
  await setPayoutDestination(db, bank(1));
  await setPayoutDestination(db, {
    ...bank(2),
    profileId: ADA,
    destinationRef: 'dest_ada_2',
  });
}

const totals = (extra) => ({
  dryRun: false,
  checked: 0,
  filled: 0,
  failed: 0,
  unresolvable: 0,
  left: 0,
  stopped: null,
  ...extra,
});

test('a dry run reads and counts, and writes nothing', async (t) => {
  const database = await fresh(t);
  const { pool, db } = database;
  await olderBanks(db);
  const logs = [];
  const result = await fillBankAccountNames(db, {
    provider: partner(),
    sealing,
    dryRun: true,
    log: (entry) => logs.push(entry),
  });
  assert.deepEqual(
    result,
    totals({ dryRun: true, checked: 2, filled: 2, left: 2 }),
  );
  const all = await rows(
    pool,
    `SELECT account_name_sealed, account_name_tries FROM payout_destinations`,
  );
  assert.ok(all.every((row) => row.account_name_sealed === null));
  assert.ok(all.every((row) => row.account_name_tries === 0));
  assert.ok(!JSON.stringify(logs).includes('OKEKE'));
});

test('a run stores the bank lookup, never the name in the record', async (t) => {
  const database = await fresh(t);
  const { db } = database;
  await olderBanks(db);
  await setPayoutDestination(db, bank(3, { accountName: HOLDER }));
  const provider = partner();
  const logs = [];
  const first = await fillBankAccountNames(db, {
    provider,
    sealing,
    log: (entry) => logs.push(entry),
  });
  // Tobi's bank 1 was replaced by bank 3 (which has a name): only Ada's is a candidate.
  assert.deepEqual(first, totals({ checked: 1, filled: 1 }));
  assert.equal(await nameOf(db, ADA), BANK_SAYS);
  assert.equal(await nameOf(db, TOBI), HOLDER);
  assert.deepEqual(provider.calls, [
    ['details', ADA, 'dest_ada_2'],
    ['resolve', accountNumber(2).slice(-4)],
  ]);
  provider.calls.length = 0;
  const again = await fillBankAccountNames(db, {
    provider,
    sealing,
    log: () => {},
  });
  assert.deepEqual(again, totals({}));
  assert.deepEqual(provider.calls, []);
  const text = JSON.stringify(logs);
  assert.ok(!text.includes('OKEKE') && !text.includes(SENT));
  assert.ok(!text.includes(TOBI) && !text.includes(ADA));
});

test('a record with no full number of this bank is unresolvable: nothing is stored', async (t) => {
  const database = await fresh(t);
  const { pool, db } = database;
  await olderBanks(db);
  await person(pool, db, 3);
  const provider = partner({
    // A name and no number: the name alone is never kept.
    dest_tobi_1: { accountNumber: null },
    // Masked past its tail: can't be looked up.
    dest_ada_2: { accountNumber: `******${accountNumber(2).slice(-4)}` },
    // Another account's number: never used.
    dest_person_3: { accountNumber: accountNumber(9) },
  });
  const result = await fillBankAccountNames(db, {
    provider,
    sealing,
    log: () => {},
  });
  assert.deepEqual(
    result,
    totals({ checked: 3, failed: 3, unresolvable: 3, left: 3 }),
  );
  assert.deepEqual(
    provider.calls.filter(([what]) => what === 'resolve'),
    [],
  );
  assert.equal(await nameOf(db, TOBI), null);
  assert.equal(await nameOf(db, ADA), null);
  const tries = await rows(
    pool,
    `SELECT account_name_tries FROM payout_destinations`,
  );
  assert.ok(tries.every((row) => row.account_name_tries === 1));
});

test('a lookup that answers nothing stores nothing and counts a try', async (t) => {
  const database = await fresh(t);
  const { db } = database;
  await setPayoutDestination(db, bank(1));
  const provider = partner();
  provider.resolveBankAccount = async () => null;
  const result = await fillBankAccountNames(db, {
    provider,
    sealing,
    log: () => {},
  });
  assert.deepEqual(result, totals({ checked: 1, failed: 1, left: 1 }));
  assert.equal(await nameOf(db, TOBI), null);
});

test('failures are counted per bank and never block the others; five and it is left alone', async (t) => {
  const database = await fresh(t);
  const { pool, db } = database;
  await olderBanks(db);
  const provider = partner({ dest_tobi_1: new Error('down') });
  const first = await fillBankAccountNames(db, {
    provider,
    sealing,
    log: () => {},
  });
  assert.equal(first.filled, 1);
  assert.equal(first.failed, 1);
  assert.equal(first.left, 1);
  for (let run = 2; run <= 5; run += 1)
    await fillBankAccountNames(db, { provider, sealing, log: () => {} });
  const [tobi] = await stored(pool);
  assert.equal(tobi.account_name_tries, 5);
  provider.calls.length = 0;
  const after = await fillBankAccountNames(db, {
    provider,
    sealing,
    log: () => {},
  });
  assert.deepEqual(provider.calls, []);
  assert.equal(after.left, 0);
});

/** Another person with a bank saved before names were kept. */
async function person(pool, db, n) {
  const userId = randomUUID();
  const profileId = randomUUID();
  await pool.query(`INSERT INTO users (id, phone_e164) VALUES ($1, $2)`, [
    userId,
    `+23482100${String(n).padStart(5, '0')}`,
  ]);
  await pool.query(
    `INSERT INTO profiles (id, user_id, handle, handle_lower, display_name, page_state, plan)
     VALUES ($1, $2, $3, $3, 'Grace Nwosu', 'live', 'free')`,
    [profileId, userId, `grace${n}`],
  );
  await setPayoutDestination(db, {
    ...bank(n),
    profileId,
    destinationRef: `dest_person_${n}`,
  });
  return profileId;
}

test('batches are capped, and three rate limits together end the run without counting a try', async (t) => {
  const database = await fresh(t);
  const { pool, db } = database;
  await olderBanks(db);
  const capped = await fillBankAccountNames(db, {
    provider: partner(),
    sealing,
    maxReads: 1,
    log: () => {},
  });
  assert.equal(capped.checked, 1);
  assert.equal(capped.left, 1);
  // Another provider's banks are not this run's.
  await setPayoutDestination(db, { ...bank(7), provider: 'mock_alt' });

  await pool.query(`UPDATE payout_destinations SET account_name_sealed = NULL`);
  for (let n = 3; n <= 5; n += 1) await person(pool, db, n);
  const limited = partner(
    Object.fromEntries(
      [
        'dest_tobi_1',
        'dest_ada_2',
        'dest_person_3',
        'dest_person_4',
        'dest_person_5',
      ].map((ref) => [ref, rateLimited()]),
    ),
  );
  const logs = [];
  const result = await fillBankAccountNames(db, {
    provider: limited,
    sealing,
    log: (entry) => logs.push(entry),
  });
  assert.equal(result.checked, 3);
  assert.equal(result.filled, 0);
  assert.equal(result.left, 5);
  assert.equal(result.stopped, 'rate_limited');
  assert.ok(
    logs.some(
      (entry) =>
        entry.event === 'payout_account_name.fill_stopped' &&
        entry.reason === 'rate_limited',
    ),
  );
  const tries = await rows(
    pool,
    `SELECT account_name_tries FROM payout_destinations`,
  );
  assert.ok(tries.every((row) => row.account_name_tries === 0));
});

test('the pause comes between partner calls, the lookup included', async (t) => {
  const database = await fresh(t);
  const { db } = database;
  await olderBanks(db);
  const provider = partner();
  const order = [];
  const details = provider.payoutDestinationDetails;
  const resolve = provider.resolveBankAccount;
  provider.payoutDestinationDetails = (...args) => {
    order.push('details');
    return details(...args);
  };
  provider.resolveBankAccount = (...args) => {
    order.push('resolve');
    return resolve(...args);
  };
  await fillBankAccountNames(db, {
    provider,
    sealing,
    pauseMs: 250,
    sleep: async (ms) => {
      order.push(ms);
    },
    log: () => {},
  });
  // Two banks, two calls each: a pause before every call but the first.
  assert.deepEqual(order, [
    'details',
    250,
    'resolve',
    250,
    'details',
    250,
    'resolve',
  ]);
});

test('a bank replaced while its name was read is left to the new one', async (t) => {
  const database = await fresh(t);
  const { db } = database;
  await setPayoutDestination(db, bank(1));
  const provider = partner();
  provider.resolveBankAccount = async () => {
    // A re-add lands while the partner answers.
    await setPayoutDestination(db, bank(2));
    return { accountName: BANK_SAYS };
  };
  const result = await fillBankAccountNames(db, {
    provider,
    sealing,
    maxReads: 1,
    log: () => {},
  });
  assert.equal(result.filled, 0);
  assert.equal(await nameOf(db, TOBI), null);
});

// Review I1: a deleted account's bank rows stay current for the payouts that name them, so the
// backfill must never give them a name back.
test('a deleted account is never filled again', async (t) => {
  const database = await fresh(t);
  const { pool, db } = database;
  await setPayoutDestination(db, bank(1, { accountName: HOLDER }));
  await deleteAccount(db, { userId: DEMO_PROFILES[1].userId, sealing });
  const provider = partner();
  const result = await fillBankAccountNames(db, {
    provider,
    sealing,
    log: () => {},
  });
  assert.deepEqual(result, totals({}));
  assert.deepEqual(provider.calls, []);
  const [row] = await stored(pool);
  assert.equal(row.account_name_sealed, null);
});

test('an account deleted while its name was read gets no name', async (t) => {
  const database = await fresh(t);
  const { pool, db } = database;
  await setPayoutDestination(db, bank(1));
  const provider = partner();
  provider.resolveBankAccount = async () => {
    await deleteAccount(db, { userId: DEMO_PROFILES[1].userId, sealing });
    return { accountName: BANK_SAYS };
  };
  const result = await fillBankAccountNames(db, {
    provider,
    sealing,
    log: () => {},
  });
  assert.equal(result.filled, 0);
  const [row] = await stored(pool);
  assert.equal(row.account_name_sealed, null);
});
