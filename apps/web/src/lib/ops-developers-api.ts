'use client';
import {
  looksLikeWholeKey,
  type AppFeeProcessingPayer,
  type OpsAppEarnings,
  type OpsAppFees,
  type DeveloperLimitName,
  type DeveloperPlan,
  type OpsDeveloperLimits,
  type OpsDeveloperOverview,
  type OpsKeyAlertList,
  type OpsKeyRevokeReason,
  type OpsKeyRow,
  type OpsOverviewWindow,
} from '@tipme/contracts';
import {
  keySearchQuery,
  type KeySearch,
} from '@/lib/developers/ops-key-search';
import { opsAct, opsFetch } from '@/lib/ops-staff-api';

export {
  waitingSay,
  isBigCut,
  maskedKey,
  percentOf,
  readKeySearch,
  WHOLE_KEY_WORDS,
  type KeySearch,
} from '@/lib/developers/ops-key-search';

// Ops → Developers' calls (public API step 10, boards O1–O4). The key lookup never sends anything
// shaped like a whole key: `lookupKeys` refuses it before any request leaves the browser.

const BASE = '/v1/ops/developers';

export const loadOverview = (
  window: OpsOverviewWindow,
  mode: 'live' | 'test',
) =>
  opsFetch<OpsDeveloperOverview>(
    `${BASE}/overview?${new URLSearchParams({ window, mode })}`,
  );

export async function lookupKeys(search: KeySearch) {
  // Belt and braces: the page clears a whole key before this, and this never sends one either.
  if ('last4' in search && looksLikeWholeKey(search.last4))
    throw new Error('refused: a whole key is never sent');
  return opsFetch<OpsKeyRow[]>(`${BASE}/keys?${keySearchQuery(search)}`);
}

export const revokeKey = (
  keyId: string,
  body: { reason: OpsKeyRevokeReason; note: string },
) =>
  opsFetch<{ result: 'revoked' | 'already' }>(
    `${BASE}/keys/${encodeURIComponent(keyId)}/revoke`,
    { method: 'POST', body },
  );

export const loadLimits = () => opsFetch<OpsDeveloperLimits>(`${BASE}/limits`);

export const changeLimit = (body: {
  plan: DeveloperPlan;
  name: DeveloperLimitName;
  value: number | null;
  reason: string;
  confirmLargeChange?: true;
}) => opsAct<OpsDeveloperLimits>(`${BASE}/limits`, { method: 'POST', body });

export const loadAlerts = (show: 'all' | 'not_handled', before?: string) =>
  opsFetch<OpsKeyAlertList>(
    `${BASE}/alerts?${new URLSearchParams({ show, ...(before ? { before } : {}) })}`,
  );

export const markHandled = (id: string, note: string) =>
  opsFetch<{ result: 'handled' | 'already' }>(
    `${BASE}/alerts/${encodeURIComponent(id)}/handled`,
    { method: 'POST', body: note.trim() ? { note: note.trim() } : {} },
  );

// Step 9, boards F8–F10: the app fee cap with who pays processing (one serious action), an app's
// custom TipMe rate (another), and one app's App earnings.
export const loadAppFees = () => opsFetch<OpsAppFees>(`${BASE}/app-fees`);

export const changeAppFeeCap = (body: {
  capBps: number;
  processingPayer: AppFeeProcessingPayer;
  reason: string;
}) => opsAct<OpsAppFees>(`${BASE}/app-fees/cap`, { method: 'POST', body });

/** Approved default 9: record that the app fees sandbox test passed (two people). */
export const recordAppFeeSandbox = (body: { note: string; reason: string }) =>
  opsAct<OpsAppFees>(`${BASE}/app-fees/sandbox`, { method: 'POST', body });

export const loadAppEarnings = (appId: string) =>
  opsFetch<OpsAppEarnings>(`${BASE}/app-fees/${encodeURIComponent(appId)}`);

export const changeAppRate = (
  appId: string,
  body: { bps: number | null; agreement: string; reason: string },
) =>
  opsAct<{ customFeeBps: number | null }>(
    `${BASE}/apps/${encodeURIComponent(appId)}/rate`,
    { method: 'POST', body },
  );
