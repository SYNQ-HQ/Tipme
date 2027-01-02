import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  FEATURE_SWITCHES,
  FEATURE_SWITCH_CATALOGUE,
  OPS_CATALOGUE,
  OPS_PERMISSIONS,
  SERIOUS_ACTIONS,
  SERIOUS_ACTION_PERMISSIONS,
  SERIOUS_ACTION_WORDS,
  featureSwitchFromEnv,
  isFeatureSwitch,
  opsFeatureSwitchSetSchema,
  signInCodeRequestSchema,
} from '../dist/index.js';

// Owner, 14 Nov 2026: switches move from the environment to admin (docs/runbooks/settings-and-switches.md).

test('the registered switches, page_studio and refund_fee_return included for their open PRs, and the train’s', () => {
  assert.deepEqual([...FEATURE_SWITCHES].sort(), [
    'adult_platform_links',
    'analytics',
    'bank_name_backfill',
    'browser_lock',
    'business',
    'business_free_limits',
    'business_owners',
    'business_pro',
    'business_pro_billing',
    'business_pro_extras',
    'business_shares',
    'business_signup',
    'campaign_pages',
    'collect_move_balances',
    'collect_moves',
    'dashboard_poster',
    'dashboard_redesign',
    'delete_closed_notes',
    'delete_expired_records',
    'developer_api',
    'developer_app_fees',
    'developer_test_mode',
    'dollar_tips',
    'getting_started_emails',
    'giving',
    'giving_collect',
    'live_payments',
    'oauth_apps',
    'ops_redesign',
    'own_checkout',
    'own_checkout_gifts',
    'page_studio',
    'phone_alerts',
    'pro_auto_renew',
    'pro_billing',
    'pro_pay_from_balance',
    'pro_refunds',
    'pro_store_sales',
    'pro_suggestions',
    'public_redesign',
    'referral_device_match',
    'referrals',
    'refund_fee_return',
    'sign_in_bot_check',
    'supporter_recognition',
    'team_tips',
    'tip_invites',
    'tip_refunds',
    'withdrawal_pin',
    'you_collect',
  ]);
  for (const key of FEATURE_SWITCHES) {
    const entry = FEATURE_SWITCH_CATALOGUE[key];
    assert.ok(entry.label.length > 2, key);
    assert.ok(entry.description.length > 10, key);
    // live_payments replaced no variable (spec 2026-12-14): it has none.
    // developer_api and developer_test_mode (spec 2026-12-16) replaced none either, nor oauth_apps,
    // nor business_pro_billing, own_checkout or sign_in_bot_check (owner, 22 Dec 2026), nor
    // dashboard_redesign and business_free_limits (owner, 24 Dec 2026), nor public_redesign (25 Dec), nor
    // ops_redesign (27 Dec), nor pro_store_sales and phone_alerts (28 Dec),
    // nor pro_suggestions and browser_lock (31 Dec), nor business_pro_extras, collect_moves and
    // collect_move_balances (1 Jan 2027).
    if (
      key === 'sign_in_bot_check' ||
      key === 'business_pro_billing' ||
      key === 'pro_store_sales' ||
      key === 'phone_alerts' ||
      key === 'live_payments' ||
      key === 'developer_api' ||
      key === 'developer_test_mode' ||
      key === 'oauth_apps' ||
      key === 'own_checkout' ||
      key === 'own_checkout_gifts' ||
      key === 'dashboard_redesign' ||
      key === 'public_redesign' ||
      key === 'ops_redesign' ||
      key === 'getting_started_emails' ||
      key === 'delete_closed_notes' ||
      key === 'delete_expired_records' ||
      key === 'tip_invites' ||
      // Tips from abroad (ADR-0018, 28 Dec 2026).
      key === 'dollar_tips' ||
      key === 'pro_suggestions' ||
      key === 'browser_lock' ||
      key === 'business_pro_extras' ||
      key === 'collect_moves' ||
      key === 'collect_move_balances' ||
      key === 'withdrawal_pin' ||
      key === 'business_free_limits' ||
      key === 'developer_app_fees'
    )
      assert.equal(entry.env, null);
    else assert.match(entry.env.name, /^[A-Z][A-Z0-9_]+$/);
  }
});

