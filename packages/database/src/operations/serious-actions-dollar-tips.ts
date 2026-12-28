/*
 * Tips from abroad (ADR-0018): the settings for tips in dollars, a money change as the app fee cap
 * (serious-actions-app-fees.ts): a second person with `fees.manage` decides, or a lone holder acts
 * alone with the framework's alert. Pinned on the settings in force, so a change made while one
 * waited makes it stale. Registered from registerRealSeriousActions.
 */
import {
  checkedDollarTipsPayload,
  describeDollarTipsChange,
  DOLLAR_TIPS_CHANGE_ACTION,
  dollarTipSettingsInForce,
  setDollarTips,
} from './dollar-tip-settings.js';
import { acting } from './serious-actions-acting.js';
import { registerSeriousAction } from './serious-actions.js';

const dollarTipsChange = acting<{
  cardRateBps: number;
  cardFixedMinor: string;
  minMinor: string;
  cushionBps: number;
}>({
  name: DOLLAR_TIPS_CHANGE_ACTION,
  permission: 'fees.manage',
  target: () => 'dollar_tips',
  current: async (tx) => ({
    id: (await dollarTipSettingsInForce(tx, new Date()))?.id ?? null,
  }),
  describe: (tx, payload) => describeDollarTipsChange(tx, payload),
  act: async (tx, payload, context) => {
    checkedDollarTipsPayload(payload);
    await setDollarTips(tx, {
      ...payload,
      actorId: context.actorId,
      approvedBy: context.approverId ?? null,
      reason: context.reason,
    });
    return payload;
  },
});

export function registerDollarTipsActions(): void {
  registerSeriousAction(dollarTipsChange);
}
