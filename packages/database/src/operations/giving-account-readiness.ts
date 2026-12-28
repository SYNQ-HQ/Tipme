import {
  givingReadiness,
  type GivingNotTakingReason,
  type GivingReadiness,
  type GivingRoute,
} from '@tipme/domain';
import { sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { collectAccountReady } from './giving-collect-account.js';
import { directAccountReady } from './giving-direct-account.js';

/** Whether an organisation's account is ready for a route, on the provider that route's collection uses. */
export type RouteAccountCheck = (
  db: Database | Tx,
  input: { organisationId: string; route: GivingRoute; provider: string },
) => Promise<boolean>;

/**
 * The one readiness check every route shares: dispatches on the route to that route's own file, so
 * the slices that fill them in never touch each other. Slice 2's route switch reuses it for "the
 * new route isn't ready" (§6); no other readiness code exists.
 */
export const routeAccountReady: RouteAccountCheck = (
  db,
  { organisationId, route, provider },
) =>
  route === 'direct'
    ? directAccountReady(db, { organisationId, provider })
    : collectAccountReady(db, { organisationId, provider });

/** Whether the organisation's owner still has a TipMe account. */
async function ownerHasAccount(
  db: Database | Tx,
  organisationId: string,
): Promise<boolean> {
  const result = await db.execute<{ open: boolean }>(sql`
    SELECT EXISTS (SELECT 1 FROM giving_admins g JOIN users u ON u.id = g.user_id
                    WHERE g.organisation_id = ${organisationId} AND g.role = 'owner'
                      AND g.removed_at IS NULL AND u.deleted_at IS NULL) AS open`);
  return result.rows[0]?.open === true;
}

/**
 * `givingReadiness` with the route's account check wired in. The check runs only when everything
 * before it passes (verified, the route wired, and for You collect the switch on), so a page that is
 * already refused costs no query. In between, `owner_closed`: the owner has closed their account, and
 * nobody else can become the owner, so nobody could withdraw what comes in.
 */
export async function givingReadinessFor(
  db: Database | Tx,
  input: {
    organisationId: string;
    verified: boolean;
    route: GivingRoute;
    readiness: GivingReadiness;
    accountCheck?: RouteAccountCheck | undefined;
  },
): Promise<{ takingGifts: boolean; reason: GivingNotTakingReason | null }> {
  const { organisationId, verified, route, readiness } = input;
  const early = givingReadiness({
    verified,
    route,
    ...readiness,
    accountReady: true,
  });
  if (!early.takingGifts) return early;
  if (!(await ownerHasAccount(db, organisationId)))
    return { takingGifts: false, reason: 'owner_closed' };
  const accountReady = await (input.accountCheck ?? routeAccountReady)(db, {
    organisationId,
    route,
    provider: readiness.providers[route],
  });
  return givingReadiness({ verified, route, ...readiness, accountReady });
}
