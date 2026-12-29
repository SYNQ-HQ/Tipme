import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  cancelTipInvite,
  createTipInvite,
  deleteAccount,
  joinTipInvite,
  joinTipInviteAfterSignIn,
  mailSealing,
  myTipInvites,
  openTipInvite,
  purgeTipInvites,
  reportTipInvite,
  setPageState,
  setPageSuspension,
  setTipInviteEmail,
  tellReadyTipInvites,
  tipInviteBrowserHash,
  TIP_INVITE_MAX_WAITING,
} from '../../dist/index.js';
import { queuedMail } from '../../dist/test-support.js';
import { useDatabase } from './helpers.mjs';
import { referralWorld } from './referral-fixtures.mjs';

// Invites to get a tip (owner, 28 Dec 2026): limits, races, expiry, ownership, the one email and its
// deletion, reporting, and paused or closed accounts. No money moves in any of it.

const sealing = mailSealing(Buffer.alloc(32, 7));
const NOW = new Date('2026-12-28T10:00:00Z');
const after = (days) => new Date(NOW.getTime() + days * 86_400_000);
const BROWSER = { userId: null, browserHash: tipInviteBrowserHash('one') };
const OTHER = { userId: null, browserHash: tipInviteBrowserHash('two') };
const code = (value) => (error) => error.code === value;

async function setup(t) {
  const database = await useDatabase(t);
  await database.fresh();
  const w = referralWorld(database);
  const { db } = database;
  const person = async (handle, state = 'live') => {
    const userId = await w.user();
    const profileId = await w.profile(userId, { handle });
    await database.pool.query(
      `UPDATE profiles SET page_state = $2, display_name = initcap($3) WHERE id = $1`,
      [profileId, state, handle],
    );
    return {
      userId,
      profileId,
      caller: { userId, browserHash: null },
    };
  };
  const make = (caller = BROWSER, extra = {}) =>
    createTipInvite(db, {
      caller,
      recipientName: 'Tola',
      supporterName: 'Ngozi',
      amountMinor: 500_000n,
      now: NOW,
      ...extra,
    });
  const row = async (id) =>
    (await w.rows(`SELECT * FROM tip_invites WHERE id = $1`, [id]))[0];
  const join = (c, userId, extra = {}) =>
    joinTipInvite(db, sealing, {
      code: c,
      userId,
      browserHash: null,
      now: NOW,
      ...extra,
    });
  const open = (c, caller = OTHER, now = NOW) =>
    openTipInvite(db, { code: c, caller, now });
  const mine = (caller = BROWSER, now = NOW) =>
    myTipInvites(db, { caller, now });
  const email = (id, caller = BROWSER, address = 'ngozi@example.com') =>
    setTipInviteEmail(db, sealing, { caller, id, email: address, now: NOW });
  const readyMail = () =>
    w.rows(`SELECT * FROM mail_messages WHERE type = 'tip_invite_ready'`);
  return {
    database,
    db,
    w,
    person,
    make,
    row,
    join,
    open,
    mine,
    email,
    readyMail,
  };
}

test('making one: the server’s amounts and days, an unguessable code, owned by the browser', async (t) => {
  const { make, row, mine, open } = await setup(t);
  const made = await make();
  assert.match(made.code, /^[A-Za-z0-9_-]{22}$/);
  assert.equal(made.endsAt, after(14).toISOString());
  assert.equal(made.amountMinor, '500000');
  const stored = await row(made.id);
  assert.equal(stored.supporter_user_id, null);
  assert.equal(stored.browser_hash, BROWSER.browserHash);
  assert.notEqual((await make()).code, made.code);
  const list = await mine();
  assert.deepEqual(list.maker, { kind: 'browser', name: null });
  assert.deepEqual(list.rules, {
    minMinor: '200000',
    amountsMinor: ['200000', '500000', '1000000'],
    days: 14,
    maxWaiting: 10,
  });
  assert.equal(list.invites.length, 2);
  // Another browser owns none of them, and sees only the invite itself.
  assert.deepEqual((await mine(OTHER)).invites, []);
  assert.deepEqual(
    (await mine({ userId: null, browserHash: null })).invites,
    [],
  );
  assert.deepEqual(await open(made.code), {
    state: 'open',
    supporterName: 'Ngozi',
    amountMinor: '500000',
    signedIn: false,
    handle: null,
    pageLive: false,
  });
  assert.equal((await open(made.code, BROWSER)).state, 'self');
  assert.deepEqual(await open('A'.repeat(22)), { state: 'lost' });
});

