import { z } from 'zod';
import { publicApiAppFeeSchema } from './app-fees.js';
import { publicApiCheckoutSchema } from './checkouts.js';
import { API_KEY_MODES } from './keys.js';
import { PUBLIC_API_SCOPES } from './scopes.js';

/**
 * Reads of the public API (spec 2026-12-16-public-api-design, "First public routes"; step 4): the key
 * owner's own tips, balance, payouts and events. Snake_case, money in minor units as strings, ids
 * opaque and prefixed; never a UUID, an email, a phone, a ledger line or bank details.
 */

const minor = z.string().regex(/^\d{1,15}$/);
/** Only a balance can read below zero, after a refund or chargeback took back money already paid. */
const signedMinor = z.string().regex(/^-?\d{1,15}$/);
const idOf = (prefix: string) =>
  z.string().regex(new RegExp(`^${prefix}_[0-9A-Za-z]{24}$`));

/**
 * The events recorded in v1 so far. Step 5 adds `ping`, step 8 `app.authorization.revoked`; v1 may
 * add new events, never rename or remove one (spec "Versioning").
 */
export const PUBLIC_API_EVENT_TYPES = [
  'checkout.expired',
  'checkout.paid',
  'tip.paid',
  'tip.refunded',
  'tip.reversed',
  'payout.paid',
  'payout.failed',
  // Step 8: sent only to the app whose grant ended, never written to the events tables.
  'app.authorization.revoked',
  // Fix round 1 (review of #558, I-3): the app's scopes were narrowed, and so was this connection.
  'app.authorization.updated',
] as const;
export type PublicApiEventType = (typeof PUBLIC_API_EVENT_TYPES)[number];

/** A paid tip, and whether money was later given back: by a refund, or by a chargeback (`reversed`). */
export const PUBLIC_TIP_STATUSES = ['paid', 'refunded', 'reversed'] as const;
export type PublicTipStatus = (typeof PUBLIC_TIP_STATUSES)[number];

export const PUBLIC_PAYOUT_STATUSES = [
  'requested',
  'processing',
  'paid',
  'failed',
  'reversed',
] as const;
export type PublicPayoutStatus = (typeof PUBLIC_PAYOUT_STATUSES)[number];

/** `tipme`: the tip page, a link, a QR code or the button. `api_key`: a hosted checkout. */
// `app` (step 8): through a checkout an OAuth app made; `key` is then null.
export const PUBLIC_TIP_SOURCES = ['tipme', 'api_key', 'app'] as const;

export const publicApiTipSchema = z.object({
  object: z.literal('tip'),
  id: idOf('tip'),
  mode: z.enum(API_KEY_MODES),
  status: z.enum(PUBLIC_TIP_STATUSES),
  /** The page tipped (its handle). */
  page: z.string(),
  /** What the supporter tipped. */
  amount: minor,
  /** TipMe's fee, payment processing included. */
  fee: minor,
  /** A business's share, for a tip made at a business ("0" otherwise). */
  business_share: minor,
  /** What you receive: amount − fee − business_share. */
  net: minor,
  /**
   * A connected app's own fee, paid by the supporter on top of the tip (step 9): only on tips made
   * through an app's checkout (`source: "app"`); null when that tip carried none. Never from `net`.
   */
  app_fee: publicApiAppFeeSchema.optional(),
  currency: z.literal('NGN'),
  /** The name the supporter chose to show; null when they tipped anonymously. */
  supporter_name: z.string().nullable(),
  /**
   * The supporter's message, only for keys with `tips.messages:read` (absent otherwise); null when
   * there is none or it is hidden.
   */
  message: z.string().nullable().optional(),
  source: z.enum(PUBLIC_TIP_SOURCES),
  /**
   * The tip link's source tag (`?src=` on the link, the button or the QR code), so you can tell which
   * link a tip came from; null when there was none. Only the page owner sees it. Reads always carry
   * it; a webhook body is frozen when the event happens, so one from before tags existed (a retry
   * or a resend) has no `tag` (review m11).
   */
  tag: z
    .string()
    .nullable()
    .optional()
    .describe(
      'The source tag of the tip link the tip came through (?src= on a link, the tip button or a QR code); null when there was none. Always present on reads; absent from a webhook body made before tags existed.',
    ),
  /** The key whose checkout made the tip. */
  key: idOf('key').nullable(),
  checkout: idOf('chk').nullable(),
  created_at: z.iso.datetime(),
  paid_at: z.iso.datetime(),
});
export type PublicApiTip = z.infer<typeof publicApiTipSchema>;

