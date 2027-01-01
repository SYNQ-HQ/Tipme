/*
 * The audit log's reasons in plain words. The server appends what changed to the person's reason as
 * ` [change: {…}]` (withAuditChange in packages/database); this reads that record back and writes it
 * as a sentence per action, with a "name: value" list for any shape it doesn't know. Raw JSON never
 * reaches the screen. No React, so the rules can be tested alone.
 */
import {
  DEVELOPER_LIMIT_LABELS,
  DEVELOPER_PLAN_LABELS,
  FEATURE_SWITCH_CATALOGUE,
  isFeatureSwitch,
  SERIOUS_ACTION_WORDS,
} from '@tipme/contracts';
import {
  BANK_NAME_OUTCOME_WORDS,
  BANK_NAME_SOURCE_WORDS,
} from './collect-ops-words.ts';
import { formatNaira } from './demo-amount.ts';
import { STALE_WORDS } from './ops-answers.ts';

export interface AuditWords {
  /** The reason the person (or the system) wrote, or null when there is none. */
  reason: string | null;
  /** What changed, in words; null when the entry carries no change record. */
  detail: string | null;
}

type Change = Record<string, unknown>;

// The person's reason can never hold this (checkedReason refuses it), so the first one starts the record.
const MARKER = /\s*\[change:\s*/i;

// Never shown, whatever an entry holds: a record should carry none of these, but if one ever did,
// the screen still would not.
const SECRET_KEY =
  /secret|token|password|passcode|otp|code|key|hash|cookie|session/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Ids end as "…a1b2c3", the same as the Who and Subject columns. */
const short = (id: unknown): string =>
  typeof id === 'string' && id.length > 6 ? `…${id.slice(-6)}` : String(id);
const staff = (id: unknown): string =>
  typeof id === 'string' && id ? `staff ${short(id)}` : 'the system';

/** "page_studio" → "page studio", "clearedAdditions" → "cleared additions". */
export const words = (name: string): string =>
  name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_.]+/g, ' ')
    .toLowerCase()
    .trim();

const list = (value: unknown): string[] =>
  Array.isArray(value) ? value.map((item) => text(item)) : [];
const listOr = (value: unknown, none = 'none'): string =>
  list(value).join(', ') || none;
const onOff = (value: unknown): string =>
  value === true ? 'on' : value === false ? 'off' : 'not set';
const yesNo = (value: unknown): string => (value ? 'yes' : 'no');
const naira = (minor: unknown): string => {
  if (typeof minor !== 'string' && typeof minor !== 'number') return 'not set';
  try {
    return formatNaira(minor);
  } catch {
    return String(minor);
  }
};

/** One value, readable, for the fallback and the parts of each sentence. */
function text(value: unknown): string {
  if (value === null || value === undefined) return 'none';
  if (typeof value === 'boolean') return yesNo(value);
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') return UUID.test(value) ? short(value) : value;
  if (Array.isArray(value)) return listOr(value);
  if (typeof value === 'object') {
    const record = value as Change;
    if ('from' in record && 'to' in record && Object.keys(record).length === 2)
      return `${text(record.from)} → ${text(record.to)}`;
    if (typeof record.name === 'string') return record.name;
    return fallback(record) || 'none';
  }
  return String(value);
}

/** "name: value; name: value" for a shape with no sentence of its own. */
export function fallback(change: Change): string {
  return Object.entries(change)
    .filter(([key]) => !SECRET_KEY.test(key))
    .map(([key, value]) => `${words(key)}: ${text(value)}`)
    .join('; ');
}

/** "2 December 2026", in Lagos time; the value as it is when it isn't a time. */
const lagosDay = (value: unknown): string => {
  const time = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isNaN(time)
    ? text(value)
    : new Intl.DateTimeFormat('en-GB', {
        dateStyle: 'long',
        timeZone: 'Africa/Lagos',
      }).format(time);
};
/** A handover's page: what it was called before, or that it is new. */
const was = (previous: unknown): string =>
  typeof previous === 'string' && previous
    ? `which was @${previous}`
    : 'a new page';