test('the server checks the amount and the names again', async (t) => {
  const { make, database } = await setup(t);
  for (const amountMinor of [199_999n, 199_900n, 200_050n, 0n, -500_000n])
    await assert.rejects(
      make(BROWSER, { amountMinor }),
      code('AMOUNT_OUT_OF_RANGE'),
    );
  await assert.rejects(
    make(BROWSER, { recipientName: 'free-money.example.com' }),
    code('INVALID_INPUT'),
  );
  for (const supporterName of [null, '', '0803 123 4567'])
    await assert.rejects(
      make(BROWSER, { supporterName }),
      code('TIP_INVITE_NAME_NEEDED'),
    );
  assert.equal(await database.count('tip_invites'), 0);
});

test('someone with a page signs with the page’s name, whatever they send', async (t) => {
  const { make, person, row, mine, database } = await setup(t);
  const ngozi = await person('ngozi');
  const made = await make(ngozi.caller, { supporterName: 'The Governor' });
  assert.equal((await row(made.id)).supporter_name, 'Ngozi');
  assert.deepEqual((await mine(ngozi.caller)).maker, {
    kind: 'page',
    name: 'Ngozi',
  });
  // A page name an invite couldn't carry: the username stands in.
  await database.pool.query(
    `UPDATE profiles SET display_name = 'Call 0803 123 4567' WHERE id = $1`,
    [ngozi.profileId],
  );
  const next = await make(ngozi.caller, { supporterName: null });
  assert.equal((await row(next.id)).supporter_name, '@ngozi');
});

test('ten waiting at most, however many ask at once; one ended, used or cancelled makes room', async (t) => {
  const { make, database, db, person, join } = await setup(t);
  const results = await Promise.allSettled(
    Array.from({ length: TIP_INVITE_MAX_WAITING + 5 }, () => make()),
  );
  const made = results.filter((r) => r.status === 'fulfilled');
  assert.equal(made.length, TIP_INVITE_MAX_WAITING);
  for (const r of results.filter((r) => r.status === 'rejected'))
    assert.equal(r.reason.code, 'TIP_INVITES_FULL');
  assert.equal(await database.count('tip_invites'), TIP_INVITE_MAX_WAITING);
  // Somebody else is not held up.
  await make(OTHER);

  const [first, second, third] = made.map((r) => r.value);
  await cancelTipInvite(db, { caller: BROWSER, id: first.id, now: NOW });
  await make();
  await assert.rejects(make(), code('TIP_INVITES_FULL'));
  const tola = await person('tola');
  await join(second.code, tola.userId);
  await make();
  // Joined, but their page isn't open yet: still waiting.
  const kunle = await person('kunle', 'not_live');
  await join(third.code, kunle.userId);
  await assert.rejects(make(), code('TIP_INVITES_FULL'));
  await make(BROWSER, { now: after(14) });
});