test('money switches are exactly the owner’s list (and team tips), and none defaults to on', () => {
  const money = FEATURE_SWITCHES.filter(
    (key) => FEATURE_SWITCH_CATALOGUE[key].money,
  ).sort();
  assert.deepEqual(money, [
    'business_free_limits',
    'business_pro_billing',
    'business_shares',
    // Moving older accounts to You collect, and the balance that goes with them (1 Jan 2027).
    'collect_move_balances',
    'collect_moves',
    // Public API step 9: apps' own fee on tips.
    'developer_app_fees',
    // Tips from abroad (ADR-0018).
    'dollar_tips',
    'giving',
    'giving_collect',
    'live_payments',
    'own_checkout',
    'own_checkout_gifts',
    'pro_auto_renew',
    'pro_billing',
    'pro_pay_from_balance',
    'pro_refunds',
    'pro_store_sales',
    'refund_fee_return',
    'team_tips',
    'tip_refunds',
    'withdrawal_pin',
    'you_collect',
  ]);
  for (const key of money)
    assert.equal(FEATURE_SWITCH_CATALOGUE[key].default, false, key);
});

test('referral switches are not money switches and default off', () => {
  for (const key of ['referrals', 'referral_device_match']) {
    assert.equal(FEATURE_SWITCH_CATALOGUE[key].money, false, key);
    assert.equal(FEATURE_SWITCH_CATALOGUE[key].default, false, key);
  }
  assert.equal(FEATURE_SWITCH_CATALOGUE.referrals.env.name, 'REFERRALS');
  assert.equal(
    FEATURE_SWITCH_CATALOGUE.referral_device_match.env.name,
    'REFERRAL_DEVICE_MATCH',
  );
});

// You collect bank-name check (spec 2026-12-09): the backfill only reads what is stored and opens
// reviews, so it is not a money switch, and it starts off.
test('bank_name_backfill is a non-money switch that defaults off', () => {
  const entry = FEATURE_SWITCH_CATALOGUE.bank_name_backfill;
  assert.equal(entry.label, 'Check existing You collect bank names');
  assert.equal(entry.money, false);
  assert.equal(entry.default, false);
  assert.equal(entry.env.name, 'BANK_NAME_BACKFILL');
  assert.ok(entry.description.length > 20);
  // Final review M8: backfilled people may not be verified yet.
  assert.doesNotMatch(entry.description, /verified/);
  assert.match(entry.description, /their legal names/);
});

test('defaults are today’s code defaults', () => {
  const on = FEATURE_SWITCHES.filter(
    (key) => FEATURE_SWITCH_CATALOGUE[key].default,
  ).sort();
  assert.deepEqual(on, [
    'adult_platform_links',
    'analytics',
    'supporter_recognition',
  ]);
});

test('an old variable is read in its own words; unset or blank is no value; anything else throws', () => {
  assert.equal(
    featureSwitchFromEnv('pro_billing', { PRO_BILLING_ENABLED: 'true' }),
    true,
  );
  assert.equal(
    featureSwitchFromEnv('pro_billing', { PRO_BILLING_ENABLED: 'false' }),
    false,
  );
  assert.equal(
    featureSwitchFromEnv('pro_refunds', { PRO_REFUNDS: 'on' }),
    true,
  );
  assert.equal(
    featureSwitchFromEnv('pro_refunds', { PRO_REFUNDS: 'off' }),
    false,
  );
  assert.equal(
    featureSwitchFromEnv('adult_platform_links', {
      ADULT_PLATFORM_LINKS: 'off',
    }),
    false,
  );
  assert.equal(
    featureSwitchFromEnv('page_studio', { PAGE_STUDIO_ENABLED: 'true' }),
    true,
  );
  assert.equal(featureSwitchFromEnv('pro_billing', {}), undefined);
  assert.equal(
    featureSwitchFromEnv('pro_billing', { PRO_BILLING_ENABLED: '' }),
    undefined,
  );
  assert.throws(
    () => featureSwitchFromEnv('pro_billing', { PRO_BILLING_ENABLED: 'on' }),
    /PRO_BILLING_ENABLED/,
  );
  assert.throws(
    () => featureSwitchFromEnv('pro_refunds', { PRO_REFUNDS: 'true' }),
    /PRO_REFUNDS/,
  );
});

test('isFeatureSwitch knows only registered keys', () => {
  assert.equal(isFeatureSwitch('page_studio'), true);
  assert.equal(isFeatureSwitch('toString'), false);
  assert.equal(isFeatureSwitch('PAGE_STUDIO_ENABLED'), false);
});

test('switches.manage is a sensitive settings permission; feature_switch.set maps to it', () => {
  assert.ok(OPS_PERMISSIONS.includes('switches.manage'));
  assert.equal(OPS_CATALOGUE['switches.manage'].sensitive, true);
  assert.equal(OPS_CATALOGUE['switches.manage'].group, 'settings');
  assert.ok(SERIOUS_ACTIONS.includes('feature_switch.set'));
  assert.equal(
    SERIOUS_ACTION_PERMISSIONS['feature_switch.set'],
    'switches.manage',
  );
  assert.match(SERIOUS_ACTION_WORDS['feature_switch.set'], /switch/i);
  // Not every one moves money (public_redesign).
  assert.doesNotMatch(SERIOUS_ACTION_WORDS['feature_switch.set'], /money/i);
});

