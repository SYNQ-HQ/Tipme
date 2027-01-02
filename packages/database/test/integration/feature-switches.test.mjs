import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEMO_PROFILES,
  FEATURE_SWITCH_CACHE_MS,
  featureOn,
  featureSwitchOverview,
  invalidateFeatureSwitches,
  onFeatureSwitchReadError,
  resetFeatureSwitchMemory,
  readFeatureSwitch,
  seedFeatureSwitches,
  setFeatureSwitch,
} from '../../dist/index.js';
import { FEATURE_SWITCHES } from '@tipme/contracts';
import { useDatabase } from './helpers.mjs';

// Feature switches (owner, 14 Nov 2026): stored in admin, seeded once from the old variables.

const STAFF = DEMO_PROFILES[0].userId;
const SECOND = DEMO_PROFILES[1].userId;

async function fresh(t) {
  const database = await useDatabase(t);
  await database.fresh();
  // A process's seeds and last reads from an earlier test must not leak into this one.
  resetFeatureSwitchMemory();
  const rows = (sql, params) =>
    database.pool.query(sql, params).then((r) => r.rows);
  return { ...database, rows };
}

test('with no row and no variable, each switch reads its code default (money ones off)', async (t) => {
  const { db } = await fresh(t);
  assert.equal(await featureOn(db, 'pro_billing'), false);
  assert.equal(await featureOn(db, 'pro_auto_renew'), false);
  assert.equal(await featureOn(db, 'business'), false);
  assert.equal(await featureOn(db, 'analytics'), true);
  assert.equal(await featureOn(db, 'supporter_recognition'), true);
  assert.equal(await featureOn(db, 'page_studio'), false);
});

