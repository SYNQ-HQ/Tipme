import { GIVING_ROUTE_COPY } from '@tipme/contracts';
import { type GivingRoute } from '@tipme/domain';
import { and, desc, eq, gt, isNull, ne, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  approvalRequests,
  givingAdmins,
  givingOrganisations,
  givingRouteSwitches,
  notifications,
} from '../schema.js';
import { mailOwner } from './account-mail.js';
import { idFromKey } from './collect-guards.js';
import { guarded, OperationError } from './errors.js';
import { readFeatureSwitch } from './feature-switches.js';
import { routeAccountReady } from './giving-account-readiness.js';
import { recordGivingAudit } from './giving-audit.js';
import { newId } from './ids.js';
import type { MailSealing } from './mail-queue.js';

// Giving phase 2, slice 2 (§6): staff switch an organisation between the direct route and You
// collect. The serious action `giving_route.switch` (registered in serious-actions-giving-route.ts)
// does it; nothing here moves money (slice 3's due rule reads the new route, F1). A gift started
// before a switch finishes on the route it started on (§5.3), so only new gifts change.

export interface GivingRouteSwitchPayload {
  organisationId: string;
  to: GivingRoute;
  /** The copy's recorded provider for `to` (collections[to].name), read by the route before asking. */
  provider: string;
}