/** The staff change that ended claim links automatically (username handover). */
const TRIGGER_WORDS: Record<string, string> = {
  'staff.removed': 'a removal from staff',
  'staff.role_changed': 'a role move',
  'staff.role_updated': 'a role edit',
  'staff.access_changed': 'a change to personal access',
};

/** Joins the parts that apply, skipping empty ones. */
const parts = (...items: (string | false | null | undefined)[]): string =>
  items.filter(Boolean).join('; ');

const cleared = (c: Change) =>
  parts(
    list(c.clearedAdditions).length > 0 &&
      `cleared additions: ${listOr(c.clearedAdditions)}`,
    list(c.clearedRemovals).length > 0 &&
      `cleared removals: ${listOr(c.clearedRemovals)}`,
  );

const approved = (c: Change) =>
  typeof c.approvedBy === 'string' && c.approvedBy
    ? `approved by ${staff(c.approvedBy)}`
    : null;

/** Basis points as staff read them: "5%", "4.5%". */
const pct = (bps: unknown) => {
  const n = Number(bps);
  if (!Number.isInteger(n) || n < 0) return '?';
  const frac = String(n % 100)
    .padStart(2, '0')
    .replace(/0+$/, '');
  return `${Math.floor(n / 100)}${frac ? `.${frac}` : ''}%`;
};
/** A plan fee pair as staff read it: "Free 5%, Pro 3%". */
const planFees = (value: unknown): string => {
  if (typeof value !== 'object' || value === null) return '—';
  const { freeBps, proBps } = value as Record<string, unknown>;
  return `Free ${pct(freeBps)}, Pro ${pct(proBps)}`;
};
/** The card cost (26 Nov 2026): "2% + ₦45, margin ₦15". */
const cardCost = (value: unknown): string => {
  if (typeof value !== 'object' || value === null) return '—';
  const { rateBps, fixedMinor, marginMinor } = value as Record<string, unknown>;
  return `${pct(rateBps)} + ${naira(fixedMinor)}, margin ${naira(marginMinor)}`;
};

/**
 * You collect's settings (Task 12): only those that moved, as staff read them. The two retired day
 * fields stay so that records written before they were retired still read.
 */
const COLLECT_SETTING_WORDS: [string, string, (v: unknown) => string][] = [
  ['capMinor', 'holding cap', naira],
  ['capDays', 'holding days', (v) => `${text(v)} days`],
  ['reminderDays', 'reminders', (v) => `days ${listOr(v)}`],
  ['delayHours', 'new-recipient delay', (v) => `${text(v)} h`],
  ['delayForDays', 'delay for', (v) => `${text(v)} days`],
  ['firstWithdrawalCapMinor', 'first withdrawal cap', naira],
  ['newDailyLimitMinor', 'new-account daily limit', naira],
  ['newDailyLimitDays', 'daily limit for', (v) => `${text(v)} days`],
  ['allowanceMinor', 'allowance with no wait', naira],
  ['reserveWarningMinor', 'reserve warning', naira],
  ['reserveCriticalMinor', 'reserve critical', naira],
];
/** Only the settings in `list` that moved, as "name from → to". */
const settingsMoved =
  (list: [string, string, (v: unknown) => string][]) =>
  (from: unknown, to: unknown): string => {
    const a = (typeof from === 'object' && from !== null ? from : {}) as Change;
    const b = (typeof to === 'object' && to !== null ? to : {}) as Change;
    const moved = list
      .filter(([key, , say]) => say(a[key]) !== say(b[key]))
      .map(([key, name, say]) => `${name} ${say(a[key])} → ${say(b[key])}`);
    return moved.join(', ') || 'no change';
  };
const collectSettingsMoved = settingsMoved(COLLECT_SETTING_WORDS);

/** The Giving limits (slice 3a): only those that moved. */
const givingLimitsMoved = settingsMoved([
  ['dailyLimitMinor', 'daily limit', naira],
  ['firstWithdrawalCapMinor', 'first withdrawal', naira],
  ['allowanceMinor', 'no-wait allowance', naira],
  ['delayHours', 'wait', (v) => `${text(v)} h`],
]);

/** One organisation's own Giving fee, or the rate everyone else pays when it has none. */
const givingFee = (bps: unknown): string =>
  bps === null || bps === undefined ? 'the Giving rate' : pct(bps);