/** `GET /v1/balance`: read only. */
export const publicApiBalanceSchema = z.object({
  object: z.literal('balance'),
  mode: z.enum(API_KEY_MODES),
  currency: z.literal('NGN'),
  available: signedMinor.describe(
    'What can be withdrawn now. Below zero after a refund or chargeback of money already paid out.',
  ),
  waiting: minor.describe(
    'Being confirmed by the payment partner, or on its way to your account.',
  ),
  // G1 item 3 (18 Dec 2026): the dashboard's On hold, each part counted once. A meaning change:
  // before, a dispute's hold and a refund's reservation were in none of the three.
  held: minor.describe(
    'Kept until your bank details are added, or on hold: held while a refund is settled (including what a refund is about to take back) or while a dispute is open.',
  ),
});
export type PublicApiBalance = z.infer<typeof publicApiBalanceSchema>;

/** A withdrawal, read only. No bank details. */
export const publicApiPayoutSchema = z.object({
  object: z.literal('payout'),
  id: idOf('po'),
  mode: z.enum(API_KEY_MODES),
  status: z.enum(PUBLIC_PAYOUT_STATUSES),
  /** What is sent to the bank. */
  amount: minor,
  /** The withdrawal fee you paid for it ("0" when TipMe paid it). */
  fee: minor,
  currency: z.literal('NGN'),
  created_at: z.iso.datetime(),
  paid_at: z.iso.datetime().nullable(),
});
export type PublicApiPayout = z.infer<typeof publicApiPayoutSchema>;

/** Why a connection ended, as `app.authorization.revoked` says (decision 17). */
export const PUBLIC_AUTHORIZATION_REVOKE_REASONS = [
  'user',
  'app',
  'reuse',
  'deleted',
  'scopes',
] as const;

/** `app.authorization.revoked`'s object: which grant ended, for which account, and why. */
export const publicApiAuthorizationSchema = z.object({
  object: z.literal('authorization'),
  grant: idOf('grant'),
  account: idOf('acct'),
  reason: z.enum(PUBLIC_AUTHORIZATION_REVOKE_REASONS),
});
export type PublicApiAuthorization = z.infer<
  typeof publicApiAuthorizationSchema
>;

/**
 * `app.authorization.updated`'s object (fix round 1, I-3): the connection still works, with only these
 * scopes now. Sent when the app's scopes were narrowed by an approved change or an edit.
 */
export const publicApiAuthorizationUpdateSchema = z.object({
  object: z.literal('authorization'),
  grant: idOf('grant'),
  account: idOf('acct'),
  scopes: z.array(z.enum(PUBLIC_API_SCOPES)).min(1),
});
export type PublicApiAuthorizationUpdate = z.infer<
  typeof publicApiAuthorizationUpdateSchema
>;

/** An event and its object as it stands now (spec "Webhooks": each event carries current status). */
export const publicApiEventSchema = z.object({
  object: z.literal('event'),
  id: idOf('evt'),
  mode: z.enum(API_KEY_MODES),
  type: z.enum(PUBLIC_API_EVENT_TYPES),
  created_at: z.iso.datetime(),
  data: z.object({
    object: z.union([
      publicApiTipSchema,
      publicApiPayoutSchema,
      publicApiCheckoutSchema,
      publicApiAuthorizationSchema,
      publicApiAuthorizationUpdateSchema,
    ]),
  }),
  /** App webhooks only (step 8): the connected account the event is about. */
  account: idOf('acct').optional(),
});
export type PublicApiEvent = z.infer<typeof publicApiEventSchema>;

export const PUBLIC_LIST_LIMIT_DEFAULT = 20;
export const PUBLIC_LIST_LIMIT_MAX = 100;

/** `?limit=` and `?cursor=` (spec "Conventions"). The cursor is the last item's id. */
export const publicApiListQuerySchema = z
  .object({
    /** 1 to 100; 20 when left out. */
    limit: z
      .string()
      .regex(/^(100|[1-9]\d?)$/)
      .optional(),
    /** `next_cursor` from the page before. */
    cursor: z.string().min(1).max(40).optional(),
  })
  .strict();
export type PublicApiListQuery = z.infer<typeof publicApiListQuerySchema>;

export const listLimitOf = (query: PublicApiListQuery): number =>
  query.limit === undefined ? PUBLIC_LIST_LIMIT_DEFAULT : Number(query.limit);

export interface PublicApiList<T> {
  data: T[];
  next_cursor: string | null;
}
