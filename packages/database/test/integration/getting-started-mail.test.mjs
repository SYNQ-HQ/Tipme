import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  enqueueMail,
  mailSealing,
  queueGettingStartedMail,
  setDisplaySetting,
} from '../../dist/index.js';
import { openSecret } from '../../dist/operations/secret-box.js';
import { useDatabase } from './helpers.mjs';
import { referralWorld } from './referral-fixtures.mjs';

// The four automatic emails (owner-approved, 26 Dec 2026): each once, only when it is still true,
// and one email like this a week. Times are pinned.
const NOW = new Date('2027-01-20T09:00:00Z');
const HOUR = 3_600_000;
const ago = (days, hours = 0) =>
  new Date(NOW.getTime() - days * 24 * HOUR - hours * HOUR);
const sealing = mailSealing(Buffer.alloc(32, 7));

async function setup(t) {
  const database = await useDatabase(t);
  await database.fresh();
  const w = referralWorld(database);
  // The seeded pages and accounts are not part of these tests: long past every window.
  await w.raw(async (q) => {
    await q(`UPDATE users SET created_at = '2026-01-01'`);
    await q(
      `UPDATE profiles SET created_at = '2026-01-01', first_published_at = '2026-01-01'`,
    );
  });
  return {
    w,
    db: database.db,
    /** An account that signed up `days` ago. */
    async person(days, email = `${randomUUID().slice(0, 8)}ab@example.com`) {
      const id = await w.user({ email });
      await w.query(`UPDATE users SET created_at = $2 WHERE id = $1`, [
        id,
        ago(days),
      ]);
      return id;
    },
    /** Their page: made and online that many days ago; `online: null` is never put online. */
    async page(userId, { made = 0, online = null, name = 'Ada', handle } = {}) {
      const id = await w.profile(userId, {
        ...(handle ? { handle } : {}),
        publishedAt: online === null ? null : ago(online),
      });
      await w.query(
        `UPDATE profiles SET created_at = $2, page_state = $3, display_name = $4 WHERE id = $1`,
        [
          id,
          ago(made || online || 0),
          online === null ? 'not_live' : 'live',
          name,
        ],
      );
      return id;
    },
    visit: (handle, days = 0) =>
      w.query(
        `INSERT INTO analytics_events (id, at_minute, name, flow_id, handle)
         VALUES ($1, date_trunc('minute', $2::timestamptz), 'profile_viewed', $3, $4)`,
        [randomUUID(), ago(days, 1), randomUUID(), handle],
      ),
    run: (extra = {}) =>
      queueGettingStartedMail(database.db, sealing, {
        now: NOW,
        visitsCounted: true,
        // The pretend provider needs no account of the page's own.
        paymentProvider: 'mock',
        paymentsOpen: true,
        youCollectOn: true,
        ...extra,
      }),
    async mails(userId) {
      const rows = await w.rows(
        `SELECT type, data_sealed FROM mail_messages WHERE user_id = $1 ORDER BY created_at, type`,
        [userId],
      );
      return rows.map((r) => [
        r.type,
        JSON.parse(openSecret(sealing.key, r.data_sealed)),
      ]);
    },
  };
}
const types = async (s, id) => (await s.mails(id)).map(([type]) => type);

test('no page a day after signing up: one email with a free username, once', async (t) => {
  const s = await setup(t);
  const id = await s.person(1, 'chioma.eze94@example.com');
  assert.deepEqual(await s.run(), { queued: 1, waiting: false });
  assert.deepEqual(await s.mails(id), [
    ['start_finish_page', { username: 'chioma_eze', bankLater: true }],
  ]);
  assert.deepEqual(await s.run(), { queued: 0, waiting: false });
  // Not even once the week has passed.
  await s.run({ now: new Date(NOW.getTime() + 8 * 24 * HOUR) });
  assert.equal((await s.mails(id)).length, 1);
});

test('the username offered is free, not reserved, and not offered to two people', async (t) => {
  const s = await setup(t);
  const owner = await s.person(200);
  await s.page(owner, { online: 200, handle: 'tunde' });
  await s.w.query(
    `INSERT INTO handle_reservations (id, handle_lower, source, reason, reserved_by, reserved_at)
     VALUES ($1, 'its_tunde', 'staff', 'Test', $2, now())`,
    [randomUUID(), owner],
  );
  const one = await s.person(2, 'tunde@example.com');
  const two = await s.person(1.5, 'tunde1@example.com');
  const number = await s.person(1.2, '08031234567@example.com');
  await s.run();
  const offered = async (id) => (await s.mails(id))[0][1].username;
  assert.equal(await offered(one), 'iam_tunde');
  assert.equal(await offered(two), 'tunde_ng');
  // Falls to the business's own domain, as the address has no name in it.
  assert.equal(await offered(number), 'example');
});

