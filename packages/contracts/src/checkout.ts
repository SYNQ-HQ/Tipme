import type { ShareDisclosure, TipBusinessNote } from './business.js';
import type { DollarCharge } from './dollar-tips.js';
import { z } from 'zod';
import {
  AMOUNT_CHOICES,
  ANALYTICS_CHANNELS,
  type AmountChoice,
  type AnalyticsChannel,
} from './analytics.js';
import { SUPPORTER_KEY_PATTERN } from './supporters.js';
import { tipLinkTag } from './tip-link.js';
import type { ThanksSlip } from './thanks.js';

/** Guest checkout wire shapes. Amounts travel as decimal strings of minor units. */
const nairaTipQuoteRequestSchema = z
  .object({
    handle: z.string().min(1).max(60),
    amountMinor: z.string().regex(/^\d{1,12}$/),
    currency: z.literal('NGN'),
    /** The business membership the tip page is for: its share, if any, is shown before paying. */
    businessMemberId: z.uuid().optional(),
    /** Never sent: its absence is what makes this a naira tip. */
    chargeCurrency: z.undefined().optional().meta({ not: {} }),
  })
  .strict();

/**
 * A tip from abroad (ADR-0018): the tip in cents. The server answers with the naira tip it is worth
 * and what the card is charged. Not at a business: dollars aren't offered there.
 */
const dollarTipQuoteRequestSchema = z
  .object({
    handle: z.string().min(1).max(60),
    chargeCurrency: z.literal('USD'),
    amountMinor: z.string().regex(/^\d{1,12}$/),
  })
  .strict();

export const tipQuoteRequestSchema = z.discriminatedUnion('chargeCurrency', [
  nairaTipQuoteRequestSchema,
  dollarTipQuoteRequestSchema,
]);
export type TipQuoteRequest = z.infer<typeof tipQuoteRequestSchema>;
export type DollarTipQuoteRequest = z.infer<typeof dollarTipQuoteRequestSchema>;

export interface TipQuote {
  quoteId: string;
  handle: string;
  displayName: string;
  currency: string;
  tipMinor: string;
  platformFeeMinor: string;
  providerFeeMinor: string;
  recipientNetMinor: string;
  payerTotalMinor: string;
  expiresAt: string;
  feePolicyVersion: string;
  /** TipMe's fee is waived on this tip (a fee-free reward for the recipient). */
  feeFree: boolean;
  /**
   * Public API step 9: an app's fee on top of the tip (an OAuth app's hosted checkout only), shown
   * before paying. `payerTotalMinor` then includes it; the tip, TipMe's fee and the net don't.
   */
  appFee?: { appName: string; feeMinor: string };
  /**
   * Business release 2: the share agreed with the business the tip is made at, shown before
   * paying. Only with the `business_shares` switch on, and only for a tip made at that business.
   */
  share?: ShareDisclosure;
  /**
   * You collect (ADR-0016, proposed): present (true) only when TipMe collects this tip on its own
   * account and passes the recipient's share on. The card statement then shows TipMe.
   */
  collectedByTipMe?: true;
  /**
   * A tip from abroad (ADR-0018): what the card is charged, in cents. Every other amount here stays
   * in naira. Absent on a naira tip.
   */
  charge?: DollarCharge;
}

/** Why the supporter is tipping. A closed list: it is stored, filtered and shown to the recipient. */
export const tipPurposes = [
  'thank_you',
  'great_service',
  'helped_me',
  'celebration',
  'gift',
  'other',
] as const;
export type TipPurpose = (typeof tipPurposes)[number];

// Hyphenated hex, any version: the same shape z.uuid() accepts in practice for our ids.
const CAMPAIGN_ENDING = /^[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Each part on its own: a bad one is dropped, and nothing left means no measure at all. */
function tipMeasureOf(
  value: unknown,
): { amountChoice?: AmountChoice; channel?: AnalyticsChannel } | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const sent = value as Record<string, unknown>;
  const amountChoice = AMOUNT_CHOICES.find(
    (known) => known === sent['amountChoice'],
  );
  const channel = ANALYTICS_CHANNELS.find((known) => known === sent['channel']);
  if (!amountChoice && !channel) return undefined;
  return {
    ...(amountChoice ? { amountChoice } : {}),
    ...(channel ? { channel } : {}),
  };
}