/** The settings for tips in dollars (ADR-0018), or "not set" before the first. Amounts in cents. */
const dollarTips = (value: unknown): string => {
  if (typeof value !== 'object' || value === null) return 'not set';
  const c = value as Record<string, unknown>;
  const dollars = (cents: unknown) => `$${(Number(cents) / 100).toFixed(2)}`;
  return `card cost ${pct(c.cardRateBps)} + ${dollars(c.cardFixedMinor)}, smallest tip ${dollars(c.minMinor)}, ${pct(c.cushionBps)} off the rate`;
};

/** The app fee cap (step 9, F8): "10%, the app pays processing", or "not set" before the first. */
const appFeeCap = (value: unknown): string => {
  if (typeof value !== 'object' || value === null) return 'not set';
  const { capBps, processingPayer } = value as Record<string, unknown>;
  const payer =
    processingPayer === 'tipme'
      ? 'TipMe pays processing'
      : 'the app pays processing';
  return `${pct(capBps)}, ${payer}`;
};
/** An app's custom TipMe rate (step 9, F9), or the plan's rate when it has none. */
const appRate = (value: unknown): string => {
  const bps =
    typeof value === 'object' && value !== null
      ? (value as Record<string, unknown>).bps
      : null;
  return bps === null || bps === undefined ? 'the plan’s rate' : pct(bps);
};

/** The sandbox record's note (approved default 9), as staff wrote it. */
const sandboxNote = (value: unknown): string => {
  const note =
    typeof value === 'object' && value !== null
      ? (value as Record<string, unknown>).note
      : null;
  return typeof note === 'string' ? note : '';
};