test('a change says on or off, with a reason of at least 10 characters', () => {
  assert.equal(
    opsFeatureSwitchSetSchema.safeParse({
      on: true,
      reason: 'Opening Pro to everyone',
    }).success,
    true,
  );
  assert.equal(
    opsFeatureSwitchSetSchema.safeParse({ on: true, reason: 'short' }).success,
    false,
  );
  assert.equal(
    opsFeatureSwitchSetSchema.safeParse({
      on: 'true',
      reason: 'Opening Pro to everyone',
    }).success,
    false,
  );
  assert.equal(
    opsFeatureSwitchSetSchema.safeParse({
      on: true,
      reason: 'Opening Pro to everyone',
      extra: 1,
    }).success,
    false,
  );
});

// Display settings (owner, 14 Nov 2026, #216): the pilot notice and the launch time, set in admin
// instead of the web app's Vercel settings. Non-money: a reason and a fresh code.
test('the display settings are the pilot notice and the launch time, each naming its old setting', async () => {
  const { DISPLAY_SETTINGS, DISPLAY_SETTING_CATALOGUE } =
    await import('../dist/index.js');
  assert.deepEqual(
    [...DISPLAY_SETTINGS],
    ['pilot_notice', 'production_launch_at', 'announcement_daily_limit'],
  );
  assert.equal(DISPLAY_SETTING_CATALOGUE.pilot_notice.envName, 'PILOT_NOTICE');
  assert.equal(
    DISPLAY_SETTING_CATALOGUE.production_launch_at.envName,
    'PRODUCTION_LAUNCH_AT',
  );
  for (const key of ['pilot_notice', 'production_launch_at'])
    assert.equal(DISPLAY_SETTING_CATALOGUE[key].group, 'web');
});

// The announcements daily limit (owner, 15 Nov 2026) is kept with the display settings, in its own
// "Limits" group: a whole number from 1 to 100,000, 300 while unset. It replaced no variable.
test('the announcements daily limit is a whole number from 1 to 100,000, 300 while unset', async () => {
  const {
    ANNOUNCEMENT_DAILY_LIMIT,
    DISPLAY_SETTING_CATALOGUE,
    announcementDailyLimitOf,
    checkedDisplayValue,
  } = await import('../dist/index.js');
  const entry = DISPLAY_SETTING_CATALOGUE.announcement_daily_limit;
  assert.equal(entry.kind, 'count');
  assert.equal(entry.group, 'limits');
  assert.equal(entry.envName, null);
  assert.deepEqual(ANNOUNCEMENT_DAILY_LIMIT, {
    default: 300,
    min: 1,
    max: 100_000,
  });
  assert.equal(checkedDisplayValue('announcement_daily_limit', '1'), '1');
  assert.equal(
    checkedDisplayValue('announcement_daily_limit', '100000'),
    '100000',
  );
  assert.equal(checkedDisplayValue('announcement_daily_limit', '0300'), '300');
  for (const bad of [null, '0', '100001', '-1', '2.5', '1e3', ' 5', 'many'])
    assert.throws(
      () => checkedDisplayValue('announcement_daily_limit', bad),
      String(bad),
    );
  assert.equal(announcementDailyLimitOf(undefined), 300);
  assert.equal(announcementDailyLimitOf(null), 300);
  assert.equal(announcementDailyLimitOf('nonsense'), 300);
  assert.equal(announcementDailyLimitOf('0'), 300);
  assert.equal(announcementDailyLimitOf('1200'), 1200);
});

test('a display value is checked: on or off for the notice; an exact instant, or none, for the launch', async () => {
  const { checkedDisplayValue, opsDisplaySettingSetSchema } =
    await import('../dist/index.js');
  assert.equal(checkedDisplayValue('pilot_notice', 'on'), 'on');
  assert.equal(checkedDisplayValue('pilot_notice', 'off'), 'off');
  assert.throws(() => checkedDisplayValue('pilot_notice', null));
  assert.throws(() => checkedDisplayValue('pilot_notice', 'true'));
  // Stored as UTC, whatever offset was given; none means open now.
  assert.equal(
    checkedDisplayValue('production_launch_at', '2026-10-27T00:00:00+01:00'),
    '2026-10-26T23:00:00.000Z',
  );
  assert.equal(checkedDisplayValue('production_launch_at', null), null);
  for (const bad of [
    '',
    '2026-10-27T00:00:00',
    'tomorrow',
    '2026-02-30T00:00:00Z',
  ])
    assert.throws(() => checkedDisplayValue('production_launch_at', bad));
  assert.throws(() => checkedDisplayValue('nope', 'on'));
  assert.equal(
    opsDisplaySettingSetSchema.safeParse({
      value: null,
      reason: 'Opening the site now',
    }).success,
    true,
  );
  assert.equal(
    opsDisplaySettingSetSchema.safeParse({ value: 'on', reason: 'short' })
      .success,
    false,
  );
});

