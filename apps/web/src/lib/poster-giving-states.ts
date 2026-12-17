import { emphasis } from './poster-giving-settlement.ts';

// The poster Giving home's empty, error and join states as pure functions (the Giving board's G22,
// 15 Dec 2026: "Give." on the ink when there is no organisation; the calm base scene for the join
// slip, a failed read and the shared 404). Relative imports only: node --test reads this file.
// Every read is today's (useGivingPage, useJoinInvitation).

export type GivingHomeState =
  'lost' | 'loading' | 'join' | 'none' | 'orgLoading' | 'failed' | 'loaded';

/**
 * Which state the home shows, as today's page decides it: Giving off (or the roles read failed, or
 * `?org=` isn't this login's) is the not-found page; the roles reading; nobody's organisation (with
 * a join link open or answered, the join slip alone); then the chosen organisation loading, failed
 * or loaded. With an organisation, the join slip sits above whatever shows.
 */
export function givingHomeState({
  roles,
  foreign,
  hasEntry,
  hasCurrent,
  hasDetail,
  joinPending,
}: {
  roles: unknown;
  foreign: boolean;
  hasEntry: boolean;
  hasCurrent: boolean;
  hasDetail: boolean;
  /** A join link to answer, or the line saying how the answer went. */
  joinPending: boolean;
}): GivingHomeState {
  if (roles === null || foreign) return 'lost';
  if (roles === undefined) return 'loading';
  if (!hasEntry) return joinPending ? 'join' : 'none';
  if (!hasCurrent) return 'orgLoading';
  return hasDetail ? 'loaded' : 'failed';
}

/** Today's sentence for nobody's organisation, with the board's highlight. */
export const noneSay = (body: string) => emphasis(body, 'set up here');