test('too soon, too long ago, unconfirmed, deleted or turned off: no email', async (t) => {
  const s = await setup(t);
  const soon = await s.person(0.9);
  const old = await s.person(12);
  const off = await s.person(2);
  const noGuides = await s.person(2);
  await s.w.query(
    `INSERT INTO mail_preferences (user_id, updates, engagement)
     VALUES ($1, false, true), ($2, true, false)`,
    [off, noGuides],
  );
  const unconfirmed = await s.person(2);
  await s.w.query(`UPDATE users SET email_verified_at = NULL WHERE id = $1`, [
    unconfirmed,
  ]);
  const gone = await s.person(2);
  await s.w.query(`UPDATE users SET deleted_at = $2 WHERE id = $1`, [
    gone,
    NOW,
  ]);
  assert.equal((await s.run()).queued, 0);
  for (const id of [soon, old, off, noGuides, unconfirmed, gone])
    assert.deepEqual(await s.mails(id), []);
});

test('someone here for a business, a Giving team, TipMe’s staff or the API is not told to finish a page', async (t) => {
  const s = await setup(t);
  const owner = await s.person(2);
  const { businessId } = await s.w.business(owner);
  const manager = await s.person(2);
  await s.w.manage(businessId, manager);
  const staff = await s.person(2);
  const developer = await s.person(2);
  const giver = await s.person(2);
  await s.w.raw(async (q) => {
    await q(`INSERT INTO roles (id, name) VALUES ('test-role', 'Test role')`);
    await q(
      `INSERT INTO staff (user_id, role_id, granted_at) VALUES ($1, 'test-role', now())`,
      [staff],
    );
    await q(
      `INSERT INTO api_keys (id, public_id, user_id, name, mode, kind, secret_hash, last4, scopes)
       VALUES ($1, $3, $2, 'Test', 'test', 'secret', $4, 'abcd', '{}')`,
      [randomUUID(), developer, randomUUID(), randomBytes(32)],
    );
    await q(
      `INSERT INTO giving_admins (id, organisation_id, user_id, role) VALUES ($1, $3, $2, 'owner')`,
      [randomUUID(), giver, randomUUID()],
    );
  });
  await s.run();
  for (const [who, id] of Object.entries({
    owner,
    manager,
    staff,
    developer,
    giver,
  }))
    assert.deepEqual(await s.mails(id), [], who);
  // Removed from it since: they still came for that, not for a page.
  await s.w.raw(async (q) => {
    await q(`UPDATE business_managers SET removed_at = $1`, [NOW]);
    await q(`UPDATE giving_admins SET removed_at = $1`, [NOW]);
    await q(`UPDATE staff SET revoked_at = $1`, [NOW]);
  });
  assert.equal((await s.run()).queued, 0);
});

test('someone with an open invitation to a business or a Giving team is not told to finish a page', async (t) => {
  const s = await setup(t);
  const owner = await s.person(200);
  const { businessId } = await s.w.business(owner);
  const invite = (table, email, { expires = 1, declined = null } = {}) =>
    s.w.raw((q) =>
      q(
        table === 'business_invitations'
          ? `INSERT INTO business_invitations (id, business_id, location_id, kind, manager_role, target, email_lower, code_sha256, invited_by, expires_at, declined_at)
             VALUES ($1, $2, gen_random_uuid(), 'manager', 'location_manager', 'email', $3, 'code-' || $3, $4, $5, $6)`
          : `INSERT INTO giving_invitations (id, organisation_id, role, target, email_lower, code_sha256, invited_by, expires_at, declined_at)
             VALUES ($1, $2, 'viewer', 'email', $3, 'code-' || $3, $4, $5, $6)`,
        [randomUUID(), businessId, email, owner, ago(-expires), declined],
      ),
    );
  const business = await s.person(2, 'Bola.Business@example.com');
  await invite('business_invitations', 'bola.business@example.com');
  const giving = await s.person(2, 'grace.giving@example.com');
  await invite('giving_invitations', 'grace.giving@example.com');
  const lapsed = await s.person(2, 'lapsed.person@example.com');
  await invite('business_invitations', 'lapsed.person@example.com', {
    expires: -1,
  });
  const declined = await s.person(2, 'declined.person@example.com');
  await invite('giving_invitations', 'declined.person@example.com', {
    declined: NOW,
  });
  await s.run();
  assert.deepEqual(await s.mails(business), []);
  assert.deepEqual(await s.mails(giving), []);
  assert.deepEqual(await types(s, lapsed), ['start_finish_page']);
  assert.deepEqual(await types(s, declined), ['start_finish_page']);
});

