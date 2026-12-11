import type {
  GivingLookUpdate,
  GivingOrganisationDetail,
  GivingOrganisationStatus,
  GivingOrganisationUpdate,
  GivingOrgType,
  GivingRegistration,
  GivingVerificationState,
  MyGivingRoles,
} from '@tipme/contracts';
import {
  CURRENT_FEE_POLICY,
  GIVING_DEFAULT_CATEGORIES,
  GIVING_DEFAULT_QUICK_PICKS_MINOR,
  givingMay,
  organisationSlugProblem,
  type GivingRole,
} from '@tipme/domain';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  givingAdmins,
  givingCategories,
  givingOrganisations,
  givingSlugs,
  givingVerifications,
  users,
} from '../schema.js';
import { readFeatureSwitch } from './feature-switches.js';
import { givingAdminOf, givingSeatOf } from './giving-access.js';
import { givingSettingsInForce } from './giving-settings.js';
import { recordGivingAudit } from './giving-audit.js';
import { guarded, OperationError, sqlStateOf } from './errors.js';
import { newId } from './ids.js';
import { openIssue } from './issues.js';
import { activeReservation } from './profiles.js';

// TipMe Giving (Task 3, spec §6.2): registering an organisation and editing its profile. Every
// read and write asks givingAdminOf first, so another organisation's id reads like an unknown one.
// The slug and name lock once TipMe has verified the organisation: printed codes are never
// reprinted, and the Verified badge never shows a name TipMe didn't check.

/**
 * The address is free to take: not a reserved word (`give`, `gift`, ...) and not under an active
 * staff reservation (ruling G-R4). Its shape was checked by the contract.
 */
async function assertSlugAllowed(db: Database | Tx, slug: string) {
  if (organisationSlugProblem(slug) === 'reserved')
    throw new OperationError('GIVING_SLUG_RESERVED');
  if (await activeReservation(db, slug))
    throw new OperationError('GIVING_SLUG_RESERVED');
}

/**
 * Anyone signed in with a proven email. One transaction makes the pending organisation, the
 * registrant as its owner, the six default categories (each with its slug in the organisation's one
 * namespace) and the giving_waiting issue that asks TipMe staff to check it. It takes no gifts
 * until staff verify it (Task 5).
 */
export function registerOrganisation(
  db: Database,
  userId: string,
  input: GivingRegistration,
  now: Date = new Date(),
): Promise<GivingOrganisationDetail> {
  return guarded(async () => {
    const [account] = await db
      .select({ verified: users.emailVerifiedAt })
      .from(users)
      .where(and(eq(users.id, userId), isNull(users.deletedAt)));
    if (!account?.verified)
      throw new OperationError('EMAIL_VERIFICATION_REQUIRED');
    await assertSlugAllowed(db, input.slug);
    const organisationId = newId();
    await db.transaction(async (tx) => {
      // On a taken slug nothing is written: the conflict is skipped, not raised, so the
      // transaction stays usable and the answer is the field-level GIVING_SLUG_TAKEN.
      const inserted = await tx
        .insert(givingOrganisations)
        .values({
          id: organisationId,
          slug: input.slug,
          name: input.name,
          type: input.type,
          description: input.description ?? null,
          contactName: input.contactName,
          contactEmail: input.contactEmail,
          contactPhone: input.contactPhone ?? null,
          quickPicksMinor: [...GIVING_DEFAULT_QUICK_PICKS_MINOR],
          // §5.2: the staff default (P2-2) while You collect is on, else direct.
          givingRoute: (await readFeatureSwitch(tx, 'giving_collect'))
            ? (await givingSettingsInForce(tx, now)).defaultRoute
            : 'direct',
          createdBy: userId,
          createdAt: now,
        })
        .onConflictDoNothing({ target: givingOrganisations.slug })
        .returning({ id: givingOrganisations.id });
      if (!inserted[0]) throw new OperationError('GIVING_SLUG_TAKEN');
      await tx.insert(givingAdmins).values({
        id: newId(),
        organisationId,
        userId,
        role: 'owner',
        addedBy: userId,
        createdAt: now,
      });
      const categories = GIVING_DEFAULT_CATEGORIES.map(
        (category, position) => ({
          id: newId(),
          organisationId,
          slug: category.slug,
          name: category.name,
          icon: category.icon,
          position,
          createdAt: now,
        }),
      );
      await tx.insert(givingCategories).values(categories);
      await tx.insert(givingSlugs).values(
        categories.map((category) => ({
          organisationId,
          slug: category.slug,
          categoryId: category.id,
        })),
      );
      // Ids only (issues carry no names or contacts). The registrant is the subject's person, so a
      // staff member who registered can't be the one to close it.
      await openIssue(tx, {
        dedupeKey: `giving_waiting:${organisationId}`,
        kind: 'giving_waiting',
        subject: { organisationId, userId },
        now,
      });
    });
    return readDetail(db, userId, organisationId);
  });
}