test('the first start writes every switch: from the old variable if set, else the default', async (t) => {
  const { db, rows } = await fresh(t);
  const result = await seedFeatureSwitches(db, {
    PRO_BILLING_ENABLED: 'true',
    ADULT_PLATFORM_LINKS: 'off',
    BUSINESS_ENABLED: '',
  });
  assert.deepEqual(result.ignored, []);
  const stored = Object.fromEntries(
    (
      await rows('SELECT key, enabled, source, reason FROM feature_switches')
    ).map((r) => [r.key, r]),
  );
  // 12 from #216, train 2's business_pro, business_signup, business_owners, campaign_pages, #221's tip_refunds, and you_collect (19 Nov 2026). business_payout_fee_absorbed (18 Nov 2026) was retired for fee waivers (spec 2026-11-23 §5). TipMe Giving's `giving` (plan 2026-11-26, Task 1) makes 19, and referral links' `referrals` and `referral_device_match` (spec 2026-12-08) make 21, and the bank-name check's `bank_name_backfill` (spec 2026-12-09) makes 22, and `giving_collect` (phase 2 slice 1) makes 23, and `dashboard_poster` (plan 2026-12-12) makes 24, and the live payments hold's `live_payments` (spec 2026-12-14) makes 25, and the public API's `developer_api` (spec 2026-12-16) makes 26, and test mode's `developer_test_mode` (step 2) makes 27, and Connect with TipMe's `oauth_apps` (step 8) makes 28, and buying Business Pro's `business_pro_billing` (22 Dec 2026) makes 29, and app fees' `developer_app_fees` (step 9, a money switch) makes 30, and the bot check's `sign_in_bot_check` (22 Dec 2026) makes 31, and TipMe's own payment page's `own_checkout` (22 Dec 2026, a money switch) makes 32, and the redesigned dashboard's `dashboard_redesign` (24 Dec 2026) makes 33, and the withdrawal PIN's `withdrawal_pin` (24 Dec 2026, a money switch) makes 34, and Business Free's limits after Business Pro's `business_free_limits` (24 Dec 2026, a money switch) makes 35, and the redesigned public pages' `public_redesign` (25 Dec 2026) makes 36, and the automatic emails' `getting_started_emails` (26 Dec 2026) makes 37, and the redesigned admin's `ops_redesign` (27 Dec 2026) makes 38.
  assert.equal(Object.keys(stored).length, FEATURE_SWITCHES.length);
  // Tips from abroad's `dollar_tips` (a money switch, off) makes 46, and the website lock's `browser_lock` (31 Dec 2026) makes 47, and what Business Pro adds, `business_pro_extras` (1 Jan 2027), makes 48, and moving older accounts, `collect_moves` (1 Jan 2027, a money switch), makes 49, and the money that follows them, `collect_move_balances` (1 Jan 2027, a money switch), makes 50.
  assert.equal(FEATURE_SWITCHES.length, 50);
  // Moving older accounts starts off everywhere until the owner turns it on (1 Jan 2027).
  assert.equal(stored.collect_moves.enabled, false);
  assert.equal(stored.collect_moves.source, 'default');
  assert.equal(stored.collect_move_balances.enabled, false);
  assert.equal(stored.collect_move_balances.source, 'default');
  // What Business Pro adds starts off everywhere until the owner turns it on (1 Jan 2027).
  assert.equal(stored.business_pro_extras.enabled, false);
  assert.equal(stored.business_pro_extras.source, 'default');
  // The website lock starts off everywhere until the owner turns it on (31 Dec 2026).
  assert.equal(stored.browser_lock.enabled, false);
  assert.equal(stored.browser_lock.source, 'default');
  assert.equal(stored.dollar_tips.enabled, false);
  // Suggesting Pro starts off everywhere until the owner turns it on (31 Dec 2026).
  assert.equal(stored.pro_suggestions.enabled, false);
  assert.equal(stored.pro_suggestions.source, 'default');
  // Selling Pro through the phones' stores starts off everywhere (owner, 28 Dec 2026).
  assert.equal(stored.pro_store_sales.enabled, false);
  assert.equal(stored.pro_store_sales.source, 'default');
  // Invites to get a tip start off everywhere (owner, 28 Dec 2026).
  assert.equal(stored.tip_invites.enabled, false);
  assert.equal(stored.tip_invites.source, 'default');
  // The redesigned admin starts off everywhere (owner, 27 Dec 2026).
  assert.equal(stored.ops_redesign.enabled, false);
  assert.equal(stored.ops_redesign.source, 'default');
  // Deleting old data starts off everywhere (owner, 27 Dec 2026).
  assert.equal(stored.delete_closed_notes.enabled, false);
  assert.equal(stored.delete_expired_records.enabled, false);
  // The automatic emails start off everywhere (owner, 26 Dec 2026).
  assert.equal(stored.getting_started_emails.enabled, false);
  // The redesigned public pages start off everywhere (25 Dec 2026).
  assert.equal(stored.public_redesign.enabled, false);
  assert.equal(stored.public_redesign.source, 'default');
  // Business Free's limits start off everywhere (owner, 24 Dec 2026).
  assert.equal(stored.business_free_limits.enabled, false);
  assert.equal(stored.business_free_limits.source, 'default');
  // The redesigned dashboard starts off everywhere (owner, 24 Dec 2026).
  assert.equal(stored.dashboard_redesign.enabled, false);
  assert.equal(stored.dashboard_redesign.source, 'default');
  // The bot check on sign-in codes starts off everywhere (owner, 22 Dec 2026).
  assert.equal(stored.sign_in_bot_check.enabled, false);
  assert.equal(stored.sign_in_bot_check.source, 'default');
  // TipMe's own payment page starts off everywhere until the owner turns it on.
  assert.equal(stored.own_checkout.enabled, false);
  assert.equal(stored.own_checkout.source, 'default');
  // And the gifts' one, a switch of its own (owner, 28 Dec 2026).
  assert.equal(stored.own_checkout_gifts.enabled, false);
  assert.equal(stored.own_checkout_gifts.source, 'default');
  // The withdrawal PIN starts off everywhere until the owner turns it on.
  assert.equal(stored.withdrawal_pin.enabled, false);
  assert.equal(stored.withdrawal_pin.source, 'default');
  // Buying Business Pro starts off everywhere until the owner turns it on.
  assert.equal(stored.business_pro_billing.enabled, false);
  assert.equal(stored.business_pro_billing.source, 'default');
  // Connect with TipMe starts off everywhere (env none) until the owner turns it on.
  assert.equal(stored.oauth_apps.enabled, false);
  assert.equal(stored.oauth_apps.source, 'default');
  assert.equal(stored.developer_app_fees.enabled, false);
  assert.equal(stored.developer_app_fees.source, 'default');
  // Seeded on (it replaced no variable), so shipping the hold changes nothing.
  assert.equal(stored.live_payments.enabled, true);
  assert.equal(stored.live_payments.source, 'default');
  for (const key of ['referrals', 'referral_device_match']) {
    assert.equal(stored[key].enabled, false, key);
    assert.equal(stored[key].source, 'default', key);
  }
  assert.equal(stored.pro_billing.enabled, true);
  assert.equal(stored.pro_billing.source, 'env');
  assert.match(stored.pro_billing.reason, /PRO_BILLING_ENABLED/);
  assert.equal(stored.adult_platform_links.enabled, false);
  assert.equal(stored.adult_platform_links.source, 'env');
  // Blank is unset, as in the .env files.
  assert.equal(stored.business.enabled, false);
  assert.equal(stored.business.source, 'default');
  assert.equal(stored.analytics.enabled, true);
  assert.equal(stored.analytics.source, 'default');
  invalidateFeatureSwitches();
  assert.equal(await featureOn(db, 'pro_billing'), true);
  assert.equal(await featureOn(db, 'adult_platform_links'), false);
  const [{ n }] = await rows(
    'SELECT count(*)::int AS n FROM feature_switch_changes',
  );
  assert.equal(n, FEATURE_SWITCHES.length);
});

