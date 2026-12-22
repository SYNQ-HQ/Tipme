import { z } from 'zod';
import { appFeeRequestSchema, publicApiAppFeeSchema } from './app-fees.js';
import { API_KEY_MODES, type ApiKeyMode } from './keys.js';

/**
 * Hosted pending checkouts (spec 2026-12-16-public-api-design, "Checkouts: hosted pending checkout").
 * Step 2 makes them in test mode only; step 3 makes live ones with the same shapes.
 */

export const PUBLIC_CHECKOUT_STATUSES = [
  'pending',
  // Step 3: the supporter pressed Pay and the payment is under way. Never set in test mode.
  'paying',
  'paid',
  'failed',
  'expired',
] as const;
export type PublicCheckoutStatus = (typeof PUBLIC_CHECKOUT_STATUSES)[number];

/** An unpaid checkout expires after 60 minutes. */
export const CHECKOUT_TTL_MS = 60 * 60 * 1000;

export const RETURN_URL_MAX_LENGTH = 2048;
/** Return URLs a key may register. */
export const RETURN_URLS_PER_KEY = 10;

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Why a return URL can't be registered on a key of this mode, or null. `https` only; plain `http`
 * only to this computer (localhost) and only on test keys (spec "OAuth": the same rule for apps).
 * No user info and no fragment, so the exact match is on what the browser will really open.
 */
export function returnUrlProblem(url: string, mode: ApiKeyMode): string | null {
  if (url.length > RETURN_URL_MAX_LENGTH) return 'too long';
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return 'not a URL';
  }
  if (parsed.username || parsed.password) return 'has user info';
  if (url.includes('#')) return 'has a fragment';
  if (parsed.protocol === 'https:') return null;
  if (parsed.protocol === 'http:' && LOOPBACK.has(parsed.hostname))
    return mode === 'test' ? null : 'http only on test keys';
  return 'not https';
}

const minor = z.string().regex(/^\d{1,12}$/);
const METADATA_KEY = /^[A-Za-z0-9_.-]{1,40}$/;
/** Metadata as JSON, at most (left to the builder by the spec): enough for ids and short notes. */
export const METADATA_MAX_CHARACTERS = 4_096;

/**
 * Up to 20 of the developer's own string pairs, 4,096 characters in all, returned as given. Never
 * shown to the supporter.
 */
export const publicApiMetadataSchema = z
  .record(z.string().regex(METADATA_KEY), z.string().max(500))
  .refine((value) => Object.keys(value).length <= 20, {
    message: 'at most 20 keys',
  })
  .refine((value) => JSON.stringify(value).length <= METADATA_MAX_CHARACTERS, {
    message: 'at most 4,096 characters',
  });

/** `POST /v1/checkouts`. The page is the key owner's own (owner, 16 Dec 2026). */
export const publicApiCreateCheckoutSchema = z
  .object({
    page: z.string().min(1).max(60),
    amount: minor,
    currency: z.literal('NGN'),
    /** Shown to the supporter and the recipient, as on the tip page. */
    supporter_name: z.string().trim().min(1).max(60).optional(),
    /**
     * For the recipient, as on the tip page. On a live checkout it is shown on the hosted pay page,
     * pre-filled and editable (board C1); private notes belong in `metadata`.
     */
    message: z.string().trim().min(1).max(280).optional(),
    /** Must equal one of the key's return URLs exactly. */
    return_url: z.string().max(RETURN_URL_MAX_LENGTH).optional(),
    metadata: publicApiMetadataSchema.optional(),
    /**
     * Apps only (step 9): the app's fee on this tip, at most its setting, the fee the person allowed
     * and TipMe's cap. Left out, the app's setting applies (within the same limits).
     */
    app_fee: appFeeRequestSchema.optional(),
  })
  .strict();
export type PublicApiCreateCheckout = z.infer<
  typeof publicApiCreateCheckoutSchema
>;

export const publicApiCheckoutSchema = z.object({
  object: z.literal('checkout'),
  id: z.string().regex(/^chk_[0-9A-Za-z]{24}$/),
  mode: z.enum(API_KEY_MODES),
  status: z.enum(PUBLIC_CHECKOUT_STATUSES),
  /** The page's handle. */
  page: z.string(),
  amount: minor,
  currency: z.literal('NGN'),
  supporter_name: z.string().nullable(),
  message: z.string().nullable(),
  return_url: z.string().nullable(),
  metadata: z.record(z.string(), z.string()),
  /** Send the supporter here. In test mode, the pretend pay page. */
  url: z.url(),
  expires_at: z.iso.datetime(),
  created_at: z.iso.datetime(),
  /** The tip, once paid. */
  tip: z
    .string()
    .regex(/^tip_[0-9A-Za-z]{24}$/)
    .nullable(),
  /** The app's fee as priced when the supporter pressed Pay (step 9); null before, or with none. */
  app_fee: publicApiAppFeeSchema.optional(),
});
export type PublicApiCheckout = z.infer<typeof publicApiCheckoutSchema>;