test('two people at once: one has the invite, and the supporter is told once', async (t) => {
  const { make, person, join, open, w } = await setup(t);
  const ngozi = await person('ngozi');
  const [a, b] = [await person('tola'), await person('kunle')];
  const made = await make(ngozi.caller);
  const results = await Promise.allSettled([
    join(made.code, a.userId),
    join(made.code, b.userId),
    join(made.code, a.userId),
    join(made.code, b.userId),
  ]);
  const won = results.filter((r) => r.status === 'fulfilled');
  assert.equal(won.length, 2, 'the same person asking twice is not refused');
  assert.ok(won.every((r) => r.value.state === 'ready'));
  for (const r of results.filter((r) => r.status === 'rejected'))
    assert.equal(r.reason.code, 'TIP_INVITE_CLOSED');
  const notices = await w.rows(
    `SELECT title, body FROM notifications WHERE user_id = $1 AND kind = 'tip_invite_ready'`,
    [ngozi.userId],
  );
  assert.deepEqual(notices, [
    {
      title: 'Tola’s page is ready',
      body: 'You said you’d like to tip them ₦5,000. You can do it from their page.',
    },
  ]);
  assert.equal(
    (
      await w.rows(
        `SELECT 1 FROM outbox_events WHERE event_type = 'tip_invite.ready'`,
      )
    ).length,
    1,
  );
  const loser = results[0].status === 'fulfilled' ? b : a;
  const winner = loser === a ? b : a;
  assert.deepEqual(await open(made.code, loser.caller), { state: 'used' });
  assert.deepEqual(await open(made.code, winner.caller), {
    state: 'told',
    supporterName: 'Ngozi',
  });
});

test('nobody uses their own invite, from the account or the browser that made it', async (t) => {
  const { make, person, join, row } = await setup(t);
  const ngozi = await person('ngozi');
  const byAccount = await make(ngozi.caller);
  await assert.rejects(
    join(byAccount.code, ngozi.userId),
    code('TIP_INVITE_OWN'),
  );
  const byBrowser = await make();
  await assert.rejects(
    join(byBrowser.code, ngozi.userId, { browserHash: BROWSER.browserHash }),
    code('TIP_INVITE_OWN'),
  );
  assert.equal((await row(byBrowser.id)).joined_user_id, null);
});

test('it ends after 14 days: it can’t be opened, used, cancelled or given an email', async (t) => {
  const { make, person, join, open, mine, db } = await setup(t);
  const made = await make();
  const tola = await person('tola');
  assert.equal((await open(made.code, OTHER, after(13.9))).state, 'open');
  assert.deepEqual(await open(made.code, OTHER, after(14)), {
    state: 'ended',
    supporterName: 'Ngozi',
    days: 14,
  });
  assert.deepEqual(await open(made.code, BROWSER, after(14)), {
    state: 'self',
    invite: null,
  });
  await assert.rejects(
    join(made.code, tola.userId, { now: after(14) }),
    code('TIP_INVITE_CLOSED'),
  );
  assert.deepEqual((await mine(BROWSER, after(14))).invites, []);
  await assert.rejects(
    cancelTipInvite(db, { caller: BROWSER, id: made.id, now: after(14) }),
    code('TIP_INVITE_CLOSED'),
  );
  await assert.rejects(
    setTipInviteEmail(db, sealing, {
      caller: BROWSER,
      id: made.id,
      email: 'ngozi@example.com',
      now: after(14),
    }),
    code('TIP_INVITE_CLOSED'),
  );
});

test('only its owner cancels it or leaves an email; to anyone else it isn’t there', async (t) => {
  const { make, person, db, email, open } = await setup(t);
  const made = await make();
  const tola = await person('tola');
  for (const caller of [
    OTHER,
    tola.caller,
    { userId: null, browserHash: null },
  ]) {
    await assert.rejects(
      cancelTipInvite(db, { caller, id: made.id, now: NOW }),
      code('TIP_INVITE_NOT_FOUND'),
    );
    await assert.rejects(email(made.id, caller), code('TIP_INVITE_NOT_FOUND'));
  }
  await cancelTipInvite(db, { caller: BROWSER, id: made.id, now: NOW });
  assert.deepEqual(await open(made.code), { state: 'off' });
});

