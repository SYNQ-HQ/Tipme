import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  acceptCollectMove,
  archiveUnusedPaymentSetup,
  collectionModeOf,
  collectMoveFacts,
  collectMoveView,
  createQuote,
  DEMO_PROFILES,
  isArchivedAccountReference,
  mailSealing,
  offerCollectMove,
  olderAccounts,
  openIssue,
  openSecret,
  tellVerified,
  withdrawCollectMove,
} from '../../dist/index.js';
import { ADA, TOBI, useDatabase } from './helpers.mjs';

// Moving an older account to You collect (ADR-0016's amendment, board batch 50): staff offer, the person
// decides, and one transaction does it. Only accounts that never took money.

const ADA_USER = DEMO_PROFILES[0].userId;
const TOBI_USER = DEMO_PROFILES[1].userId;
const STAFF = '00000000-0000-7000-8000-00000000f00d';
const SECOND = '00000000-0000-7000-8000-00000000f00e';
const sealing = mailSealing(Buffer.alloc(32, 7));
const REASON = 'Her page stopped and she never finished her details.';
const WHERE = { provider: 'bachs', environment: 'sandbox' };
const NOW = new Date('2027-01-02T09:00:00.000Z');
const DAY = 86_400_000;
const later = (days) => new Date(NOW.getTime() + days * DAY);
const code = (wanted) => (error) => {
  assert.equal(error.code, wanted, error.stack);
  return true;
};

async function setUp(t, { status = 'RESTRICTED', charges = false } = {}) {
  const database = await useDatabase(t);
  await database.fresh();
  const { db, pool } = database;
  const q = (sql, params) => pool.query(sql, params).then(({ rows }) => rows);
  const turn = (key, on) =>
    q(
      `INSERT INTO feature_switches (key, enabled, source, changed_at, reason)
       VALUES ($1, $2, 'staff', now(), 'Set by a test')
       ON CONFLICT (key) DO UPDATE SET enabled = $2`,
      [key, on],
    );
  await turn('collect_moves', true);
  await turn('you_collect', true);
  await q('INSERT INTO users (id) VALUES ($1), ($2)', [STAFF, SECOND]);
  await q(
    `UPDATE users SET email = CASE WHEN id = $1 THEN 'ada@example.com' ELSE 'tobi@example.com' END,
            email_verified_at = now() WHERE id = ANY($2)`,
    [ADA_USER, [ADA_USER, TOBI_USER]],
  );
  const account = async ({
    profileId = ADA,
    reference = 'acct_ada',
    status: as = status,
    charges: takes = charges,
  } = {}) => {
    const id = randomUUID();
    await q(
      `INSERT INTO payment_accounts (id, profile_id, provider, environment, provider_account_reference,
              status, charges_enabled, created_at, updated_at)
       VALUES ($1, $2, 'bachs', 'sandbox', $3, $4, $5, '2026-11-20T07:00:00Z', '2026-11-20T07:00:00Z')`,
      [id, profileId, reference, as, takes],
    );
    return id;
  };
  const accountId = await account();
  const offer = (input = {}) =>
    db.transaction((tx) =>
      offerCollectMove(tx, {
        profileId: ADA,
        ...WHERE,
        staffUserId: STAFF,
        approverId: SECOND,
        requestId: null,
        reason: REASON,
        now: NOW,
        sealing,
        ...input,
      }),
    );
  const accept = (moveId, input = {}) =>
    acceptCollectMove(db, {
      userId: ADA_USER,
      moveId,
      ...WHERE,
      now: later(1),
      ...input,
    });
  const view = (now = NOW, userId = ADA_USER) =>
    collectMoveView(db, { userId, ...WHERE, now });
  const mails = async (type) =>
    (
      await q(
        'SELECT data_sealed, dedupe_key FROM mail_messages WHERE type = $1 ORDER BY created_at, id',
        [type],
      )
    ).map((row) => JSON.parse(openSecret(sealing.key, row.data_sealed)));
  const actions = async () =>
    (
      await q(
        `SELECT action FROM audit_events WHERE action LIKE 'collect_move.%' ORDER BY seq`,
      )
    ).map(({ action }) => action);
  return {
    db,
    pool,
    q,
    turn,
    account,
    accountId,
    offer,
    accept,
    view,
    mails,
    actions,
    /** A tip paid on her account once, as the reset's strict test reads it. */
    used: () =>
      q(
        `INSERT INTO unmatched_provider_events (id, provider, provider_event_id, event_type, payload_hash, payload, reason)
         VALUES (gen_random_uuid(), 'bachs', gen_random_uuid()::text, 'payment', 'hash',
                 '{"kind": "payment", "accountReference": "acct_ada"}', 'no_match')`,
      ),
  };
}

