import { PRO_GRACE_DAYS } from './pro.js';

/**
 * Business Pro (owner's decisions, 14 Nov 2026; plan 2026-11-14-business-pro-and-signup, Task A2).
 * Business Free has 3 staff and 1 location; Business Pro 25 of each.
 * Owners never count toward the staff limit. A limit stops adding and removes nobody. With the
 * business_free_limits switch off it never stops a tip either; on, see freeLimitSeats below.
 */
export type BusinessPlan = 'free' | 'pro';

export const BUSINESS_LIMITS = {
  free: { staff: 3, locations: 1 },
  pro: { staff: 25, locations: 25 },
} as const satisfies Record<BusinessPlan, { staff: number; locations: number }>;

/** A business's limits on its plan (a fresh object each call). */
export function businessLimits(plan: BusinessPlan): {
  staff: number;
  locations: number;
} {
  const { staff, locations } = BUSINESS_LIMITS[plan];
  return { staff, locations };
}

/** Open owners plus open owner invitations (ruling R3; enforced by Phase E). */
export const BUSINESS_OWNER_LIMIT = 3;
/** Approved display-name changes per rolling 365 days, Business Pro only (ruling R5; Phase C). */
export const BUSINESS_NAME_CHANGES_PER_YEAR = 3;
/** The renewal reminder goes this many days before a Business Pro month ends (Phase B). */
export const BUSINESS_PRO_REMINDER_DAYS = 7;

/*
 * What Business Free covers once Business Pro has ended (owner, 24 Dec 2026), behind the
 * business_free_limits switch: everyone stays on the team, but only BUSINESS_LIMITS.free can take tips
 * there. Pure rules only; packages/database's business-free-limits.ts reads the rows and applies them.
 */

/** Owners hear this long before the limit starts, unless the reminder already told them the date. */
export const FREE_LIMIT_NOTICE_DAYS = 7;
/** Staff whose tips will pause hear this long before (owner, 25 Dec 2026). */
export const FREE_LIMIT_STAFF_NOTICE_DAYS = 3;
/** Once the limit has started, who takes tips can be changed once in this many days. */
export const FREE_CHOICE_CHANGE_DAYS = 30;
const DAY_MS = 86_400_000;

/** An open place. */
export interface FreeLimitPlace {
  id: string;
  createdAt: Date;
}
/** An open membership at an open place. */
export interface FreeLimitMember {
  memberId: string;
  profileId: string;
  locationId: string;
  joinedAt: Date;
  /** Also an open owner of the business: takes no seat, as in the staff limit's count. */
  owner: boolean;
}
export interface FreeLimitChoice {
  locationId: string;
  memberIds: readonly string[];
}
export interface FreeLimitSeats {
  /** More staff or open places than Business Free covers. If not, nobody is ever paused. */
  overLimit: boolean;
  /** The place that keeps taking tips; null only with no open place. */
  locationId: string | null;
  /** The staff in the seats, earliest first. Owners on the team there keep taking tips too. */
  memberIds: string[];
  /** The owner's saved choice decided it, not the rule for when there is none. */
  byOwner: boolean;
  pausedLocationIds: string[];
  pausedMemberIds: string[];
}

const earliest = (a: FreeLimitMember, b: FreeLimitMember) =>
  a.joinedAt.getTime() - b.joinedAt.getTime() ||
  a.memberId.localeCompare(b.memberId);

/**
 * Who takes tips at a business on Business Free after Business Pro. The owner's choice while its place
 * is open and someone chosen is still there; otherwise the oldest open place that has staff, and
 * there the ones who joined first. A business inside the limits pauses nobody.
 */
