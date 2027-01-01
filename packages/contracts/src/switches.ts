import { z } from 'zod';
import { parseProductionLaunchAt } from './launch.js';
import type { OpsDashboardPreviewEmail } from './dashboard-preview.js';
import type { OpsDashboardTrialPerson } from './dashboard-trial.js';
import { opsReasonSchema } from './ops.js';

/**
 * Feature switches staff set in admin (owner, 14 Nov 2026; docs/runbooks/settings-and-switches.md).
 * Each replaces an environment variable, which only seeds it on the first start after release.
 * One list for the database, the API, the worker and the admin screen.
 */
export const FEATURE_SWITCHES = [
  'pro_billing',
  'pro_pay_from_balance',
  'pro_refunds',
  'pro_auto_renew',
  // Pro sold in the phone app by Apple and Google (ADR-0019; owner, 28 Dec 2026). Off everywhere.
  'pro_store_sales',
  // Notifications on the phone, from the phone app (ADR-0020; owner, 28 Dec 2026). Off everywhere.
  'phone_alerts',
  'business',
  'business_shares',
  'team_tips',
  'analytics',
  'adult_platform_links',
  'supporter_recognition',
  // Page Studio, PR #210 (feat/page-studio-1): registered so it reads this switch, not a variable.
  'page_studio',
  // Final refunds recorded at once, and TipMe's fee back on a chargeback, PR #193 (feat/business-r2-b).
  'refund_fee_return',
  // Merge train 2 (owner, 14 Nov 2026: fewer variables): each PR's flag became a switch.
  'business_pro',
  // Buying Business Pro (owner, 22 Dec 2026): its own money switch, since `business_pro` is already on
  // for the limits. Off until the owner opens it.
  'business_pro_billing',
  'business_signup',
  'business_owners',
  'campaign_pages',
  // Staff "Refund tip", PR #221 (feat/tip-refund): moves money, so a money switch.
  'tip_refunds',
  // `business_payout_fee_absorbed` (owner, 18 Nov 2026) was retired for fee waivers (spec 2026-11-23
  // §5): the business kind rule for the withdrawal fee, carried over from its value (migration 0131).
  // Its stored row stays and is ignored; its old variable seeds nothing.
  // You collect (ADR-0016, PROPOSED; owner's design, 19 Nov 2026): TipMe takes a new recipient's tips
  // on its own account and transfers them on. Built (plan Task 16) and off everywhere: production
  // stays off until the owner turns it on.
  'you_collect',
  // TipMe Giving (spec 2026-11-23; plan 2026-11-26-tipme-giving-phase1, Task 1): collections for
  // churches and organisations. Built (plan Task 20) and off everywhere; never on in production in
  // this plan.
  'giving',
  // TipMe Giving phase 2 slice 1 (spec 2026-12 §5.2): organisations on You collect take gifts through
  // TipMe's own account. Built once a confirmed gift is booked (plan Task 7, C7); off everywhere.
  'giving_collect',
  // Referral links (spec 2026-12-08-referral-links-design §9): links, codes and counts; no money.
  'referrals',
  'referral_device_match',
  // You collect bank-name check (spec 2026-12-09): reviews the bank names already saved.
  'bank_name_backfill',
  // The poster-style dashboard Home (plan 2026-12-12): signed-in people see it only while on.
  'dashboard_poster',
  // Live payments hold (spec 2026-12-14, owner's answers): an emergency stop for all new money in. It
  // can only close: PAYMENTS_LIVE_ENABLED and LIVE_CHECKOUT_HANDLES still decide everything else.
  'live_payments',
  // Public developer API (spec 2026-12-16-public-api-design, step 1): the whole public host. Off
  // everywhere; it opens only when the owner turns it on, after the partner's and legal's written
  // confirmation for the live side.
  'developer_api',
  // Its test mode (step 2): test keys, test checkouts and the pretend pay page, on test tables only.
  // Off everywhere; staff turn it on in staging, and in production only when the owner opens it.
  'developer_test_mode',
  // Public API step 8: "Connect with TipMe" (OAuth apps). Off by default everywhere; production only
  // when the owner opens it.
  'oauth_apps',
  // Public API step 9: an OAuth app's own fee on top of tips (You collect only). A money switch, off;
  // it refuses to turn on until staff store the app fee cap (APP_FEE_CAP_NOT_SET).
  'developer_app_fees',
  // Cloudflare Turnstile on sign-in code requests (owner, 22 Dec 2026). Off everywhere; it can only be
  // turned on where the API has both Turnstile keys.
  'sign_in_bot_check',
  // Paying on TipMe's own page (spec 2026-12-22-own-checkout-design; owner, 22 Dec 2026): tips TipMe
  // collects open at /pay/<tip> instead of the payment partner's page. Off everywhere.
  'own_checkout',
  // The same for gifts TipMe collects, at /give/pay/<gift> (owner, 28 Dec 2026). Apart from tips' own,
  // which goes on in production first. Off everywhere.
  'own_checkout_gifts',
  // The redesigned dashboard (owner, 24 Dec 2026): its own switch, apart from dashboard_poster. Only
  // screens that are rebuilt and approved change; every other one keeps the look it has today.
  'dashboard_redesign',
  // The same redesign on the pages anyone can open (25 Dec 2026), split from dashboard_redesign so
  // the dashboard can change, or be tried by a few people, with nothing new for supporters.
  'public_redesign',
  // The admin in the redesigned dashboard's look (owner, 27 Dec 2026): staff only, so it is apart from
  // both, and staff can go back to today's admin without touching what anyone else sees.
  'ops_redesign',
  'withdrawal_pin',
  // Business Free's limits once Business Pro has ended (owner, 24 Dec 2026): who can take tips there.
  'business_free_limits',
  // The four automatic emails for people getting started (owner-approved, 26 Dec 2026). Off everywhere.
  'getting_started_emails',
  // Deleting old data (owner, 27 Dec 2026). Off everywhere until a lawyer has answered.
  'delete_closed_notes',
  'delete_expired_records',
  // Inviting someone who isn't on TipMe to get a tip (owner, 28 Dec 2026). Off everywhere.
  'tip_invites',
  // One suggestion at a time on Home, the honest Pro page, and the full-team card (owner, 31 Dec 2026).
  // Off everywhere.
  'pro_suggestions',
  // Tips from abroad, paid in dollars (ADR-0018; owner, 28 Dec 2026). Off everywhere.
  'dollar_tips',
  // A browser that locks when it is left (ADR-0026; owner, 31 Dec 2026). Off everywhere.
  'browser_lock',
  // What Business Pro adds besides room (ADR-0027; owner, 1 Jan 2027): the reports first. Off everywhere.
  'business_pro_extras',
  // Moving older accounts to You collect (ADR-0016's amendment; owner, 1 Jan 2027). Off everywhere.
  'collect_moves',
  // The same for an account that has taken money: its balance follows its owner (1 Jan 2027). Off everywhere.
  'collect_move_balances',
] as const;
export type FeatureSwitch = (typeof FEATURE_SWITCHES)[number];