test('the email is sealed, never sent back, used for one email, then gone from the invite and the queue', async (t) => {
  const { make, email, row, mine, person, join, readyMail, db, w } =
    await setup(t);
  const made = await make();
  await email(made.id);
  const stored = await row(made.id);
  assert.ok(stored.email_sealed);
  assert.doesNotMatch(JSON.stringify(stored), /ngozi@|example\.com/);
  const list = await mine();
  assert.equal(list.invites[0].willEmail, true);
  assert.doesNotMatch(JSON.stringify(list), /@example\.com/);

  const tola = await person('tola');
  assert.deepEqual(await join(made.code, tola.userId), { state: 'ready' });
  assert.equal((await row(made.id)).email_sealed, null);
  const [mail] = await queuedMail(db, sealing, { limit: 5 });
  assert.equal(mail.type, 'tip_invite_ready');
  assert.equal(mail.to, 'ngozi@example.com');
  assert.deepEqual(mail.data, {
    name: 'Tola',
    amount: '500000',
    handle: 'tola',
  });
  const [queued, ...more] = await readyMail();
  assert.equal(more.length, 0);
  assert.equal(queued.user_id, null);

  // Not sent yet: the address is still needed.
  assert.equal((await purgeTipInvites(db, { now: NOW })).mail, 0);
  await w.rows(
    `UPDATE mail_messages SET status = 'sent', final_at = $2, rendered_sealed = 'v1.x' WHERE id = $1 RETURNING id`,
    [queued.id, NOW],
  );
  assert.equal((await purgeTipInvites(db, { now: NOW })).mail, 1);
  const [wiped] = await readyMail();
  assert.deepEqual(
    [wiped.to_sealed, wiped.data_sealed, wiped.rendered_sealed, wiped.to_hint],
    [null, null, null, ''],
  );
  assert.equal((await purgeTipInvites(db, { now: NOW })).mail, 0);
});

test('the email goes when the invite is cancelled, reported or ends, even if nobody opens it again', async (t) => {
  const { make, email, row, db, readyMail } = await setup(t);
  const [cancelled, reported, ended] = [
    await make(),
    await make(),
    await make(),
  ];
  for (const made of [cancelled, reported, ended]) await email(made.id);
  await cancelTipInvite(db, { caller: BROWSER, id: cancelled.id, now: NOW });
  await reportTipInvite(db, { code: reported.code, caller: OTHER, now: NOW });
  assert.equal((await row(cancelled.id)).email_sealed, null);
  assert.equal((await row(reported.id)).email_sealed, null);
  assert.equal((await purgeTipInvites(db, { now: after(13.9) })).emails, 0);
  assert.equal((await purgeTipInvites(db, { now: after(14) })).emails, 1);
  assert.equal((await row(ended.id)).email_sealed, null);
  assert.equal((await readyMail()).length, 0);
});

test('someone with a page can’t leave an email: their bell tells them', async (t) => {
  const { make, person, email, w } = await setup(t);
  const ngozi = await person('ngozi');
  const made = await make(ngozi.caller);
  await assert.rejects(email(made.id, ngozi.caller), code('INVALID_INPUT'));
  // An account without a page can't see the bell, so it may.
  const userId = await w.user();
  const other = await make({ userId, browserHash: null });
  await email(other.id, { userId, browserHash: null });
});

test('joined before the page is open: the supporter is told when it opens, once, and not after 14 days', async (t) => {
  const { make, person, join, open, mine, db, w, readyMail, email } =
    await setup(t);
  const made = await make();
  await email(made.id);
  const tola = await person('tola', 'not_live');
  assert.deepEqual(await open(made.code, tola.caller), {
    state: 'mine',
    supporterName: 'Ngozi',
    amountMinor: '500000',
    signedIn: true,
    handle: 'tola',
    pageLive: false,
  });
  assert.deepEqual(await join(made.code, tola.userId), { state: 'waiting' });
  assert.equal((await open(made.code, tola.caller)).state, 'joined');
  assert.deepEqual(await open(made.code), { state: 'used' });
  assert.equal((await mine()).invites[0].status, 'waiting');
  assert.deepEqual(await tellReadyTipInvites(db, sealing, { now: NOW }), {
    told: 0,
    failed: 0,
  });

  // Nothing is queued for a page nobody waits for.
  const kunle = await person('kunle', 'not_live');
  await setPageState(db, kunle.userId, 'live');
  const checks = () =>
    w.rows(
      `SELECT payload FROM outbox_events WHERE event_type = 'tip_invite.check'`,
    );
  assert.equal((await checks()).length, 0);
  // `setPageState` reads the real clock, so the invite must still be running by it.
  await w.rows(
    `UPDATE tip_invites SET ends_at = now() + interval '1 day' WHERE id = $1 RETURNING id`,
    [made.id],
  );
  await setPageState(db, tola.userId, 'live');
  assert.deepEqual((await checks())[0].payload, { profileId: tola.profileId });

  const input = { profileId: tola.profileId, now: new Date() };
  const runs = await Promise.all([
    tellReadyTipInvites(db, sealing, input),
    tellReadyTipInvites(db, sealing, { now: new Date() }),
  ]);
  assert.equal(runs[0].told + runs[1].told, 1);
  assert.equal((await readyMail()).length, 1);
  const [ready] = (await mine(BROWSER, new Date())).invites;
  assert.equal(ready.status, 'ready');
  assert.equal(ready.handle, 'tola');
  assert.deepEqual((await mine(BROWSER, after(400))).invites, []);

  const late = await make();
  const ade = await person('ade_late', 'not_live');
  await join(late.code, ade.userId);
  await w.rows(
    `UPDATE profiles SET page_state = 'live' WHERE id = $1 RETURNING id`,
    [ade.profileId],
  );
  assert.equal(
    (await tellReadyTipInvites(db, sealing, { now: after(14) })).told,
    0,
  );
});