/** Each known action's record, as a sentence. */
const SENTENCES: Record<string, (c: Change, subject: string) => string> = {
  'feature_switch.set': (c, s) =>
    parts(`Switch ${s}: ${onOff(c.from)} → ${onOff(c.to)}`, approved(c)),
  'dashboard_trial.added': (c) => `Dashboard trial: ${text(c.to)} group`,
  'dashboard_trial.moved': (c) =>
    `Dashboard trial: ${text(c.from)} group → ${text(c.to)} group`,
  'dashboard_trial.removed': (c) =>
    `Dashboard trial: ${text(c.from)} group → out of it`,
  'display_setting.set': (c, s) =>
    `Setting ${s}: ${text(c.from)} → ${text(c.to)}`,
  'pro.price_changed': (c) =>
    parts(`Pro price: ${naira(c.from)} → ${naira(c.to)} a month`, approved(c)),
  'plan_fees.changed': (c) =>
    parts(
      `TipMe’s fee per plan: ${planFees(c.from)} → ${planFees(c.to)}`,
      approved(c),
    ),
  'card_costs.changed': (c) =>
    parts(`Card cost: ${cardCost(c.from)} → ${cardCost(c.to)}`, approved(c)),
  'collect_settings.changed': (c) =>
    parts(
      `You collect limits: ${collectSettingsMoved(c.from, c.to)}`,
      approved(c),
    ),
  'collect_transfers.paused': (c) =>
    parts('You collect transfers paused', approved(c)),
  'collect_transfers.resumed': (c) =>
    parts('You collect transfers resumed', approved(c)),
  // Moving an older account to You collect (board batch 50, 1 Jan 2027).
  'collect_move.offered': (c) =>
    `Offered a move to You collect, until ${lagosDay(c.lastDay)}`,
  'collect_move.withdrawn': () =>
    'Took back the offer of a move to You collect',
  'collect_move.accepted': () => 'Moved to You collect by adding their bank',
  'business_pro.price_changed': (c) =>
    parts(
      `Business Pro price: ${naira(c.from)} → ${naira(c.to)} a month`,
      approved(c),
    ),
  // Owner, 28 Dec 2026: one business's daily withdrawal limit.
  'business.daily_limit_changed': (c, s) =>
    parts(
      `Daily withdrawal limit for business ${short(s)}: ${naira(c.from)} → ${naira(c.to)}`,
      approved(c),
    ),
  'giving_pro.price_changed': (c) =>
    parts(
      `Giving Pro price: ${naira(c.from)} → ${naira(c.to)} a month`,
      approved(c),
    ),
  // Giving slice 3a: the Giving fee rates, one organisation's own fee, and the Giving limits.
  'giving_fees.changed': (c) =>
    parts(`Giving fees: ${planFees(c.from)} → ${planFees(c.to)}`, approved(c)),
  'giving_fee.set': (c, s) =>
    parts(
      `Giving fee for organisation ${text(s)}: ${givingFee(c.from)} → ${givingFee(c.to)}`,
      approved(c),
    ),
  'giving_limits.changed': (c) =>
    parts(`Giving limits: ${givingLimitsMoved(c.from, c.to)}`, approved(c)),

  'username.released': (c) => `Was held for take-back ${short(c.takeBackId)}`,
  'username.free_change_used': (c) =>
    `Free change @${text(c.from)} → @${text(c.to)} (${
      c.resetId ? 'after an account reset' : `take-back ${short(c.takeBackId)}`
    })`,
  'username.take_back_started': (c) =>
    parts(
      `Take-back ${short(c.takeBackId)} of a ${words(text(c.kind))} name`,
      `category: ${words(text(c.category))}`,
      `${text(c.noticeDays)} days’ notice`,
      c.profileId ? `page ${short(c.profileId)}` : null,
      `asked by ${staff(c.requestedBy)}`,
      approved(c),
    ),
  'username.take_back_cancelled': (c) =>
    `Take-back ${short(c.takeBackId)}, which was ${words(text(c.stateBefore))}`,
  'username.take_back_done': (c) =>
    parts(
      `Take-back ${short(c.takeBackId)}: ${words(text(c.outcome))}`,
      c.newHandle ? `new name @${text(c.newHandle)}` : null,
      c.noticedVia ? `notice seen by ${words(text(c.noticedVia))}` : null,
    ),
  'username.handover_link_created': (c) =>
    parts(
      `Claim link ${short(c.linkId)} for reservation ${short(c.reservationId)}, until ${lagosDay(c.expiresAt)}`,
      c.replacedLinkId ? `replaced link ${short(c.replacedLinkId)}` : null,
    ),
  'username.handover_link_cancelled': (c) =>
    parts(
      `Claim link ${short(c.linkId)} for reservation ${short(c.reservationId)}`,
      typeof c.trigger === 'string'
        ? `ended automatically after ${TRIGGER_WORDS[c.trigger] ?? words(c.trigger)} by ${staff(c.triggeredBy)}`
        : null,
    ),
  'username.claimed_via_link': (c) =>
    parts(
      `Claimed through link ${short(c.linkId)} (reservation ${short(c.reservationId)}) by page ${short(c.profileId)}, ${was(c.previous)}`,
      `link made by ${staff(c.linkCreatedBy)}`,
    ),
  'username.account_lookup': (c) =>
    `Looked up by ${words(text(c.by))}; found ${
      list(c.found).length === 0
        ? 'nobody'
        : `account ${list(c.found).join(', ')}`
    }`,
  'username.assigned': (c) =>
    parts(
      `Given to page ${short(c.profileId)}, ${was(c.previous)} (reservation ${short(c.reservationId)})`,
      c.cancelledLinkId ? `cancelled link ${short(c.cancelledLinkId)}` : null,
    ),
  'username.take_back_noticed': (c) =>
    `Take-back ${short(c.takeBackId)}: notice seen by ${words(text(c.via))}`,

  'account_reset.requested': (c) =>
    parts(
      `Link valid until ${lagosDay(c.expiresAt)}`,
      c.paymentSetup === 'keep'
        ? 'payment setup will be kept, as it has received money'
        : 'payment setup that was never used will be cleared',
    ),
  'account_reset.cancelled': (c) => {
    if (typeof c.trigger !== 'string')
      return 'Cancelled before the account owner answered';
    const why: Record<string, string> = {
      email_changed: 'the account’s email changed',
      account_deleted: 'the account was deleted',
      page_suspended: 'the page was paused',
      staff_access: `${staff(c.requestedBy)}, who asked, lost access after ${
        TRIGGER_WORDS[text(c.staffChange)] ?? words(text(c.staffChange))
      } by ${staff(c.triggeredBy)}`,
    };
    return `Ended automatically: ${why[c.trigger] ?? words(c.trigger)}`;
  },
  'account_reset.declined': () =>
    'They declined, so the page was left as it is',
  'account_reset.completed': (c) => {
    const archived = list(c.archivedAccountIds).length;
    const banks = list(c.replacedDestinationIds).length;
    return parts(
      'The page started again',
      c.paymentSetup === 'keep'
        ? 'payment setup was kept, as it has received money'
        : 'payment setup that was never used was cleared',
      archived > 0 &&
        `${archived} payment ${archived === 1 ? 'account' : 'accounts'} archived`,
      banks > 0 && `${banks} saved ${banks === 1 ? 'bank' : 'banks'} replaced`,
    );
  },

  'announcement.created': (c) =>
    `Revision ${text(c.revision)}, for ${words(text(c.audience))}`,
  'announcement.edited': (c) =>
    `Revision ${text(c.revision)}; changed ${list(c.fields).map(words).join(', ') || 'nothing'}`,
  'announcement.test_sent': (c) => `Test of revision ${text(c.revision)}`,
  'announcement.cancelled': (c) =>
    `Was ${words(text(c.was))}; ${text(c.queued)} of ${text(c.recipients)} emails queued`,
  'announcement.send_started': (c) =>
    parts(
      `Revision ${text(c.revision)} to ${words(text(c.audience))}, ${text(c.recipients)} people`,
      `asked by ${staff(c.askedBy)}`,
      approved(c),
    ),
  'announcement.sent': (c) =>
    `${text(c.queued)} of ${text(c.recipients)} emails queued`,

  'role.created': (c) =>
    `Role “${text(c.name)}” with ${listOr(c.permissions, 'no permissions')}`,
  'role.updated': (c) => {
    const name = c.name as Change | undefined;
    return (
      parts(
        list(c.added).length > 0 && `added: ${listOr(c.added)}`,
        list(c.removed).length > 0 && `removed: ${listOr(c.removed)}`,
        name && `name: “${text(name.from)}” → “${text(name.to)}”`,
        c.description !== undefined && 'description changed',
      ) || 'No change to permissions'
    );
  },
  'role.deleted': (c) =>
    `Role “${text(c.name)}”, which had ${listOr(c.permissions, 'no permissions')}`,

  'staff.access_changed': (c) =>
    parts(
      list(c.added).length > 0 && `added: ${listOr(c.added)}`,
      list(c.removed).length > 0 && `removed: ${listOr(c.removed)}`,
      cleared(c),
    ) || 'No change',
  'staff.role_changed': (c) =>
    parts(
      `Role: ${text(c.from)} → ${text(c.to)}`,
      list(c.gains).length > 0 && `gains: ${listOr(c.gains)}`,
      list(c.losses).length > 0 && `loses: ${listOr(c.losses)}`,
      cleared(c),
    ),
  'staff.added': (c) =>
    parts(
      `Role ${text(c.role)}`,
      `${c.account === 'existing' ? 'existing' : 'new'} account ${text(c.email)}`,
      c.restored ? 'restored after removal' : null,
      Number(c.recoveriesCancelled) > 0 &&
        `${text(c.recoveriesCancelled)} account recoveries cancelled`,
      `invitation ${words(text(c.delivery))}`,
      cleared(c),
    ),
  'staff.invitation_resent': (c) =>
    `Link sent to ${text(c.linkSentTo)} (${words(text(c.delivery))})`,
  'staff.removed': (c) =>
    parts(`Role ${text(c.role)}`, `loses: ${listOr(c.losses)}`, cleared(c)),
  'staff.authenticator_reset': (c) =>
    parts(
      c.authenticatorRemoved
        ? 'Authenticator removed'
        : 'No authenticator was set',
      `link sent to ${text(c.linkSentTo)} (${words(text(c.delivery))})`,
    ),
  'staff.invitation_declined': (c) =>
    parts(
      c.via === 'account_deleted'
        ? 'Their account was deleted'
        : 'They declined',
      c.role ? `role ${text(c.role)}` : null,
      cleared(c),
    ),
  'staff.owner_granted': (c) => granted(c),
  'staff.release_check_granted': (c) => granted(c),

  'account.recovery_refused_staff': (c) =>
    `Recovery to ${text(c.newEmail)} refused`,
  'account.recovery_developer_off': (c) =>
    parts(
      `Live keys switched off: ${text(c.keys)}`,
      `live webhooks: ${text(c.webhooks)}`,
      `connected apps: ${text(c.connections)}`,
      `own apps’ secrets: ${text(c.appSecrets)}`,
      `own apps’ live webhooks: ${text(c.appWebhooks)}`,
    ),
  'account.email_set_by_script': (c) =>
    parts(
      `Email ${text(c.from)} → ${text(c.to)}`,
      `staff account: ${yesNo(c.staff)}`,
      `old address told: ${yesNo(c.oldAddressNotified)}`,
    ),

  'changelog.edited': (c) =>
    `#${text(c.number)} revision ${text(c.revision)}; changed ${list(c.fields).map(words).join(', ') || 'nothing'}`,
  'changelog.approved': (c) =>
    parts(
      `#${text(c.number)} revision ${text(c.revision)} for ${words(text(c.audience))}`,
      c.restored ? 'shown again' : null,
      c.askedBy ? `asked by ${staff(c.askedBy)}` : null,
    ),
  'changelog.withdrawn': (c) =>
    `#${text(c.number)} revision ${text(c.revision)}`,

  'serious_action.requested': (c) => `Asked for approval: ${summary(c)}`,
  'serious_action.repeated': (c) =>
    parts(
      `Asked again: ${summary(c)}`,
      `first asked by ${staff(c.requestedBy)}`,
    ),
  'serious_action.ran_alone': (c) =>
    `Ran without a second person (none was available): ${summary(c)}`,
  'serious_action.self_approved': (c) =>
    `Approved their own request, on staging: ${summary(c)}`,
  'serious_action.approved': (c) =>
    parts(
      `Approved: ${summary(c)}`,
      `asked by ${staff(c.requestedBy)}`,
      approved(c),
    ),
  'serious_action.ran': (c) =>
    parts(
      `Ran: ${summary(c)}`,
      `asked by ${staff(c.requestedBy)}`,
      approved(c),
    ),
  'serious_action.rejected': (c) =>
    parts(
      `Rejected: ${summary(c)}`,
      `asked by ${staff(c.requestedBy)}`,
      `rejected by ${staff(c.rejectedBy)}`,
    ),
  'serious_action.cancelled': (c) =>
    parts(`Cancelled: ${summary(c)}`, `asked by ${staff(c.requestedBy)}`),
  'serious_action.expired': (c) =>
    parts(`Expired: ${summary(c)}`, `asked by ${staff(c.requestedBy)}`),
  'serious_action.stale': (c) =>
    parts(
      `${(typeof c.why === 'string' && STALE_WORDS[c.why]) || 'It did not run.'} ${summary(c)}`,
      typeof c.detail === 'string' ? c.detail : null,
      `asked by ${staff(c.requestedBy)}`,
    ),
  // Public API step 10: a key staff revoked (O2) and a developer limit changed (O3).
  'api_key.staff_revoke': (c, s) =>
    `Revoked API key ${short(s)}: ${fromMap(KEY_REVOKE_WORDS, c.reason)}`,
  'developer_limits.changed': (c, s) =>
    parts(
      `${developerLimit(s)}: ${limitValue(c.from)} → ${limitValue(c.to)}`,
      approved(c),
    ),
  // Public API step 9: the app fee cap (F8) and an app's custom TipMe rate (F9). The agreement's
  // own words stay on the app; the log names only the rate.
  'app_fee_cap.changed': (c) =>
    parts(
      `App fee cap: ${appFeeCap(c.from)} → ${appFeeCap(c.to)}`,
      approved(c),
    ),
  'dollar_tips.changed': (c) =>
    parts(
      `Tips in dollars: ${dollarTips(c.from)} → ${dollarTips(c.to)}`,
      approved(c),
    ),
  'developer_app_rate.changed': (c, s) =>
    parts(
      `TipMe rate for app ${short(s)}: ${appRate(c.from)} → ${appRate(c.to)}`,
      approved(c),
    ),
  // Approved default 9: the record that the app fees sandbox test passed, with its note.
  'app_fee_sandbox.passed': (c) =>
    parts(
      `App fees sandbox test recorded as passed (“${sandboxNote(c.to)}”)`,
      approved(c),
    ),
};