export interface FeatureSwitchEntry {
  label: string;
  /** Plain words for staff: what turning it on does. */
  description: string;
  /** Moves or can move money: a change is the serious action `feature_switch.set`. */
  money: boolean;
  /**
   * Moves no money, but a change is that same serious action, because everyone sees it at once
   * (public_redesign, tip_invites), it mails people by itself (getting_started_emails), or it deletes for good
   * (delete_closed_notes, delete_expired_records). Never set with `money`, which already asks. Turning off: see `closesAlone`.
   */
  secondPerson?: true;
  /**
   * When nothing can be read (a failed read with no value kept). Never on for a money switch. Also the
   * first-start value and a missing row's, unless `seed` says otherwise.
   */
  default: boolean;
  /**
   * The value written on the first start (with no variable), and read for a switch with no row yet,
   * when that differs from `default`: a switch that must start on but close when unreadable.
   */
  seed?: boolean;
  /**
   * The variable it replaces, and that variable's own words for on and off. Null for a switch that
   * replaced none.
   */
  env: { name: string; on: 'true' | 'on'; off: 'false' | 'off' } | null;
  /**
   * Turning it off is the safe direction (live_payments, public_redesign), so it runs at once for the
   * one staff member asking (still a reason and a fresh code, audited); turning it on keeps the second
   * person. Every other money switch needs a second person both ways.
   */
  closesAlone?: true;
  /**
   * Nothing is built behind it yet (16 Nov 2026): staff can't turn it on (`SWITCH_NOT_BUILT`), only
   * off if it is on. The key stays in FEATURE_SWITCHES so stored rows and old variables stay valid.
   */
  notBuilt?: true;
  /**
   * The switch that must be on first (owner, 24 Dec 2026). The API refuses turning this one on while
   * that one is off, and turning that one off while this one is on.
   */
  needs?: FeatureSwitch;
}

const truthy = (name: string) => ({ name, on: 'true', off: 'false' }) as const;
const onOff = (name: string) => ({ name, on: 'on', off: 'off' }) as const;

export const FEATURE_SWITCH_CATALOGUE: Record<
  FeatureSwitch,
  FeatureSwitchEntry
