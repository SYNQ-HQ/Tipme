import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createMockMailProvider } from '@tipme/mail';
import {
  applyUnsubscribe,
  deliverDueMail,
  enqueueMail,
  getNotificationPrefs,
  mailGate,
  mailSealing,
  readUnsubscribeToken,
  setNotificationPrefs,
  unsubscribeToken,
} from '../../dist/index.js';
import { useDatabase } from './helpers.mjs';

const sealing = mailSealing(Buffer.alloc(32, 7));
const TOBI_USER = '00000000-0000-7000-8000-000000007b11';
const API = 'http://localhost:4000';

async function fresh(t) {
  const database = await useDatabase(t);
  await database.fresh();
  const rows = (sql, params) =>
    database.pool.query(sql, params).then((r) => r.rows);
  return { ...database, rows };
}

const claimed = (type, category) => ({
  id: '00000000-0000-7000-8000-00000000c001',
  type,
  category,
  userId: TOBI_USER,
  to: 'tobi@example.com',
  data: {},
  pinnedProvider: null,
  expiresAt: null,
  attempts: 0,
  claimedAt: new Date(),
});

test('an unsubscribe token names its person and type, and a forged one is refused', () => {
  const token = unsubscribeToken(sealing, {
    userId: TOBI_USER,
    type: 'tip_received',
  });
  assert.deepEqual(readUnsubscribeToken(sealing, token), {
    userId: TOBI_USER,
    type: 'tip_received',
  });
  const [body] = token.split('.');
  assert.equal(
    readUnsubscribeToken(sealing, `${body}.${'0'.repeat(32)}`),
    null,
  );
  assert.equal(
    readUnsubscribeToken(mailSealing(Buffer.alloc(32, 8)), token),
    null,
  );
  assert.equal(readUnsubscribeToken(sealing, 'nonsense'), null);
  // Security mail can't be turned off, so it has no token to read.
  const security = unsubscribeToken(sealing, {
    userId: TOBI_USER,
    type: 'sign_in_code',
  });
  assert.equal(readUnsubscribeToken(sealing, security), null);
});

test('one-click unsubscribe turns off that email type', async (t) => {
  const { db } = await fresh(t);
  assert.equal(
    await applyUnsubscribe(db, { userId: TOBI_USER, type: 'tip_received' }),
    'done',
  );
  const prefs = await getNotificationPrefs(db, TOBI_USER);
  assert.equal(prefs.tipEmails, false);
  assert.equal(prefs.weeklyReports, true);
});

test('turning off engagement stops onboarding emails but not tip emails', async (t) => {
  const { db } = await fresh(t);
  const before = await getNotificationPrefs(db, TOBI_USER);
  assert.equal(before.guideEmails, true);
  await setNotificationPrefs(db, TOBI_USER, { ...before, guideEmails: false });
  const now = new Date();
  assert.equal(
    await mailGate(db, sealing, claimed('onboarding_day_1', 'engagement'), now),
    'skipped_preference',
  );
  assert.equal(
    await mailGate(db, sealing, claimed('tip_received', 'transactional'), now),
    'send',
  );
  // Types with their own switch follow it, not the guides switch.
  assert.equal(
    await mailGate(db, sealing, claimed('weekly_report', 'engagement'), now),
    'send',
  );
});