test('an offer changes nothing on the page, tells them once, and lasts 14 days', async (t) => {
  const s = await setUp(t);
  const before = await s.q('SELECT * FROM profiles WHERE id = $1', [ADA]);
  assert.deepEqual(await s.view(), { state: 'none' });
  const { moveId } = await s.offer();
  assert.deepEqual(
    await s.q('SELECT * FROM profiles WHERE id = $1', [ADA]),
    before,
  );
  assert.deepEqual(await s.view(), {
    state: 'offered',
    id: moveId,
    lastDay: '2027-01-16',
    takingTips: false,
    blocked: null,
    limits: {
      waitHours: 24,
      allowanceMinor: '5000000',
      firstWithdrawalMinor: '5000000',
      dailyMinor: '20000000',
    },
  });
  assert.deepEqual(await s.mails('collect_move_offer'), [
    { takingTips: false, lastDay: '2027-01-16' },
  ]);
  const [row] = await s.q('SELECT * FROM collect_moves');
  assert.equal(row.offered_by, STAFF);
  assert.equal(row.approved_by, SECOND);
  assert.equal(row.reason, REASON);
  assert.deepEqual(await s.actions(), ['collect_move.offered']);

  // One at a time.
  await assert.rejects(s.offer(), code('COLLECT_MOVE_OFFERED'));
  // It lapses by itself, and staff may offer again.
  const over = new Date('2027-01-16T23:00:00.000Z');
  assert.equal((await s.view(new Date(over.getTime() - 1))).state, 'offered');
  assert.deepEqual(await s.view(over), { state: 'ended' });
  await assert.rejects(
    s.accept(moveId, { now: over }),
    code('COLLECT_MOVE_ENDED'),
  );
  const again = await s.offer({ now: later(15) });
  assert.equal((await s.view(later(15))).id, again.moveId);
  assert.deepEqual(
    (await s.q('SELECT status FROM collect_moves ORDER BY created_at')).map(
      (move) => move.status,
    ),
    ['expired', 'offered'],
  );
});

test('a page taking tips today is told so, in the offer and the email', async (t) => {
  const s = await setUp(t, { status: 'ACTIVE', charges: true });
  await s.offer();
  assert.equal((await s.view()).takingTips, true);
  assert.equal((await s.mails('collect_move_offer'))[0].takingTips, true);
});

test('who can’t be offered a move', async (t) => {
  const s = await setUp(t);
  const refused = async (wanted, change, undo) => {
    await change();
    await assert.rejects(s.offer(), code(wanted), wanted);
    await undo();
  };
  for (const key of ['collect_moves', 'you_collect'])
    await refused(
      'COLLECT_MOVE_UNAVAILABLE',
      () => s.turn(key, false),
      () => s.turn(key, true),
    );
  const set = (sql) => () => s.q(sql);
  await refused(
    'PAGE_SUSPENDED',
    set(`UPDATE profiles SET status = 'suspended' WHERE handle = 'ada'`),
    set(`UPDATE profiles SET status = 'active' WHERE handle = 'ada'`),
  );
  await refused(
    'EMAIL_VERIFICATION_REQUIRED',
    set(
      `UPDATE users SET email_verified_at = NULL WHERE email = 'ada@example.com'`,
    ),
    set(
      `UPDATE users SET email_verified_at = now() WHERE email = 'ada@example.com'`,
    ),
  );
  await refused(
    'PAYMENT_SETUP_IN_PROGRESS',
    set(`UPDATE payment_accounts SET status = 'UNKNOWN'`),
    set(`UPDATE payment_accounts SET status = 'RESTRICTED'`),
  );
  // Not on an older account: on You collect already, or bound for it at the next tip.
  await refused(
    'COLLECT_MOVE_UNAVAILABLE',
    set(`UPDATE profiles SET collection_mode = 'collect' WHERE handle = 'ada'`),
    set(`UPDATE profiles SET collection_mode = NULL WHERE handle = 'ada'`),
  );
  await refused(
    'COLLECT_MOVE_UNAVAILABLE',
    set(`UPDATE payment_accounts SET status = 'ONBOARDING'`),
    set(`UPDATE payment_accounts SET status = 'RESTRICTED'`),
  );
  // New sign-ups to You collect are paused, so nobody is moved onto it either.
  const issue = await openIssue(s.db, {
    dedupeKey: 'collect_invariant_broken.NGN',
    kind: 'collect_invariant_broken',
    subject: {},
    now: NOW,
  });
  assert.ok(issue);
  await assert.rejects(s.offer(), code('COLLECT_MOVE_UNAVAILABLE'));
  await s.q(
    `UPDATE issues SET status = 'resolved', resolved_at = now(), resolved_by = 'system'
      WHERE kind = 'collect_invariant_broken'`,
  );
  // Money has been on it: part 2's, not this.
  await s.used();
  await assert.rejects(s.offer(), code('COLLECT_MOVE_HAS_TIPS'));
  assert.deepEqual(await s.q('SELECT id FROM collect_moves'), []);
  assert.deepEqual(await s.mails('collect_move_offer'), []);
});