> = {
  pro_billing: {
    label: 'Pro billing',
    description:
      'Recipients can buy a month of Pro. Real money also needs live payments on and the page let through.',
    money: true,
    default: false,
    env: truthy('PRO_BILLING_ENABLED'),
  },
  pro_pay_from_balance: {
    label: 'Pay for Pro from the balance',
    description:
      'Recipients can pay for Pro from their TipMe balance, not only by card.',
    money: true,
    default: false,
    env: onOff('PRO_PAY_FROM_BALANCE'),
  },
  pro_refunds: {
    label: 'Pro refunds',
    description:
      'Staff can refund a Pro month paid by card, within 14 days, with a second person.',
    money: true,
    default: false,
    env: onOff('PRO_REFUNDS'),
  },
  pro_auto_renew: {
    label: 'Pro auto-renew',
    description:
      'Recipients can let Pro renew on a saved card, and the card is charged a day before the month ends.',
    money: true,
    default: false,
    env: onOff('PRO_AUTO_RENEW'),
  },
  pro_store_sales: {
    label: 'Sell Pro in the phone app',
    description:
      'People can buy Pro in the phone app, paid through Apple or Google, who set the final price and keep a share. Needs each store’s keys on this server. Off, nothing new is sold; Pro already bought there keeps going.',
    money: true,
    default: false,
    env: null,
  },
  phone_alerts: {
    label: 'Phone notifications',
    description:
      'People with the phone app can turn on notifications for tips, withdrawals and problems with their account. Needs Apple’s and Google’s sending keys on this server. Off, the app doesn’t offer them and none are sent.',
    money: false,
    default: false,
    env: null,
  },
  business: {
    label: 'TipMe for businesses',
    description:
      'Businesses, their pages and their staff. Off, every business page answers as if it did not exist.',
    money: false,
    default: false,
    env: truthy('BUSINESS_ENABLED'),
  },
  business_shares: {
    label: 'Business shares',
    description:
      'A business can agree a share of its staff’s tips, and has its own balance. Needs TipMe for businesses on.',
    money: true,
    default: false,
    env: truthy('BUSINESS_SHARES_ENABLED'),
  },
  team_tips: {
    label: 'Team tips',
    description:
      'Supporters can tip a whole business team at once. Needs TipMe for businesses on.',
    money: true,
    default: false,
    env: truthy('TEAM_TIPS_ENABLED'),
    // Its routes were never added: the API's team tips controller has none.
    notBuilt: true,
  },
  analytics: {
    label: 'Visit counts',
    description:
      'Anonymous, cookieless counts of visits and outcomes. Off, nothing new is collected.',
    money: false,
    default: true,
    env: truthy('ANALYTICS_ENABLED'),
  },
  adult_platform_links: {
    label: 'OnlyFans and Fansly links',
    description:
      'Pro pages can show OnlyFans and Fansly links. Off hides them everywhere and refuses new ones; nothing is deleted.',
    money: false,
    default: true,
    env: onOff('ADULT_PLATFORM_LINKS'),
  },
  supporter_recognition: {
    label: 'Repeat supporters',
    description:
      'Pro pages offer supporters “recognise me next time”. Off hides the tick box and records nothing new.',
    money: false,
    default: true,
    env: onOff('SUPPORTER_RECOGNITION'),
  },
  page_studio: {
    label: 'Page Studio',
    description: 'Pro pages can use Page Studio’s colours and fonts.',
    money: false,
    default: false,
    env: truthy('PAGE_STUDIO_ENABLED'),
  },
  refund_fee_return: {
    label: 'Record final refunds at once',
    description:
      'A refund our payment partner says is final is taken back in TipMe’s books at once, without two staff. Off, two staff record it.',
    money: true,
    default: false,
    env: truthy('REFUND_FEE_RETURN'),
  },
  business_pro: {
    label: 'Business Pro',
    description:
      'Business plans: Business Free has 3 staff and 1 location, Business Pro 25 of each, and staff see the Business Pro price. Buying Business Pro is not part of this. Needs TipMe for businesses on.',
    money: false,
    default: false,
    env: truthy('BUSINESS_PRO_ENABLED'),
  },
  business_pro_billing: {
    label: 'Buying Business Pro',
    description:
      'Owners of a verified business can buy a month of Business Pro. Needs TipMe for businesses, Business Pro and Pro billing on. Set the Business Pro price first. Payments already started still count while it is off.',
    money: true,
    default: false,
    env: null,
  },
  business_signup: {
    label: 'Business sign-up',
    description:
      'People can sign up as a business with no personal page, see “verified” once, and switch between their page and their business in the account menu. Needs TipMe for businesses on.',
    money: false,
    default: false,
    env: truthy('BUSINESS_SIGNUP_ENABLED'),
  },
  business_owners: {
    label: 'Business co-owners',
    description:
      'Changes nothing, on or off: owners can already invite another owner while TipMe for businesses is on.',
    money: false,
    default: false,
    env: truthy('BUSINESS_OWNERS_ENABLED'),
    // Only reported on /health/release: no screen or route reads it. Co-owners came without it, so
    // unmarking this would offer staff a switch that does nothing.
    notBuilt: true,
  },
  campaign_pages: {
    label: 'Campaign pages',
    description:
      'Pro pages can give a campaign link its own page: a headline, a short description and a cover above the same tip area. Off, campaign links open the main page as before.',
    money: false,
    default: false,
    env: truthy('CAMPAIGN_PAGES_ENABLED'),
  },
  tip_refunds: {
    label: 'Tip refunds',
    description:
      'Staff can refund a tip through our payment partner, with a second person: the supporter gets back the tip minus TipMe’s fee.',
    money: true,
    default: false,
    env: onOff('TIP_REFUNDS'),
  },
  you_collect: {
    label: 'You collect for new recipients',
    description:
      'New sign-ups take tips through TipMe and add bank details when they first withdraw. Off, nobody new is put on it; recipients already on it keep it.',
    money: true,
    default: false,
    env: onOff('YOU_COLLECT'),
    // Plan Task 16 removed `notBuilt` (Task 3's mark, ruling R12): the flow is built, so staff can turn
    // it on with a second person. It stays off by default, and turning it on is the owner's decision
    // once ADR-0016 is accepted and the payment partner has confirmed P1 in writing; D-04, D-06 and
    // D-07 stay open (docs/runbooks/live-activation.md).
  },
  giving: {
    label: 'TipMe Giving',
    description:
      'Organisations can register and receive gifts through a QR code or link, on pretend money until the money flow is decided. Off, every Giving page answers as if it did not exist.',
    money: true,
    default: false,
    env: onOff('GIVING'),
    // Plan Task 20 removed `notBuilt` (Task 1's mark): the Giving flow is built on pretend money, so
    // staff can turn it on with a second person. It is off everywhere, and production stays off (owner,
    // 23 Nov 2026) until O1 is answered in writing. Still open before any launch: O1 in writing, O2,
    // the load test, and a two-person switch-on. The fee line and Giving fee waivers are built (plan
    // Task 19); the line shows only once O2 gives the giver a fee. The e2e stack seeds it on
    // (playwright.config.ts).
  },
  giving_collect: {
    label: 'You collect for Giving',
    description:
      'Organisations on You collect take gifts through TipMe’s own account with our payment partner, and TipMe holds the money for them. Needs TipMe Giving on. Off, those organisations take no new gifts; gifts already paid are still recorded. In production it also needs the partner’s written agreement on file.',
    money: true,
    default: false,
    env: onOff('GIVING_COLLECT'),
  },
  referrals: {
    label: 'Referral links',
    description:
      'Every account gets a referral link and code, and the Referrals page shows who signed up, went live and qualified. Off, referral routes answer as if they did not exist and no link records anything.',
    money: false,
    default: false,
    env: onOff('REFERRALS'),
  },
  referral_device_match: {
    label: 'Referral device matching',
    description:
      'Also remember a referral by a hashed device mark, so a person who clears cookies is still credited. Off, no device script runs and no device hash is stored.',
    money: false,
    default: false,
    env: onOff('REFERRAL_DEVICE_MATCH'),
  },
  bank_name_backfill: {
    label: 'Check existing You collect bank names',
    description:
      'TipMe checks the bank account names already saved by You collect recipients against their legal names, and sends the ones that do not match to staff for a decision. Off, only bank accounts added from now on are checked.',
    money: false,
    default: false,
    env: onOff('BANK_NAME_BACKFILL'),
  },
  dashboard_poster: {
    label: 'New dashboard Home',
    description:
      'Signed-in people see the new poster-style Home. Today’s Home stays for everyone while this is off.',
    money: false,
    default: false,
    env: truthy('DASHBOARD_POSTER_ENABLED'),
  },
  live_payments: {
    label: 'Live payments',
    description:
      'Checkout for tips, Pro and Giving. Off closes every new payment at once; payments already started still finish.',
    money: true,
    // Unreadable: closed, the safe direction. It is seeded on, so shipping changes nothing.
    default: false,
    seed: true,
    env: null,
    closesAlone: true,
  },
  developer_api: {
    label: 'Developer API',
    description:
      'The live side of the public developer API at open.usetipme.xyz answers live keys. Off, every call with a live key is refused as not open yet; test mode has its own switch.',
    money: false,
    default: false,
    env: null,
  },
  developer_test_mode: {
    label: 'Developer API test mode',
    description:
      'Test keys work on the public developer API: test checkouts and the pretend pay page, with no money, no ledger and no payment partner. Off, every call with a test key is refused as not open yet.',
    money: false,
    default: false,
    env: null,
  },
  oauth_apps: {
    label: 'Connect with TipMe (OAuth apps)',
    description:
      'Developers can make apps that other TipMe accounts connect with their permission: the Apps tab, the consent page, app tokens on the public API, Connected apps in Settings and the Ops review queue. Off, all of it is hidden and every app token is refused.',
    money: false,
    default: false,
    env: null,
  },
  developer_app_fees: {
    label: 'App fees (apps’ own fee on tips)',
    description:
      'Connected apps can add their own fee on top of tips, only for You collect recipients who allowed that fee, and the fee goes to the app’s App earnings. It can’t be turned on until the app fee cap is set in Ops. Off, no new checkout carries an app fee.',
    money: true,
    default: false,
    env: null,
    // Built (owner, 21 Dec 2026, "move app fees like tip shares"): fees move to the app owner's
    // receive-only account and App earnings are withdrawn from there. Turning it on still waits for
    // the cap and the processing payer (APP_FEE_CAP_NOT_SET).
  },
  sign_in_bot_check: {
    label: 'Bot check on sign-in codes',
    description:
      'Asking for a sign-in or sign-up code needs a passed Cloudflare Turnstile check, which most people never see. If Cloudflare can’t be reached, codes still go. Needs both Turnstile keys in the API’s settings. Off, nothing from Cloudflare loads.',
    money: false,
    default: false,
    env: null,
  },
  own_checkout: {
    label: 'Paying on TipMe’s own page',
    description:
      'Tips that TipMe collects are paid on TipMe’s own page instead of our payment partner’s. Other tips are unchanged. Off, new tips use the partner’s page; a payment already opened finishes where it started.',
    money: true,
    default: false,
    env: null,
    // Step 2 (22 Dec 2026) built the page and removed `notBuilt`. Staging first: the runbook has the
    // owner's checks (settings-and-switches.md, "Paying on TipMe's own page").
  },
  own_checkout_gifts: {
    label: 'Paying a gift on TipMe’s own page',
    description:
      'Gifts that TipMe collects are paid on TipMe’s own page instead of our payment partner’s. Gifts paid straight to an organisation’s own account are unchanged, and so are tips. Off, new gifts use the partner’s page; a payment already opened finishes where it started.',
    money: true,
    default: false,
    env: null,
    // Turn it on in production only after own_checkout is on and settled there (owner, 28 Dec 2026).
  },
  dashboard_redesign: {
    label: 'Redesigned dashboard',
    description:
      'Signed-in people see the redesigned version of each dashboard screen that has been rebuilt. Screens not rebuilt yet keep the look they have now. Public pages have their own switch. Off, only people in the trial’s new group see it.',
    money: false,
    default: false,
    env: null,
  },
  public_redesign: {
    label: 'Redesigned public pages',
    description:
      'Everyone, signed in or not, sees the redesigned tip, campaign, business, giving, payment and receipt pages, sign in, sign up, account recovery, the page for an address that isn’t open, the website’s pages beside Home, and the tip card on other people’s websites. Off, they all stay as they are today.',
    // No money moves and no payment rule changes: it is how the pages look. But supporters see it at
    // once, on the pages they pay on, so turning it on takes a second person; off is one person's.
    money: false,
    secondPerson: true,
    closesAlone: true,
    default: false,
    env: null,
    // It needs no other switch, nor any it: each page only draws what it already reads.
  },
  ops_redesign: {
    label: 'Redesigned admin',
    description:
      'Staff see every admin page in the redesigned dashboard’s look, with a menu for each group of pages. What each page shows and lets you do stays the same. Nobody else sees a change. Off, the admin stays as it is today.',
    money: false,
    default: false,
    env: null,
  },
  getting_started_emails: {
    label: 'Getting started emails',
    description:
      'TipMe emails people by itself: finish your page, share it, ideas for a first tip, and what to do after it. Each goes to a person once, only if they haven’t done it, at most one a week, and only if the moment was in the last 10 days, so older accounts aren’t emailed. They use the announcements’ daily limit. Off, none is sent.',
    // It mails people with nobody pressing send, so turning it on takes a second person, as an
    // announcement does; off is one person's.
    money: false,
    secondPerson: true,
    closesAlone: true,
    default: false,
    env: null,
  },
  delete_closed_notes: {
    label: 'Delete notes when an account closes',
    description:
      'When a person closes their account, the notes supporters sent with their tips are deleted, and each night the notes left by accounts closed earlier. A note stays while its tip is disputed or staff are looking at a report about it. Tips and amounts stay. Deleting can’t be undone. Wait for the lawyer’s answer before turning this on.',
    // Nothing brings the notes back, so on takes a second person; stopping is one person's.
    money: false,
    secondPerson: true,
    closesAlone: true,
    default: false,
    env: null,
  },
  delete_expired_records: {
    label: 'Delete records when their time is up',
    description:
      'Each night, two things. Five years after a person closes their account, their bank details and identity checks are deleted. Six years after the tax year a payment belongs to, supporters’ names and our payment partner’s references are removed from it. Amounts, dates and results stay. Deleting can’t be undone. Wait for the lawyer’s answer before turning this on.',
    money: false,
    secondPerson: true,
    closesAlone: true,
    default: false,
    env: null,
  },
  tip_invites: {
    label: 'Invites to get a tip',
    description:
      'Anyone can make a link that asks one person who isn’t on TipMe to make a page, so they can tip them. No money is taken or held: the supporter tips from the person’s page once it is ready, as today. The links to it show at an address nobody has and on a tip’s receipt, on the redesigned public pages. Someone without an account may ask for one email when the page is ready. Off, nothing shows, and invites already sent say invites are closed.',
    // Anyone can use it and it sends one email people asked for, so turning it on takes a second
    // person; off is one person's.
    money: false,
    secondPerson: true,
    closesAlone: true,
    default: false,
    env: null,
  },
  dollar_tips: {
    label: 'Tips from abroad, in dollars',
    description:
      'Supporters with a card from another country can tip in dollars, on TipMe’s own payment page, on pages TipMe collects for. They pay the card cost on top. The person tipped is always paid in naira. It can’t be turned on until the dollar tip settings are stored in Ops. Off, no new dollar tip starts; one already started finishes.',
    money: true,
    default: false,
    env: null,
    // Card only, and only on that page: the partner's own page would offer other ways to pay.
    needs: 'own_checkout',
  },
  withdrawal_pin: {
    label: 'Withdrawal PIN',
    description:
      'A person enters their 4-digit PIN each time they withdraw their own balance, a business’s or their app’s earnings, or pay for Pro from their balance. They set one first with a code we email them. Giving withdrawals are unchanged. Off, none of them asks for a PIN.',
    money: true,
    // Off, and never what a withdrawal falls back to: it reads this switch from the database each
    // time, and one that can't be read refuses the withdrawal (ADR-0017).
    default: false,
    env: null,
    // Only the redesigned Withdraw can set and ask for a PIN: on without it, nobody could withdraw.
    needs: 'dashboard_redesign',
  },
  business_free_limits: {
    label: 'Business Free limits after Business Pro',
    description:
      'When Business Pro ends, only what Business Free covers (3 staff at 1 location) can take tips at the business. Nobody is removed, and everyone’s own page keeps working. Owners choose who, and hear at least a week before it starts for a business whose Business Pro has already ended. Tips already started still complete. Off, nobody is paused. Needs Business Pro on.',
    money: true,
    default: false,
    env: null,
    // Only the redesigned Business lets an owner choose who. The server also asks for business_pro:
    // with that off nobody is paused.
    needs: 'dashboard_redesign',
  },
  pro_suggestions: {
    label: 'Pro suggestions',
    description:
      'Home may show one small card that suggests a free code or Pro, from what the person already does, after their third tip. “Not now” hides them for a month. The Pro page says whether Pro is worth it for them, and a business owner whose free staff spots are full sees what Business Pro has. Nobody is charged by it. Off, none of it shows.',
    money: false,
    default: false,
    env: null,
    // Only the redesigned screens draw it.
    needs: 'dashboard_redesign',
  },
  browser_lock: {
    label: 'Website lock',
    description:
      'Sign-in and security gets “Lock this browser”, which each person turns on for themselves. A browser with it on locks after 15 minutes away, and opens with the withdrawal PIN or a code from their email. Off, nobody can turn it on, and browsers that are locked open.',
    money: false,
    default: false,
    env: null,
    // Its setting is only on the redesigned screens.
    needs: 'dashboard_redesign',
  },
  business_pro_extras: {
    label: 'Business Pro extras',
    description:
      'Businesses on Business Pro get a report each month, three months and year, to read, download or open as a spreadsheet, and their owners an email on the 1st. An owner can name an accountant, who opens the reports with a code sent to them. An owner can also give the page customers open a cover, a colour and a welcome, and each place a photo and hours, and print folding cards, stickers and everything in that colour. An owner can ask for a new name too, which staff check before customers see it. It also needs Business Pro on. Off, none of it shows and no email goes out.',
    money: false,
    default: false,
    env: null,
    // Only the redesigned Business has it. The server asks for business_pro too.
    needs: 'dashboard_redesign',
  },
  collect_moves: {
    label: 'Moving older accounts to You collect',
    description:
      'Staff can offer someone on an older account a move to You collect, on the Older accounts page, with a second person. Nothing changes until that person adds their bank account. It can’t be undone for them. An account that has had tips needs its own switch too. It also needs You collect on. Off, offers can’t be made or taken up, and everyone who has moved stays moved.',
    money: true,
    default: false,
    env: null,
    // The offer shows only on the redesigned screens.
    needs: 'dashboard_redesign',
  },
  collect_move_balances: {
    label: 'Moving accounts that have had tips',
    description:
      'Lets an older account that has taken tips move to You collect too. Its balance goes to TipMe’s account and then to the person’s new one, by itself, once their bank account is checked. It needs Moving older accounts to You collect on. Off, accounts that have had tips can’t move. Money already on its way still arrives.',
    money: true,
    default: false,
    env: null,
    needs: 'collect_moves',
  },
};