test('security and account mail carry no unsubscribe header; optional mail does', async (t) => {
  const { db } = await fresh(t);
  const sent = [];
  const provider = createMockMailProvider(async (mail) => {
    sent.push(mail);
  });
  await enqueueMail(db, sealing, {
    type: 'sign_in_code',
    to: 'tobi@example.com',
    userId: TOBI_USER,
    data: { code: '123456' },
    dedupeKey: 'sign_in_code.header',
  });
  await enqueueMail(db, sealing, {
    type: 'welcome',
    to: 'tobi@example.com',
    userId: TOBI_USER,
    data: {},
    dedupeKey: 'welcome.header',
  });
  await enqueueMail(db, sealing, {
    type: 'tip_received',
    to: 'tobi@example.com',
    userId: TOBI_USER,
    data: {
      firstName: 'Tobi',
      netMinor: '180000',
      supporterLabel: 'Ada',
      pretendPayment: true,
    },
    dedupeKey: 'tip_received.header',
  });
  await deliverDueMail(
    {
      db,
      sealing,
      providers: new Map([['mock', provider]]),
      activeProvider: async () => 'mock',
      overrideFor: async () => null,
      sender: { domain: 'mail.usetipme.xyz', name: 'TipMe' },
      webOrigin: 'http://localhost:3000',
      apiOrigin: API,
    },
    { now: new Date() },
  );
  const bySubject = (part) => sent.find((m) => m.subject.includes(part));
  // Each kind of email has its own sender on the mail domain.
  assert.deepEqual(bySubject('sign-in code').from, {
    address: 'security@mail.usetipme.xyz',
    name: 'TipMe Security',
  });
  assert.equal(
    bySubject('tip').from.address,
    'notifications@mail.usetipme.xyz',
  );
  assert.equal(bySubject('Welcome').from.address, 'hello@mail.usetipme.xyz');
  assert.deepEqual(bySubject('sign-in code').headers, {});
  assert.deepEqual(bySubject('Welcome').headers, {});
  const tip = bySubject('tip');
  assert.match(
    tip.headers['List-Unsubscribe'],
    /^<http:\/\/localhost:4000\/v1\/mail\/unsubscribe\?t=[\w.-]+>$/,
  );
  assert.equal(
    tip.headers['List-Unsubscribe-Post'],
    'List-Unsubscribe=One-Click',
  );
  assert.match(tip.text, /Email settings: http:\/\/localhost:4000\/v1\/mail/);
});

test('fix: after deletion only security mail goes, so the goodbye really is the last email', async (t) => {
  const { db, rows } = await fresh(t);
  await rows('UPDATE users SET deleted_at = now() WHERE id = $1', [TOBI_USER]);
  const now = new Date();
  assert.equal(
    await mailGate(db, sealing, claimed('tip_received', 'transactional'), now),
    'skipped_preference',
  );
  assert.equal(
    await mailGate(
      db,
      sealing,
      claimed('account_deleted_notice', 'security'),
      now,
    ),
    'send',
  );
});

test('the referral summary switch: off skips the summary, no row sends it, and it never touches tip emails', async (t) => {
  const { db, rows, pool } = await fresh(t);
  const now = new Date();
  // No mail_preferences row yet: send.
  assert.equal(
    await mailGate(db, sealing, claimed('referral_summary', 'engagement'), now),
    'send',
  );
  await pool.query(
    'INSERT INTO mail_preferences (user_id, referral_summary) VALUES ($1, false)',
    [TOBI_USER],
  );
  assert.equal(
    await mailGate(db, sealing, claimed('referral_summary', 'engagement'), now),
    'skipped_preference',
  );
  assert.equal(
    await mailGate(db, sealing, claimed('tip_received', 'transactional'), now),
    'send',
  );
  // The guides switch is a different switch: it stays on.
  assert.equal(
    (await rows('SELECT engagement FROM mail_preferences'))[0].engagement,
    true,
  );
  await pool.query(
    'UPDATE mail_preferences SET referral_summary = true WHERE user_id = $1',
    [TOBI_USER],
  );
  assert.equal(
    await mailGate(db, sealing, claimed('referral_summary', 'engagement'), now),
    'send',
  );
});

test('one-click unsubscribe from a summary turns off referral_summary only', async (t) => {
  const { db, rows } = await fresh(t);
  assert.equal(
    await applyUnsubscribe(db, { userId: TOBI_USER, type: 'referral_summary' }),
    'done',
  );
  const [row] = await rows(
    'SELECT referral_summary, engagement FROM mail_preferences WHERE user_id = $1',
    [TOBI_USER],
  );
  assert.equal(row.referral_summary, false);
  assert.equal(row.engagement, true);
  assert.equal((await getNotificationPrefs(db, TOBI_USER)).tipEmails, true);
});