/**
 * The server-written description of a serious action ("Refund ₦5,000 on Pro payment …"); without
 * one, the catalogue's words for the action, then its name in words.
 */
function summary(c: Change): string {
  if (typeof c.summary === 'string' && c.summary) return c.summary;
  if (typeof c.action !== 'string') return 'an action';
  return (
    (SERIOUS_ACTION_WORDS as Record<string, string>)[c.action] ??
    words(c.action)
  );
}

/** "Partly matches" → "partly matches", for the middle of a sentence. */
const lower = (value: string) => value.charAt(0).toLowerCase() + value.slice(1);
const fromMap = (map: Record<string, string>, value: unknown) =>
  typeof value === 'string' && map[value] ? lower(map[value]) : text(value);

/**
 * Actions whose whole reason is a compact record, with no written reason (bank-name check, ruling R4:
 * the details live in the reason). Counts and ids only, never a name or a number.
 */
const BARE_RECORDS: Record<string, (c: Change) => string> = {
  'collect_bank_name.viewed': (c) => {
    const count = Number(c.count);
    if (count === 0) return 'Viewed the list: no bank names waiting';
    return `Viewed ${text(c.count)} bank ${count === 1 ? 'name' : 'names'}`;
  },
  'collect_bank_name.review_opened': (c) =>
    parts(
      `Review opened: ${fromMap(BANK_NAME_OUTCOME_WORDS, c.outcome)}`,
      fromMap(BANK_NAME_SOURCE_WORDS, c.source),
    ),
  'collect_bank_name.refused': (c) =>
    `Refused the bank account on review ${short(c.reviewId)} (page ${short(c.profileId)})`,
  'giving_bank_name.refused': (c) =>
    `Refused the organisation’s bank account on review ${short(c.reviewId)} (organisation ${short(c.organisationId)})`,
  'business_bank_name.refused': (c) =>
    `Refused the business’s bank account on review ${short(c.reviewId)} (business ${short(c.businessId)})`,
};

