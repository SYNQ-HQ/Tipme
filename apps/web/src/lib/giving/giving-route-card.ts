import type { GivingRole, GivingRouteView } from '@tipme/contracts';
import { GIVING_ROUTE_COPY } from '@tipme/contracts/copy';

const COPY = GIVING_ROUTE_COPY.dashboard;

export type RouteCardAction = 'set_up' | 'continue' | 'check_again';

const TEXT = {
  none: COPY.account.none,
  setting_up: COPY.account.settingUp,
  needs_action: COPY.account.needsAction,
  ready: COPY.account.ready,
  unavailable: COPY.account.unavailable,
} as const;

/**
 * What "How gifts reach you" says (Giving phase 2, slice 2): the route's line, and the account's
 * words with the one action the viewer may take. Only the owner sets an account up or continues;
 * everyone else may check again, and is told who sets it up.
 */
export function routeCard(
  view: GivingRouteView,
  role: GivingRole,
): {
  line: string;
  account: null | { text: string; action: RouteCardAction | null };
} {
  const line = COPY.line[view.route];
  if (!view.directAccount) return { line, account: null };
  const { state } = view.directAccount;
  const owner = role === 'owner';
  let action: RouteCardAction | null = null;
  if (state === 'none') action = owner ? 'set_up' : null;
  else if (state === 'setting_up' || state === 'needs_action')
    action = owner ? 'continue' : 'check_again';
  const text =
    !owner && (state === 'none' || action === 'check_again')
      ? `${TEXT[state]} ${COPY.account.ownerOnly}`
      : TEXT[state];
  return { line, account: { text, action } };
}