/** The switch this one needs on first, and the ones that need this one. */
export const featureSwitchNeeds = (key: FeatureSwitch): FeatureSwitch | null =>
  FEATURE_SWITCH_CATALOGUE[key].needs ?? null;
export const featureSwitchNeededBy = (key: FeatureSwitch): FeatureSwitch[] =>
  FEATURE_SWITCHES.filter(
    (other) => FEATURE_SWITCH_CATALOGUE[other].needs === key,
  );

/**
 * Whether this change is the serious action `feature_switch.set`, which waits for a second person
 * when one is available. Otherwise the one asking makes it, with a reason and a fresh code.
 */
export const featureSwitchNeedsSecondPerson = (
  key: FeatureSwitch,
  on: boolean,
): boolean => {
  const entry = FEATURE_SWITCH_CATALOGUE[key];
  return (
    (entry.money || entry.secondPerson === true) &&
    (on || entry.closesAlone !== true)
  );
};

/** What the first start writes, and what a switch with no row reads (with no variable set). */
export const featureSwitchSeed = (key: FeatureSwitch): boolean =>
  FEATURE_SWITCH_CATALOGUE[key].seed ?? FEATURE_SWITCH_CATALOGUE[key].default;

/** Whether staff may turn this switch on: false while nothing is built behind it. */
export const featureSwitchBuilt = (key: FeatureSwitch): boolean =>
  FEATURE_SWITCH_CATALOGUE[key].notBuilt !== true;

