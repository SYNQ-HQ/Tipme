import { z } from 'zod';

/**
 * Referral links (spec 2026-12-08-referral-links-design). No rewards and no commission maths:
 * `qualified_at` is only a timestamp.
 */

/** Standard codes: no I, L, O, 0, 1 so a code read aloud or off a card is not misheard. */
export const REFERRAL_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const REFERRAL_CODE_LENGTH = 7;
/** First code wins for this long, in the cookie and in the device mark. */
export const REFERRAL_WINDOW_DAYS = 30;

/** One day in milliseconds; the one definition the referral code shares. */
export const DAY_MS = 86_400_000;

/** In order; a referral only ever moves forward. First tip (owner, 18 Dec 2026) never shows an amount. */
export const REFERRAL_STAGES = [
  'signed_up',
  'page_live',
  'first_tip',
  'qualified',
] as const;
export type ReferralStage = (typeof REFERRAL_STAGES)[number];

/**
 * The queued job that moves one change's referral stages straight away (owner, 18 Dec 2026): a page
 * first live, a business verified, a refund or a dispute. The worker handles it; a tip completing
 * uses its own `tip.succeeded`.
 */
export const REFERRAL_CHECK_EVENT = 'referral.check';

export const REFERRAL_BASES = ['cookie', 'device', 'typed'] as const;
export type ReferralBasis = (typeof REFERRAL_BASES)[number];

export const REFERRAL_FLAG_KINDS = [
  'same_browser',
  'same_device',
  'same_bank',
  'burst',
  'device_collision',
  'refunded_after_qualify',
  'mark_reused',
  'joined_business',
] as const;
export type ReferralFlagKind = (typeof REFERRAL_FLAG_KINDS)[number];

/** Custom BRM codes are 4-20 of letters, digits and hyphen; standard codes fit inside that. */
const CODE_SHAPE = /^[A-Z0-9-]{4,20}$/;

/** Upper-cased, trimmed code, or null when it is neither a standard nor a custom code shape. */
export function normaliseReferralCode(input: string): string | null {
  const code = input.trim().toUpperCase();
  return CODE_SHAPE.test(code) ? code : null;
}

/**
 * A redirect target from a query string: one leading `/`, no `//`, no backslash, no control
 * characters. Anything else is `/`. Shared by the API redirect and the web /r page.
 */
export function safeNextPath(next: string | null | undefined): string {
  if (typeof next !== 'string' || next === '') return '/';
  if (!next.startsWith('/')) return '/';
  if (next.includes('//') || next.includes('\\')) return '/';
  if (/[\u0000-\u001f\u007f]/.test(next)) return '/';
  return next;
}

const signalText = z.string().max(512);
const signalNumber = z.number().finite();

/** What the device script reads (spec §5). Hashed on the server; the raw values are never stored. */
export const deviceSignalsSchema = z
  .object({
    userAgent: signalText.optional(),
    platform: signalText.optional(),
    screen: signalText.optional(),
    pixelRatio: signalNumber.optional(),
    colorDepth: signalNumber.optional(),
    timezone: signalText.optional(),
    languages: z.array(signalText).max(20).optional(),
    hardwareConcurrency: signalNumber.optional(),
    deviceMemory: signalNumber.optional(),
    touchPoints: signalNumber.optional(),
    canvasHash: signalText.optional(),
    webglHash: signalText.optional(),
    audioHash: signalText.optional(),
  })
  .strict()
  .refine((signals) => JSON.stringify(signals).length <= 4096, {
    message: 'Device signals are too large',
  });
export type DeviceSignals = z.infer<typeof deviceSignalsSchema>;

const filled = (value: string | undefined): boolean =>
  typeof value === 'string' && value.trim().length > 0;

/**
 * The signal set when it can tell devices apart, else null (treated as no signals at all): a
 * non-empty userAgent, screen and timezone, plus at least one of canvasHash, webglHash or audioHash.
 * A near-empty set would give many devices one hash, so it is never hashed, stored or looked up.
 */
export function usableDeviceSignals(
  signals: DeviceSignals | null | undefined,
): DeviceSignals | null {
  if (!signals) return null;
  const hasHash =
    filled(signals.canvasHash) ||
    filled(signals.webglHash) ||
    filled(signals.audioHash);
  return filled(signals.userAgent) &&
    filled(signals.screen) &&
    filled(signals.timezone) &&
    hasHash
    ? signals
    : null;
}

export const referralVisitSchema = z
  .object({
    code: z.string().min(1).max(64),
    signals: deviceSignalsSchema.optional(),
  })
  .strict();
export type ReferralVisitRequest = z.infer<typeof referralVisitSchema>;

export const referralPendingSchema = z
  .object({ signals: deviceSignalsSchema.optional() })
  .strict();
export type ReferralPendingRequest = z.infer<typeof referralPendingSchema>;

/** `POST /v1/referrals/forget`: the signals find this device's own marks, when matching is on. */
export const referralForgetSchema = referralPendingSchema;
export type ReferralForgetRequest = ReferralPendingRequest;

export const referralCheckSchema = z
  .object({ code: z.string().min(1).max(64) })
  .strict();
export type ReferralCheckRequest = z.infer<typeof referralCheckSchema>;