test('the bank account can wait only where a new page would be collected for', async (t) => {
  const s = await setup(t);
  const id = await s.person(2, 'chioma.eze@example.com');
  await s.run({ youCollectOn: false });
  assert.equal((await s.mails(id))[0][1].bankLater, false);
  // New sign-ups to You collect are paused by an open reserve issue: the same as off.
  await s.w.raw((q) =>
    q(
      `INSERT INTO issues (id, dedupe_key, kind, severity, subject, summary, opened_at)
       VALUES ($1, 'test.reserve', 'collect_invariant_broken', 'money', '{}', 'Test', now())`,
      [randomUUID()],
    ),
  );
  const paused = await s.person(2, 'bola.ade@example.com');
  await s.run();
  assert.equal((await s.mails(paused))[0][1].bankLater, false);
});

test('a page that can’t take a tip is never told to ask for one, and is once it can', async (t) => {
  const s = await setup(t);
  const live = { paymentProvider: 'bachs-live', youCollectOn: false };
  const share = await s.person(5);
  const sharePage = await s.page(share, { online: 3 });
  const ideas = await s.person(10);
  const ideasPage = await s.page(ideas, { online: 8, handle: 'ideaspage' });
  await s.visit('ideaspage', 1);
  const tipped = await s.person(40);
  const tippedPage = await s.page(tipped, { online: 40 });
  await s.w.tip({ profileId: tippedPage }, ago(1.5));
  // No account at the payment partner, and TipMe collects for none of them.
  assert.equal((await s.run(live)).queued, 0);
  // Payments closed for everyone.
  assert.equal((await s.run({ paymentsOpen: false })).queued, 0);
  // Not ready people don't use up the day's places of the ones who are.
  await s.w.raw((q) =>
    q(`UPDATE profiles SET collection_mode = 'collect' WHERE id = ANY($1)`, [
      [sharePage, ideasPage, tippedPage],
    ]),
  );
  assert.equal((await s.run(live)).queued, 3);
  assert.deepEqual(await types(s, share), ['start_share_page']);
  assert.deepEqual(await types(s, ideas), ['start_first_tip_ideas']);
  assert.deepEqual(await types(s, tipped), ['start_next_tip']);
});

test('pages that can’t take a tip don’t use up the day’s limit', async (t) => {
  const s = await setup(t);
  const staffUserId = await s.person(200);
  await s.db.transaction((tx) =>
    setDisplaySetting(tx, {
      key: 'announcement_daily_limit',
      value: '1',
      reason: 'Test limit of one',
      staffUserId,
      now: NOW,
    }),
  );
  const blocked = await s.person(6);
  await s.page(blocked, { online: 3 });
  const ready = await s.person(5);
  const readyPage = await s.page(ready, { online: 3 });
  await s.w.raw((q) =>
    q(`UPDATE profiles SET collection_mode = 'collect' WHERE id = $1`, [
      readyPage,
    ]),
  );
  await s.run({ paymentProvider: 'bachs-live', youCollectOn: false });
  assert.deepEqual(await types(s, blocked), []);
  assert.deepEqual(await types(s, ready), ['start_share_page']);
});

test('a late email is dropped, not sent stale, and tried again if it is still true', async (t) => {
  const s = await setup(t);
  const id = await s.person(2);
  await s.run();
  const [{ expires_at: expires }] = await s.w.rows(
    `SELECT expires_at FROM mail_messages WHERE user_id = $1`,
    [id],
  );
  assert.equal(expires.getTime(), NOW.getTime() + HOUR);
  const status = (value, attempts) =>
    s.w.query(
      `UPDATE mail_messages SET status = $2, attempts = $3 WHERE user_id = $1`,
      [id, value, attempts],
    );
  // Tried and then expired: it may have arrived, so never again.
  await status('expired', 1);
  assert.equal((await s.run()).queued, 0);
  // Never tried: it didn't go out, and doesn't count as the week's one.
  await status('expired', 0);
  assert.equal((await s.run()).queued, 1);
  assert.equal((await s.run()).queued, 0);
  await status('expired', 0);
  assert.equal((await s.run()).queued, 1);
  await status('sent', 1);
  const later = new Date(NOW.getTime() + 7.5 * 24 * HOUR);
  assert.equal((await s.run({ now: later })).queued, 0);
  assert.equal((await s.mails(id)).length, 3);
});