export function isFeatureSwitch(key: string): key is FeatureSwitch {
  return (FEATURE_SWITCHES as readonly string[]).includes(key);
}

/**
 * The value an old variable gives, in that variable's own words (`true`/`false` or `on`/`off`).
 * Unset or blank is no value. Anything else throws, naming the variable but never the value, as the
 * config schema used to refuse it at start.
 */
export function featureSwitchFromEnv(
  key: FeatureSwitch,
  env: Record<string, string | undefined>,
): boolean | undefined {
  const variable = FEATURE_SWITCH_CATALOGUE[key].env;
  if (!variable) return undefined;
  const { name, on, off } = variable;
  const raw = env[name];
  if (raw === undefined || raw === '') return undefined;
  if (raw === on) return true;
  if (raw === off) return false;
  throw new Error(`${name} must be ${on} or ${off}`);
}

export const FEATURE_SWITCH_SOURCES = ['default', 'env', 'staff'] as const;
export type FeatureSwitchSource = (typeof FEATURE_SWITCH_SOURCES)[number];

/** One change of a switch, newest first on the screen. */
export interface OpsFeatureSwitchChange {
  id: string;
  on: boolean;
  source: FeatureSwitchSource;
  /** Staff ids; null for a value seeded at start. */
  changedBy: string | null;
  approvedBy: string | null;
  reason: string;
  createdAt: string;
}

