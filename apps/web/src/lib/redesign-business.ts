import type {
  BusinessFreeLimits,
  BusinessPlanName,
  BusinessShareRow,
  BusinessStatus,
  LocationInsights,
  MemberRow,
} from '@tipme/contracts';
import { longDateOf } from './lagos-time.ts';

// Words and rules for the redesigned Business (batch 4, approved 24 Dec 2026). Pure, so unit tested.
// Every count, limit and date is the API's.

export const BUSINESS_PARTS = [
  { id: 'week', title: 'This week' },
  { id: 'reports', title: 'Reports' },
  { id: 'today', title: 'On today' },
  { id: 'team', title: 'Team' },
  { id: 'places', title: 'Places and codes' },
  { id: 'look', title: 'Customers’ page' },
  { id: 'share', title: 'Share of tips' },
  { id: 'money', title: 'Money' },
  { id: 'plan', title: 'Plan' },
  { id: 'details', title: 'Details' },
] as const;
export type BusinessPart = (typeof BUSINESS_PARTS)[number]['id'];

/** Today's section names: mails, the bell, the checkout and printed help lead to these. */
const OLD_PLACES: ReadonlyMap<string, BusinessPart> = new Map([
  ['this-week', 'week'],
  ['notes', 'week'],
  ['on-today', 'today'],
  ['people', 'team'],
  ['managers', 'team'],
  ['locations', 'places'],
  ['codes', 'places'],
  ['shares', 'share'],
  ['business-bank', 'money'],
]);