test('the launch parser moved here and refuses anything but an exact instant, naming the old setting', async () => {
  const { parseProductionLaunchAt } = await import('../dist/index.js');
  assert.equal(parseProductionLaunchAt(undefined), null);
  assert.equal(
    parseProductionLaunchAt('2026-10-26T23:00:00Z'),
    Date.parse('2026-10-26T23:00:00Z'),
  );
  assert.throws(
    () => parseProductionLaunchAt('2026-10-27T00:00:00'),
    /PRODUCTION_LAUNCH_AT/,
  );
});

// Train 2 (owner, 14 Nov 2026: fewer environment variables): Business Pro's variable became a switch.
test('business_pro is a non-money switch, off by default, seeded from BUSINESS_PRO_ENABLED', () => {
  const entry = FEATURE_SWITCH_CATALOGUE.business_pro;
  assert.equal(entry.money, false);
  assert.equal(entry.default, false);
  assert.equal(entry.env.name, 'BUSINESS_PRO_ENABLED');
  assert.equal(
    featureSwitchFromEnv('business_pro', { BUSINESS_PRO_ENABLED: 'true' }),
    true,
  );
});

test('business_signup and business_owners are non-money switches, off by default, seeded from their variables', () => {
  for (const [key, name] of [
    ['business_signup', 'BUSINESS_SIGNUP_ENABLED'],
    ['business_owners', 'BUSINESS_OWNERS_ENABLED'],
  ]) {
    const entry = FEATURE_SWITCH_CATALOGUE[key];
    assert.equal(entry.money, false, key);
    assert.equal(entry.default, false, key);
    assert.equal(entry.env.name, name);
  }
});

test('campaign_pages is a non-money switch, off by default, seeded from CAMPAIGN_PAGES_ENABLED (#220)', () => {
  const entry = FEATURE_SWITCH_CATALOGUE.campaign_pages;
  assert.equal(entry.money, false);
  assert.equal(entry.default, false);
  assert.equal(entry.env.name, 'CAMPAIGN_PAGES_ENABLED');
});

// Owner, 14 Nov 2026: the switch only records a final refund at once (instead of two staff). A
// chargeback always returns TipMe's fee, with no switch, so the words never mention one or a fee.
// Staff read these words.
test('refund_fee_return says only what it does: final refunds recorded without two staff', () => {
  const entry = FEATURE_SWITCH_CATALOGUE.refund_fee_return;
  assert.equal(entry.money, true);
  assert.equal(entry.default, false);
  assert.equal(entry.env.name, 'REFUND_FEE_RETURN');
  assert.equal(entry.label, 'Record final refunds at once');
  assert.match(entry.description, /without two staff/);
  assert.doesNotMatch(entry.description, /chargeback|dispute|fee/i);
});

// #221 (owner, 14 Nov 2026: fewer variables): staff tip refunds move money, so a money switch.
test('tip_refunds is a money switch, off by default, seeded from TIP_REFUNDS (on/off)', () => {
  const entry = FEATURE_SWITCH_CATALOGUE.tip_refunds;
  assert.equal(entry.money, true);
  assert.equal(entry.default, false);
  assert.equal(entry.env.name, 'TIP_REFUNDS');
  assert.equal(
    featureSwitchFromEnv('tip_refunds', { TIP_REFUNDS: 'on' }),
    true,
  );
  assert.match(entry.description, /minus TipMe’s fee/);
});