test('after signing in: someone new has joined; someone with a page is only asked', async (t) => {
  const { make, person, w, db, row } = await setup(t);
  const made = await make();
  const fresh = await w.user();
  const input = { code: made.code, browserHash: null, now: NOW };
  assert.equal(
    await joinTipInviteAfterSignIn(db, sealing, { ...input, userId: fresh }),
    'joined',
  );
  assert.equal((await row(made.id)).joined_user_id, fresh);
  const other = await make();
  const tola = await person('tola');
  assert.equal(
    await joinTipInviteAfterSignIn(db, sealing, {
      ...input,
      code: other.code,
      userId: tola.userId,
    }),
    'confirm',
  );
  assert.equal((await row(other.id)).joined_user_id, null);
});

test('ready ones come first, and one whose page has closed again offers no page', async (t) => {
  const { make, person, join, mine, w } = await setup(t);
  const first = await make();
  const second = await make(BROWSER, { now: after(1) });
  const tola = await person('tola');
  await join(first.code, tola.userId, { now: after(1) });
  const list = (await mine(BROWSER, after(1))).invites;
  assert.deepEqual(
    list.map((i) => [i.id, i.status, i.handle]),
    [
      [first.id, 'ready', 'tola'],
      [second.id, 'waiting', null],
    ],
  );
  await w.rows(
    `UPDATE profiles SET page_state = 'not_live' WHERE id = $1 RETURNING id`,
    [tola.profileId],
  );
  assert.equal((await mine(BROWSER, after(1))).invites[0].handle, null);
});

test('“I don’t know this person” closes it and opens one issue that names nobody', async (t) => {
  const { make, person, open, join, db, w } = await setup(t);
  const ngozi = await person('ngozi');
  const made = await make(ngozi.caller);
  const report = (caller = OTHER) =>
    reportTipInvite(db, { code: made.code, caller, now: NOW });
  assert.equal(await report(ngozi.caller), 'ignored', 'not their own');
  const both = await Promise.all([report(), report()]);
  assert.deepEqual(both.sort(), ['ignored', 'reported']);
  assert.deepEqual(await open(made.code), { state: 'off' });
  await assert.rejects(
    join(made.code, (await person('tola')).userId),
    code('TIP_INVITE_CLOSED'),
  );
  const issues = await w.rows(
    `SELECT severity, subject, summary FROM issues WHERE kind = 'invite_reported'`,
  );
  assert.equal(issues.length, 1);
  assert.equal(issues[0].severity, 'account');
  assert.equal(issues[0].subject.inviteId, made.id);
  assert.equal(issues[0].subject.profileId, ngozi.profileId);
  assert.match(issues[0].summary, /sent by @ngozi/);
  assert.doesNotMatch(issues[0].summary, /Tola|₦|5,000/);

  const anonymous = await make();
  await reportTipInvite(db, { code: anonymous.code, caller: OTHER, now: NOW });
  const [second] = await w.rows(
    `SELECT summary FROM issues WHERE subject->>'inviteId' = $1`,
    [anonymous.id],
  );
  assert.match(second.summary, /sent without an account/);
});