test('taking it up retires the unused account and moves only how tips are collected', async (t) => {
  const s = await setUp(t, { status: 'ACTIVE', charges: true });
  await s.q(
    `INSERT INTO payout_destinations (id, profile_id, provider, destination_reference, bank_code, bank_name,
            account_last4, status) VALUES (gen_random_uuid(), $1, 'bachs', 'dest_ada', '058', 'Test Bank', '1234', 'usable')`,
    [ADA],
  );
  const quote = await createQuote(s.db, {
    handle: 'ada',
    tipMinor: 400_000n,
    currency: 'NGN',
    now: NOW,
  });
  const page = () =>
    s.q(
      `SELECT handle, display_name, bio, role, links, avatar_path, page_state, status, plan FROM profiles WHERE id = $1`,
      [ADA],
    );
  const before = await page();
  const { moveId } = await s.offer();
  assert.deepEqual(await s.accept(moveId), { profileId: ADA, handle: 'ada' });

  assert.equal(await collectionModeOf(s.db, ADA), 'collect');
  assert.deepEqual(await page(), before);
  assert.deepEqual(
    await s.q('SELECT id FROM payment_accounts WHERE profile_id = $1', [ADA]),
    [],
  );
  const [kept] = await s.q('SELECT * FROM payment_account_archive');
  assert.equal(kept.id, s.accountId);
  assert.equal(kept.move_id, moveId);
  assert.equal(kept.reset_id, null);
  assert.ok(
    await isArchivedAccountReference(s.db, { ...WHERE, reference: 'acct_ada' }),
  );
  const [bank] = await s.q('SELECT replaced_at FROM payout_destinations');
  assert.ok(bank.replaced_at);
  // A quote taken before can't start a payment on the old account after.
  const [old] = await s.q('SELECT expires_at FROM tip_quotes WHERE id = $1', [
    quote.quoteId,
  ]);
  assert.ok(old.expires_at <= later(1));
  assert.deepEqual(await s.view(later(1)), {
    state: 'done',
    at: later(1).toISOString(),
  });
  assert.deepEqual(await s.actions(), [
    'collect_move.offered',
    'collect_move.accepted',
  ]);
  // A second press finds it done.
  await assert.rejects(s.accept(moveId), code('COLLECT_MOVE_ENDED'));
  // Nobody on You collect is offered it again.
  await assert.rejects(
    s.offer({ now: later(20) }),
    code('COLLECT_MOVE_UNAVAILABLE'),
  );
});

test('nothing moves when it can’t be taken up', async (t) => {
  const s = await setUp(t, { status: 'ACTIVE', charges: true });
  await s.account({ profileId: TOBI, reference: 'acct_tobi' });
  const { moveId } = await s.offer();
  const still = async (note) => {
    assert.equal(await collectionModeOf(s.db, ADA), 'direct', note);
    assert.equal(
      (
        await s.q('SELECT id FROM payment_accounts WHERE profile_id = $1', [
          ADA,
        ])
      ).length,
      1,
      note,
    );
    assert.equal(
      (await s.q('SELECT status FROM collect_moves WHERE id = $1', [moveId]))[0]
        .status,
      'offered',
      note,
    );
  };
  // Somebody else's offer, and no such offer.
  await assert.rejects(
    s.accept(moveId, { userId: TOBI_USER }),
    code('COLLECT_MOVE_ENDED'),
  );
  await assert.rejects(s.accept(randomUUID()), code('COLLECT_MOVE_ENDED'));
  await still('not theirs');
  for (const key of ['collect_moves', 'you_collect']) {
    await s.turn(key, false);
    await assert.rejects(s.accept(moveId), code('COLLECT_MOVE_UNAVAILABLE'));
    await s.turn(key, true);
  }
  await still('switched off');
  // Their first tip arrived after the offer: the account has money now, so it stays.
  await s.used();
  assert.equal((await s.view()).blocked, 'COLLECT_MOVE_HAS_TIPS');
  await assert.rejects(s.accept(moveId), code('COLLECT_MOVE_HAS_TIPS'));
  await still('tipped');
});

test('a wrong bank spends a code, and the next try still goes through', async (t) => {
  const s = await setUp(t);
  const { moveId } = await s.offer();
  await s.q(
    `INSERT INTO email_codes (id, email, purpose, code_hmac, created_at, expires_at, consumed_at)
     VALUES (gen_random_uuid(), 'ada@example.com', 'payout_destination', 'hmac', $1::timestamptz,
             $1::timestamptz + interval '10 minutes', $1::timestamptz)`,
    [new Date(later(1).getTime() - 60_000)],
  );
  await s.accept(moveId);
  assert.equal(await collectionModeOf(s.db, ADA), 'collect');
});