test('after the first start the stored value wins; a variable still set is ignored and named', async (t) => {
  const { db, rows } = await fresh(t);
  await seedFeatureSwitches(db, { PRO_BILLING_ENABLED: 'true' });
  const again = await seedFeatureSwitches(db, {
    PRO_BILLING_ENABLED: 'false',
    SUPPORTER_RECOGNITION: 'off',
  });
  assert.deepEqual(again.written, []);
  assert.deepEqual(again.ignored.sort(), [
    'PRO_BILLING_ENABLED',
    'SUPPORTER_RECOGNITION',
  ]);
  invalidateFeatureSwitches();
  assert.equal(await featureOn(db, 'pro_billing'), true);
  assert.equal(await featureOn(db, 'supporter_recognition'), true);
  const [{ n }] = await rows(
    'SELECT count(*)::int AS n FROM feature_switch_changes',
  );
  assert.equal(n, FEATURE_SWITCHES.length, 'a later start writes no history');
});

test('a malformed old variable stops the first start, naming it', async (t) => {
  const { db } = await fresh(t);
  await assert.rejects(
    seedFeatureSwitches(db, { PRO_REFUNDS: 'true' }),
    /PRO_REFUNDS must be on or off/,
  );
});

test('two processes starting at once write each switch once', async (t) => {
  const { db, rows } = await fresh(t);
  await Promise.all([
    seedFeatureSwitches(db, { BUSINESS_ENABLED: 'true' }),
    seedFeatureSwitches(db, { BUSINESS_ENABLED: 'true' }),
    seedFeatureSwitches(db, { BUSINESS_ENABLED: 'true' }),
  ]);
  const [{ n }] = await rows(
    'SELECT count(*)::int AS n FROM feature_switch_changes',
  );
  assert.equal(n, FEATURE_SWITCHES.length);
});

test('reads are cached for under 30 seconds, and a change clears the cache', async (t) => {
  const { db, pool } = await fresh(t);
  assert.ok(FEATURE_SWITCH_CACHE_MS > 0 && FEATURE_SWITCH_CACHE_MS < 30_000);
  await seedFeatureSwitches(db, {});
  invalidateFeatureSwitches();
  const start = Date.now();
  assert.equal(await featureOn(db, 'business', { now: start }), false);
  // Written behind the cache's back: not seen until it expires or is cleared.
  await pool.query(
    `UPDATE feature_switches SET enabled = true WHERE key = 'business'`,
  );
  assert.equal(await featureOn(db, 'business', { now: start + 1000 }), false);
  assert.equal(
    await featureOn(db, 'business', {
      now: start + FEATURE_SWITCH_CACHE_MS + 1,
    }),
    true,
  );
  await pool.query(
    `UPDATE feature_switches SET enabled = false WHERE key = 'business'`,
  );
  const later = start + FEATURE_SWITCH_CACHE_MS + 2;
  assert.equal(await featureOn(db, 'business', { now: later }), true);
  invalidateFeatureSwitches();
  assert.equal(await featureOn(db, 'business', { now: later }), false);
});