/** Why staff revoked a key, as the log reads it. */
const KEY_REVOKE_WORDS: Record<string, string> = {
  leaked: 'it leaked',
  abuse: 'abuse',
  other: 'another reason',
};

/** "free:requests_per_minute" → "Free calls a minute (live)". */
function developerLimit(subject: string): string {
  const [plan = '', name = ''] = subject.split(':');
  const planWords = (DEVELOPER_PLAN_LABELS as Record<string, string>)[plan];
  const label = (DEVELOPER_LIMIT_LABELS as Record<string, string>)[name];
  if (!planWords || !label) return `Developer limit ${subject}`;
  return `${planWords} ${label.charAt(0).toLowerCase()}${label.slice(1)}`;
}

const limitValue = (value: unknown): string =>
  typeof value === 'number' ? value.toLocaleString('en') : text(value);

function bareRecord(action: string, reason: string): AuditWords | null {
  const sentence = BARE_RECORDS[action];
  if (!sentence || !reason.trimStart().startsWith('{')) return null;
  let record: unknown;
  try {
    record = JSON.parse(reason);
  } catch {
    return { reason: null, detail: 'Details could not be read' };
  }
  if (!record || typeof record !== 'object' || Array.isArray(record))
    return { reason: null, detail: 'Details could not be read' };
  try {
    return { reason: null, detail: sentence(record as Change) };
  } catch {
    return { reason: null, detail: fallback(record as Change) || null };
  }
}