/**
 * The pretend pay page's view of a test checkout (app API `GET /v1/test-checkouts/:id`). The message
 * is never on it. The return link (with `checkout_id`) only once the checkout is decided or expired.
 */
export interface TestCheckoutView {
  status: 'pending' | 'paid' | 'failed' | 'expired';
  amountMinor: string;
  currency: string;
  recipientDisplayName: string;
  supporterName: string | null;
  returnUrl: string | null;
  expiresAt: string;
  /** Board F5 (round 4): an app's fee on top, as test money; absent with none. */
  appFee?: { appName: string; feeMinor: string; totalMinor: string } | null;
  /** Pay leads to TipMe's own payment page (`own_checkout`), so the page says so. Absent: it doesn't. */
  ownPage?: true;
}

/**
 * TipMe's hosted page for a live checkout (app API `GET /v1/hosted-checkouts/:id`; step 3). The
 * metadata is never on it. `returnUrl` (with `checkout_id`) only once the checkout is paid, failed or
 * expired; `returnHost` names the site from the start, for "Back to <site>".
 */
export interface HostedCheckoutView {
  status: PublicCheckoutStatus;
  amountMinor: string;
  currency: string;
  recipientDisplayName: string;
  /**
   * Who the tip is for, as their public page shows it (hosted checkout board C1, 17 Dec 2026): the
   * handle; the photo (an API path) only while the page is public, else null; and whether TipMe
   * verified it as a business (a checkout is for a person's own page today, so false). Optional:
   * the web deploys before the API.
   */
  recipientHandle?: string;
  recipientAvatarPath?: string | null;
  recipientVerifiedBusiness?: boolean;
  /**
   * The name the site sent, for C1's editable field, only while pending (the view has no auth). Null
   * once Pay is pressed (ruling m-A): the page draws "Tip from" from what the supporter left.
   */
  supporterName: string | null;
  /**
   * The message the site sent, for C1's editable field, only while pending; null after Pay, so the
   * message a supporter typed is never on this view. Its presence (even null) tells the page the API
   * takes Pay's words; without it the page keeps the read-only "Tip from" line.
   */
  message?: string | null;
  /**
   * The connected app that made the checkout (OAuth), for C1's sharing line; null for a key's
   * checkout, whose line names `returnHost`. Optional, as `recipientHandle`.
   */
  appName?: string | null;
  /** The checkout came from a connected app, even when its name can't be read. */
  viaApp?: boolean;
  returnUrl: string | null;
  returnHost: string | null;
  expiresAt: string;
  /**
   * The receipt's tip id (`/tip/<id>`), only once paid (board C5): the tab that paid holds the
   * receipt's status token, so only it can open the receipt. The token is never sent. Optional, as
   * `recipientHandle`.
   */
  tipId?: string | null;
  /**
   * The app's fee shown on the page (F6), priced now as Pay would price it; null with no fee. The
   * name says whose fee it is. Optional, as `recipientHandle`.
   */
  appFee?: { appName: string; feeMinor: string; totalMinor: string } | null;
}

/**
 * What the supporter sends with Pay on the hosted checkout (owner, 20 Dec 2026, board C1): the name
 * and message as left in the page's fields, pre-filled from the checkout. A field left out keeps the
 * checkout's own (a page that sends nothing pays as before); an empty or blank one means none. The
 * tip page's limits (`tipIntentRequestSchema`). Once Pay has made the tip, later presses keep its words.
 *
 * Step 9 (review I-2): `appFeeMinor` is the app's fee the page showed, in kobo ('0' or absent with
 * none). Pay charges exactly that fee or refuses (`APP_FEE_CHANGED`, the page then reads again):
 * never a fee the supporter didn't see. Absent, only a payment with no app fee goes ahead.
 */
export const hostedCheckoutPayRequestSchema = z
  .object({
    supporterName: z.string().max(60).optional(),
    message: z.string().max(280).optional(),
    appFeeMinor: z
      .string()
      .regex(/^(0|[1-9][0-9]{0,14})$/)
      .optional(),
  })
  .strict();
export type HostedCheckoutPayRequest = z.infer<
  typeof hostedCheckoutPayRequestSchema
>;
/** Step 9's name for the same body (kept for its callers). */
export const hostedCheckoutPaySchema = hostedCheckoutPayRequestSchema;
export type HostedCheckoutPay = HostedCheckoutPayRequest;

/**
 * What Pay answers (app API `POST /v1/hosted-checkouts/:id/pay`): the same as `/v1/tip-intents`,
 * since it is the same tip flow. The page keeps the receipt token in the tab, then opens
 * `checkoutUrl`, the payment partner's page.
 */
export interface HostedCheckoutPayment {
  tipId: string;
  statusToken: string;
  checkoutUrl: string;
}
