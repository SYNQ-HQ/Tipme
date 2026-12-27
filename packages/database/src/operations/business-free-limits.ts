import {
  BUSINESS_PRO_NOTICES,
  type BusinessFreeLimits,
  type FreeLimitChoiceInput,
} from '@tipme/contracts';
import {
  BUSINESS_LIMITS,
  FREE_LIMIT_NOTICE_DAYS,
  FREE_LIMIT_STAFF_NOTICE_DAYS,
  type FreeLimitChoice,
  type FreeLimitMember,
  type FreeLimitPlace,
  type FreeLimitSeats,
  freeChoiceChange,
  freeChoiceOpensAt,
  freeChoiceStands,
  freeLimitSeats,
  freeLimitStart,
  lagosDateWords,
} from '@tipme/domain';
import { inArray, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { businessFreeChoices, businesses } from '../schema.js';
import { mailOwner } from './account-mail.js';
import { recordAudit } from './audit.js';
import { managerOf } from './business-access.js';
import { mailOwners } from './business-pro-renew.js';
import { guarded, OperationError } from './errors.js';
import { featureOn, readFeatureSwitch } from './feature-switches.js';
import type { MailSealing } from './mail-queue.js';

/*
 * Business Free's limits once Business Pro has ended (owner, 24 Dec 2026), behind the
 * business_free_limits switch (and business_pro, which it needs). Everyone stays on the team; only
 * what Business Free covers can take tips there. Who that is, is worked out from the rows each time
 * (freeLimitSeats in @tipme/domain), so leaving, closing a place or renewing takes effect at once.
 *
 * In force only while the plan is free, Business Pro has ended and `free_limit_starts_at`, the date
 * the owners were told, has come. The sweep tells owners and staff and ends paused people's shifts.
 *
 * Callers pass whether the switch is on; left out, it is off and nobody is paused. A tip already
 * started, its payment, shares and withdrawals never read any of this.
 */

const DAY_MS = 86_400_000;
/** Staff are warned once the owners' choice has stood this long, so trying picks out mails nobody. */
const CHOICE_SETTLES_MS = 3_600_000;

/** Whether the limits are switched on. Never throws: unreadable, they are off and nobody is paused. */
export async function businessFreeLimitsOn(
  db: Pick<Database, 'select'>,
): Promise<boolean> {
  return (
    (await featureOn(db, 'business_free_limits')) &&
    (await featureOn(db, 'business_pro'))
  );
}

/** The same, uncached and never guessed: throws when it can't be read. */
export async function readBusinessFreeLimits(
  db: Database | Tx,
): Promise<boolean> {
  return (
    (await readFeatureSwitch(db, 'business_free_limits')) &&
    (await readFeatureSwitch(db, 'business_pro'))
  );
}

interface TeamMember extends FreeLimitMember {
  locationName: string;
  toldAt: Date | null;
  /** The start they were warned of, until it comes or is called off. */
  warnedFor: Date | null;
  onShift: boolean;
}

interface Standing {
  businessId: string;
  name: string;
  slug: string;
  verified: boolean;
  /** On Business Pro now, or was: the limits can concern it. A business always on Free is untouched. */
  everPro: boolean;
  lapsed: boolean;
  startsAt: Date | null;
  places: FreeLimitPlace[];
  members: TeamMember[];
  choice: (FreeLimitChoice & { changedAt: Date | null; savedAt: Date }) | null;
}

/** Businesses with their open places, open teams there and saved choice, as they stand. */
async function standings(
  db: Database | Tx,
  businessIds: readonly string[],
): Promise<Standing[]> {
  if (businessIds.length === 0) return [];
  const ids = [...businessIds];
  const rows = await db
    .select()
    .from(businesses)
    .where(inArray(businesses.id, ids));
  const choices = await db
    .select()
    .from(businessFreeChoices)
    .where(inArray(businessFreeChoices.businessId, ids));
  const idList = sql.join(
    ids.map((id) => sql`${id}`),
    sql`, `,
  );
  const places = await db.execute<{
    id: string;
    business_id: string;
    created_at: Date | string;
  }>(sql`
    SELECT id, business_id, created_at FROM business_locations
     WHERE business_id IN (${idList}) AND closed_at IS NULL`);
  const members = await db.execute<{
    member_id: string;
    business_id: string;
    profile_id: string;
    location_id: string;
    location_name: string;
    joined_at: Date | string;
    told_at: Date | string | null;
    warned_for: Date | string | null;
    owner: boolean;
    on_shift: boolean;
  }>(sql`
    SELECT bm.id AS member_id, l.business_id, bm.profile_id, bm.location_id,
           l.name AS location_name, bm.joined_at, bm.tips_paused_told_at AS told_at,
           bm.tips_pause_warned_for AS warned_for,
           EXISTS (SELECT 1 FROM business_managers m
                     JOIN profiles p ON p.user_id = m.user_id
                    WHERE m.business_id = l.business_id AND p.id = bm.profile_id
                      AND m.role = 'owner' AND m.removed_at IS NULL) AS owner,
           EXISTS (SELECT 1 FROM business_shifts s
                    WHERE s.member_id = bm.id AND s.ended_at IS NULL) AS on_shift
      FROM business_members bm
      JOIN business_locations l ON l.id = bm.location_id
     WHERE l.business_id IN (${idList}) AND l.closed_at IS NULL AND bm.left_at IS NULL`);
  return rows.map((row) => {
    const saved = choices.find((c) => c.businessId === row.id);
    return {
      businessId: row.id,
      name: row.name,
      slug: row.slug,
      verified: row.status === 'verified',
      everPro: row.plan === 'pro' || row.proLapsedAt !== null,
      lapsed: row.plan === 'free' && row.proLapsedAt !== null,
      startsAt: row.freeLimitStartsAt,
      places: places.rows
        .filter((place) => place.business_id === row.id)
        .map((place) => ({
          id: place.id,
          createdAt: new Date(place.created_at),
        })),
      members: members.rows
        .filter((member) => member.business_id === row.id)
        .map((member) => ({
          memberId: member.member_id,
          profileId: member.profile_id,
          locationId: member.location_id,
          locationName: member.location_name,
          joinedAt: new Date(member.joined_at),
          owner: member.owner,
          toldAt: member.told_at === null ? null : new Date(member.told_at),
          warnedFor:
            member.warned_for === null ? null : new Date(member.warned_for),
          onShift: member.on_shift,
        })),
      choice: saved
        ? {
            locationId: saved.locationId,
            memberIds: saved.memberIds,
            changedAt: saved.changedAt,
            savedAt: saved.updatedAt,
          }
        : null,
    };
  });
}

const inForce = (business: Standing, now: Date): boolean =>
  business.lapsed &&
  business.startsAt !== null &&
  business.startsAt.getTime() <= now.getTime();

export interface FreePause {
  pausedMemberIds: ReadonlySet<string>;
  pausedLocationIds: ReadonlySet<string>;
}
const NOBODY: FreePause = {
  pausedMemberIds: new Set(),
  pausedLocationIds: new Set(),
};

/** Who and which places are paused at each of these businesses now. Reads one row when none is. */
async function pausesNow(
  db: Database | Tx,
  where: ReturnType<typeof sql>,
  now: Date,
): Promise<FreePause> {
  const limited = await db.execute<{ id: string }>(sql`
    SELECT b.id FROM businesses b
     WHERE b.plan = 'free' AND b.pro_lapsed_at IS NOT NULL
       AND b.free_limit_starts_at <= ${now} AND ${where}`);
  if (limited.rows.length === 0) return NOBODY;
  const found = await standings(
    db,
    limited.rows.map((row) => row.id),
  );
  const seats = found.map(freeLimitSeats);
  return {
    pausedMemberIds: new Set(seats.flatMap((s) => s.pausedMemberIds)),
    pausedLocationIds: new Set(seats.flatMap((s) => s.pausedLocationIds)),
  };
}

/** Who is paused at one business, by its slug: what the public pages leave out. */
export function freePauseBySlug(
  db: Database | Tx,
  slug: string,
  now: Date,
): Promise<FreePause> {
  return pausesNow(db, sql`b.slug = ${slug}`, now);
}

/** Who is paused at the businesses a person's page works at: their Work page. */
export function freePauseOfUser(
  db: Database | Tx,
  userId: string,
  now: Date,
): Promise<FreePause> {
  return pausesNow(
    db,
    sql`b.id IN (SELECT l.business_id FROM business_members bm
                   JOIN business_locations l ON l.id = bm.location_id
                   JOIN profiles p ON p.id = bm.profile_id
                  WHERE p.user_id = ${userId} AND bm.left_at IS NULL)`,
    now,
  );
}

/** Refuses TIPS_PAUSED_HERE for a member whose tips are paused where they work. */
export async function assertTakesTipsHere(
  db: Database | Tx,
  memberId: string,
  now: Date,
): Promise<void> {
  const { pausedMemberIds } = await pausesNow(
    db,
    sql`b.id = (SELECT l.business_id FROM business_members bm
                  JOIN business_locations l ON l.id = bm.location_id
                 WHERE bm.id = ${memberId})`,
    now,
  );
  if (pausedMemberIds.has(memberId))
    throw new OperationError('TIPS_PAUSED_HERE');
}

/** Whether the owners may move people now, or from when; empty seats can always be filled. */
function changeWindow(
  business: Standing,
  seats: FreeLimitSeats,
  now: Date,
): Date | null {
  if (!inForce(business, now) || !seats.overLimit) return null;
  const { choice } = business;
  if (!choice || !freeChoiceStands({ ...business, choice })) return null;
  return freeChoiceOpensAt(choice.changedAt, now);
}

/** Seats an owner can fill now: those the people they chose left, or never given. */
function emptySeats(business: Standing, seats: FreeLimitSeats): number {
  const { choice, places, members } = business;
  const kept =
    choice && places.some((place) => place.id === choice.locationId)
      ? members.filter(
          (m) =>
            !m.owner &&
            m.locationId === choice.locationId &&
            choice.memberIds.includes(m.memberId),
        ).length
      : seats.memberIds.length;
  return Math.max(0, BUSINESS_LIMITS.free.staff - kept);
}

/**
 * What a business's owners and managers read about the limits; null for a business that never had
 * Business Pro. A location manager gets only their own location's people.
 */
export async function businessFreeLimits(
  db: Database | Tx,
  businessId: string,
  viewer: { locationId?: string | null },
  now: Date = new Date(),
): Promise<BusinessFreeLimits | null> {
  const [business] = await standings(db, [businessId]);
  if (!business?.everPro) return null;
  const seats = freeLimitSeats(business);
  const limit = BUSINESS_LIMITS.free;
  const opens = changeWindow(business, seats, now);
  const seen = (ids: string[]) =>
    viewer.locationId
      ? ids.filter((id) =>
          business.members.some(
            (m) => m.memberId === id && m.locationId === viewer.locationId,
          ),
        )
      : ids;
  return {
    applies: inForce(business, now),
    startsAt: business.startsAt?.toISOString() ?? null,
    overLimit: seats.overLimit,
    staffLimit: limit.staff,
    locationLimit: limit.locations,
    chosen: seats.byOwner,
    locationId: seats.locationId,
    memberIds: seen(seats.memberIds),
    emptySeats: emptySeats(business, seats),
    pausedLocationIds: viewer.locationId
      ? seats.pausedLocationIds.filter((id) => id === viewer.locationId)
      : seats.pausedLocationIds,
    pausedMemberIds: seen(seats.pausedMemberIds),
    canChange: opens === null,
    canChangeFrom: opens?.toISOString() ?? null,
  };
}

/** Locks the business row first, as every change to a business does. */
async function lockedStanding(tx: Tx, businessId: string): Promise<Standing> {
  await lockBusinessRow(tx, businessId);
  const [business] = await standings(tx, [businessId]);
  if (!business) throw new OperationError('BUSINESS_NOT_FOUND');
  return business;
}

/**
 * FOR NO KEY UPDATE: waits for every other change to the business (each takes this or FOR UPDATE), but
 * not for a row that only refers to it (`holdBusinessOfMember`): a shared tip and a report.
 */
export async function lockBusinessRow(
  tx: Tx,
  businessId: string,
): Promise<void> {
  await tx.execute(
    sql`SELECT 1 FROM businesses WHERE id = ${businessId} FOR NO KEY UPDATE`,
  );
}

/** The same lock on the business a membership is at, before the membership itself. An unknown one locks nothing. */
export async function lockBusinessOfMember(
  tx: Tx,
  memberId: string,
): Promise<void> {
  await tx.execute(sql`
    SELECT 1 FROM businesses
     WHERE id = (SELECT l.business_id FROM business_members bm
                   JOIN business_locations l ON l.id = bm.location_id
                  WHERE bm.id = ${memberId})
       FOR NO KEY UPDATE`);
}

/**
 * What a row about to refer to a business takes first, before the membership it is about: the lock its
 * foreign key would ask for at the end anyway, so the business comes before the membership here too.
 * Asked for last, it queues behind anyone waiting to lock the business outright, who waits for someone
 * leaving, who waits for that membership. It never waits for another tip or report.
 */
export async function holdBusinessOfMember(
  tx: Tx,
  memberId: string,
): Promise<void> {
  await tx.execute(sql`
    SELECT 1 FROM businesses
     WHERE id = (SELECT l.business_id FROM business_members bm
                   JOIN business_locations l ON l.id = bm.location_id
                  WHERE bm.id = ${memberId})
       FOR KEY SHARE`);
}

/**
 * The same for a tip about to refer to the membership too: the business, then the membership, so a
 * split read after this can't end before the tip is made. Not before locking the membership outright.
 */
export async function holdMembership(tx: Tx, memberId: string): Promise<void> {
  await holdBusinessOfMember(tx, memberId);
  await tx.execute(sql`
    SELECT 1 FROM business_members WHERE id = ${memberId} FOR KEY SHARE`);
}

/** Ends the open shifts of people paused there: nobody is on shift where they can't be tipped. */
async function endPausedShifts(
  tx: Tx,
  business: Standing,
  paused: ReadonlySet<string>,
  now: Date,
): Promise<number> {
  const ids = business.members
    .filter((m) => m.onShift && paused.has(m.memberId))
    .map((m) => m.memberId);
  if (ids.length === 0) return 0;
  // Ended as closing a location ends them: 'manager', the business's own doing.
  const ended = await tx.execute(sql`
    UPDATE business_shifts SET ended_at = GREATEST(started_at, ${now}::timestamptz),
           ended_by = 'manager'
     WHERE ended_at IS NULL AND member_id IN (${sql.join(
       ids.map((id) => sql`${id}`),
       sql`, `,
     )})`);
  return ended.rowCount ?? 0;
}

/**
 * Owners only: who keeps taking tips once the limit starts. Free to change until then; afterwards
 * people can be moved once every 30 days (FREE_CHOICE_WAIT with when), while a seat someone left, or a
 * closed place, can be filled at once. `changed` is false when it was already so.
 */
export function saveFreeLimitChoice(
  db: Database,
  userId: string,
  businessId: string,
  input: FreeLimitChoiceInput,
  now: Date = new Date(),
): Promise<{ businessSlug: string; changed: boolean }> {
  return guarded(() =>
    db.transaction(async (tx) => {
      await managerOf(tx, userId, businessId, { owner: true });
      const business = await lockedStanding(tx, businessId);
      // Read again under the lock: a co-owner's change at the same moment has won.
      await managerOf(tx, userId, businessId, { owner: true });
      if (!business.everPro) throw new OperationError('FREE_LIMITS_NOT_NEEDED');
      const { locationId, memberIds } = input;
      if (memberIds.length > BUSINESS_LIMITS.free.staff)
        throw new OperationError('BUSINESS_STAFF_LIMIT');
      const staff = business.members.filter(
        (m) => m.locationId === locationId && !m.owner,
      );
      if (
        !business.places.some((place) => place.id === locationId) ||
        memberIds.some((id) => !staff.some((m) => m.memberId === id)) ||
        (memberIds.length === 0 && staff.length > 0)
      )
        throw new OperationError('FREE_CHOICE_INVALID');
      const next = { locationId, memberIds };
      const kind = freeChoiceChange({ ...business, next });
      // Moving people while it is in force uses the 30 days' one change; anything else is free.
      const counts =
        kind === 'change' &&
        inForce(business, now) &&
        freeLimitSeats(business).overLimit;
      if (counts) {
        const opens = freeChoiceOpensAt(
          business.choice?.changedAt ?? null,
          now,
        );
        if (opens)
          throw new OperationError('FREE_CHOICE_WAIT', opens.toISOString());
      }
      const changedAt = counts ? now : (business.choice?.changedAt ?? null);
      await tx
        .insert(businessFreeChoices)
        .values({
          businessId,
          locationId,
          memberIds,
          changedAt,
          updatedAt: now,
          createdAt: now,
        })
        .onConflictDoUpdate({
          target: businessFreeChoices.businessId,
          set: { locationId, memberIds, changedAt, updatedAt: now },
        });
      const changed = kind !== 'same' || business.choice === null;
      if (changed)
        await recordAudit(tx, {
          staffUserId: userId,
          action: 'business.free_choice_saved',
          subjectType: 'business',
          subjectId: businessId,
          now,
        });
      if (inForce(business, now)) {
        const seats = freeLimitSeats({
          ...business,
          choice: { ...next },
        });
        await endPausedShifts(
          tx,
          business,
          new Set(seats.pausedMemberIds),
          now,
        );
      }
      return { businessSlug: business.slug, changed };
    }),
  );
}

/**
 * The start to put in a mail sent before Business Pro ends, or null when the business is inside
 * Business Free's limits and nothing will change for anyone (today's words are then right).
 */
export async function freeLimitAhead(
  db: Database | Tx,
  input: { businessId: string; graceEndsAt: Date; now: Date },
): Promise<{ startsAt: Date; limits: FreeLimitMailData } | null> {
  const [business] = await standings(db, [input.businessId]);
  if (!business || !freeLimitSeats(business).overLimit) return null;
  const startsAt =
    business.startsAt ?? freeLimitStart(input.graceEndsAt, input.now);
  return { startsAt, limits: mailData(startsAt) };
}

/** What the business's mails say about the limits (packages/mail, business-pro-notices). */
export interface FreeLimitMailData {
  /** The Lagos day it starts; null once it has. */
  startsOn: string | null;
  staffLimit: number;
  locationLimit: number;
}
const mailData = (startsAt: Date | null): FreeLimitMailData => ({
  startsOn: startsAt ? lagosDateWords(startsAt) : null,
  staffLimit: BUSINESS_LIMITS.free.staff,
  locationLimit: BUSINESS_LIMITS.free.locations,
});

/**
 * Keeps the start the owners have just been told, while the month is still running: only if none was
 * told before and no further month is paid. Under the business row's lock, as the payment that would
 * clear it is.
 */
export async function promiseFreeLimit(
  tx: Tx,
  businessId: string,
  startsAt: Date,
): Promise<void> {
  await lockBusinessRow(tx, businessId);
  await tx.execute(sql`
    UPDATE businesses SET free_limit_starts_at = ${startsAt}
     WHERE id = ${businessId} AND plan = 'pro' AND free_limit_starts_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM pro_periods queued
                        WHERE queued.business_id = ${businessId}
                          AND queued.status = 'SCHEDULED')`);
}

/**
 * As Business Pro ends, under the business's lock: when the limit starts, for the mail that says so.
 * The start already told, or a week from now. Null: nobody is over, so nothing starts, and a start
 * told before is forgotten: over the limits again one day, its owners get their notice again.
 */
export async function startFreeLimit(
  tx: Tx,
  businessId: string,
  now: Date,
): Promise<FreeLimitMailData | null> {
  const [business] = await standings(tx, [businessId]);
  if (!business) return null;
  if (!freeLimitSeats(business).overLimit) {
    if (business.startsAt)
      await tx.execute(sql`
        UPDATE businesses SET free_limit_starts_at = NULL WHERE id = ${businessId}`);
    return null;
  }
  if (business.startsAt)
    return mailData(inForce(business, now) ? null : business.startsAt);
  const startsAt = new Date(now.getTime() + FREE_LIMIT_NOTICE_DAYS * DAY_MS);
  await tx.execute(sql`
    UPDATE businesses SET free_limit_starts_at = ${startsAt} WHERE id = ${businessId}`);
  return mailData(startsAt);
}

interface Warnings {
  warn: TeamMember[];
  callOff: TeamMember[];
}

/**
 * Whom to warn that their tips will pause, from 3 days before the start, and whom to tell it is off
 * after all: the owners picked them, renewed, or the limits were switched off. Owners on the team are
 * not warned: they have their own notice, and they choose.
 */
function warningsFor(business: Standing, on: boolean, now: Date): Warnings {
  const { startsAt, choice, members } = business;
  const time = now.getTime();
  const start = on && business.verified ? startsAt?.getTime() : undefined;
  // The start has come but Business Pro has not been moved on yet: the next run knows.
  if (start !== undefined && start <= time && !business.lapsed)
    return { warn: [], callOff: [] };
  const ahead =
    start !== undefined &&
    start > time &&
    start - FREE_LIMIT_STAFF_NOTICE_DAYS * DAY_MS <= time;
  if (ahead && choice && time - choice.savedAt.getTime() < CHOICE_SETTLES_MS)
    return { warn: [], callOff: [] };
  const pausing = new Set(
    ahead || (start !== undefined && inForce(business, now))
      ? freeLimitSeats(business).pausedMemberIds
      : [],
  );
  return {
    warn: ahead
      ? members.filter(
          (m) =>
            pausing.has(m.memberId) &&
            !m.owner &&
            m.warnedFor?.getTime() !== start,
        )
      : [],
    callOff: members.filter((m) => m.warnedFor && !pausing.has(m.memberId)),
  };
}

type Work = 'forget' | 'tell-owners' | 'settle' | null;

/** What the sweep has to do for a business, if anything. */
function workFor(business: Standing, on: boolean, now: Date): Work {
  if (!on)
    return business.startsAt ||
      business.members.some((m) => m.toldAt ?? m.warnedFor)
      ? 'forget'
      : null;
  if (!business.verified) return null;
  const seats = freeLimitSeats(business);
  if (business.lapsed && !business.startsAt && seats.overLimit)
    return 'tell-owners';
  const paused = new Set(inForce(business, now) ? seats.pausedMemberIds : []);
  const { warn, callOff } = warningsFor(business, on, now);
  if (warn.length > 0 || callOff.length > 0) return 'settle';
  return business.members.some(
    (m) =>
      paused.has(m.memberId) !== (m.toldAt !== null) ||
      (m.onShift && paused.has(m.memberId)),
  )
    ? 'settle'
    : null;
}

/**
 * Tells each person whose pause here is coming, is off after all, began or ended, once, and ends paused
 * people's shifts.
 */
async function settle(
  tx: Tx,
  sealing: MailSealing,
  business: Standing,
  paused: ReadonlySet<string>,
  warnings: Warnings,
  now: Date,
): Promise<void> {
  await endPausedShifts(tx, business, paused, now);
  for (const [member, startsAt] of [
    ...warnings.warn.map((m) => [m, business.startsAt] as const),
    ...warnings.callOff.map((m) => [m, null] as const),
  ]) {
    const type = startsAt
      ? 'business_tips_pausing'
      : 'business_tips_not_pausing';
    await mailOwner(tx, sealing, {
      profileId: member.profileId,
      type,
      data: {
        businessName: business.name,
        locationName: member.locationName,
        ...(startsAt ? { startsOn: lagosDateWords(startsAt) } : {}),
      },
      dedupeKey: `${type}.${member.memberId}.${now.getTime()}`,
      now,
    });
    await tx.execute(sql`
      UPDATE business_members SET tips_pause_warned_for = ${startsAt}
       WHERE id = ${member.memberId}`);
  }
  for (const member of business.members) {
    const isPaused = paused.has(member.memberId);
    if (isPaused === (member.toldAt !== null)) continue;
    await mailOwner(tx, sealing, {
      profileId: member.profileId,
      type: isPaused ? 'business_tips_paused' : 'business_tips_resumed',
      data: { businessName: business.name, locationName: member.locationName },
      // The pause's own moment, so its end is told once too, and a later pause again.
      dedupeKey: isPaused
        ? `business_tips_paused.${member.memberId}.${now.getTime()}`
        : `business_tips_resumed.${member.memberId}.${member.toldAt?.getTime()}`,
      now,
    });
    await tx.execute(sql`
      UPDATE business_members SET tips_paused_told_at = ${isPaused ? now : null},
             tips_pause_warned_for = NULL
       WHERE id = ${member.memberId}`);
  }
}

/**
 * Every minute, after months have moved on: a business whose Business Pro ended without its owners
 * having been told a date is told now, and the limit starts 7 days later; staff are warned 3 days
 * before their tips there pause, and hear once when they are paused and once when they are back; a
 * paused person's shift ends. One business per transaction, under its lock. `on` must come from
 * readBusinessFreeLimits: switched off, the dates are forgotten (switched on again, everyone gets
 * notice again) and people told of a pause hear it ended or is off. One business's failure doesn't
 * stop the others; it is thrown at the end.
 */
export async function sweepBusinessFreeLimits(
  db: Database,
  input: { on: boolean; now: Date; sealing: MailSealing; limit?: number },
): Promise<{ changed: { businessId: string; slug: string }[] }> {
  const { on, now, sealing } = input;
  const candidates = await db.execute<{ id: string }>(sql`
    SELECT b.id FROM businesses b
     WHERE b.free_limit_starts_at IS NOT NULL
        OR (${on} AND b.plan = 'free' AND b.pro_lapsed_at IS NOT NULL)
        OR EXISTS (SELECT 1 FROM business_members bm
                     JOIN business_locations l ON l.id = bm.location_id
                    WHERE l.business_id = b.id AND l.closed_at IS NULL
                      AND bm.left_at IS NULL
                      AND (bm.tips_paused_told_at IS NOT NULL
                           OR bm.tips_pause_warned_for IS NOT NULL))
     ORDER BY b.id`);
  const waiting = (
    await standings(
      db,
      candidates.rows.map((row) => row.id),
    )
  )
    .filter((business) => workFor(business, on, now) !== null)
    .slice(0, input.limit ?? 200);
  const changed: { businessId: string; slug: string }[] = [];
  const failures: unknown[] = [];
  for (const { businessId } of waiting) {
    try {
      const done = await guarded(() =>
        db.transaction(async (tx) => {
          const business = await lockedStanding(tx, businessId);
          const work = workFor(business, on, now);
          if (work === 'forget') {
            await tx.execute(sql`
              UPDATE businesses SET free_limit_starts_at = NULL WHERE id = ${businessId}`);
            await settle(
              tx,
              sealing,
              business,
              new Set(),
              warningsFor(business, on, now),
              now,
            );
          } else if (work === 'tell-owners') {
            const limits = await startFreeLimit(tx, businessId, now);
            if (!limits?.startsOn) return null;
            const { startsOn } = limits;
            await mailOwners(tx, sealing, {
              businessId,
              type: 'business_free_limit_starting',
              data: { ...limits, startsOn },
              dedupeKey: `business_free_limit_starting.${businessId}.${now.getTime()}`,
              notice: (name) => ({
                kind: 'business_pro_ended',
                ...BUSINESS_PRO_NOTICES.freeLimitStarting(name, startsOn),
              }),
              now,
            });
          } else if (work === 'settle')
            await settle(
              tx,
              sealing,
              business,
              new Set(
                inForce(business, now)
                  ? freeLimitSeats(business).pausedMemberIds
                  : [],
              ),
              warningsFor(business, on, now),
              now,
            );
          return work === null
            ? null
            : { businessId: business.businessId, slug: business.slug };
        }),
      );
      if (done) changed.push(done);
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length > 0)
    throw new AggregateError(failures, 'Business Free limits sweep failed');
  return { changed };
}