test('a failed read keeps the last known value; with none, the code default', async (t) => {
  const { db } = await fresh(t);
  await seedFeatureSwitches(db, {
    PRO_BILLING_ENABLED: 'true',
    ANALYTICS_ENABLED: 'false',
  });
  invalidateFeatureSwitches();
  assert.equal(await featureOn(db, 'pro_billing'), true);
  const failures = [];
  const stop = onFeatureSwitchReadError((error) => failures.push(error));
  t.after(stop);
  const broken = {
    select() {
      throw new Error('connection refused');
    },
  };
  // The same process, its database gone: it keeps what it knew (a fake handle has none).
  invalidateFeatureSwitches();
  assert.equal(
    await featureOn(broken, 'pro_billing'),
    false,
    'never known: default',
  );
  assert.equal(
    await featureOn(broken, 'analytics'),
    true,
    'never known: default',
  );
  assert.equal(failures.length, 1, 'one failed read, shared by both');

  // Now a handle that read once, then failed.
  let fail = false;
  const flaky = {
    select: (...args) => {
      if (fail) throw new Error('connection refused');
      return db.select(...args);
    },
  };
  invalidateFeatureSwitches();
  assert.equal(await featureOn(flaky, 'pro_billing'), true);
  assert.equal(await featureOn(flaky, 'analytics'), false);
  fail = true;
  invalidateFeatureSwitches();
  assert.equal(await featureOn(flaky, 'pro_billing'), true, 'last known');
  assert.equal(await featureOn(flaky, 'analytics'), false, 'last known');
  assert.ok(failures.length >= 2);
});

test('a missing row (before the first start writes it) reads as this process’s variable', async (t) => {
  const { db, pool } = await fresh(t);
  await seedFeatureSwitches(db, { BUSINESS_ENABLED: 'true' });
  // A test reset (TRUNCATE) leaves no rows; production always has them after the first start.
  await pool.query('DELETE FROM feature_switches');
  invalidateFeatureSwitches();
  assert.equal(await featureOn(db, 'business'), true);
  assert.equal(await featureOn(db, 'pro_billing'), false);
});

test('setting a switch stores it, keeps history and audits it, and refuses no change', async (t) => {
  const { db, rows } = await fresh(t);
  await seedFeatureSwitches(db, {});
  const now = new Date();
  const result = await db.transaction((tx) =>
    setFeatureSwitch(tx, {
      key: 'pro_billing',
      on: true,
      staffUserId: STAFF,
      approvedBy: SECOND,
      reason: 'Opening Pro billing to everyone',
      now,
    }),
  );
  assert.deepEqual(result, { key: 'pro_billing', on: true, previous: false });
  const [row] = await rows(
    `SELECT enabled, source, changed_by FROM feature_switches WHERE key = 'pro_billing'`,
  );
  assert.deepEqual(row, { enabled: true, source: 'staff', changed_by: STAFF });
  const [audit] = await rows(
    `SELECT action, permission, subject_type, subject_id, reason FROM audit_events
     WHERE action = 'feature_switch.set'`,
  );
  assert.equal(audit.permission, 'switches.manage');
  assert.equal(audit.subject_type, 'feature_switch');
  assert.equal(audit.subject_id, 'pro_billing');
  assert.match(audit.reason, /Opening Pro billing/);
  assert.equal(
    await db.transaction((tx) => readFeatureSwitch(tx, 'pro_billing')),
    true,
  );
  await assert.rejects(
    db.transaction((tx) =>
      setFeatureSwitch(tx, {
        key: 'pro_billing',
        on: true,
        staffUserId: STAFF,
        approvedBy: null,
        reason: 'Opening Pro billing again',
        now,
      }),
    ),
    (error) => error.code === 'INVALID_INPUT',
  );
  await assert.rejects(
    db.transaction((tx) =>
      setFeatureSwitch(tx, {
        key: 'nope',
        on: true,
        staffUserId: STAFF,
        approvedBy: null,
        reason: 'An unknown switch here',
        now,
      }),
    ),
    (error) => error.code === 'INVALID_INPUT',
  );
  const overview = await featureSwitchOverview(db);
  const billing = overview.find((s) => s.key === 'pro_billing');
  assert.equal(billing.on, true);
  assert.equal(billing.money, true);
  assert.equal(billing.source, 'staff');
  assert.equal(billing.changedBy, STAFF);
  assert.equal(billing.envName, 'PRO_BILLING_ENABLED');
  assert.equal(billing.history.length, 2);
  assert.equal(billing.history[0].approvedBy, SECOND);
  assert.equal(billing.history[1].source, 'default');
  assert.equal(overview.length, FEATURE_SWITCHES.length);
});

