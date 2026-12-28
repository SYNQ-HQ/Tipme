import type { OpsGivingRoutePanel } from '@tipme/contracts';

// Giving phase 2, slice 2: what the staff route panel shows, in staff words.

export type GivingRoute = 'direct' | 'collect';

export const ROUTE_WORDS: Record<GivingRoute, string> = {
  collect: 'You collect',
  direct: 'Direct',
};

/** Which way the switch points (always the other route) and, if it can't be asked, why. */
export function switchChoice(panel: OpsGivingRoutePanel): {
  to: GivingRoute;
  disabledReason: string | null;
} {
  const to: GivingRoute = panel.route === 'direct' ? 'collect' : 'direct';
  if (panel.pending) {
    return {
      to,
      disabledReason: 'A switch is waiting for a second person',
    };
  }
  if (to === 'collect' && !panel.collectOn) {
    return { to, disabledReason: 'You collect is switched off' };
  }
  if (!panel.ready[to]) {
    return {
      to,
      disabledReason:
        to === 'direct'
          ? 'The direct route’s account isn’t ready'
          : 'You collect isn’t ready for this organisation',
    };
  }
  return { to, disabledReason: null };
}

/** Why an organisation isn't taking gifts, in staff words. */
export const NOT_TAKING_WORDS = {
  not_verified: 'Not verified',
  collect_off: 'The giving_collect switch is off',
  route_unavailable: 'This copy can’t collect gifts on this route yet',
  owner_closed: 'Its owner has closed their TipMe account',
  account_not_ready:
    'Its partner account or bank isn’t ready for this route yet',
} as const;
