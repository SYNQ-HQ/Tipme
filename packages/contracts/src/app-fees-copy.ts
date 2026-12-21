/*
 * Public API step 9's list values and words (app fees, boards F1–F10), kept apart from the shared lists
 * as developer-ops-copy.ts is: its serious actions join `SERIOUS_ACTIONS` by a spread in
 * ops-catalogue.ts. No zod: client pages import it.
 *
 * Open money items (plan "Global Constraints"): the app fee cap and who pays processing on the app fee
 * have NO coded value here or anywhere. Staff store both through Ops (F8) after the margin check.
 */
import type { OpsPermission } from './ops-catalogue.js';

/** Storing the app fee cap and who pays processing on the app fee (decision 1): two people. */
export const APP_FEE_CAP_CHANGE = 'app_fee_cap.change';
/** A custom TipMe rate on one app's tips (decision 10): two people. */
export const DEVELOPER_APP_RATE_CHANGE = 'developer_app_rate.change';
/**
 * Approved default 9: the record that the app fees sandbox test passed (who, when, a note), without
 * which `developer_app_fees` stays off: two people, as the cap. Staff record it; never the builder.
 */
export const APP_FEE_SANDBOX_CONFIRM = 'app_fee_sandbox.confirm';

export const APP_FEE_SERIOUS_ACTIONS = [
  APP_FEE_CAP_CHANGE,
  DEVELOPER_APP_RATE_CHANGE,
  APP_FEE_SANDBOX_CONFIRM,
] as const;
export const APP_FEE_SERIOUS_ACTION_WORDS = {
  'app_fee_cap.change': 'Set the app fee cap and who pays processing on it',
  'developer_app_rate.change': 'Set a custom TipMe rate for an app',
  'app_fee_sandbox.confirm': 'Record that the app fees sandbox test passed',
} as const satisfies Record<(typeof APP_FEE_SERIOUS_ACTIONS)[number], string>;
export const APP_FEE_SERIOUS_ACTION_PERMISSIONS = {
  'app_fee_cap.change': 'fees.manage',
  'developer_app_rate.change': 'fees.manage',
  'app_fee_sandbox.confirm': 'fees.manage',
} as const satisfies Record<
  (typeof APP_FEE_SERIOUS_ACTIONS)[number],
  OpsPermission
>;

export const APP_FEE_KINDS = ['none', 'percent', 'fixed'] as const;
export type AppFeeKind = (typeof APP_FEE_KINDS)[number];

/** Who pays processing on the app fee: taken from the app's fee, or absorbed by TipMe. */
export const APP_FEE_PROCESSING_PAYERS = ['app', 'tipme'] as const;
export type AppFeeProcessingPayer = (typeof APP_FEE_PROCESSING_PAYERS)[number];

export const APP_FEE_PROCESSING_PAYER_WORDS: Record<
  AppFeeProcessingPayer,
  string
> = {
  app: 'The app (taken from its fee)',
  tipme: 'TipMe',
};

/** An app's fee setting, a grant's allowed fee, or what a checkout asked. Amounts in kobo. */
export type AppFeeSetting =
  | { kind: 'none' }
  | { kind: 'percent'; bps: number }
  | { kind: 'fixed'; amount: string };

/** The largest percent fee, as basis points (100%). The cap staff store is the real limit. */
export const APP_FEE_MAX_BPS = 10_000;

/**
 * A percent typed by a person ("2.5") as whole basis points (250), or null: more than two decimals,
 * zero, above 100%, or not a plain number.
 */
export function percentToBps(text: string): number | null {
  const match = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) return null;
  const bps =
    Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0') || '0');
  if (bps < 1 || bps > APP_FEE_MAX_BPS) return null;
  return bps;
}

/** Basis points as a percent with up to two decimals and no trailing zeros: 250 → "2.5%". */
export function bpsWords(bps: number): string {
  const whole = Math.trunc(bps / 100);
  const rest = bps % 100;
  if (rest === 0) return `${whole}%`;
  return `${whole}.${String(rest).padStart(2, '0').replace(/0$/, '')}%`;
}

/** Kobo as naira words: "₦100", "₦12,500.50". */
export function koboWords(amount: string): string {
  const value = BigInt(amount);
  const naira = (value / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const kobo = value % 100n;
  return kobo === 0n
    ? `₦${naira}`
    : `₦${naira}.${String(kobo).padStart(2, '0')}`;
}

/** A fee setting in words, as F1 and F5 show it. */
export function appFeeWords(fee: AppFeeSetting): string {
  if (fee.kind === 'percent') return bpsWords(fee.bps);
  if (fee.kind === 'fixed') return koboWords(fee.amount);
  return 'No fee';
}