test('the withdrawal PIN goes on only under the redesigned dashboard, which can’t go off under it, even two at once', async (t) => {
  const { db, rows } = await fresh(t);
  await seedFeatureSwitches(db, {});
  const set = (key, on) =>
    db.transaction((tx) =>
      setFeatureSwitch(tx, {
        key,
        on,
        staffUserId: STAFF,
        approvedBy: SECOND,
        reason: 'Checking the order of two switches',
        now: new Date(),
      }),
    );
  const code = (wanted) => (error) => error.code === wanted;
  await assert.rejects(
    set('withdrawal_pin', true),
    code('SWITCH_NEEDS_ANOTHER_ON'),
  );
  await set('dashboard_redesign', true);
  await set('withdrawal_pin', true);
  await assert.rejects(
    set('dashboard_redesign', false),
    code('SWITCH_NEEDED_BY_ANOTHER'),
  );
  await set('withdrawal_pin', false);
  // At the same moment, whichever is first wins and the other is refused.
  for (let i = 0; i < 5; i += 1) {
    const both = await Promise.allSettled([
      set('withdrawal_pin', true),
      set('dashboard_redesign', false),
    ]);
    assert.equal(both.filter((r) => r.status === 'fulfilled').length, 1);
    const on = Object.fromEntries(
      (
        await rows(
          `SELECT key, enabled FROM feature_switches WHERE key IN ('withdrawal_pin', 'dashboard_redesign')`,
        )
      ).map((r) => [r.key, r.enabled]),
    );
    assert.equal(on.withdrawal_pin, on.dashboard_redesign);
    if (on.withdrawal_pin) await set('withdrawal_pin', false);
    else await set('dashboard_redesign', true);
  }
});

// Fee waivers (spec 2026-11-23 §5): the business payout fee switch is retired. Its stored row stays
// (rows are never cleaned up by a release) and nothing reads it; its old variable seeds nothing.
test('business_payout_fee_absorbed is no longer a switch, and a stored row for it is ignored', async (t) => {
  const { db, rows } = await fresh(t);
  await rows(
    `INSERT INTO feature_switches (key, enabled, source, changed_at, reason)
     VALUES ('business_payout_fee_absorbed', true, 'staff', now(), 'Stored before the retirement')`,
  );
  const result = await seedFeatureSwitches(db, {
    BUSINESS_PAYOUT_FEE_ABSORBED: 'on',
  });
  assert.deepEqual(result.ignored, []);
  assert.ok(
    result.written.every((w) => w.key !== 'business_payout_fee_absorbed'),
  );
  const overview = await featureSwitchOverview(db);
  assert.equal(overview.length, FEATURE_SWITCHES.length);
  assert.ok(overview.every((s) => s.key !== 'business_payout_fee_absorbed'));
  await assert.rejects(
    db.transaction((tx) =>
      setFeatureSwitch(tx, {
        key: 'business_payout_fee_absorbed',
        on: false,
        staffUserId: STAFF,
        approvedBy: null,
        reason: 'Turning the retired switch off',
        now: new Date(),
      }),
    ),
    (error) => error.code === 'INVALID_INPUT',
  );
  // Every switch still reads as before: the stored row is not one of them.
  invalidateFeatureSwitches();
  assert.equal(await featureOn(db, 'pro_billing'), false);
  const [row] = await rows(
    `SELECT enabled FROM feature_switches WHERE key = 'business_payout_fee_absorbed'`,
  );
  assert.equal(row.enabled, true);
});

test('history is append-only', async (t) => {
  const { db, pool } = await fresh(t);
  await seedFeatureSwitches(db, {});
  await assert.rejects(pool.query('DELETE FROM feature_switch_changes'));
  await assert.rejects(
    pool.query('UPDATE feature_switch_changes SET enabled = true'),
  );
});