export interface OpsFeatureSwitch {
  key: FeatureSwitch;
  label: string;
  description: string;
  money: boolean;
  on: boolean;
  /** The value it starts at (its seed): "(default on)" beside it when it differs. */
  default: boolean;
  /** The variable it replaced, so staff can match it to the old settings; null when none. */
  envName: string | null;
  /** Needs a second person though it moves no money (public_redesign). */
  secondPerson: boolean;
  /** Off at once by one person; on needs a second (live_payments, public_redesign). */
  closesAlone: boolean;
  /** Nothing is built behind it yet: it can't be turned on (only off, if it is on). */
  notBuilt: boolean;
  source: FeatureSwitchSource | null;
  changedBy: string | null;
  changedAt: string | null;
  reason: string | null;
  /** A change waiting for a second person, if any. */
  waitingRequestId: string | null;
  history: OpsFeatureSwitchChange[];
}

/**
 * What the bot check on sign-in codes is doing while its switch is on (review of #568). Only `working`
 * protects anything; with the rest, codes go under the ordinary limits. `working` means Cloudflare
 * accepts the secret key and the site key is not a secret: it can't say the site key is the right one.
 */
export const SIGN_IN_CHECK_STATES = [
  'working',
  'not_set_up',
  'keys_refused',
  'unreachable',
] as const;
export type SignInCheckState = (typeof SIGN_IN_CHECK_STATES)[number];
export type SignInCheckProblem = Exclude<SignInCheckState, 'working'>;