export const tipIntentRequestSchema = z
  .object({
    quoteId: z.uuid(),
    message: z.string().max(280).optional(),
    payerDisplayLabel: z.string().max(60).optional(),
    purpose: z.enum(tipPurposes).optional(),
    celebrationMomentId: z.uuid().optional(),
    /**
     * The supporter agrees the recipient may show their note on their page. Only ever `true` or absent:
     * consent is never a default, and a request without a message stores none.
     */
    noteMayShow: z.literal(true).optional(),
    /**
     * "Let {recipient} recognise me next time": a random key this browser keeps for this recipient
     * only. Sent only when the supporter ticked the box and gave a name. The server stores its
     * SHA-256, and only for a Pro page while recognition is switched on; otherwise it is ignored.
     */
    supporterKey: z.string().regex(SUPPORTER_KEY_PATTERN).optional(),
    /**
     * The business membership the supporter's page named (TipMe for businesses). A label the
     * server checks and ignores when it doesn't hold: it never refuses or redirects a tip. So a
     * malformed one (not a uuid, not a string) is dropped here rather than refused (PR B4).
     */
    businessMemberId: z
      .unknown()
      .optional()
      .transform((value) =>
        typeof value === 'string' && UUID.test(value) ? value : undefined,
      )
      .meta({ type: 'string', format: 'uuid' }),
    /**
     * The campaign link ending the tip page was opened from (Campaign Studio). A label the server
     * matches to that page's running campaign and otherwise ignores: never a refusal, so a
     * malformed one is dropped here. Not part of the request fingerprint.
     */
    campaign: z
      .unknown()
      .optional()
      .transform((value) =>
        typeof value === 'string' && CAMPAIGN_ENDING.test(value)
          ? value
          : undefined,
      )
      .meta({ type: 'string' }),
    /**
     * The tip link's source tag (`?src=`, public API step 7): kept beside the tip for the page owner
     * only. Lenient like `campaign`: a malformed one is dropped here, never a refusal, and it is not
     * part of the request fingerprint.
     */
    tag: z
      .unknown()
      .optional()
      .transform((value) => tipLinkTag(value) ?? undefined)
      .meta({
        type: 'string',
        pattern: '^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$',
      }),
    /**
     * Measurement only: how the amount was picked and where the visit came from. Lenient like
     * `campaign`: anything unknown or malformed is dropped, never a refusal. Not part of the request
     * fingerprint. Not kept when the browser sends a privacy signal or analytics is off; never shown
     * to anyone.
     */
    measure: z
      .unknown()
      .optional()
      .transform(tipMeasureOf)
      .meta({
        type: 'object',
        properties: {
          amountChoice: { type: 'string', enum: [...AMOUNT_CHOICES] },
          channel: { type: 'string', enum: [...ANALYTICS_CHANNELS] },
        },
      }),
  })
  .strict();
export type TipIntentRequest = z.infer<typeof tipIntentRequestSchema>;

/**
 * Business release 2 (R2-D): paying a team quote. No message (it would reach several people) and
 * no member: the split is fixed from who is on shift when the tip is made.
 */
export const teamTipIntentRequestSchema = z
  .object({
    quoteId: z.uuid(),
    payerDisplayLabel: z.string().max(60).optional(),
    purpose: z.enum(tipPurposes).optional(),
  })
  .strict();
export type TeamTipIntentRequest = z.infer<typeof teamTipIntentRequestSchema>;

export interface TipIntentCreated {
  tipId: string;
  statusToken: string;
  checkoutUrl: string;
}

export const tipStatusStates = [
  'waiting',
  'paid',
  'declined',
  'checking',
  'cancelled',
  // The provider took the money; TipMe is still confirming its details (who bore the fee).
  'collected',
] as const;
export type TipStatusState = (typeof tipStatusStates)[number];