test('a paused page can’t make, use or be told of one, and its invites are gone to others', async (t) => {
  const { make, person, open, join, mine, db, w } = await setup(t);
  const ngozi = await person('ngozi');
  const tola = await person('tola');
  const made = await make(ngozi.caller);
  const suspend = (profileId, on) =>
    setPageSuspension(db, {
      profileId,
      staffUserId: ngozi.userId,
      suspend: on,
      reason: 'Checked by the test',
      sealing,
    });
  await suspend(ngozi.profileId, true);
  assert.equal((await mine(ngozi.caller)).allowed, false);
  await assert.rejects(make(ngozi.caller), code('TIP_INVITES_NOT_ALLOWED'));
  assert.deepEqual(await open(made.code), { state: 'lost' });
  await assert.rejects(join(made.code, tola.userId), code('TIP_INVITE_CLOSED'));
  await suspend(ngozi.profileId, false);
  await suspend(tola.profileId, true);
  assert.deepEqual(await open(made.code, tola.caller), { state: 'paused' });
  await assert.rejects(
    join(made.code, tola.userId),
    code('TIP_INVITES_NOT_ALLOWED'),
  );
  assert.equal(
    (
      await w.rows(
        `SELECT 1 FROM notifications WHERE kind = 'tip_invite_ready'`,
      )
    ).length,
    0,
  );
});

test('closing an account deletes its invites and frees the ones it had only joined', async (t) => {
  const { make, person, join, row, db, open } = await setup(t);
  const ngozi = await person('ngozi');
  const tola = await person('tola', 'not_live');
  const hers = await make(ngozi.caller);
  await join(hers.code, tola.userId);
  const browsers = await make();
  await join(browsers.code, tola.userId);
  const kunle = await person('kunle');
  const used = await make();
  await join(used.code, kunle.userId);

  await deleteAccount(db, { userId: ngozi.userId, sealing });
  assert.equal(await row(hers.id), undefined);
  assert.deepEqual(await open(hers.code), { state: 'lost' });
  await deleteAccount(db, { userId: tola.userId, sealing });
  assert.equal((await row(browsers.id)).joined_user_id, null);
  assert.equal((await open(browsers.code)).state, 'open');
  await deleteAccount(db, { userId: kunle.userId, sealing });
  assert.equal(await row(used.id), undefined);
});

test('old ones are deleted: 30 days after they end, a reported one after 180 and once staff are done', async (t) => {
  const { make, db, database, w } = await setup(t);
  await make();
  const reported = await make();
  await reportTipInvite(db, { code: reported.code, caller: OTHER, now: NOW });
  assert.equal((await purgeTipInvites(db, { now: after(43) })).invites, 0);
  assert.equal((await purgeTipInvites(db, { now: after(45) })).invites, 1);
  assert.equal((await purgeTipInvites(db, { now: after(181) })).invites, 0);
  await w.rows(
    `UPDATE issues SET status = 'resolved', resolved_at = now(), resolved_by = 'system' RETURNING id`,
  );
  assert.equal((await purgeTipInvites(db, { now: after(179) })).invites, 0);
  assert.equal((await purgeTipInvites(db, { now: after(181) })).invites, 1);
  assert.equal(await database.count('tip_invites'), 0);
});

test('no referral, fee, ledger or tip row comes of an invite', async (t) => {
  const { make, person, join, database } = await setup(t);
  const tables = [
    'referral_attributions',
    'tips',
    'ledger_transactions',
    'fee_waivers',
  ];
  const before = await Promise.all(tables.map((name) => database.count(name)));
  const ngozi = await person('ngozi');
  const made = await make(ngozi.caller);
  await join(made.code, (await person('tola')).userId);
  assert.deepEqual(
    await Promise.all(tables.map((name) => database.count(name))),
    before,
  );
});
