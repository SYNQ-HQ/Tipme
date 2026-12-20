/*
 * Public API step 10's serious action (decision 5, board O3): one plan's API limit. Built with
 * `acting` and registered from registerRealSeriousActions, as Giving's route switch is.
 */
import { DEVELOPER_LIMITS_CHANGE } from '@tipme/contracts';
import {
  checkedLimitPayload,
  describeLimitChange,
  limitInForce,
  setDeveloperLimit,
  type DeveloperLimitPayload,
} from './developer-limits.js';
import { acting } from './serious-actions-acting.js';
import { registerSeriousAction } from './serious-actions.js';

/**
 * Two people when possible; a lone holder of `developers.manage` acts alone with the framework's
 * alert. Pinned on the value in force (and whether a row set it), so a change made while this
 * waited makes it stale. A cut below half needs the confirm, asked at request time (describe) and
 * again when it runs. Nobody is its subject: it applies to every account on the plan.
 */
const developerLimitsChange = acting<DeveloperLimitPayload>({
  name: DEVELOPER_LIMITS_CHANGE,
  permission: 'developers.manage',
  target: (payload) => `developer_limits:${payload.plan}:${payload.name}`,
  current: async (tx, payload) => {
    const { plan, name } = checkedLimitPayload(payload);
    return limitInForce(tx, plan, name);
  },
  describe: (tx, payload) => describeLimitChange(tx, payload),
  act: (tx, payload, context) =>
    setDeveloperLimit(tx, {
      ...checkedLimitPayload(payload),
      staffUserId: context.actorId,
      approvedBy: context.approverId ?? null,
      reason: context.reason,
      now: context.now,
      confirmedLargeChange: payload.confirmLargeChange === true,
    }),
});

export function registerDeveloperLimitActions(): void {
  registerSeriousAction(developerLimitsChange);
}