// Display settings (owner, 14 Nov 2026, #216): the pilot notice and the launch time.
test('display settings start unset, so the web keeps its old setting', async (t) => {
  const { db } = await fresh(t);
  const { readDisplaySettings } = await import('../../dist/index.js');
  assert.deepEqual(await readDisplaySettings(db), {
    pilotNotice: { set: false, on: false },
    launch: { set: false, at: null },
  });
});

test('staff set the pilot notice and the launch time; checked, stored as UTC, audited, with history', async (t) => {
  const { db, rows } = await fresh(t);
  const { readDisplaySettings, setDisplaySetting, displaySettingOverview } =
    await import('../../dist/index.js');
  const set = (key, value, reason = 'Agreed with the owner today') =>
    db.transaction((tx) =>
      setDisplaySetting(tx, {
        key,
        value,
        staffUserId: STAFF,
        reason,
        now: new Date(),
      }),
    );
  assert.deepEqual(await set('pilot_notice', 'on'), {
    key: 'pilot_notice',
    value: 'on',
    previous: null,
  });
  await set('production_launch_at', '2026-12-01T00:00:00+01:00');
  assert.deepEqual(await readDisplaySettings(db), {
    pilotNotice: { set: true, on: true },
    launch: { set: true, at: '2026-11-30T23:00:00.000Z' },
  });
  // No launch time: open now. Still "set", so the web stops reading its old setting.
  await set('production_launch_at', null);
  assert.deepEqual((await readDisplaySettings(db)).launch, {
    set: true,
    at: null,
  });
  for (const [key, value] of [
    ['pilot_notice', 'on'],
    ['pilot_notice', 'yes'],
    ['production_launch_at', 'tomorrow'],
    ['nope', 'on'],
  ])
    await assert.rejects(
      set(key, value),
      (error) => error.code === 'INVALID_INPUT',
      `${key}=${value}`,
    );
  const audits = await rows(
    `SELECT subject_id, permission FROM audit_events WHERE action = 'display_setting.set' ORDER BY created_at`,
  );
  assert.equal(audits.length, 3);
  assert.ok(audits.every((a) => a.permission === 'switches.manage'));
  const overview = await displaySettingOverview(db);
  const launch = overview.find((s) => s.key === 'production_launch_at');
  assert.equal(launch.set, true);
  assert.equal(launch.value, null);
  assert.equal(launch.envName, 'PRODUCTION_LAUNCH_AT');
  assert.equal(launch.history.length, 2);
  await assert.rejects(rows('DELETE FROM display_setting_changes'));
});

test('display settings are cached like switches, and a failed read keeps the last known, else unset', async (t) => {
  const { db, pool } = await fresh(t);
  const { displaySettingsNow, setDisplaySetting } =
    await import('../../dist/index.js');
  await db.transaction((tx) =>
    setDisplaySetting(tx, {
      key: 'pilot_notice',
      value: 'on',
      staffUserId: STAFF,
      reason: 'Pilot with real payments',
      now: new Date(),
    }),
  );
  invalidateFeatureSwitches();
  const start = Date.now();
  assert.equal(
    (await displaySettingsNow(db, { now: start })).pilotNotice.on,
    true,
  );
  await pool.query(`UPDATE display_settings SET value = 'off'`);
  assert.equal(
    (await displaySettingsNow(db, { now: start + 1000 })).pilotNotice.on,
    true,
    'cached',
  );
  invalidateFeatureSwitches();
  assert.equal(
    (await displaySettingsNow(db, { now: start + 1000 })).pilotNotice.on,
    false,
  );
  let fail = false;
  const flaky = {
    select: (...args) => {
      if (fail) throw new Error('connection refused');
      return db.select(...args);
    },
  };
  invalidateFeatureSwitches();
  assert.equal((await displaySettingsNow(flaky)).pilotNotice.set, true);
  fail = true;
  invalidateFeatureSwitches();
  assert.equal(
    (await displaySettingsNow(flaky)).pilotNotice.set,
    true,
    'last known',
  );
  const never = {
    select() {
      throw new Error('connection refused');
    },
  };
  assert.deepEqual(await displaySettingsNow(never), {
    pilotNotice: { set: false, on: false },
    launch: { set: false, at: null },
  });
});