test('a page made and never put online: that email, not the one for no page', async (t) => {
  const s = await setup(t);
  const id = await s.person(2);
  await s.page(id, { made: 1 });
  const fresh = await s.person(2);
  await s.page(fresh, { made: 0.5 });
  // Taken offline by its owner: they know how, and chose it.
  const offline = await s.person(30);
  const page = await s.page(offline, { made: 5, online: 5 });
  await s.w.query(`UPDATE profiles SET page_state = 'not_live' WHERE id = $1`, [
    page,
  ]);
  await s.run();
  assert.deepEqual(await s.mails(id), [['start_go_online', { name: 'Ada' }]]);
  assert.deepEqual(await s.mails(fresh), []);
  assert.deepEqual(await s.mails(offline), []);
});

test('two days online with no counted visit: share it; a visit or a tip means no email', async (t) => {
  const s = await setup(t);
  const quiet = await s.person(3);
  await s.page(quiet, { online: 2, handle: 'quietpage' });
  const seen = await s.person(3);
  await s.page(seen, { online: 2, handle: 'seenpage' });
  await s.visit('seenpage');
  const tipped = await s.person(3);
  const tippedPage = await s.page(tipped, { online: 2.5 });
  await s.w.tip({ profileId: tippedPage }, ago(0.2));
  // Visited under the username it had before.
  const renamed = await s.person(3);
  const renamedPage = await s.page(renamed, { online: 2, handle: 'newname' });
  await s.w.query(
    `INSERT INTO handle_aliases (handle_lower, profile_id) VALUES ('oldname', $1)`,
    [renamedPage],
  );
  await s.visit('oldname');
  const early = await s.person(3);
  await s.page(early, { online: 1.9 });
  await s.run();
  assert.deepEqual(await s.mails(quiet), [
    ['start_share_page', { name: 'Ada', handle: 'quietpage' }],
  ]);
  for (const id of [seen, tipped, renamed, early])
    assert.deepEqual(await s.mails(id), []);
});

test('with visit counting off nobody is told to share: no count is not no visits', async (t) => {
  const s = await setup(t);
  const id = await s.person(3);
  await s.page(id, { online: 2 });
  assert.equal((await s.run({ visitsCounted: false })).queued, 0);
  assert.equal((await s.run({ visitsCounted: true })).queued, 1);
  assert.deepEqual(await types(s, id), ['start_share_page']);
});

test('a week online with visits but no tip: ideas; with a tip, none', async (t) => {
  const s = await setup(t);
  const none = await s.person(8);
  await s.page(none, { online: 7, handle: 'visited' });
  await s.visit('visited', 1);
  const tipped = await s.person(8);
  const page = await s.page(tipped, { online: 7, handle: 'tipped1' });
  await s.visit('tipped1', 1);
  await s.w.tip({ profileId: page }, ago(0.5));
  await s.run();
  assert.deepEqual(await s.mails(none), [
    ['start_first_tip_ideas', { name: 'Ada' }],
  ]);
  assert.deepEqual(await s.mails(tipped), []);
});