// 16 Nov 2026: a switch with nothing built behind it stays registered (stored rows and old variables
// stay valid) but is marked, so admin can't offer turning it on and the API refuses it.
test('team_tips and business_owners are marked not built; every other switch is built (developer_app_fees since 21 Dec 2026)', async () => {
  const { featureSwitchBuilt } = await import('../dist/index.js');
  const notBuilt = FEATURE_SWITCHES.filter((key) => !featureSwitchBuilt(key));
  assert.deepEqual(notBuilt.sort(), ['business_owners', 'team_tips']);
  for (const key of notBuilt) {
    assert.equal(FEATURE_SWITCH_CATALOGUE[key].notBuilt, true, key);
    assert.equal(FEATURE_SWITCH_CATALOGUE[key].default, false, key);
    // The mark says it, not the words staff read beside it.
    assert.doesNotMatch(
      FEATURE_SWITCH_CATALOGUE[key].description,
      /not built/i,
      key,
    );
  }
  assert.ok(isFeatureSwitch('team_tips'));
  assert.ok(isFeatureSwitch('business_owners'));
});

// Fee waivers (spec 2026-11-23 §5): the business withdrawal fee is the `business`/`withdrawal` fee
// waiver rule now (its migration carried the switch's value over), so the switch is retired. A stored
// row or an old variable for it is no longer a switch anyone reads.
test('business_payout_fee_absorbed is no longer a switch, and its old variable is not read', () => {
  assert.equal(isFeatureSwitch('business_payout_fee_absorbed'), false);
  assert.equal(
    'business_payout_fee_absorbed' in FEATURE_SWITCH_CATALOGUE,
    false,
  );
  for (const key of FEATURE_SWITCHES)
    assert.notEqual(
      FEATURE_SWITCH_CATALOGUE[key].env?.name,
      'BUSINESS_PAYOUT_FEE_ABSORBED',
      key,
    );
});

// You collect (ADR-0016, proposed; plan Tasks 3 and 16): registered by Task 3 with nothing behind it;
// Task 16 removed the mark once the flow was built. It stays a money switch, off by default, so
// production stays off until the owner turns it on (with a second person).
test('you_collect is a money switch, off by default, and staff can turn it on', async () => {
  const { featureSwitchBuilt } = await import('../dist/index.js');
  const entry = FEATURE_SWITCH_CATALOGUE.you_collect;
  assert.equal(entry.money, true);
  assert.equal(entry.default, false);
  assert.equal(entry.notBuilt, undefined);
  assert.equal(featureSwitchBuilt('you_collect'), true);
  assert.equal(entry.label, 'You collect for new recipients');
  assert.equal(
    entry.description,
    'New sign-ups take tips through TipMe and add bank details when they first withdraw. Off, nobody new is put on it; recipients already on it keep it.',
  );
  assert.deepEqual(entry.env, { name: 'YOU_COLLECT', on: 'on', off: 'off' });
  assert.equal(
    featureSwitchFromEnv('you_collect', { YOU_COLLECT: 'on' }),
    true,
  );
  // Users never see the partner's name, and staff read no wallet or custody words here.
  assert.doesNotMatch(entry.description, /bachs|wallet|protected|insured/i);
});

// TipMe Giving phase 2 slice 1 (Task 2): organisations on You collect take gifts through TipMe's account.
// Task 7 removed the not-built mark (C7) once a confirmed gift is booked.
test('giving_collect is a money switch, off by default, and built', async () => {
  const { featureSwitchBuilt } = await import('../dist/index.js');
  const entry = FEATURE_SWITCH_CATALOGUE.giving_collect;
  assert.equal(entry.money, true);
  assert.equal(entry.default, false);
  assert.equal(entry.env.name, 'GIVING_COLLECT');
  assert.equal(entry.notBuilt, undefined);
  assert.equal(featureSwitchBuilt('giving_collect'), true);
  assert.equal(entry.label, 'You collect for Giving');
  assert.doesNotMatch(entry.description, /bachs/i);
});

// Live payments hold (spec 2026-12-14, owner's answers): an emergency stop for all new money in. A
// money switch; seeded on so shipping changes nothing, but closed when nothing can be read; off is
// one person, on needs a second.
test('live_payments is a money switch, seeded on, closed by default, with no variable', async () => {
  const { featureSwitchBuilt, featureSwitchSeed, featureSwitchSeedsFrom } =
    await import('../dist/index.js');
  const entry = FEATURE_SWITCH_CATALOGUE.live_payments;
  assert.equal(entry.label, 'Live payments');
  assert.equal(
    entry.description,
    'Checkout for tips, Pro and Giving. Off closes every new payment at once; payments already started still finish.',
  );
  assert.equal(entry.money, true);
  assert.equal(entry.default, false, 'a failed read closes checkout');
  assert.equal(entry.seed, true);
  assert.equal(featureSwitchSeed('live_payments'), true);
  assert.equal(entry.closesAlone, true);
  assert.equal(entry.env, null);
  assert.equal(featureSwitchBuilt('live_payments'), true);
  assert.equal(featureSwitchFromEnv('live_payments', {}), undefined);
  assert.deepEqual(featureSwitchSeedsFrom({ LIVE_PAYMENTS: 'off' }), {});
  assert.doesNotMatch(entry.description, /bachs/i);
});