/** The organisation as one of its admins sees it (any open, unsuspended seat). */
export function organisationDetail(
  db: Database,
  userId: string,
  organisationId: string,
): Promise<GivingOrganisationDetail> {
  return guarded(() => readDetail(db, userId, organisationId));
}

/**
 * Owners and HQ admins edit the profile (spec §3: "HQ admin: profile only"). The slug, name and type
 * are what TipMe verifies, so only the owner changes them, and only while pending (GIVING_SLUG_LOCKED,
 * GIVING_NAME_LOCKED, GIVING_TYPE_LOCKED once verified; ruling G-R27 for the type). Quick picks are at least the platform minimum (ruling G-R1).
 * Every change writes `profile.change` to the organisation's audit trail.
 */
export function updateOrganisation(
  db: Database,
  userId: string,
  organisationId: string,
  patch: GivingOrganisationUpdate,
  now: Date = new Date(),
): Promise<GivingOrganisationDetail> {
  return guarded(async () => {
    await db.transaction(async (tx) => {
      await givingAdminOf(tx, userId, organisationId, {
        action: 'edit_profile',
      });
      const current = await lockOrganisation(tx, organisationId);
      // Again under the lock: a seat removed while this waited can't still change anything.
      await givingAdminOf(tx, userId, organisationId, {
        action: 'edit_profile',
      });
      const changes: Partial<typeof givingOrganisations.$inferInsert> = {};
      const slugChanges =
        patch.slug !== undefined && patch.slug !== current.slug;
      const nameChanges =
        patch.name !== undefined && patch.name !== current.name;
      const typeChanges =
        patch.type !== undefined && patch.type !== current.type;
      if (slugChanges || nameChanges || typeChanges)
        await givingAdminOf(tx, userId, organisationId, {
          action: 'manage_verification_plan',
        });
      if (slugChanges) {
        if (current.status !== 'pending')
          throw new OperationError('GIVING_SLUG_LOCKED');
        await assertSlugAllowed(tx, patch.slug!);
        const [taken] = await tx
          .select({ id: givingOrganisations.id })
          .from(givingOrganisations)
          .where(eq(givingOrganisations.slug, patch.slug!));
        if (taken) throw new OperationError('GIVING_SLUG_TAKEN');
        changes.slug = patch.slug!;
      }
      if (nameChanges) {
        if (current.status !== 'pending')
          throw new OperationError('GIVING_NAME_LOCKED');
        changes.name = patch.name!;
      }
      if (patch.quickPicksMinor !== undefined) {
        const picks = patch.quickPicksMinor.map((pick) => BigInt(pick));
        // Read, never copied: the platform minimum (Global Constraints).
        if (picks.some((pick) => pick < CURRENT_FEE_POLICY.minTipMinor))
          throw new OperationError('GIVING_QUICK_PICK_TOO_SMALL');
        changes.quickPicksMinor = picks;
      }
      // G-R27: the type is checked by TipMe too (§6.2's documents depend on it).
      if (typeChanges) {
        if (current.status !== 'pending')
          throw new OperationError('GIVING_TYPE_LOCKED');
        changes.type = patch.type!;
      }
      if (patch.description !== undefined)
        changes.description = patch.description;
      if (patch.contactName !== undefined)
        changes.contactName = patch.contactName;
      if (patch.contactEmail !== undefined)
        changes.contactEmail = patch.contactEmail;
      if (patch.contactPhone !== undefined)
        changes.contactPhone = patch.contactPhone;
      if (patch.askName !== undefined) changes.askName = patch.askName;
      if (patch.otherAsksPurpose !== undefined)
        changes.otherAsksPurpose = patch.otherAsksPurpose;
      if (patch.weeklySummary !== undefined)
        changes.weeklySummary = patch.weeklySummary;
      if (Object.keys(changes).length === 0) return;
      await tx
        .update(givingOrganisations)
        .set(changes)
        .where(eq(givingOrganisations.id, organisationId))
        .catch((error: unknown) => {
          // A concurrent writer took the slug between the check and the update.
          if (sqlStateOf(error) === '23505')
            throw new OperationError('GIVING_SLUG_TAKEN');
          throw error;
        });
      await recordGivingAudit(tx, {
        organisationId,
        actorUserId: userId,
        action: 'profile.change',
        now,
      });
    });
    return readDetail(db, userId, organisationId);
  });
}

/**
 * The giving page's look (Task 10, spec §9a): owners and HQ admins, as the rest of the profile. Free
 * stores Classic with its own purple only (ruling G-R11): any other style, the free Studio styles
 * included, or an accent is GIVING_PRO_REQUIRED. Pro picks any curated style and accent; a lapse
 * keeps what was stored and the public page reads Classic until a renewal (Task 8). Writes
 * `look.change`.
 */