/** `GET /v1/ops/switches`. */
export interface OpsFeatureSwitches {
  switches: OpsFeatureSwitch[];
  display: OpsDisplaySetting[];
  /**
   * The dashboard_poster switch's preview emails (owner, 13 Dec 2026), newest first: these people
   * may try the new dashboard while the switch is off. Masked, as every contact in Ops.
   */
  dashboardPreview: OpsDashboardPreviewEmail[];
  /** The redesigned dashboard's trial, newest first, each person in one group. Masked, as above. */
  dashboardTrial: OpsDashboardTrialPerson[];
  /** The bot check on sign-in codes, last seen; null while its switch is off, or before a first look. */
  signInCheck: { state: SignInCheckState; seenAt: string } | null;
}

/** `POST /v1/ops/switches/{key}`: turn it on or off, with a reason. */
export const opsFeatureSwitchSetSchema = opsReasonSchema
  .extend({ on: z.boolean() })
  .strict();
export type OpsFeatureSwitchSetRequest = z.infer<
  typeof opsFeatureSwitchSetSchema
>;

/**
 * The old switch variables present in an environment, checked: a config keeps these only to seed the
 * switches on the first start after release. Blank is unset; a malformed one throws, naming it.
 */
export function featureSwitchSeedsFrom(
  env: Record<string, string | undefined>,
  keys: readonly FeatureSwitch[] = FEATURE_SWITCHES,
): Record<string, string> {
  const seeds: Record<string, string> = {};
  for (const key of keys) {
    const variable = FEATURE_SWITCH_CATALOGUE[key].env;
    if (!variable || featureSwitchFromEnv(key, env) === undefined) continue;
    seeds[variable.name] = env[variable.name] as string;
  }
  return seeds;
}

/**
 * Display settings (owner, 14 Nov 2026, #216): what the web app shows, set in admin instead of its
 * Vercel settings. Non-money: a reason and a fresh code. Unlike a switch, a display setting has no row
 * until staff first set it; until then the web keeps reading its own old setting, so release day
 * changes nothing and the Vercel lines can be deleted once staff have set these here.
 */