test('only live_payments, public_redesign, getting_started_emails, tip_invites and the two deletion switches close alone, and every switch but live_payments seeds at its default', async () => {
  const { featureSwitchSeed } = await import('../dist/index.js');
  for (const key of FEATURE_SWITCHES) {
    if (key === 'live_payments') continue;
    if (
      ![
        'public_redesign',
        'getting_started_emails',
        'delete_closed_notes',
        'delete_expired_records',
        'tip_invites',
      ].includes(key)
    )
      assert.equal(FEATURE_SWITCH_CATALOGUE[key].closesAlone, undefined, key);
    assert.equal(
      featureSwitchSeed(key),
      FEATURE_SWITCH_CATALOGUE[key].default,
      key,
    );
  }
});

// Cloudflare Turnstile on sign-in codes (owner, 22 Dec 2026).
test('sign_in_bot_check is a non-money switch that defaults off', () => {
  const entry = FEATURE_SWITCH_CATALOGUE.sign_in_bot_check;
  assert.equal(entry.label, 'Bot check on sign-in codes');
  assert.equal(entry.money, false);
  assert.equal(entry.default, false);
  assert.equal(entry.seed, undefined);
});

test('a code request may carry one check token, within Cloudflare’s 2,048 characters', () => {
  for (const who of [{ email: 'ada@example.com' }, { phone: '08030000000' }]) {
    assert.ok(signInCodeRequestSchema.safeParse(who).success);
    assert.ok(
      signInCodeRequestSchema.safeParse({
        ...who,
        checkToken: 'x'.repeat(2048),
      }).success,
    );
    for (const checkToken of ['', 'x'.repeat(2049), 7])
      assert.ok(
        !signInCodeRequestSchema.safeParse({ ...who, checkToken }).success,
      );
  }
});

// Paying on TipMe's own page (spec 2026-12-22-own-checkout-design).
test('own_checkout is a money switch, off by default, with no variable, and never names the partner', () => {
  const entry = FEATURE_SWITCH_CATALOGUE.own_checkout;
  assert.equal(entry.label, 'Paying on TipMe’s own page');
  assert.equal(entry.money, true);
  assert.equal(entry.default, false);
  assert.equal(entry.env, null);
  // The page is built (step 2), so staff can turn it on, with two people as for any money switch.
  assert.equal(entry.notBuilt, undefined);
  assert.match(entry.description, /already opened/);
  assert.doesNotMatch(entry.description, /bachs/i);
});

// The same for gifts (owner, 28 Dec 2026): a switch of its own, so tips can settle there first.
test('own_checkout_gifts is a money switch, off by default, with no variable, and says which gifts', () => {
  const entry = FEATURE_SWITCH_CATALOGUE.own_checkout_gifts;
  assert.equal(entry.label, 'Paying a gift on TipMe’s own page');
  assert.equal(entry.money, true);
  assert.equal(entry.default, false);
  assert.equal(entry.env, null);
  assert.equal(entry.notBuilt, undefined);
  assert.equal(
    entry.closesAlone,
    FEATURE_SWITCH_CATALOGUE.own_checkout.closesAlone,
  );
  assert.match(entry.description, /Gifts that TipMe collects/);
  assert.match(entry.description, /already opened/);
  assert.doesNotMatch(entry.description, /bachs/i);
});

// The redesigned dashboard (owner, 24 Dec 2026: "the new screens should be under a new flag too").
test('dashboard_redesign is a non-money switch of its own, off by default, with no variable', () => {
  const entry = FEATURE_SWITCH_CATALOGUE.dashboard_redesign;
  assert.equal(entry.label, 'Redesigned dashboard');
  assert.equal(entry.money, false);
  assert.equal(entry.default, false);
  assert.equal(entry.seed, undefined);
  assert.equal(entry.env, null);
  assert.equal(entry.notBuilt, undefined);
  // Staff must know what the other screens do while only some are rebuilt.
  assert.match(entry.description, /not rebuilt yet/);
  // It changes nothing for a supporter or a signed-out visitor, and says who still sees it when off.
  assert.match(entry.description, /Public pages have their own switch/);
  assert.match(entry.description, /Off, only people in the trial/);
});