/** What the status screen may show. Never includes the supporter's message. */
export interface TipStatusView {
  state: TipStatusState;
  recipient: {
    handle: string;
    displayName: string;
    /**
     * The recipient's photo, as their public page shows it (an API path or a demo picture). Absent
     * when they have none, or while it is not public: the page is not live, TipMe paused it, or, for
     * a tip made at a business, they hid their photo there. Older APIs send none.
     */
    avatarPath?: string;
  };
  amountMinor: string;
  currency: string;
  completedAt: string | null;
  /**
   * What the supporter can quote to staff: the last 6 characters of the paid payment's reference,
   * uppercased. Null until the tip is paid. Never the whole reference.
   */
  reference: string | null;
  /**
   * Present (true) only when the tip is paid and its supporter agreed their note may be shown. The note
   * itself is never sent here.
   */
  noteMayShow?: true;
  /**
   * The recipient's thank-you, only when the tip is paid and the page has a line. It is the line as
   * it is now, not as it was when the tip was made (owner's answer, 5 Nov 2026).
   */
  thanks?: ThanksSlip;
  /**
   * Present (true) only when this paid tip is recognised: the supporter opted in and the page was
   * Pro. The receipt then offers "Stop {name} recognising me". Older APIs send nothing.
   */
  recognised?: true;
  /**
   * Only for a paid tip made at a business: whether the supporter's note about the person is still
   * open (7 days, once). Never carries the note.
   */
  businessNote?: TipBusinessNote;
  /**
   * Public API step 7: the tip's public id (`tip_…`, the id `GET /v1/tips` uses), only once it is
   * paid and only while the developer API is open (developer_api). The receipt sends it to the tip
   * button's page in `tipme:paid`; never the internal id.
   * Older APIs send nothing.
   */
  publicId?: string;
  /**
   * Public API step 3: a tip paid through a developer's hosted checkout, once final, links back to the
   * developer's registered return URL with `checkout_id=chk_…`. Absent for every other tip.
   */
  returnUrl?: string;
  /**
   * The host of that registered return URL, from the start (hosted checkout board C8, 17 Dec 2026):
   * while the tip is not final the receipt says a link back to it will appear. Absent for every other
   * tip.
   */
  returnHost?: string;
  /** Business release 2: a team tip, shared equally among `people` on shift at `location`. */
  team?: { location: string; people: number };
  /** Business release 2: the share the business received of this tip, in percentages only. */
  share?: ShareDisclosure;
  /**
   * Owner, 14 Nov 2026: a paid tip TipMe refunded. What the supporter got back, the tip minus
   * TipMe's fee (which TipMe keeps). Only once our payment partner has confirmed the refund.
   */
  refund?: { refundedMinor: string };
  /**
   * You collect (ADR-0016, proposed): present (true) only for a tip TipMe collects on its own account,
   * so the receipt can say who was paid. Older APIs send nothing.
   */
  collectedByTipMe?: true;
  /**
   * Public API step 9 (board F6): an app's fee the supporter paid on top of the tip, and what they
   * paid in all. Only for a tip made through an OAuth app's checkout that carried one.
   */
  appFee?: { appName: string; feeMinor: string; paidMinor: string };
  /**
   * A tip from abroad (ADR-0018): what the card was charged, in cents, and once refunded what went
   * back (the tip less TipMe's fee; the card fee is kept). `amountMinor` and `refund` stay in naira.
   */
  charge?: DollarCharge & { refundedMinor?: string };
  /**
   * Live updates (addendum §3.6): true when the receipt may follow this tip on
   * `GET /v1/tips/:tipId/events` with the same token; false (or absent, from older APIs) means poll
   * as before and make no stream request.
   */
  live?: boolean;
}

/**
 * Paying on TipMe's own page (spec 2026-12-22-own-checkout-design). `embedded`: the payment partner's
 * fields on our page; `hosted`: the partner's own page, when those fields can't load.
 */
export const tipPaymentRequestSchema = z
  .object({ ui: z.enum(['embedded', 'hosted']) })
  .strict();
export type TipPaymentRequest = z.infer<typeof tipPaymentRequestSchema>;

/**
 * `POST /v1/tips/:tipId/payment`. The first `ui` asked for wins: a payment can't change page, so a
 * later request may be answered with the other one. `clientSecret` lets a browser pay this one
 * payment until it expires: never store it, log it or put it in an address.
 */
export type TipPaymentOpened =
  | { ui: 'embedded'; clientSecret: string; expiresAt: string | null }
  | { ui: 'hosted'; checkoutUrl: string };

/** `GET /v1/tips/:tipId/payment`: what the page shows before it opens anything. No secret. */
export interface TipPaymentView {
  /** As the receipt's: a tip not paid yet is `waiting`, or `checking` after two minutes. */
  state: TipStatusState;
  recipient: TipStatusView['recipient'];
  currency: string;
  /** The tip. With any app fee added, `totalMinor` is what the supporter pays. */
  amountMinor: string;
  /**
   * A tip from abroad (ADR-0018): what the card is charged, in cents. Show this and not the naira
   * amounts. Card only, never the partner's page, and `refundFeeMinor` is left out.
   */
  charge?: DollarCharge;
  appFee?: { appName: string; feeMinor: string };
  totalMinor: string;
  /**
   * What TipMe keeps if this tip is refunded: its fee on the tip, fixed by the quote. The supporter
   * gets back `amountMinor` minus this. Absent when no fee is taken.
   */
  refundFeeMinor?: string;
  supporterLabel: string | null;
  /** The ways to pay this amount, in order. */
  methods: ('card' | 'bank_transfer')[];
  /** A developer's checkout: the host the receipt will link back to. */
  returnHost?: string;
  /** With it, the registered return URL and its `checkout_id`: "Back to <site>" before paying. */
  returnUrl?: string;
  /** The API's clock, so the page's time left is right on a phone whose clock is not. */
  now: string;
  payment: {
    /** A payment has been started and still takes money. */
    open: boolean;
    /** The page it was opened for; null before that, or when the partner can't be asked now. */
    ui: 'embedded' | 'hosted' | null;
    expiresAt: string | null;
  };
  /**
   * The payment partner's browser script for this environment. The pretend partner's is a path on
   * the API. Null when there is none: the page then uses the partner's own page.
   */
  scriptUrl: string | null;
}