export function updateGivingLook(
  db: Database,
  userId: string,
  organisationId: string,
  look: GivingLookUpdate,
  now: Date = new Date(),
): Promise<GivingOrganisationDetail> {
  return guarded(async () => {
    await db.transaction(async (tx) => {
      await givingAdminOf(tx, userId, organisationId, {
        action: 'edit_profile',
      });
      await lockOrganisation(tx, organisationId);
      // Again under the lock, with the plan as it is now: a seat removed, or a lapse, while this
      // waited can't still write a Pro look.
      const seat = await givingAdminOf(tx, userId, organisationId, {
        action: 'edit_profile',
      });
      if (
        seat.plan !== 'pro' &&
        (look.style !== 'classic' || look.accent !== null)
      )
        throw new OperationError('GIVING_PRO_REQUIRED');
      await tx
        .update(givingOrganisations)
        .set({ studioStyle: look.style, studioAccent: look.accent })
        .where(eq(givingOrganisations.id, organisationId));
      await recordGivingAudit(tx, {
        organisationId,
        actorUserId: userId,
        action: 'look.change',
        now,
      });
    });
    return readDetail(db, userId, organisationId);
  });
}

/**
 * The organisations this account administers, for the account menu. Removed seats and seats a Pro
 * lapse suspended never count (ruling G-R12).
 */
export function myGivingRoles(
  db: Database,
  userId: string,
): Promise<MyGivingRoles> {
  return guarded(async () => {
    const rows = await db
      .select({
        id: givingOrganisations.id,
        slug: givingOrganisations.slug,
        name: givingOrganisations.name,
        role: givingAdmins.role,
        // The public address serves only once verified, so the menu shows the initial until then.
        logoPath: sql<
          string | null
        >`CASE WHEN ${givingOrganisations.status} = 'verified' THEN ${givingOrganisations.logoPath} END`,
      })
      .from(givingAdmins)
      .innerJoin(
        givingOrganisations,
        eq(givingOrganisations.id, givingAdmins.organisationId),
      )
      .where(
        and(
          eq(givingAdmins.userId, userId),
          isNull(givingAdmins.removedAt),
          isNull(givingAdmins.lapseSuspendedAt),
        ),
      )
      .orderBy(givingOrganisations.name, givingOrganisations.id);
    return {
      organisations: rows.map((row) => ({
        ...row,
        role: row.role as GivingRole,
      })),
    };
  });
}

async function lockOrganisation(
  tx: Tx,
  organisationId: string,
): Promise<{ slug: string; name: string; type: string; status: string }> {
  const [row] = await tx
    .select({
      slug: givingOrganisations.slug,
      name: givingOrganisations.name,
      type: givingOrganisations.type,
      status: givingOrganisations.status,
    })
    .from(givingOrganisations)
    .where(eq(givingOrganisations.id, organisationId))
    .for('update');
  if (!row) throw new OperationError('NOT_A_GIVING_ADMIN');
  return row;
}

/**
 * Where verification stands as the admins see it: the open submission's state if there is one,
 * `approved` once any was, else `not_started` (a new submission opens only after an approval).
 */
async function verificationOf(
  db: Database | Tx,
  organisationId: string,
): Promise<GivingVerificationState> {
  const rows = await db
    .select({ state: givingVerifications.state })
    .from(givingVerifications)
    .where(eq(givingVerifications.organisationId, organisationId));
  const open = rows.find((row) => row.state !== 'approved');
  if (open) return open.state as GivingVerificationState;
  return rows.length > 0 ? 'approved' : 'not_started';
}

async function readDetail(
  db: Database | Tx,
  userId: string,
  organisationId: string,
): Promise<GivingOrganisationDetail> {
  const seat = await givingSeatOf(db, userId, organisationId);
  const [org] = await db
    .select()
    .from(givingOrganisations)
    .where(eq(givingOrganisations.id, organisationId));
  if (!org) throw new OperationError('NOT_A_GIVING_ADMIN');
  return {
    id: org.id,
    slug: org.slug,
    name: org.name,
    type: org.type as GivingOrgType,
    status: org.status as GivingOrganisationStatus,
    verification: await verificationOf(db, organisationId),
    plan: org.plan as 'free' | 'pro',
    branchesOn: org.branchesOn,
    askName: org.askName,
    otherAsksPurpose: org.otherAsksPurpose,
    weeklySummary: org.weeklySummary,
    quickPicksMinor: org.quickPicksMinor.map((pick) => pick.toString()),
    description: org.description,
    // Profile data (spec §3: "HQ admin: profile only"): only the roles that edit the profile see
    // who to contact; branch admins, Finance and Viewers get null (Task 4).
    contact: givingMay(seat.role, 'edit_profile')
      ? {
          name: org.contactName,
          email: org.contactEmail,
          ...(org.contactPhone ? { phone: org.contactPhone } : {}),
        }
      : null,
    logoPath: org.logoPath,
    coverPath: org.coverPath,
    studioStyle: org.studioStyle,
    studioAccent: org.studioAccent,
    role: seat.role,
    links: { page: `/give/${org.slug}` },
  };
}