/** What the web needs from `GET /v1/referrals/config` (404 while `referrals` is off). */
export interface ReferralConfig {
  deviceMatch: boolean;
  /** This browser already holds a valid referral cookie, which goes by itself then. */
  savedUntil?: string;
}

/** Staff-settable qualifying rule (spec §6). Defaults 2 / 200000 / 90. */
export interface ReferralSettings {
  minTips: number;
  minTotalMinor: number;
  windowDays: number;
}

/** A person's dashboard. Counts only; names appear only for a BRM, and never amounts or flags. */
export interface MyReferrals {
  code: string;
  /** False when staff switched the code off: the link then records nothing. */
  codeActive: boolean;
  link: string;
  counts: {
    signedUp: number;
    pageLive: number;
    firstTip: number;
    qualified: number;
  };
  /** Present only while the account is a BRM. */
  people?: {
    /** Handle or business name; null while the account has no page or business yet. */
    name: string | null;
    kind: 'person' | 'business';
    stage: ReferralStage;
    signedUpAt: string;
    pageLiveAt: string | null;
    firstTipAt: string | null;
    qualifiedAt: string | null;
  }[];
}

export interface OpsBrmSummary {
  accountId: string;
  displayName: string;
  code: string;
  /** The shown code's id, for switching it off; null when the account has no code yet. */
  codeId: string | null;
  codeActive: boolean;
  startsOn: string;
  endsOn: string | null;
  counts: {
    signedUp: number;
    pageLive: number;
    firstTip: number;
    qualified: number;
  };
}

export interface OpsReferralFlag {
  id: string;
  kind: ReferralFlagKind;
  raisedAt: string;
  clearedAt: string | null;
}

export interface OpsReferralRow {
  id: string;
  referrerId: string;
  /** The code the referral came through: its id (so staff can switch it off) and whether it is live. */
  referrerCode: string;
  referrerCodeId: string;
  referrerCodeActive: boolean;
  referredId: string;
  /** Handle or business name; null while the account has none. */
  name: string | null;
  kind: 'person' | 'business';
  basis: ReferralBasis;
  stage: ReferralStage;
  signedUpAt: string;
  pageLiveAt: string | null;
  firstTipAt: string | null;
  qualifiedAt: string | null;
  excluded: boolean;
  flags: OpsReferralFlag[];
}

/* Staff side (/v1/ops/referrals). Every change carries the reason the audit log keeps. */

const staffReason = z.string().trim().min(10).max(500);
const calendarDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const realDay = (text: string): number | null => {
  const at = Date.parse(`${text}T00:00:00Z`);
  return Number.isNaN(at) || new Date(at).toISOString().slice(0, 10) !== text
    ? null
    : at;
};

/** `[from, to)` as calendar days; both are optional (the controller defaults to the last 30 days). */
export const opsReferralRangeQuerySchema = z
  .object({ from: calendarDay.optional(), to: calendarDay.optional() })
  .strict()
  .refine(
    ({ from, to }) => {
      const start = from === undefined ? null : realDay(from);
      const end = to === undefined ? null : realDay(to);
      if (
        (from !== undefined && start === null) ||
        (to !== undefined && end === null)
      )
        return false;
      return (
        start === null ||
        end === null ||
        (start < end && end - start <= 366 * DAY_MS)
      );
    },
    { message: 'from and to must be real days, in order, within a year' },
  );
export type OpsReferralRangeQuery = z.infer<typeof opsReferralRangeQuerySchema>;

const makeBrmBase = {
  displayName: z.string().trim().min(1).max(80),
  startsOn: calendarDay,
};

/**
 * A new BRM is found by the account's confirmed email; "Make again" sends the past BRM's
 * `accountId` so staff never retype an email. Exactly one of the two.
 */
export const opsMakeBrmSchema = z.union([
  z
    .object({ email: z.string().trim().min(3).max(254), ...makeBrmBase })
    .strict(),
  z.object({ accountId: z.uuid(), ...makeBrmBase }).strict(),
]);
export type OpsMakeBrmRequest = z.infer<typeof opsMakeBrmSchema>;

export const opsEndBrmSchema = z
  .object({ endsOn: calendarDay, reason: staffReason })
  .strict();
export type OpsEndBrmRequest = z.infer<typeof opsEndBrmSchema>;

export const opsCustomCodeSchema = z
  .object({ code: z.string().trim().min(4).max(20) })
  .strict();
export type OpsCustomCodeRequest = z.infer<typeof opsCustomCodeSchema>;

export const opsReferralReasonSchema = z
  .object({ reason: staffReason })
  .strict();
export type OpsReferralReasonRequest = z.infer<typeof opsReferralReasonSchema>;

export const opsReferralSettingsSchema = z
  .object({
    minTips: z.number().int().min(1).max(50),
    minTotalMinor: z.number().int().min(0).max(100_000_000),
    windowDays: z.number().int().min(1).max(365),
    reason: staffReason,
  })
  .strict();
export type OpsReferralSettingsRequest = z.infer<
  typeof opsReferralSettingsSchema
>;

export const opsReassignReferralSchema = z
  .object({ toCode: z.string().trim().min(4).max(20), reason: staffReason })
  .strict();
export type OpsReassignReferralRequest = z.infer<
  typeof opsReassignReferralSchema
>;
