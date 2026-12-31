import type {
  GivingAdminRow,
  GivingAuditAction,
  GivingAuditRow,
  GivingLapseKeep,
  GivingOrganisationDetail,
  GivingPro,
  GivingReportKind,
} from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import {
  GIVING_FREE_ADMIN_LIMIT,
  GIVING_FREE_CATEGORY_LIMIT,
  GIVING_FREE_RANGE_DAYS,
  GIVING_PRO_ADMIN_LIMIT,
} from '@tipme/domain';
import { paidUntil } from './giving/pro-plan.ts';
import { longDateOf, timeOf } from './lagos-time.ts';
import { periodWords } from './redesign-giving-given.ts';
import { groupGifts } from './redesign-giving-gifts.ts';

// Words and rules for Reports, What changed and Plan in the redesigned Giving (batch 10, approved
// 27 Dec 2026). Pure, so unit tested. Every date, price and count is the API's; the limits are the
// domain's.

// ---------- reports ----------

/** "1 to 27 December 2026": always with its year, as the file is kept. */
export const reportDates = (period: { from: string; to: string }) =>
  periodWords('custom', period, '').replace(/^on /, '');

export const REPORT_WORDS: Record<
  GivingReportKind,
  { title: string; small: string }
> = {
  summary: {
    title: 'Everything',
    small: 'Totals, purposes, branches, how people gave, and every gift',
  },
  category: { title: 'By purpose', small: 'What was given to each one' },
  branch: { title: 'By branch', small: 'What was given at each one' },
  settlement: {
    title: 'Money and your bank',
    small: 'Given, fees, what reached your bank, and each withdrawal',
  },
};

// ---------- what changed ----------

export const LOG_WORDS: Record<GivingAuditAction, string> = {
  'category.add': 'Added a purpose',
  'category.change': 'Changed a purpose',
  'category.archive': 'Closed a purpose',
  'category.delete': 'Removed a purpose',
  'branch.add': 'Added a branch',
  'branch.change': 'Changed a branch',
  'branch.close': 'Closed a branch',
  'branches.on': 'Turned branches on',
  'branches.off': 'Turned branches off',
  'admin.invite': 'Invited someone',
  'admin.join': 'Someone joined',
  'admin.remove': 'Removed someone',
  'profile.change': 'Changed your organisation’s details',
  'verification.submit': 'Sent your details to TipMe',
  // The log doesn't say what TipMe decided.
  'verification.decided': 'Checked your organisation’s details',
  'plan.change': 'Changed the plan',
  'export.csv': 'Downloaded the gifts',
  'export.report': 'Downloaded a report',
  'look.change': 'Changed the look of your page',
  'settings.change': 'Changed what people are asked',
  'route.switched': 'Changed how gifts reach you',
  'direct_account.started':
    'Started setting up your account with our payment partner',
  'giving.bank_saved': 'Saved the bank account',
  'giving.bank_review_decided': 'Checked the name on your bank',
  'giving.withdrawal_requested': 'Asked to withdraw',
  'giving.may_withdraw_changed': 'Changed who can withdraw',
};

/** The changes under their Lagos days, newest first as the API sends them. */
export const logDays = (rows: readonly GivingAuditRow[], today: string) =>
  groupGifts(
    rows.map((row) => ({ ...row, createdAt: row.at })),
    today,
  ).map(({ title, gifts }) => ({ title, rows: gifts }));

export const logLine = ({ you, actor, at }: GivingAuditRow) =>
  `${you ? 'You' : (actor ?? 'TipMe')}, ${timeOf(at)}`;

// ---------- plan ----------

type Paused = GivingLapseKeep['paused'];

/** Inside a month that was paid for, or its last days: the same test as givingPlanView. */
const running = ({ period }: GivingPro, now: number) =>
  period && now < Date.parse(period.graceEndsAt) ? period : null;
const ended = (period: NonNullable<GivingPro['period']>, now: number) =>
  period.status === 'GRACE' || now >= Date.parse(period.endsAt);

/** Dates in one sentence: the year only when it isn't this one, or the one just said. */
function dates(now: number) {
  let said = longDateOf(new Date(now).toISOString()).slice(-4);
  return (iso: string) => {
    const full = longDateOf(iso);
    const year = full.slice(-4);
    const words = year === said ? full.slice(0, -5) : full;
    said = year;
    return words;
  };
}