export interface GivingRouteSwitchRow {
  id: string;
  from: GivingRoute;
  to: GivingRoute;
  reason: string;
  requestedBy: string;
  approvedBy: string | null;
  createdAt: Date;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTION = 'giving_route.switch';
const idOf = (organisationId: string) => {
  if (!UUID.test(organisationId))
    throw new OperationError('GIVING_ORGANISATION_NOT_FOUND');
  return organisationId;
};

/** What `giving_route.switch` pins: the route now and the last switch, so a move in between makes it stale. */
export async function givingRouteFacts(
  tx: Tx,
  organisationId: string,
): Promise<{ route: GivingRoute; lastSwitchId: string | null }> {
  const [org] = await tx
    .select({ route: givingOrganisations.givingRoute })
    .from(givingOrganisations)
    .where(eq(givingOrganisations.id, idOf(organisationId)));
  if (!org) throw new OperationError('GIVING_ORGANISATION_NOT_FOUND');
  const [last] = await tx
    .select({ id: givingRouteSwitches.id })
    .from(givingRouteSwitches)
    .where(eq(givingRouteSwitches.organisationId, organisationId))
    .orderBy(desc(givingRouteSwitches.createdAt), desc(givingRouteSwitches.id))
    .limit(1);
  return { route: org.route as GivingRoute, lastSwitchId: last?.id ?? null };
}

const routeWords = (route: GivingRoute) =>
  route === 'direct' ? 'the direct route' : 'You collect';

/** The approver's words: which organisation, and from which route to which. No contact details. */
export async function describeGivingRouteSwitch(
  tx: Tx,
  p: GivingRouteSwitchPayload,
): Promise<string> {
  const [row] = await tx
    .select({
      name: givingOrganisations.name,
      slug: givingOrganisations.slug,
      route: givingOrganisations.givingRoute,
    })
    .from(givingOrganisations)
    .where(eq(givingOrganisations.id, idOf(p.organisationId)));
  if (!row) throw new OperationError('GIVING_ORGANISATION_NOT_FOUND');
  return `Move ${row.name} (${row.slug}) from ${routeWords(row.route as GivingRoute)} to ${routeWords(p.to)}`;
}

/** The organisation's owner: who hears of the switch. */
async function ownerOf(tx: Tx, organisationId: string) {
  const [row] = await tx
    .select({ userId: givingAdmins.userId })
    .from(givingAdmins)
    .where(
      and(
        eq(givingAdmins.organisationId, organisationId),
        eq(givingAdmins.role, 'owner'),
        isNull(givingAdmins.removedAt),
      ),
    );
  return row?.userId ?? null;
}

/**
 * The serious action's work, in its transaction. Refusals, in this order: the organisation isn't
 * found; the route is unchanged; You collect while `giving_collect` is off; the new route isn't
 * ready (not verified, or its account check says no); another switch for it is waiting for approval.
 * On success the route, the switch row, the organisation's audit, its owner's in-app notice and its
 * email all commit together.
 */
export async function switchGivingRoute(
  tx: Tx,
  input: GivingRouteSwitchPayload & {
    staffUserId: string;
    approverId: string | null;
    requestId: string | null;
    reason: string;
    now: Date;
    sealing: MailSealing;
  },
): Promise<{ slug: string; switchId: string; revalidateGiving: string }> {
  const { organisationId, to } = input;
  const [org] = await tx
    .select({
      slug: givingOrganisations.slug,
      name: givingOrganisations.name,
      status: givingOrganisations.status,
      route: givingOrganisations.givingRoute,
    })
    .from(givingOrganisations)
    .where(eq(givingOrganisations.id, idOf(organisationId)))
    .for('update');
  if (!org) throw new OperationError('GIVING_ORGANISATION_NOT_FOUND');
  const from = org.route as GivingRoute;
  if (from === to) throw new OperationError('GIVING_ROUTE_UNCHANGED');
  if (to === 'collect' && !(await readFeatureSwitch(tx, 'giving_collect')))
    throw new OperationError('GIVING_ROUTE_UNAVAILABLE');
  if (
    org.status !== 'verified' ||
    !(await routeAccountReady(tx, {
      organisationId,
      route: to,
      provider: input.provider,
    }))
  )
    throw new OperationError('GIVING_ROUTE_NOT_READY');
  const [waiting] = await tx
    .select({ id: approvalRequests.id })
    .from(approvalRequests)
    .where(
      and(
        eq(approvalRequests.action, ACTION),
        eq(approvalRequests.status, 'pending'),
        sql`${approvalRequests.payload}->>'organisationId' = ${organisationId}`,
        // A lapsed request waits for the worker's sweep; the panel already ignores it.
        gt(approvalRequests.expiresAt, input.now),
        ...(input.requestId ? [ne(approvalRequests.id, input.requestId)] : []),
      ),
    )
    .limit(1);
  if (waiting) throw new OperationError('GIVING_ROUTE_SWITCH_PENDING');

  const switchId = newId();
  await tx
    .update(givingOrganisations)
    .set({ givingRoute: to })
    .where(eq(givingOrganisations.id, organisationId));
  await tx.insert(givingRouteSwitches).values({
    id: switchId,
    organisationId,
    fromRoute: from,
    toRoute: to,
    reason: input.reason,
    requestedBy: input.staffUserId,
    approvedBy: input.approverId,
    approvalRequestId: input.requestId,
    createdAt: input.now,
  });
  // A null actor is TipMe staff; who asked and approved is on the switch row.
  await recordGivingAudit(tx, {
    organisationId,
    actorUserId: null,
    action: 'route.switched',
    subjectId: switchId,
    now: input.now,
  });
  const owner = await ownerOf(tx, organisationId);
  if (owner) {
    const key = `giving_route_switched.${switchId}`;
    await tx
      .insert(notifications)
      .values({
        id: idFromKey(key),
        userId: owner,
        kind: 'giving_route_switched',
        givingOrganisationId: organisationId,
        title: GIVING_ROUTE_COPY.notices.switchedTitle(org.name, to),
        body: GIVING_ROUTE_COPY.notices.switchedBody,
        createdAt: input.now,
      })
      .onConflictDoNothing();
    await mailOwner(tx, input.sealing, {
      userId: owner,
      type: 'giving_route_switched',
      data: { organisationName: org.name, route: to },
      dedupeKey: key,
      now: input.now,
    });
  }
  return { slug: org.slug, switchId, revalidateGiving: org.slug };
}

/** Every switch, newest first. Staff ids are masked by the route that shows them. */
export function givingRouteSwitchHistory(
  db: Database | Tx,
  organisationId: string,
  limit = 50,
): Promise<GivingRouteSwitchRow[]> {
  return guarded(async () => {
    if (!UUID.test(organisationId)) return [];
    const rows = await db
      .select()
      .from(givingRouteSwitches)
      .where(eq(givingRouteSwitches.organisationId, organisationId))
      .orderBy(
        desc(givingRouteSwitches.createdAt),
        desc(givingRouteSwitches.id),
      )
      .limit(limit);
    return rows.map((row) => ({
      id: row.id,
      from: row.fromRoute as GivingRoute,
      to: row.toRoute as GivingRoute,
      reason: row.reason,
      requestedBy: row.requestedBy,
      approvedBy: row.approvedBy,
      createdAt: row.createdAt,
    }));
  });
}

/** The switch waiting for a second person, if any (the panel shows it). */
export function pendingGivingRouteSwitch(
  db: Database | Tx,
  organisationId: string,
): Promise<{ requestId: string; to: GivingRoute; createdAt: Date } | null> {
  return guarded(async () => {
    if (!UUID.test(organisationId)) return null;
    const [row] = await db
      .select({
        id: approvalRequests.id,
        payload: approvalRequests.payload,
        createdAt: approvalRequests.createdAt,
      })
      .from(approvalRequests)
      .where(
        and(
          eq(approvalRequests.action, ACTION),
          eq(approvalRequests.status, 'pending'),
          sql`${approvalRequests.payload}->>'organisationId' = ${organisationId}`,
          sql`${approvalRequests.expiresAt} > now()`,
        ),
      )
      .orderBy(desc(approvalRequests.createdAt))
      .limit(1);
    if (!row) return null;
    const to = (row.payload as { to?: unknown }).to;
    return to === 'direct' || to === 'collect'
      ? { requestId: row.id, to, createdAt: row.createdAt }
      : null;
  });
}