// Live payments hold (spec 2026-12-14, owner's answers).
test('live_payments reads on with no row, is listed as a money switch that closes alone, with no variable', async (t) => {
  const { db } = await fresh(t);
  assert.equal(await featureOn(db, 'live_payments'), true);
  assert.equal(
    await db.transaction((tx) => readFeatureSwitch(tx, 'live_payments')),
    true,
  );
  await seedFeatureSwitches(db, {});
  const overview = await featureSwitchOverview(db);
  const hold = overview.find((s) => s.key === 'live_payments');
  assert.equal(hold.label, 'Live payments');
  assert.equal(hold.money, true);
  assert.equal(hold.on, true);
  assert.equal(hold.default, true, 'the value it starts at');
  assert.equal(hold.envName, null);
  assert.equal(hold.closesAlone, true);
  assert.equal(hold.notBuilt, false);
  // The redesigned public pages (25 Dec 2026): two people to turn on, though no money moves.
  const pages = overview.find((s) => s.key === 'public_redesign');
  assert.equal(pages.money, false);
  assert.equal(pages.secondPerson, true);
  assert.equal(pages.closesAlone, true);
  assert.ok(
    overview
      .filter(
        (s) =>
          ![
            'live_payments',
            'public_redesign',
            'getting_started_emails',
            'delete_closed_notes',
            'delete_expired_records',
            'tip_invites',
          ].includes(s.key),
      )
      .every((s) => !s.closesAlone && !s.secondPerson),
  );
});

test('a change can carry a note for the audit log; the switch history keeps the reason alone', async (t) => {
  const { db, rows } = await fresh(t);
  await seedFeatureSwitches(db, {});
  await db.transaction((tx) =>
    setFeatureSwitch(tx, {
      key: 'live_payments',
      on: false,
      staffUserId: STAFF,
      approvedBy: null,
      reason: 'Partner is double charging cards',
      auditNote: 'Closed by one person: closing live payments needs no second',
      now: new Date(),
    }),
  );
  const [audit] = await rows(
    `SELECT reason FROM audit_events WHERE action = 'feature_switch.set' AND subject_id = 'live_payments'`,
  );
  assert.match(audit.reason, /^Partner is double charging cards \[change:/);
  assert.match(audit.reason, /"approvedBy":null/);
  assert.match(audit.reason, /needs no second/);
  const [change] = await rows(
    `SELECT reason, approved_by FROM feature_switch_changes WHERE key = 'live_payments' AND source = 'staff'`,
  );
  assert.deepEqual(change, {
    reason: 'Partner is double charging cards',
    approved_by: null,
  });
  invalidateFeatureSwitches();
  assert.equal(await featureOn(db, 'live_payments'), false);
});

test('livePaymentsHolds lists past holds from the switch history, closed ones and one still running', async (t) => {
  const { db } = await fresh(t);
  const { livePaymentsHolds } = await import('../../dist/index.js');
  await seedFeatureSwitches(db, {}, { now: new Date('2026-12-01T00:00:00Z') });
  const flip = (on, at) =>
    db.transaction((tx) =>
      setFeatureSwitch(tx, {
        key: 'live_payments',
        on,
        staffUserId: STAFF,
        approvedBy: on ? SECOND : null,
        reason: on ? 'Partner fixed the problem' : 'Partner is double charging',
        now: new Date(at),
      }),
    );
  await flip(false, '2026-12-02T10:00:00Z');
  await flip(true, '2026-12-02T18:00:00Z');
  await flip(false, '2026-12-05T09:00:00Z');
  const now = new Date('2026-12-05T12:00:00Z');
  assert.deepEqual(
    await livePaymentsHolds(db, {
      since: new Date('2026-11-20T00:00:00Z'),
      now,
    }),
    [
      {
        from: new Date('2026-12-02T10:00:00Z'),
        to: new Date('2026-12-02T18:00:00Z'),
      },
      { from: new Date('2026-12-05T09:00:00Z'), to: now },
    ],
  );
  // A hold that began before `since` counts from `since`.
  assert.deepEqual(
    await livePaymentsHolds(db, {
      since: new Date('2026-12-02T12:00:00Z'),
      now,
    }),
    [
      {
        from: new Date('2026-12-02T12:00:00Z'),
        to: new Date('2026-12-02T18:00:00Z'),
      },
      { from: new Date('2026-12-05T09:00:00Z'), to: now },
    ],
  );
});