export function freeLimitSeats(input: {
  places: readonly FreeLimitPlace[];
  members: readonly FreeLimitMember[];
  choice: FreeLimitChoice | null;
}): FreeLimitSeats {
  const limit = BUSINESS_LIMITS.free;
  const places = [...input.places].sort(
    (a, b) =>
      a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id),
  );
  const members = [...input.members].sort(earliest);
  const staff = members.filter((m) => !m.owner);
  const overLimit =
    places.length > limit.locations ||
    new Set(staff.map((m) => m.profileId)).size > limit.staff;
  const staffAt = (id: string) => staff.filter((m) => m.locationId === id);

  const { choice } = input;
  const chosen =
    choice && places.some((p) => p.id === choice.locationId)
      ? staffAt(choice.locationId).filter((m) =>
          choice.memberIds.includes(m.memberId),
        )
      : [];
  // A place whose only team is its owners can be chosen with nobody in the seats.
  const byOwner =
    choice !== null &&
    (chosen.length > 0 ||
      (choice.memberIds.length === 0 &&
        places.some((p) => p.id === choice.locationId)));
  const locationId = byOwner
    ? choice.locationId
    : (
        places.find((p) => staffAt(p.id).length > 0) ??
        places.find((p) => members.some((m) => m.locationId === p.id)) ??
        places[0]
      )?.id;
  if (locationId === undefined)
    return {
      overLimit,
      locationId: null,
      memberIds: [],
      byOwner: false,
      pausedLocationIds: [],
      pausedMemberIds: [],
    };
  const seats = (byOwner && overLimit ? chosen : staffAt(locationId)).slice(
    0,
    limit.staff,
  );
  const keeps = new Set(seats.map((m) => m.memberId));
  return {
    overLimit,
    locationId,
    memberIds: seats.map((m) => m.memberId),
    byOwner,
    pausedLocationIds: overLimit
      ? places.filter((p) => p.id !== locationId).map((p) => p.id)
      : [],
    pausedMemberIds: overLimit
      ? members
          .filter((m) =>
            m.owner ? m.locationId !== locationId : !keeps.has(m.memberId),
          )
          .map((m) => m.memberId)
          .sort()
      : [],
  };
}

/**
 * Whether a saved choice still holds anyone: its place is open and has staff, or was chosen for its
 * owners alone and one is still there. When not, choosing again moves nobody the owner had picked.
 */
export function freeChoiceStands(input: {
  places: readonly FreeLimitPlace[];
  members: readonly FreeLimitMember[];
  choice: FreeLimitChoice;
}): boolean {
  const { places, members, choice } = input;
  return (
    places.some((p) => p.id === choice.locationId) &&
    members.some(
      (m) =>
        m.locationId === choice.locationId &&
        (!m.owner || choice.memberIds.length === 0),
    )
  );
}

/**
 * What saving `next` does to who takes tips now: nothing, only fills seats people left (or a choice
 * that holds nobody any more), or moves someone, which is what the 30 days count.
 */
export function freeChoiceChange(input: {
  places: readonly FreeLimitPlace[];
  members: readonly FreeLimitMember[];
  choice: FreeLimitChoice | null;
  next: FreeLimitChoice;
}): 'same' | 'fill' | 'change' {
  const { places, members, choice, next } = input;
  if (choice && !freeChoiceStands({ places, members, choice })) return 'fill';
  let now: FreeLimitChoice;
  if (choice)
    now = {
      locationId: choice.locationId,
      memberIds: members
        .filter(
          (m) =>
            !m.owner &&
            m.locationId === choice.locationId &&
            choice.memberIds.includes(m.memberId),
        )
        .map((m) => m.memberId),
    };
  else {
    const seats = freeLimitSeats({ places, members, choice: null });
    now = { locationId: seats.locationId ?? '', memberIds: seats.memberIds };
  }
  if (
    now.locationId !== next.locationId ||
    now.memberIds.some((id) => !next.memberIds.includes(id))
  )
    return 'change';
  return now.memberIds.length === next.memberIds.length ? 'same' : 'fill';
}

/** When the choice can be changed again; null when it can be now. */
export function freeChoiceOpensAt(
  changedAt: Date | null,
  now: Date,
): Date | null {
  if (!changedAt) return null;
  const opens = new Date(
    changedAt.getTime() + FREE_CHOICE_CHANGE_DAYS * DAY_MS,
  );
  return opens.getTime() > now.getTime() ? opens : null;
}

/**
 * The start a mail sent before Business Pro ends may promise: when the grace days end, or a week after
 * that if it would come sooner than the grace days themselves are long.
 */
export function freeLimitStart(graceEndsAt: Date, now: Date): Date {
  return graceEndsAt.getTime() - now.getTime() >= PRO_GRACE_DAYS * DAY_MS
    ? graceEndsAt
    : new Date(graceEndsAt.getTime() + FREE_LIMIT_NOTICE_DAYS * DAY_MS);
}