// The redesigned public pages (25 Dec 2026), split from dashboard_redesign: supporters and
// signed-out visitors see them, so one staff member can't turn them on alone.
test('public_redesign is its own switch, off by default, moves no money, and needs neither other switch', async () => {
  const { featureSwitchNeeds, featureSwitchNeededBy, featureSwitchBuilt } =
    await import('../dist/index.js');
  const entry = FEATURE_SWITCH_CATALOGUE.public_redesign;
  assert.equal(entry.label, 'Redesigned public pages');
  assert.equal(entry.money, false);
  assert.equal(entry.default, false);
  assert.equal(entry.seed, undefined);
  assert.equal(entry.env, null);
  assert.equal(featureSwitchBuilt('public_redesign'), true);
  assert.equal(featureSwitchNeeds('public_redesign'), null);
  assert.deepEqual(featureSwitchNeededBy('public_redesign'), []);
  for (const page of [
    /tip/,
    /campaign/,
    /business/,
    /giving/,
    /payment/,
    /receipt/,
  ])
    assert.match(entry.description, page);
  assert.match(entry.description, /sign in, sign up/);
  assert.match(entry.description, /Off,/);
});

// One quiet suggestion at a time (owner, 31 Dec 2026).
test('pro_suggestions is off by default, moves no money, and needs the redesigned dashboard', async () => {
  const { featureSwitchNeeds, featureSwitchBuilt } =
    await import('../dist/index.js');
  const entry = FEATURE_SWITCH_CATALOGUE.pro_suggestions;
  assert.equal(entry.label, 'Pro suggestions');
  assert.equal(entry.money, false);
  assert.equal(entry.secondPerson, undefined);
  assert.equal(entry.default, false);
  assert.equal(entry.env, null);
  assert.equal(featureSwitchBuilt('pro_suggestions'), true);
  assert.equal(featureSwitchNeeds('pro_suggestions'), 'dashboard_redesign');
  assert.match(entry.description, /Off,/);
});

// The admin in the redesigned dashboard's look (owner, 27 Dec 2026). Staff only, so one person's.
test('ops_redesign is its own switch, off by default, moves no money, and one person may turn it on', async () => {
  const { featureSwitchNeeds, featureSwitchNeededBy, featureSwitchBuilt } =
    await import('../dist/index.js');
  const entry = FEATURE_SWITCH_CATALOGUE.ops_redesign;
  assert.equal(entry.label, 'Redesigned admin');
  assert.equal(entry.money, false);
  assert.equal(entry.secondPerson, undefined);
  assert.equal(entry.default, false);
  assert.equal(entry.seed, undefined);
  assert.equal(entry.env, null);
  assert.equal(featureSwitchBuilt('ops_redesign'), true);
  assert.equal(featureSwitchNeeds('ops_redesign'), null);
  assert.deepEqual(featureSwitchNeededBy('ops_redesign'), []);
  // Staff must know it is only their own pages, and that nothing they can do changes.
  assert.match(entry.description, /Staff/);
  assert.match(entry.description, /Nobody else/);
});

test('a second person: money switches, and public_redesign, getting_started_emails, tip_invites and the two deletion switches to turn on only', async () => {
  const { featureSwitchNeedsSecondPerson: needs } =
    await import('../dist/index.js');
  assert.equal(needs('public_redesign', true), true);
  assert.equal(needs('public_redesign', false), false);
  assert.equal(needs('getting_started_emails', true), true);
  assert.equal(needs('getting_started_emails', false), false);
  assert.equal(needs('delete_closed_notes', true), true);
  assert.equal(needs('delete_closed_notes', false), false);
  assert.equal(needs('delete_expired_records', true), true);
  assert.equal(needs('delete_expired_records', false), false);
  assert.equal(needs('tip_invites', true), true);
  assert.equal(needs('tip_invites', false), false);
  assert.equal(needs('live_payments', true), true);
  assert.equal(needs('live_payments', false), false);
  for (const key of FEATURE_SWITCHES) {
    if (
      [
        'public_redesign',
        'getting_started_emails',
        'delete_closed_notes',
        'delete_expired_records',
        'tip_invites',
        'live_payments',
      ].includes(key)
    )
      continue;
    const { money } = FEATURE_SWITCH_CATALOGUE[key];
    assert.equal(needs(key, true), money, key);
    assert.equal(needs(key, false), money, key);
  }
});

// The four automatic emails (owner-approved, 26 Dec 2026): on, they mail people by themselves, so it
// takes a second person as an announcement does; off is one person's, at once.
test('getting_started_emails is off by default, moves no money, and says who it mails and how to stop', () => {
  const entry = FEATURE_SWITCH_CATALOGUE.getting_started_emails;
  assert.equal(entry.label, 'Getting started emails');
  assert.equal(entry.money, false);
  assert.equal(entry.secondPerson, true);
  assert.equal(entry.closesAlone, true);
  assert.equal(entry.default, false);
  assert.equal(entry.env, null);
  assert.equal(entry.notBuilt, undefined);
  for (const words of [
    /once/,
    /one a week/,
    /last 10 days/,
    /Off, none is sent/,
  ])
    assert.match(entry.description, words);
});