function granted(c: Change): string {
  return parts(
    `Role: ${c.from ? words(text(c.from)) : 'none'} → ${words(text(c.to))}`,
    c.restored ? 'restored after removal' : null,
    cleared(c),
  );
}

/** Splits a stored reason into the written reason and the change record, if it holds one. */
function split(reason: string): {
  reason: string | null;
  change: string | null;
} {
  const found = MARKER.exec(reason);
  if (!found) return { reason, change: null };
  const rest = reason.slice(found.index + found[0].length);
  return {
    reason: reason.slice(0, found.index).trim() || null,
    // A record cut short has no closing bracket: JSON.parse refuses it, and it reads as unreadable.
    change: rest.endsWith(']') ? rest.slice(0, -1) : rest,
  };
}

/** An audit entry's reason and its change record, both in words for staff. */
export function auditWords(entry: {
  action: string;
  subjectId: string | null;
  reason: string | null;
}): AuditWords {
  if (!entry.reason) return { reason: null, detail: null };
  const bare = bareRecord(entry.action, entry.reason);
  if (bare) return bare;
  const { reason, change } = split(entry.reason);
  if (change === null) return { reason, detail: null };
  let record: unknown;
  try {
    record = JSON.parse(change);
  } catch {
    return { reason, detail: 'Details could not be read' };
  }
  if (!record || typeof record !== 'object' || Array.isArray(record))
    return { reason, detail: null };
  const sentence = SENTENCES[entry.action];
  const subject = entry.subjectId ?? 'unknown';
  let detail: string;
  try {
    detail = sentence
      ? sentence(record as Change, subject)
      : fallback(record as Change);
  } catch {
    detail = fallback(record as Change);
  }
  return { reason, detail: detail || null };
}