/** The part an address opens; null for none (the list on a phone, this week on a computer). */
export function partOf(hash: string): BusinessPart | null {
  const name = hash.replace(/^#/, '');
  return (
    BUSINESS_PARTS.find((part) => part.id === name)?.id ??
    OLD_PLACES.get(name) ??
    null
  );
}

/** Money and the customers' page are the owners'; the plan and the extras show only where they are on. */
export const partsFor = ({
  owner,
  plans,
  extras,
}: {
  owner: boolean;
  plans: boolean;
  extras: boolean;
}) =>
  BUSINESS_PARTS.filter(
    ({ id }) =>
      (id !== 'money' || owner) &&
      (id !== 'look' || (owner && extras)) &&
      (id !== 'plan' || plans) &&
      (id !== 'reports' || extras),
  );

const places = (n: number) => (n === 1 ? 'one place' : `${n} places`);
/** "2 of your 5 staff", or "2 of your staff" until the team is read. */
const someOf = (n: number, all: number | null) =>
  `${n} of your ${all === null ? '' : `${all} `}staff`;

/** What Free means for a business over it; null for one that fits. */
export function freeLine(
  free: BusinessFreeLimits | undefined,
  staff: number | null,
): string | null {
  if (!free?.overLimit) return null;
  return `After that, only ${someOf(free.staffLimit, staff)} can take tips here, at ${places(free.locationLimit)}. Everyone stays on your team.`;
}

/**
 * The notice above every part about Business Pro ending: in the days to pay, between the end and the
 * day Free's limits start, and while they are on. Null when there is nothing to say.
 */
export function freeNotice({
  free,
  staff,
  lapsedAt,
  graceEndsAt,
}: {
  free: BusinessFreeLimits | undefined;
  /** People on the team; null until read. */
  staff: number | null;
  lapsedAt: string | null;
  /** The last day to pay for the next month, while in those days. */
  graceEndsAt: string | null;
}): { title: string; body: string; kind: 'grace' | 'soon' | 'ended' } | null {
  if (graceEndsAt)
    return {
      kind: 'grace',
      title: 'Your Business Pro month has ended.',
      body: `Pay by ${longDateOf(graceEndsAt)} to keep it.${
        free?.overLimit
          ? ` After that, only ${someOf(free.staffLimit, staff)} can take tips here, at ${places(free.locationLimit)}.`
          : ''
      }`,
    };
  if (!free?.overLimit) return null;
  if (free.applies) {
    const people = free.pausedMemberIds.length;
    return {
      kind: 'ended',
      title: lapsedAt
        ? `Business Pro ended on ${longDateOf(lapsedAt)}.`
        : 'Business Pro has ended.',
      body: `Free covers ${free.staffLimit} staff at ${places(free.locationLimit)}, so ${
        people > 0
          ? `${someOf(people, staff)} can’t take tips here now`
          : `${free.pausedLocationIds.length} of your places can’t take tips now`
      }. Nobody has left your team.`,
    };
  }
  if (!lapsedAt || !free.startsAt) return null;
  return {
    kind: 'soon',
    title: 'Business Pro has ended.',
    body: `From ${longDateOf(free.startsAt)}, only ${someOf(free.staffLimit, staff)} can take tips here, at ${places(free.locationLimit)}.`,
  };
}

type Staff = Pick<MemberRow, 'memberId' | 'locationId'>;

/** Who is ticked when the picker shows a place: who takes tips there now, else its first people. */
export function startingPick(
  free: BusinessFreeLimits,
  locationId: string,
  staff: readonly Staff[],
): string[] {
  const here = staff
    .filter((person) => person.locationId === locationId)
    .map((person) => person.memberId);
  const now = free.memberIds.filter((id) => here.includes(id));
  return (now.length > 0 ? now : here).slice(0, free.staffLimit);
}

export function togglePick(
  picked: readonly string[],
  id: string,
  limit: number,
): string[] {
  if (picked.includes(id)) return picked.filter((other) => other !== id);
  return picked.length < limit ? [...picked, id] : [...picked];
}

export function pickLine(free: BusinessFreeLimits): string {
  if (!free.applies)
    return `This starts only if Business Pro ends. If you don’t choose, it’s the ${free.staffLimit} who have been with you longest.`;
  if (!free.canChange && free.canChangeFrom)
    return `You can change this again on ${longDateOf(free.canChangeFrom)}. If someone leaves, you can fill their spot at once.`;
  return 'You can change this about once a month. If someone leaves, you can fill their spot at once.';
}

/** Why a choice of who takes tips wasn't saved. */
export function freeChoiceProblem(
  code: string,
  availableFrom?: string,
): string {
  switch (code) {
    case 'FREE_CHOICE_WAIT':
      return availableFrom
        ? `You can change this again on ${longDateOf(availableFrom)}.`
        : 'You’ve changed this in the last month. Try again later.';
    case 'FREE_CHOICE_INVALID':
      return 'That choice can’t be saved. If one of them is an owner, leave them off: owners don’t need a spot.';
    default:
      return 'That didn’t go through. Please try again.';
  }
}

/** One person's share, as the row says it, and what it waits for. */
export function shareLine(
  row: BusinessShareRow,
  business: string,
  day: (iso: string) => string,
): { text: string; tag: 'Waiting' | 'Answer' | null } {
  const theirs = 100 - (row.businessPercent ?? 0);
  if (row.state === 'pending')
    return row.proposedBy === 'member'
      ? { text: `They suggest keeping ${theirs}%`, tag: 'Answer' }
      : {
          text: `You asked them to keep ${theirs}%${row.startsOn ? ` from ${day(row.startsOn)}` : ''}`,
          tag: 'Waiting',
        };
  if (row.state === 'no_change' || theirs === 100)
    return { text: 'Keeps all their tips', tag: null };
  return {
    text: `Keeps ${theirs}%, ${100 - theirs}% to ${business}`,
    tag: null,
  };
}

const count = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

/** Under each part's name in the list a phone opens. Empty until it is known. */
export function hubLines({
  status,
  free,
  members,
  waiting,
  tips,
  places: names,
  suggested,
  plan,
}: {
  status: BusinessStatus;
  free: BusinessFreeLimits | undefined;
  members: Pick<MemberRow, 'memberId' | 'onShift'>[] | null | undefined;
  /** Open invitations; null until read. */
  waiting: number | null;
  /** Tips across every place this week; null when not known, or too few to say. */
  tips: number | null;
  places: string[];
  /** Whoever suggested a split first; null for nobody. */
  suggested: string | null;
  plan: BusinessPlanName | undefined;
}): Record<Exclude<BusinessPart, 'reports' | 'look'>, string> {
  const open = status === 'verified';
  const on = (members ?? []).filter((person) => person.onShift).length;
  const team = !members
    ? ''
    : free?.applies && free.pausedMemberIds.length > 0
      ? `${free.memberIds.length} taking tips, ${free.pausedMemberIds.length} paused`
      : members.length === 0 && !waiting
        ? 'Invite your first person'
        : `${members.length} staff${waiting ? `, ${waiting} waiting` : ''}`;
  return {
    week:
      tips === null || !open
        ? ''
        : tips === 0
          ? 'No tips yet this week'
          : count(tips, 'tip'),
    today: !open ? 'Not open yet' : !members ? '' : `${on} on now`,
    team,
    places: names.join(', '),
    share: suggested
      ? `${suggested} suggested a split`
      : members?.length
        ? 'Set for each person'
        : '',
    money: '',
    plan: plan === undefined ? '' : plan === 'pro' ? 'Business Pro' : 'Free',
    details: 'Logo, name, contact',
  };
}

const DAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];
const hour = (n: number) => `${String(n % 24).padStart(2, '0')}:00`;

/** "Friday, 13:00 to 15:00", Lagos time. */
export const busiestLine = (
  busiest: NonNullable<LocationInsights['busiest']>,
): string =>
  `${DAYS[busiest.day]}, ${hour(busiest.fromHour)} to ${hour(busiest.toHour)}`;

export type SheetShape = 'sign' | 'tent' | 'badge';

/** What the print page was asked for: today's addresses, kept (My team's badges, a place's sign). */
export function businessCodesQuery(query: {
  get(name: string): string | null;
}) {
  const onlyMember = query.get('member');
  const format = query.get('format');
  return {
    businessId: query.get('business') ?? '',
    onlyPlace: query.get('location'),
    onlyMember,
    start: (onlyMember || format === 'badge'
      ? 'badge'
      : format === 'tent'
        ? 'tent'
        : 'sign') as SheetShape,
  };
}