// Deleting old data (owner, 27 Dec 2026): nothing brings it back, so turning either on takes a second
// person, and stopping takes one. Off everywhere until a lawyer has answered.
test('the two deletion switches are off by default, move no money, and say it cannot be undone', () => {
  for (const [key, label] of [
    ['delete_closed_notes', 'Delete notes when an account closes'],
    ['delete_expired_records', 'Delete records when their time is up'],
  ]) {
    const entry = FEATURE_SWITCH_CATALOGUE[key];
    assert.equal(entry.label, label);
    assert.equal(entry.money, false);
    assert.equal(entry.secondPerson, true);
    assert.equal(entry.closesAlone, true);
    assert.equal(entry.default, false);
    assert.equal(entry.seed, undefined);
    assert.equal(entry.env, null);
    assert.match(entry.description, /can’t be undone/);
    assert.match(entry.description, /lawyer/);
  }
});

// The withdrawal PIN (owner, 24 Dec 2026; ADR-0017).
test('withdrawal_pin is a money switch, off by default, and needs the redesigned dashboard', async () => {
  const { featureSwitchNeeds, featureSwitchNeededBy } =
    await import('../dist/index.js');
  const entry = FEATURE_SWITCH_CATALOGUE.withdrawal_pin;
  assert.equal(entry.label, 'Withdrawal PIN');
  assert.equal(entry.money, true);
  assert.equal(entry.default, false);
  assert.equal(entry.seed, undefined);
  assert.equal(entry.env, null);
  assert.equal(entry.notBuilt, undefined);
  // On without a screen to set or enter a PIN, nobody could withdraw.
  assert.equal(featureSwitchNeeds('withdrawal_pin'), 'dashboard_redesign');
  assert.deepEqual(featureSwitchNeededBy('dashboard_redesign').sort(), [
    'browser_lock',
    'business_free_limits',
    'business_pro_extras',
    'collect_moves',
    'pro_suggestions',
    'withdrawal_pin',
  ]);
  assert.equal(featureSwitchNeeds('dashboard_redesign'), null);
});

// Business Free's limits after Business Pro (owner, 24 Dec 2026).
test('business_free_limits is a money switch, off by default, and needs the redesigned dashboard, where owners choose who', async () => {
  const { featureSwitchNeeds } = await import('../dist/index.js');
  const entry = FEATURE_SWITCH_CATALOGUE.business_free_limits;
  assert.equal(entry.money, true);
  assert.equal(entry.default, false);
  assert.equal(entry.seed, undefined);
  assert.equal(entry.env, null);
  assert.equal(
    featureSwitchNeeds('business_free_limits'),
    'dashboard_redesign',
  );
  assert.equal(entry.notBuilt, undefined);
  assert.match(entry.description, /Needs Business Pro on/);
  assert.match(entry.description, /Nobody is removed/);
  assert.match(entry.description, /already started still complete/);
});

// Staff read the runbook before they turn anything on, so a switch with no words there is a gap.
test('the runbook covers every switch', () => {
  const runbook = readFileSync(
    new URL('../../../docs/runbooks/settings-and-switches.md', import.meta.url),
    'utf8',
  );
  assert.deepEqual(
    FEATURE_SWITCHES.filter((key) => !runbook.includes(`\`${key}\``)),
    [],
  );
});

// Tips from abroad, paid in dollars (ADR-0018; owner, 28 Dec 2026).
test('dollar_tips is a money switch, off by default, and needs TipMe’s own payment page', async () => {
  const {
    featureSwitchNeeds,
    featureSwitchNeededBy,
    featureSwitchNeedsSecondPerson,
  } = await import('../dist/index.js');
  const entry = FEATURE_SWITCH_CATALOGUE.dollar_tips;
  assert.equal(entry.money, true);
  assert.equal(entry.default, false);
  assert.equal(entry.seed, undefined);
  assert.equal(entry.env, null);
  assert.equal(entry.notBuilt, undefined);
  assert.equal(featureSwitchNeeds('dollar_tips'), 'own_checkout');
  assert.deepEqual(featureSwitchNeededBy('own_checkout'), ['dollar_tips']);
  assert.equal(featureSwitchNeedsSecondPerson('dollar_tips', true), true);
  assert.equal(featureSwitchNeedsSecondPerson('dollar_tips', false), true);
});