test('a login with no page reads and turns off the referral summary switch; a page’s switches are left alone', async (t) => {
  const { db, rows, pool } = await fresh(t);
  // A business owner with no page: a referrer or a BRM all the same.
  const owner = randomUUID();
  await pool.query(
    `INSERT INTO users (id, email, email_verified_at) VALUES ($1, $2, now())`,
    [owner, `grace.${owner}@example.com`],
  );
  const before = await getNotificationPrefs(db, owner);
  assert.equal(before.referralSummaryEmails, true);
  // The page switches read as a new page would start; there is nothing to store them on.
  assert.deepEqual(
    {
      tipEmails: before.tipEmails,
      weeklyReports: before.weeklyReports,
      milestones: before.milestones,
      hideTipDetailsInPopups: before.hideTipDetailsInPopups,
      tipSound: before.tipSound,
    },
    {
      tipEmails: true,
      weeklyReports: true,
      milestones: true,
      hideTipDetailsInPopups: false,
      tipSound: true,
    },
  );
  const saved = await setNotificationPrefs(db, owner, {
    ...before,
    referralSummaryEmails: false,
    tipEmails: false,
  });
  assert.equal(saved.referralSummaryEmails, false);
  assert.equal(saved.tipEmails, true);
  assert.equal(
    (await getNotificationPrefs(db, owner)).referralSummaryEmails,
    false,
  );
  const [row] = await rows(
    'SELECT referral_summary, engagement, marketing FROM mail_preferences WHERE user_id = $1',
    [owner],
  );
  assert.deepEqual(row, {
    referral_summary: false,
    engagement: true,
    marketing: false,
  });
  assert.equal(
    (await rows('SELECT 1 FROM profiles WHERE user_id = $1', [owner])).length,
    0,
  );
});

test('a login with a page still saves both its page switches and the referral summary switch', async (t) => {
  const { db } = await fresh(t);
  const before = await getNotificationPrefs(db, TOBI_USER);
  await setNotificationPrefs(db, TOBI_USER, {
    ...before,
    tipEmails: false,
    tipSound: false,
    referralSummaryEmails: false,
  });
  const after = await getNotificationPrefs(db, TOBI_USER);
  assert.equal(after.tipEmails, false);
  assert.equal(after.tipSound, false);
  assert.equal(after.referralSummaryEmails, false);
  assert.equal(after.weeklyReports, before.weeklyReports);
});

// The email maker, part 1 (owner, 25 Dec 2026).
test('greetings, tips and updates: sent with no row, News off or guides off; skipped once turned off', async (t) => {
  const { db, rows, pool } = await fresh(t);
  const gate = () =>
    mailGate(db, sealing, claimed('member_update', 'engagement'), new Date());
  assert.equal(await gate(), 'send');
  await pool.query(
    'INSERT INTO mail_preferences (user_id, marketing, engagement) VALUES ($1, false, false)',
    [TOBI_USER],
  );
  assert.equal(await gate(), 'send');
  // The link in the email turns off these emails, and only these.
  assert.equal(
    await applyUnsubscribe(db, { userId: TOBI_USER, type: 'member_update' }),
    'done',
  );
  assert.equal(await gate(), 'skipped_preference');
  const [row] = await rows(
    'SELECT updates, marketing, engagement, referral_summary FROM mail_preferences WHERE user_id = $1',
    [TOBI_USER],
  );
  assert.deepEqual(row, {
    updates: false,
    marketing: false,
    engagement: false,
    referral_summary: true,
  });
  assert.equal((await getNotificationPrefs(db, TOBI_USER)).updateEmails, false);
});

test('unsubscribing from updates with no row yet leaves the guides on', async (t) => {
  const { db } = await fresh(t);
  await applyUnsubscribe(db, { userId: TOBI_USER, type: 'member_update' });
  const prefs = await getNotificationPrefs(db, TOBI_USER);
  assert.equal(prefs.updateEmails, false);
  assert.equal(prefs.guideEmails, true);
  assert.equal(prefs.newsEmails, false);
});
