import {
  givingReadiness,
  type GivingNotTakingReason,
  type GivingReadiness,
  type GivingRoute,
} from '@tipme/domain';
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

/**
 * `givingReadiness` with the route's account check wired in. The check runs only when everything
 * before it passes (verified, the route wired, and for You collect the switch on), so a page that is
 * already refused costs no query.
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
  const accountReady = await (input.accountCheck ?? routeAccountReady)(db, {
    organisationId,
    route,
    provider: readiness.providers[route],
  });
  return givingReadiness({ verified, route, ...readiness, accountReady });
}