test('the day after a first tip, and never for a later one or one sent back', async (t) => {
  const s = await setup(t);
  const first = await s.person(40);
  const firstPage = await s.page(first, { online: 40 });
  await s.w.tip({ profileId: firstPage }, ago(1));
  await s.w.tip({ profileId: firstPage }, ago(0.1));
  const banked = await s.person(40);
  const bankedPage = await s.page(banked, { online: 40 });
  await s.w.tip({ profileId: bankedPage }, ago(1.5));
  await s.w.bank(bankedPage, 'hash');
  const later = await s.person(40);
  const laterPage = await s.page(later, { online: 40 });
  await s.w.tip({ profileId: laterPage }, ago(30));
  await s.w.tip({ profileId: laterPage }, ago(1));
  const refunded = await s.person(40);
  const refundedPage = await s.page(refunded, { online: 40 });
  await s.w.refund(await s.w.tip({ profileId: refundedPage }, ago(1)), {
    by: first,
  });
  const failed = await s.person(40);
  const failedPage = await s.page(failed, { online: 40 });
  await s.w.tip({ profileId: failedPage }, ago(1), { status: 'FAILED' });
  const collect = await s.person(40);
  const collectPage = await s.page(collect, { online: 40 });
  await s.w.raw((q) =>
    q(`UPDATE profiles SET collection_mode = 'collect' WHERE id = ANY($1)`, [
      [collectPage, bankedPage],
    ]),
  );
  await s.w.tip({ profileId: collectPage }, ago(1));
  await s.run();
  const bank = async (id) =>
    (await s.mails(id)).map(([type, d]) => [type, d.bankSaved]);
  // A page paid straight to its own bank has one; a page TipMe collects for may not yet.
  assert.deepEqual(await bank(first), [['start_next_tip', true]]);
  assert.deepEqual(await bank(banked), [['start_next_tip', true]]);
  assert.deepEqual(await bank(collect), [['start_next_tip', false]]);
  for (const id of [later, refunded, failed])
    assert.deepEqual(await s.mails(id), []);
});

test('a suspended, hidden-by-TipMe or release-check page gets none of them', async (t) => {
  const s = await setup(t);
  const id = await s.person(10);
  const page = await s.page(id, { online: 8 });
  await s.w.raw((q) =>
    q(
      `UPDATE profiles SET status = 'suspended', suspended_reason = 'Test' WHERE id = $1`,
      [page],
    ),
  );
  const check = await s.person(10);
  const checkPage = await s.page(check, { online: 8 });
  await s.w.raw((q) =>
    q(`UPDATE profiles SET rehearsal_run_id = $2 WHERE id = $1`, [
      checkPage,
      randomUUID(),
    ]),
  );
  assert.equal((await s.run()).queued, 0);
});

test('one a week, greetings and news included: the next waits, and still goes if it is still true', async (t) => {
  const s = await setup(t);
  const id = await s.person(3);
  await s.page(id, { online: 2 });
  await enqueueMail(s.db, sealing, {
    type: 'member_update',
    to: 'ada@example.com',
    userId: id,
    data: { subject: 'Hello', preheader: '', text: 'Hello.' },
    dedupeKey: `test:${id}`,
    now: ago(1),
  });
  assert.equal((await s.run()).queued, 0);
  await s.run({ now: new Date(NOW.getTime() + 6.1 * 24 * HOUR) });
  assert.deepEqual(await types(s, id), ['member_update', 'start_share_page']);
  // Its next one waits for its own week.
  await s.run({ now: new Date(NOW.getTime() + 7 * 24 * HOUR) });
  assert.equal((await s.mails(id)).length, 2);
});

test('two at once: the earliest thing to do goes, alone', async (t) => {
  const s = await setup(t);
  const id = await s.person(10);
  await s.page(id, { online: 8 });
  assert.equal((await s.run()).queued, 1);
  assert.deepEqual(await types(s, id), ['start_share_page']);
});

test('nothing is queued while an announcement is going out, or past the day’s limit', async (t) => {
  const s = await setup(t);
  const staffUserId = await s.person(2);
  await s.person(2);
  await s.w.raw((q) =>
    q(
      `INSERT INTO announcements (id, subject, preheader, text, audience, kind, status, created_by)
       SELECT $1, 'Hello', '', 'Hello.', 'everyone', 'update', 'sending', id FROM users LIMIT 1`,
      [randomUUID()],
    ),
  );
  assert.deepEqual(await s.run(), { queued: 0, waiting: true });
  await s.w.raw((q) => q(`DELETE FROM announcements`));
  await s.db.transaction((tx) =>
    setDisplaySetting(tx, {
      key: 'announcement_daily_limit',
      value: '1',
      reason: 'Test limit of one',
      staffUserId,
      now: NOW,
    }),
  );
  assert.deepEqual(await s.run(), { queued: 1, waiting: false });
  assert.deepEqual(await s.run(), { queued: 0, waiting: false });
});

test('two runs at once mail nobody twice', async (t) => {
  const s = await setup(t);
  const id = await s.person(2);
  await Promise.all([s.run(), s.run(), s.run()]);
  assert.equal((await s.mails(id)).length, 1);
});