test('two presses at once move them once', async (t) => {
  const s = await setUp(t);
  const { moveId } = await s.offer();
  const answers = await Promise.allSettled([
    s.accept(moveId),
    s.accept(moveId),
  ]);
  assert.deepEqual(answers.map(({ status }) => status).sort(), [
    'fulfilled',
    'rejected',
  ]);
  assert.equal((await s.q('SELECT id FROM payment_account_archive')).length, 1);
});

test('staff take an offer back, and the person sees it ended', async (t) => {
  const s = await setUp(t);
  const { moveId } = await s.offer();
  const back = (input = {}) =>
    withdrawCollectMove(s.db, {
      profileId: ADA,
      moveId,
      staffUserId: SECOND,
      reason: 'She asked us to wait.',
      now: later(1),
      ...input,
    });
  await assert.rejects(back({ profileId: TOBI }), code('COLLECT_MOVE_ENDED'));
  await back();
  assert.deepEqual(await s.view(later(1)), { state: 'ended' });
  await assert.rejects(s.accept(moveId), code('COLLECT_MOVE_ENDED'));
  await assert.rejects(back(), code('COLLECT_MOVE_ENDED'));
  assert.deepEqual(await s.actions(), [
    'collect_move.offered',
    'collect_move.withdrawn',
  ]);
});

test('with the switch off nothing is shown, and someone who moved stays moved', async (t) => {
  const s = await setUp(t);
  const { moveId } = await s.offer();
  await s.turn('collect_moves', false);
  assert.deepEqual(await s.view(), { state: 'none' });
  await s.turn('collect_moves', true);
  await s.accept(moveId);
  await s.turn('collect_moves', false);
  assert.equal(await collectionModeOf(s.db, ADA), 'collect');
});

test('once their bank is verified they get one email: that they have moved', async (t) => {
  const s = await setUp(t);
  const { moveId } = await s.offer();
  await s.accept(moveId);
  const tell = () =>
    s.db.transaction((tx) =>
      tellVerified(tx, { profileId: ADA, sealing, now: later(2) }),
    );
  await tell();
  await tell();
  assert.deepEqual(await s.mails('collect_move_done'), [
    { allowanceMinor: '5000000', waitHours: 24 },
  ]);
  assert.deepEqual(await s.mails('collect_verified'), []);
});

test('staff see everyone on an older account, and where each stands', async (t) => {
  const s = await setUp(t);
  await s.account({
    profileId: TOBI,
    reference: 'acct_tobi',
    status: 'ACTIVE',
    charges: true,
  });
  const list = (now = NOW) => olderAccounts(s.db, { ...WHERE, now });
  let seen = await list();
  assert.equal(seen.open, true);
  assert.equal(seen.total, 2);
  const of = (handle) => seen.rows.find((row) => row.handle === handle);
  assert.equal(of('ada').blocked, null);
  assert.equal(of('ada').takingTips, false);
  assert.equal(of('tobi').takingTips, true);

  await s.used();
  seen = await list();
  assert.equal(of('ada').blocked, 'COLLECT_MOVE_HAS_TIPS');

  const { moveId } = await s.offer({ profileId: TOBI });
  seen = await list();
  assert.deepEqual(of('tobi').offer, {
    id: moveId,
    offeredAt: NOW.toISOString(),
    lastDay: '2027-01-16',
  });
  await s.accept(moveId, { userId: TOBI_USER });
  seen = await list();
  assert.deepEqual(
    seen.rows.map((row) => row.handle),
    ['ada'],
  );
  await s.turn('collect_moves', false);
  assert.equal((await list()).open, false);
});

test('a request is pinned on the account and the last offer', async (t) => {
  const s = await setUp(t);
  const facts = () => collectMoveFacts(s.db, { profileId: ADA });
  const first = await facts();
  assert.deepEqual(first, {
    mode: null,
    accounts: [s.accountId],
    lastMoveId: null,
  });
  const { moveId } = await s.offer();
  assert.equal((await facts()).lastMoveId, moveId);
});

test('an account is retired by a reset or by a move, never by both or neither', async (t) => {
  const s = await setUp(t);
  const { moveId } = await s.offer();
  const insert = (moved, reset) =>
    s.q(
      `INSERT INTO payment_account_archive (id, profile_id, provider, environment, status, created_at, archived_at, move_id, reset_id)
       VALUES (gen_random_uuid(), $1, 'bachs', 'sandbox', 'ACTIVE', now(), now(), $2, $3)`,
      [ADA, moved, reset],
    );
  await assert.rejects(insert(null, null), /payment_account_archive_by/);
  await insert(moveId, null);
  assert.equal(typeof archiveUnusedPaymentSetup, 'function');
});