/** Under the plan's name: until when, and what happens then. */
export function planLine(
  state: GivingPro,
  /** What a lapse put away; null until read. */
  paused: Paused | null,
  now: number = Date.now(),
  /** False in the phone app, which sells no Giving Pro and so asks nobody to renew (ADR-0019). */
  sold = true,
): string {
  const day = dates(now);
  const period = running(state, now);
  if (period && ended(period, now))
    return `Your month ended on ${day(period.endsAt)}. Everything keeps working until ${day(period.graceEndsAt)}.${sold ? ' Renew by then to keep it.' : ''}`;
  if (period)
    return `Paid until ${day(period.endsAt)}. ${
      state.next
        ? `The next month is paid too, until ${day(state.next.endsAt)}.`
        : `${sold ? 'If you don’t renew' : 'After that'}, everything keeps working until ${day(period.graceEndsAt)}.`
    }`;
  if (state.plan === 'pro') return '';
  if (!state.lapsedAt) return 'For one place and a small team.';
  const away = [
    paused?.categories &&
      `${paused.categories} ${paused.categories === 1 ? 'purpose is' : 'purposes are'} put away`,
    paused?.admins &&
      `${paused.admins} ${paused.admins === 1 ? 'person' : 'people'} can’t get in`,
  ].filter(Boolean);
  return [
    `Giving Pro ended on ${day(state.lapsedAt)}.`,
    ...(away.length ? [`${away.join(' and ')}.`] : []),
    sold ? 'Renew and everything comes back as it was.' : 'Nothing is deleted.',
  ].join(' ');
}

/** Whether the owner has something to do about it: in its last days, or after it ended. */
export function planNeeds(state: GivingPro, now: number = Date.now()): boolean {
  if (state.openPurchase) return false;
  const period = running(state, now);
  return period ? ended(period, now) : state.lapsedAt !== null;
}

/** Whether a payment waited for came to anything: more time is paid for than when it was opened. */
export function landed(
  before: string | null,
  state: Pick<GivingPro, 'period' | 'next'>,
): boolean {
  const until = paidUntil(state);
  return (
    until !== null &&
    (before === null || Date.parse(until) > Date.parse(before))
  );
}

/** It closed without that: never paid, or paid wrongly and being checked. The API doesn't say which. */
export const UNCONFIRMED =
  'That payment wasn’t confirmed, so nothing was added. If money left your account, contact us before you pay again.';

export function planUse(
  plan: 'free' | 'pro',
  /** Purposes people can choose now; null until read. */
  showing: number | null,
  team: readonly Pick<GivingAdminRow, 'role' | 'paused'>[] | null,
): { label: string; used: number | null; limit: number | null }[] {
  // Someone a lapse locked out holds no place.
  const people =
    team?.filter(({ role, paused }) => role !== 'owner' && !paused).length ??
    null;
  const meter = (label: string, used: number | null, limit: number | null) => ({
    label,
    used: used !== null && limit !== null ? Math.min(used, limit) : used,
    limit,
  });
  const free = plan === 'free';
  return [
    meter(
      'Purposes showing',
      showing,
      free ? GIVING_FREE_CATEGORY_LIMIT : null,
    ),
    meter(
      'People besides you',
      people,
      free ? GIVING_FREE_ADMIN_LIMIT : GIVING_PRO_ADMIN_LIMIT,
    ),
  ];
}

/** What Giving Pro adds. The fee is left out: the API gives the dashboard no fee to say. */
export const PLAN_PERKS: readonly { title: string; small: string }[] = [
  {
    title: 'Branches, each with its own page and codes',
    small: 'Not on Free',
  },
  {
    title: 'As many purposes as you like',
    small: `Free shows ${GIVING_FREE_CATEGORY_LIMIT}`,
  },
  {
    title: `${GIVING_PRO_ADMIN_LIMIT} people, with Finance, Viewer and Branch admin`,
    small: 'Free covers you and one more',
  },
  {
    title: 'Reports as PDF and Excel',
    small: 'Free downloads a plain list of gifts',
  },
  {
    title: 'Up to three years at a time',
    small: `Free shows ${GIVING_FREE_RANGE_DAYS} days`,
  },
  {
    title: 'Every style and colour for your page',
    small: 'Free has Classic',
  },
  { title: 'A summary by email each week', small: 'Not on Free' },
];

/** Where the button would be, when a month can't be bought now. */
export function buyWords(
  plan: 'free' | 'pro',
  { name, status }: Pick<GivingOrganisationDetail, 'name' | 'status'>,
): string {
  const can = plan === 'pro' ? 'You can renew once' : 'You can get it once';
  if (status === 'suspended') return `${can} ${name} is back on.`;
  if (status === 'pending') return `${can} TipMe verifies you.`;
  return 'You can’t renew it yet: it isn’t on sale right now.';
}

const PLAN = GIVING_COPY.setup.plan;

/** Today's refusals as they are, but for the two the board shortens. */
export const refusalWords = (line: string): string =>
  line === PLAN.priceChanged
    ? 'The price has changed. This is the new one.'
    : line === PLAN.unavailable
      ? 'We can’t take this payment right now. Try again in a few minutes.'
      : line;

/** The HQ admin who has helped longest: who stays when nobody is chosen (the domain's rule). */
export const keptLongest = (admins: GivingLapseKeep['admins']): string | null =>
  [...admins].sort(
    (a, b) =>
      Date.parse(a.joinedAt) - Date.parse(b.joinedAt) ||
      (a.adminId < b.adminId ? -1 : 1),
  )[0]?.adminId ?? null;