export const DISPLAY_SETTINGS = [
  'pilot_notice',
  'production_launch_at',
  'announcement_daily_limit',
] as const;
export type DisplaySetting = (typeof DISPLAY_SETTINGS)[number];

/**
 * The announcements daily limit (owner, 15 Nov 2026): no more announcement emails are queued in any
 * 24 hours than this, because the email service's free plan sends 300 a day. Kept with the display
 * settings (the same table, reason, fresh code, audit and history) rather than in a new store; it
 * replaces no variable, and unset means the default.
 */
export const ANNOUNCEMENT_DAILY_LIMIT = {
  default: 300,
  min: 1,
  max: 100_000,
} as const;

/** The limit in force for a stored value: the default when unset or unreadable. */
export function announcementDailyLimitOf(
  value: string | null | undefined,
): number {
  const n = Number(value);
  return value != null &&
    /^\d+$/.test(value) &&
    n >= ANNOUNCEMENT_DAILY_LIMIT.min &&
    n <= ANNOUNCEMENT_DAILY_LIMIT.max
    ? n
    : ANNOUNCEMENT_DAILY_LIMIT.default;
}

export interface DisplaySettingEntry {
  label: string;
  description: string;
  /** `on_off`: "on" or "off". `instant`: an exact moment, or none. `count`: a whole number. */
  kind: 'on_off' | 'instant' | 'count';
  /** `web`: what the web app shows. `limits`: a limit the API and worker keep. */
  group: 'web' | 'limits';
  /** The web app's old (Vercel) setting it replaces; null for one that replaced none. */
  envName: string | null;
  /** For `count`: the value in force while unset, and the bounds. */
  count?: { default: number; min: number; max: number };
}

export const DISPLAY_SETTING_CATALOGUE: Record<
  DisplaySetting,
  DisplaySettingEntry
> = {
  pilot_notice: {
    label: 'Pilot notice',
    description:
      '“TipMe is in a pilot. Payments are real. Need help?” where money moves. It shows only while payments are live.',
    kind: 'on_off',
    group: 'web',
    envName: 'PILOT_NOTICE',
  },
  production_launch_at: {
    label: 'Launch time',
    description:
      'Before this moment every page shows “coming soon” with a countdown. None: TipMe is open.',
    kind: 'instant',
    group: 'web',
    envName: 'PRODUCTION_LAUNCH_AT',
  },
  announcement_daily_limit: {
    label: 'Announcement emails a day',
    description:
      'The most announcement emails, tests included, sent in any 24 hours. The email service’s free plan sends 300 a day. At the limit, sending pauses and carries on by itself as the 24 hours free up.',
    kind: 'count',
    group: 'limits',
    envName: null,
    count: ANNOUNCEMENT_DAILY_LIMIT,
  },
};

export function isDisplaySetting(key: string): key is DisplaySetting {
  return (DISPLAY_SETTINGS as readonly string[]).includes(key);
}

/**
 * The value to store, or throws: "on"/"off" for the notice; for the launch, an exact instant (kept as
 * UTC) or null for none.
 */
export function checkedDisplayValue(
  key: string,
  value: string | null,
): string | null {
  if (!isDisplaySetting(key)) throw new Error('unknown display setting');
  const { count } = DISPLAY_SETTING_CATALOGUE[key];
  if (count) {
    const n = Number(value);
    if (
      value === null ||
      !/^\d{1,9}$/.test(value) ||
      n < count.min ||
      n > count.max
    )
      throw new Error(
        `${key} must be a whole number from ${count.min} to ${count.max}`,
      );
    return String(n);
  }
  if (DISPLAY_SETTING_CATALOGUE[key].kind === 'on_off') {
    if (value !== 'on' && value !== 'off')
      throw new Error(`${key} must be on or off`);
    return value;
  }
  if (value === null) return null;
  return new Date(parseProductionLaunchAt(value) as number).toISOString();
}

/** On `/health/release`: `set` false means staff never set it, so the web keeps its old setting. */
export interface PublicDisplaySettings {
  pilotNotice: { set: boolean; on: boolean };
  launch: { set: boolean; at: string | null };
}

export interface OpsDisplaySettingChange {
  id: string;
  value: string | null;
  changedBy: string;
  reason: string;
  createdAt: string;
}

export interface OpsDisplaySetting {
  key: DisplaySetting;
  label: string;
  description: string;
  kind: DisplaySettingEntry['kind'];
  group: DisplaySettingEntry['group'];
  envName: string | null;
  /** For a `count`: the default while unset, and the bounds. */
  count: DisplaySettingEntry['count'] | null;
  /** False until staff first set it here: the web uses its old setting (or the default) until then. */
  set: boolean;
  value: string | null;
  changedBy: string | null;
  changedAt: string | null;
  reason: string | null;
  history: OpsDisplaySettingChange[];
}

/** `POST /v1/ops/display-settings/{key}`: the new value (null: no launch time), with a reason. */
export const opsDisplaySettingSetSchema = opsReasonSchema
  .extend({ value: z.string().max(64).nullable() })
  .strict();
export type OpsDisplaySettingSetRequest = z.infer<
  typeof opsDisplaySettingSetSchema
>;