/**
 * Actions that write a plain reason or a bare record, and no change record (referral links, spec
 * 2026-12-08 §8; bank-name check), in words for the log's Action column; the action's own name stays
 * beside them.
 */
const ACTION_WORDS: Record<string, string> = {
  'referral.brm_made': 'Made an account a BRM',
  'referral.brm_ended': 'Ended a BRM period',
  'referral.code_set': 'Gave an account a custom referral code',
  'referral.code_off': 'Switched a referral code off',
  'referral.flag_cleared': 'Cleared a referral flag',
  'referral.settings_changed': 'Changed when a referral qualifies',
  'referral.excluded': 'Excluded a referral from the counts',
  'referral.reassigned': 'Changed who a referral is credited to',
  'referral.exported': 'Downloaded a BRM’s referrals as a CSV',
  // Bank-name check (spec 2026-12-09 §3.3); approving is a serious action, read by its summary.
  'collect_bank_name.viewed': 'Viewed the bank names waiting for a decision',
  'collect_bank_name.review_opened':
    'A bank account name needs a staff decision',
  'collect_bank_name.refused': 'Refused a bank account whose name didn’t match',
  'giving_bank_name.refused':
    'Refused an organisation’s bank account whose name didn’t match',
  'business_bank_name.refused':
    'Refused a business’s bank account whose name didn’t match',
  // Preview emails for the new dashboard (owner, 13 Dec 2026): the subject is the entry's id.
  'dashboard_preview.email_added':
    'Added a preview email for the new dashboard',
  'dashboard_preview.email_removed':
    'Removed a preview email for the new dashboard',
  // The redesigned dashboard's side-by-side trial (25 Dec 2026): the entry's id, never the address.
  'dashboard_trial.added': 'Added someone to the dashboard trial',
  'dashboard_trial.moved': 'Moved someone in the dashboard trial',
  'dashboard_trial.removed': 'Removed someone from the dashboard trial',
};

/** An audit action in words, or null where its name is all there is (the column shows that). */
export function auditActionWords(entry: {
  action: string;
  subjectId: string | null;
}): string | null {
  if (
    entry.action === 'feature_switch.set' &&
    entry.subjectId &&
    isFeatureSwitch(entry.subjectId)
  )
    return `Set the “${FEATURE_SWITCH_CATALOGUE[entry.subjectId].label}” switch`;
  // Public API step 10: a key GitHub's report revoked, a leak alert marked handled (review m9).
  if (entry.action === 'api_key.github_revoke')
    return `GitHub’s report revoked key ${short(entry.subjectId)}`;
  if (entry.action === 'api_key_alert.handled')
    return `Marked leak alert ${short(entry.subjectId)} handled`;
  return ACTION_WORDS[entry.action] ?? null;
}
