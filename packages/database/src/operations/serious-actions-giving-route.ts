/*
 * Slice 2's serious actions register here (Giving phase 2 foundation). Build each with `acting`
 * from serious-actions-acting.ts and call `registerSeriousAction` for it.
 */
import { givingOrganisationPeople } from './giving-ops.js';
import {
  describeGivingRouteSwitch,
  givingRouteFacts,
  switchGivingRoute,
  type GivingRouteSwitchPayload,
} from './giving-route-switch.js';
import { acting, servicesOf } from './serious-actions-acting.js';
import { registerSeriousAction } from './serious-actions.js';

/**
 * Moving an organisation between the direct route and You collect (§6). Two people when possible; a
 * lone holder of `giving.route` acts alone, with the framework's alert (owner, 11 Dec). Pinned on the
 * organisation's route and its last switch, so a switch in between makes the request stale. The
 * organisation's own people can't ask for or decide it. Moves no money.
 */
const givingRouteSwitch = acting<GivingRouteSwitchPayload>({
  name: 'giving_route.switch',
  permission: 'giving.route',
  subjects: ({ organisationId }, db) =>
    givingOrganisationPeople(db, organisationId),
  target: ({ organisationId }) => organisationId,
  current: (tx, { organisationId }) => givingRouteFacts(tx, organisationId),
  describe: (tx, payload) => describeGivingRouteSwitch(tx, payload),
  act: (tx, payload, context) =>
    switchGivingRoute(tx, {
      ...payload,
      staffUserId: context.actorId,
      approverId: context.approverId ?? null,
      requestId: context.requestId ?? null,
      reason: context.reason,
      now: context.now,
      sealing: servicesOf(context).sealing,
    }),
});

export function registerGivingRouteActions(): void {
  registerSeriousAction(givingRouteSwitch);
}
