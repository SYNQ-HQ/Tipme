/*
 * Public API step 9's serious actions (plan Task 9, decisions 1 and 10; boards F8 and F9): the app
 * fee cap with who pays processing on it, and one app's custom TipMe rate. Money changes, as the plan
 * fee rates: a second person with `fees.manage` decides, or a lone holder acts alone with the
 * framework's alert. Each is pinned on the value in force, so a change made while one waited makes it
 * stale. Registered from registerRealSeriousActions, as the developer limits are.
 */
import {
  APP_FEE_CAP_CHANGE_ACTION,
  APP_FEE_SANDBOX_CONFIRM_ACTION,
  appFeeCapInForce,
  appFeeSandboxPassed,
  checkedAppFeeSandboxPayload,
  recordAppFeeSandboxPassed,
  appRateOf,
  checkedAppFeeCapPayload,
  checkedAppRatePayload,
  describeAppFeeCapChange,
  describeAppRateChange,
  DEVELOPER_APP_RATE_CHANGE_ACTION,
  setAppFeeCap,
  setAppRate,
} from './app-fee-settings.js';
import { OperationError } from './errors.js';
import { acting } from './serious-actions-acting.js';
import { registerSeriousAction } from './serious-actions.js';

/** Nobody is its subject: it applies to every new checkout with an app fee. */
const appFeeCapChange = acting<{ capBps: number; processingPayer: string }>({
  name: APP_FEE_CAP_CHANGE_ACTION,
  permission: 'fees.manage',
  target: () => 'app_fee_cap',
  current: async (tx) => {
    const cap = await appFeeCapInForce(tx, new Date());
    return cap
      ? {
          id: cap.row.id,
          capBps: cap.capBps,
          processingPayer: cap.processingPayer,
        }
      : { id: null };
  },
  describe: (tx, payload) => describeAppFeeCapChange(tx, payload),
  act: async (tx, payload, context) => {
    const to = checkedAppFeeCapPayload(payload);
    await setAppFeeCap(tx, {
      ...to,
      actorId: context.actorId,
      approvedBy: context.approverId ?? null,
      reason: context.reason,
    });
    return to;
  },
});

/** One app's rate: pinned on that app's rate and agreement as they stand. */
const developerAppRateChange = acting<{
  appId: string;
  bps: number | null;
  agreement: string | null;
}>({
  name: DEVELOPER_APP_RATE_CHANGE_ACTION,
  permission: 'fees.manage',
  // The rate is TipMe's own share of the owner's app: they don't decide it.
  interested: async (payload, db) => {
    const { appId } = checkedAppRatePayload(payload);
    return (await appRateOf(db, appId))?.owners ?? [];
  },
  target: (payload) => `oauth_app:${String(payload.appId)}`,
  current: async (tx, payload) => {
    const { appId } = checkedAppRatePayload(payload);
    const app = await appRateOf(tx, appId);
    if (!app) throw new OperationError('OAUTH_APP_NOT_FOUND');
    return { customFeeBps: app.customFeeBps, agreement: app.agreement };
  },
  describe: (tx, payload) => describeAppRateChange(tx, payload),
  act: async (tx, payload, context) => {
    const to = checkedAppRatePayload(payload);
    await setAppRate(tx, {
      ...to,
      actorId: context.actorId,
      approvedBy: context.approverId ?? null,
      reason: context.reason,
      now: context.now,
    });
    return to;
  },
});

/**
 * Approved default 9: the record that the app fees sandbox test passed. Two people, as the cap; pinned
 * on the latest record, so a record made while one waited makes it stale.
 */
const appFeeSandboxConfirm = acting<{ note: string }>({
  name: APP_FEE_SANDBOX_CONFIRM_ACTION,
  permission: 'fees.manage',
  target: () => 'app_fee_sandbox',
  current: async (tx) => ({ id: (await appFeeSandboxPassed(tx))?.id ?? null }),
  describe: async (_tx, payload) =>
    `Record that the app fees sandbox test passed: ${checkedAppFeeSandboxPayload(payload).note}`,
  act: async (tx, payload, context) => {
    const to = checkedAppFeeSandboxPayload(payload);
    await recordAppFeeSandboxPassed(tx, {
      ...to,
      actorId: context.actorId,
      approvedBy: context.approverId ?? null,
      reason: context.reason,
      now: context.now,
    });
    return to;
  },
});

export function registerAppFeeActions(): void {
  registerSeriousAction(appFeeCapChange);
  registerSeriousAction(developerAppRateChange);
  registerSeriousAction(appFeeSandboxConfirm);
}
