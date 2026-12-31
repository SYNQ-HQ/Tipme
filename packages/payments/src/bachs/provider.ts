import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { PAYMENT_COUNTRY_CODES } from '@tipme/contracts';
import {
  ExchangeRefusedError,
  PlatformCheckoutUnavailableError,
  ProRefundRefusedError,
  SavedCardRefusedError,
  TipRefundRefusedError,
  type CheckoutMethod,
  type CheckoutSession,
  type CollectCheckoutInput,
  type DollarCheckoutInput,
  type EmbeddedCollectCheckout,
  type ExchangeAnswer,
  type FeePaidBy,
  type HostedCollectCheckout,
  type NormalizedProviderEvent,
  type PaidMethod,
  type PaymentProvider,
  type PayoutPort,
  type ProviderCapabilities,
  type TransactionStatus,
  type WebhookVerification,
} from '../provider.js';
import {
  BachsApiClient,
  LIVE_API_ORIGIN,
  SANDBOX_API_ORIGIN,
  type BachsEnvironment,
} from './client.js';
import {
  BachsApiError,
  BachsProtocolError,
  BachsRequestNotSentError,
  UncertainProviderOutcomeError,
} from './errors.js';
import { decimalToMinor, minorToDecimal } from './money.js';
import {
  CAPABILITY_NAMES,
  NEW_DIRECT_CAPABILITIES,
  NEW_PAYOUT_CAPABILITIES,
  capabilityStatusOf,
  isSellerLinkRefusal,
  keyedWithNewConnect,
  withNewConnectFallback,
} from './connect.js';
import { createBachsDisputes } from './disputes.js';
import { PAYOUT_CONFIGURATION, createBachsPayouts } from './payouts.js';
import { verifyBachsWebhook } from './webhooks.js';

/**
 * Owner, 14 Nov 2026: a tip is refunded only by TipMe (the supporter gets back the tip minus TipMe's
 * fee), never by the account holder from the partner's dashboard. Its `dashboard_features.refunds`
 * switch starts off; TipMe sends it off explicitly on every account it creates, and never turns it on.
 */
const NO_DASHBOARD_REFUNDS = {
  dashboard_features: { refunds: false },
} as const;

const checkoutCreatedSchema = z.object({
  checkout_id: z.string().min(1),
  checkout_url: z.string().url(),
  status: z.string().min(1),
  expires_at: z.string().nullable().optional(),
});

/** The same answer opened for TipMe's own page: no address, and a secret (checked by hand). */
const embeddedCreatedSchema = checkoutCreatedSchema.extend({
  checkout_url: z.null().optional(),
  client_secret: z.unknown().optional(),
});

const checkoutSessionSchema = z.object({
  checkout_id: z.string().min(1),
  // Null on every read of a payment opened for TipMe's own page.
  checkout_url: z.string().url().nullable().optional(),
  status: z.string().min(1),
  amount: z.string(),
  currency: z.string().length(3),
  payment_status: z.string().nullable().optional(),
  charge: z
    .object({
      payment_id: z.string().nullable().optional(),
      id: z.string().nullable().optional(),
    })
    .nullable()
    .optional(),
});

/** A checkout on TipMe's own account, already checked. */
interface OwnCheckoutInput {
  /** The partner's names for the methods, in order; both naira ones when left out. */
  partnerMethods?: string[];
  reference: string;
  amountMinor: bigint;
  currency?: 'USD';
  idempotencyKey: string;
  successUrl: string;
  cancelUrl: string;
  extra?: Record<string, unknown>;
}

/** Only `readCheckoutSession` reads the secret; every other read drops it here. */
const checkoutOpeningSchema = checkoutSessionSchema.extend({
  client_secret: z.unknown().optional(),
  expires_at: z.string().nullable().optional(),
});

const paymentSchema = z.object({
  payment_id: z.string().min(1),
  status: z.string().min(1),
  amount: z.string(),
  amount_paid: z.string().nullable().optional(),
  // Any asset code: Bachs reports crypto collections as e.g. USDT_TRC20.
  currency: z.string().min(1).max(32),
  platform_fee: z.string().nullable().optional(),
  fee_paid_by: z.enum(['merchant', 'platform']).nullable().optional(),
  settlement_currency: z.string().min(1).max(32).nullable().optional(),
  fees: z
    .object({
      amount: z.string(),
      currency: z.string().min(1).max(32),
    })
    .nullable()
    .optional(),
  // How it was paid (docs.bachs.io get-payment): `payment_method` names rail and currency, such as
  // NGN_CARD or NGN_BANK_TRANSFER, and `payment_method_details.type` is `card` or `bank_transfer`.
  // Read loosely: an unexpected shape means "method unknown", never a failed read.
  payment_method: z.unknown().optional(),
  payment_method_details: z.unknown().optional(),
  // An older name, kept as the last fallback; the partner's documented record does not have it.
  payment_method_type: z.unknown().optional(),
  // The partner's own answer to "can this payment be refunded now" (guides/refunds).
  is_refundable: z.boolean().nullable().optional(),
});

const accountSchema = z.object({
  id: z.string().trim().min(1).max(200),
  country: z.string().nullable().optional(),
  balance_currencies: z.array(z.string()).nullable().optional(),
  is_active: z.boolean().optional(),
  capabilities: z.record(z.string(), z.unknown()).nullable().optional(),
  responsibilities: z
    .object({
      fees: z
        .object({ collector: z.enum(['platform', 'merchant']) })
        .nullable()
        .optional(),
    })
    .passthrough()
    .nullable()
    .optional(),
  requirements: z
    .object({
      currently_due: z.array(z.string()).optional(),
    })
    .passthrough()
    .nullable()
    .optional(),
});

const accountLinkSchema = z.object({
  url: z.string().url(),
});

const accountInputSchema = z.object({
  contactEmail: z.email(),
  // Only our payment partner's payout countries (the same list the API and Settings use).
  country: z.enum(PAYMENT_COUNTRY_CODES),
  displayName: z.string().trim().min(1).max(255).optional(),
  entityType: z.enum(['individual', 'company']),
  idempotencyKey: z
    .string()
    .min(1)
    .max(255)
    .regex(/^[\w.:-]+$/),
});

// A name part as a person would type it: no control characters, within the partner's 255.
const namePartSchema = z
  .string()
  .trim()
  .min(1)
  .max(255)
  .regex(/^[^\u0000-\u001f\u007f]+$/);
const personKeySchema = z
  .string()
  .min(1)
  .max(250)
  .regex(/^[\w.:-]+$/);
const legalNameSchema = z.object({
  first: namePartSchema,
  last: namePartSchema,
});
const personAccountInputSchema = z.object({
  contactEmail: z.email(),
  country: z.literal('NG'),
  legalName: legalNameSchema,
  idempotencyKey: personKeySchema,
});
const personNameInputSchema = z.object({
  accountReference: z.string(),
  legalName: legalNameSchema,
  idempotencyKey: personKeySchema,
});

const urlInputSchema = z.string().url();

export type { BachsEnvironment };

export interface BachsProviderConfig {
  apiKey: string;
  /** Required: the key's prefix must match it, and requests go only to its origin. */
  environment: BachsEnvironment;
  /** Omitted for a read-only adapter (the worker): it then refuses every webhook. */
  webhookSecrets?: readonly string[];
  /**
   * TipMe's own organization at Bachs (BACHS_PLATFORM_ORGANIZATION_ID). Its events with no
   * `account` are TipMe's own (Pro purchases). Unset: every event is read as a connected account's.
   */
  platformOrganizationId?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  /**
   * A note about something the adapter skipped (allowlisted fields only, never amounts). Defaults
   * to a process warning, which the observability setup records.
   */
  onNote?: (message: string, fields: Record<string, string>) => void;
}

export interface BachsRecipientAccount {
  accountReference: string;
  active: boolean | null;
  ngnCardCollectionStatus: string | null;
  bankTransferStatus: string | null;
  feeCollector: 'platform' | 'connected_account' | 'unknown';
  requirementsDue: string[];
  /**
   * Whether the account holds its country's currency, which is what Bachs settles it in. Null
   * when TipMe knows no local currency for the country, or Bachs did not say.
   */
  holdsLocalCurrency: boolean | null;
}

/** The currency a recipient is paid in, by Bachs account country. TipMe takes naira only. */
const LOCAL_CURRENCY: Readonly<Record<string, string>> = { NG: 'NGN' };

export interface BachsProvider
  extends
    Omit<PaymentProvider<NormalizedProviderEvent>, keyof PayoutPort>,
    PayoutPort {
  /** The PAYMENT_PROVIDER this adapter is. Rows still record provider 'bachs' (ADR-0004). */
  readonly name: 'bachs-sandbox' | 'bachs-live';
  /** Which Bachs this adapter talks to; recorded on payment accounts. */
  readonly environment: BachsEnvironment;
  createRecipientAccount(input: {
    contactEmail: string;
    country: string;
    displayName?: string;
    entityType: 'individual' | 'company';
    idempotencyKey: string;
  }): Promise<BachsRecipientAccount>;
  /**
   * Business release 2, option B: a company account that only receives (the recipient persona:
   * payouts and transfers, sandbox S1), never takes payments, so no selfie check or review.
   */
  createReceiveOnlyAccount(input: {
    contactEmail: string;
    country: string;
    displayName?: string;
    idempotencyKey: string;
  }): Promise<BachsRecipientAccount>;
  /**
   * You collect: a receive-only account for one person, named as the requirements ask (R8). Holds
   * only USD until holdLocalCurrency (P12).
   */
  createReceiveOnlyPersonAccount(input: {
    contactEmail: string;
    country: 'NG';
    legalName: { first: string; last: string };
    idempotencyKey: string;
    /**
     * Told the new account's reference the moment create answers, before the name is sent, so the
     * caller keeps it and a retry names that account instead of creating another (Task 13). If it
     * throws, no name is sent and the error is raised.
     */
    onCreated?: (accountReference: string) => Promise<void>;
  }): Promise<BachsRecipientAccount>;
  /**
   * You collect: the person's legal name on an existing account (`fields.persons`, R8), with the
   * caller's key: a retry with the key replays the write, a new name needs a new key.
   */
  nameReceiveOnlyPerson(input: {
    accountReference: string;
    legalName: { first: string; last: string };
    idempotencyKey: string;
  }): Promise<BachsRecipientAccount>;
  createOnboardingLink(input: {
    accountReference: string;
    refreshUrl: string;
    returnUrl: string;
  }): Promise<string>;
  getRecipientAccount(accountReference: string): Promise<BachsRecipientAccount>;
  /**
   * Makes the account hold its local currency. A new Bachs account holds only USD, and Bachs
   * converts a naira tip to an account without NGN, leaving its fee bearer unknown.
   */
  holdLocalCurrency(accountReference: string): Promise<BachsRecipientAccount>;
  getCheckoutUrl(providerReference: string): Promise<string>;
  readCheckoutSession: NonNullable<PaymentProvider['readCheckoutSession']>;
  checkoutScriptUrl: string;
  submitDisputeEvidence: NonNullable<PaymentProvider['submitDisputeEvidence']>;
  uploadDisputeFile: NonNullable<PaymentProvider['uploadDisputeFile']>;
  listDisputes: NonNullable<PaymentProvider['listDisputes']>;
}

const capabilities: ProviderCapabilities = {
  hostedCheckout: true,
  connectedAccounts: true,
  platformFees: true,
  payouts: true,
  lookupByOperationReference: false,
  platformCheckout: true,
};

/** TipMe's own checkouts (paid Pro): `platform:<checkout_id>`, never an account id. */
const PLATFORM_PREFIX = 'platform:';
/** TipMe's own off-session charges (auto-renew): `platform-charge:<payment_id>`. */
const PLATFORM_CHARGE_PREFIX = 'platform-charge:';

// https://docs.bachs.io/guides/refunds
// https://docs.bachs.io/api-reference/conversions/create-conversion-quote
const exchangeQuoteSchema = z.object({
  quote_id: z.string().min(1).max(200),
  from_currency: z.string(),
  to_currency: z.string(),
  from_amount: z.string(),
  to_amount: z.string(),
  /** Naira for one dollar. */
  exchange_rate: z.string(),
  expires_at: z.string(),
});
// https://docs.bachs.io/api-reference/conversions/execute-conversion
const exchangeSchema = z.object({
  conversion_id: z.string().min(1).max(200),
  status: z.enum(['pending', 'completed', 'failed']),
  from_currency: z.string(),
  to_currency: z.string(),
  from_amount: z.string(),
  to_amount: z.string(),
  created_at: z.string(),
  quote_id: z.string().nullable().optional(),
});
const exchangeListSchema = z.object({
  total: z.number().int().min(0),
  items: z.array(exchangeSchema),
});
const EXCHANGE_PAGE = 100;
/** More than this many exchanges to look through is an answer for staff, not a longer search. */
const EXCHANGE_PAGES = 20;
/** How far the partner's clock may be behind TipMe's. */
const EXCHANGE_CLOCK_MS = 10 * 60_000;

/** Naira as kobo, any part of a kobo dropped: never more than what arrived. */
const nairaDown = (value: string): bigint =>
  providerAmountToMinor(value.replace(/^(\d+\.\d\d)\d+$/, '$1'), 'NGN');

/** An exchange as the partner tells it; undefined when it isn't these dollars at this quote. */
function exchangeOf(
  told: z.infer<typeof exchangeSchema>,
  asked: { quoteReference: string; dollarsMinor: bigint },
): ExchangeAnswer | undefined {
  const exchangedAt = statedTime(told.created_at);
  if (
    told.from_currency !== 'USD' ||
    told.to_currency !== 'NGN' ||
    (told.quote_id && told.quote_id !== asked.quoteReference) ||
    !exchangedAt
  )
    return undefined;
  try {
    const nairaMinor = nairaDown(told.to_amount);
    if (
      providerAmountToMinor(told.from_amount, 'USD') !== asked.dollarsMinor ||
      (nairaMinor <= 0n && told.status !== 'failed')
    )
      return undefined;
    return {
      exchangeReference: told.conversion_id,
      status: told.status,
      dollarsMinor: asked.dollarsMinor,
      nairaMinor,
      exchangedAt,
    };
  } catch (error) {
    if (error instanceof BachsProtocolError) return undefined;
    throw error;
  }
}

/** "1371.7925" naira as kobo, rounded down; undefined for anything but a plain positive decimal. */
function rateToMinor(value: string): bigint | undefined {
  const parts = /^(\d{1,7})(?:\.(\d{1,18}))?$/.exec(value);
  if (!parts?.[1]) return undefined;
  const kobo = BigInt(parts[1] + (parts[2] ?? '').padEnd(2, '0').slice(0, 2));
  return kobo > 0n ? kobo : undefined;
}

const refundCreatedSchema = z.object({
  refund_id: z.string().min(1).max(200),
  status: z.string().min(1),
});
// https://docs.bachs.io/guides/payments/charge-a-saved-card
const customerSchema = z.object({ customer_id: z.string().min(1).max(200) });
const chargeSchema = z.object({
  payment_id: z.string().min(1).max(200),
  status: z.string().min(1),
});
// https://docs.bachs.io/api-reference/payments/list-payments
const paymentListSchema = z.object({
  items: z.array(
    z.object({
      id: z.string().max(200).nullable().optional(),
      reference: z.string().nullable().optional(),
    }),
  ),
  pagination: z.object({ has_more: z.boolean(), total: z.number() }),
});
// Errors the saved-card guide lists: nothing could be charged.
const SAVED_CARD_REFUSALS = new Set([
  'NO_SAVED_PAYMENT_METHOD',
  'SAVED_PAYMENT_METHOD_NOT_FOUND',
  'PAYMENT_METHOD_UNUSABLE',
  'PAYMENT_METHOD_NOT_ENABLED',
  'NOT_FOUND',
  'VALIDATION_ERROR',
]);
/**
 * How long every payment page TipMe opens takes payment, asked for each time: whole minutes from 1
 * to 1440, and 60 when not asked (docs.bachs.io/api-reference/payments/create-checkout-session).
 * The expiry job gives up on an unpaid tip only once this is over (packages/database expire.ts).
 */
const CHECKOUT_MINUTES = 30;

/** The script TipMe's own payment page loads (docs.bachs.io/guides/checkout/elements). */
const CHECKOUT_SCRIPTS: Readonly<Record<BachsEnvironment, string>> = {
  sandbox: 'https://sandbox-checkout.bachs.io/v1/bachs.js',
  live: 'https://checkout.bachs.io/v1/bachs.js',
};

const FINAL_CHECKOUT = new Set([
  'completed',
  'expired',
  'cancelled',
  'canceled',
]);

/** A secret a browser can use, or null. The value never goes into an error. */
function usableSecret(value: unknown): string | null {
  return typeof value === 'string' && /^[\x21-\x7e]{8,2000}$/.test(value)
    ? value
    : null;
}

function statedTime(value: string | null | undefined): Date | null {
  const stated = value ? new Date(value) : null;
  return stated && !Number.isNaN(stated.getTime()) ? stated : null;
}

function methodOf(
  value: unknown,
): 'NGN_CARD' | 'NGN_BANK_TRANSFER' | undefined {
  const method = typeof value === 'string' ? value.toUpperCase() : '';
  if (method.includes('BANK')) return 'NGN_BANK_TRANSFER';
  if (method.includes('CARD')) return 'NGN_CARD';
  return undefined;
}

/**
 * How a payment was made, from the partner's record: `payment_method`, `payment_method_details.type`
 * and the older `payment_method_type`. If any names a bank transfer, it is one (refund refusals rest
 * on that, so a disagreement errs towards refusing); otherwise the first one given decides, and
 * anything but card (mobile money, crypto, an odd shape) is no method.
 */
function paymentMethodOf(payment: {
  payment_method?: unknown;
  payment_method_details?: unknown;
  payment_method_type?: unknown;
}): 'NGN_CARD' | 'NGN_BANK_TRANSFER' | undefined {
  const details = payment.payment_method_details;
  const detailsType =
    details !== null && typeof details === 'object' && 'type' in details
      ? (details as { type?: unknown }).type
      : undefined;
  const named = [
    payment.payment_method,
    detailsType,
    payment.payment_method_type,
  ].filter(
    (value): value is string =>
      typeof value === 'string' && value.trim() !== '',
  );
  if (named.some((value) => methodOf(value) === 'NGN_BANK_TRANSFER'))
    return 'NGN_BANK_TRANSFER';
  return named[0] === undefined ? undefined : methodOf(named[0]);
}

function statusValue(value: string): TransactionStatus {
  const status = value.toLowerCase();
  if (status === 'succeeded' || status === 'accepted' || status === 'overpaid')
    return 'succeeded';
  if (status === 'failed' || status === 'canceled' || status === 'cancelled')
    return 'failed';
  return 'pending';
}

function providerAmountToMinor(value: string, currency: string): bigint {
  try {
    // The partner may write an amount to 18 places (sandbox, 22 Dec 2026). Zeros past the second
    // change nothing; any other digit there is still refused.
    return decimalToMinor(value.replace(/^(\d+\.\d\d)0+$/, '$1'), currency);
  } catch (error) {
    if (error instanceof TypeError || error instanceof RangeError)
      throw new BachsProtocolError(
        'Bachs returned an invalid amount or currency precision',
      );
    throw error;
  }
}

function feePaidBy(
  value: 'merchant' | 'platform' | null | undefined,
): FeePaidBy {
  if (value === 'platform') return 'platform';
  if (value === 'merchant') return 'connected_account';
  return 'unknown';
}

function scopedCheckoutReference(
  accountReference: string,
  checkoutId: string,
): string {
  return `${accountReference}:${checkoutId}`;
}

function providerIdentifier(value: string, label: string): string {
  if (
    value.length < 1 ||
    value.length > 200 ||
    value.includes(':') ||
    /[\u0000-\u001f\u007f]/.test(value)
  ) {
    throw new TypeError(`Invalid Bachs ${label}`);
  }
  return value;
}

function parseScopedCheckoutReference(value: string): {
  /** Null for TipMe's own checkouts: no account header is sent. */
  accountReference: string | null;
  checkoutId: string;
} {
  if (value.startsWith(PLATFORM_PREFIX))
    return {
      accountReference: null,
      checkoutId: providerIdentifier(
        value.slice(PLATFORM_PREFIX.length),
        'checkout reference',
      ),
    };
  const separator = value.indexOf(':');
  if (separator <= 0 || separator === value.length - 1)
    throw new TypeError('Invalid Bachs checkout reference');
  return {
    accountReference: providerIdentifier(
      value.slice(0, separator),
      'account reference',
    ),
    checkoutId: providerIdentifier(
      value.slice(separator + 1),
      'checkout reference',
    ),
  };
}

function bachsHostedUrl(value: string): string {
  const url = new URL(value);
  if (
    url.protocol !== 'https:' ||
    url.username !== '' ||
    url.password !== '' ||
    url.port !== '' ||
    !(url.hostname === 'bachs.io' || url.hostname.endsWith('.bachs.io'))
  ) {
    throw new BachsProtocolError(
      'Bachs returned a URL outside its HTTPS domain',
    );
  }
  return url.toString();
}

function normalizedAccount(
  account: z.infer<typeof accountSchema>,
): BachsRecipientAccount {
  const capabilities =
    account.capabilities && typeof account.capabilities === 'object'
      ? account.capabilities
      : {};
  // New-Connect name first, then the old one.
  const capabilityStatus = (names: readonly string[]): string | null =>
    capabilityStatusOf(capabilities, names) ?? null;
  const collector = account.responsibilities?.fees?.collector;
  const localCurrency = account.country
    ? LOCAL_CURRENCY[account.country]
    : undefined;

  return {
    accountReference: account.id,
    active: account.is_active ?? null,
    ngnCardCollectionStatus: capabilityStatus(CAPABILITY_NAMES.ngnCard),
    bankTransferStatus: capabilityStatus(CAPABILITY_NAMES.bankTransfer),
    feeCollector:
      collector === 'platform'
        ? 'platform'
        : collector === 'merchant'
          ? 'connected_account'
          : 'unknown',
    requirementsDue: account.requirements?.currently_due ?? [],
    holdsLocalCurrency:
      localCurrency && account.balance_currencies
        ? account.balance_currencies.includes(localCurrency)
        : null,
  };
}

const BLOCKED_CAPABILITY = new Set([
  'restricted',
  'inactive',
  'disabled',
  'rejected',
]);

/**
 * Whether TipMe may start checkouts for this account, from Bachs' own account read. Ready needs
 * an active account, active NGN card collection and fees charged to the platform; a recipient
 * who would bear Bachs' fees, or a restricted account, is blocked rather than left onboarding.
 */
export function bachsAccountReadiness(account: BachsRecipientAccount): {
  status: 'ACTIVE' | 'ONBOARDING' | 'RESTRICTED';
  chargesEnabled: boolean;
} {
  if (
    // Inactive with collection already granted: Bachs switched off a set-up account. A new
    // account is inactive too, until its form is finished; that one is still onboarding.
    (account.active === false &&
      account.ngnCardCollectionStatus === 'active') ||
    account.feeCollector === 'connected_account' ||
    BLOCKED_CAPABILITY.has(account.ngnCardCollectionStatus ?? '')
  )
    return { status: 'RESTRICTED', chargesEnabled: false };
  if (
    account.active === true &&
    account.ngnCardCollectionStatus === 'active' &&
    account.feeCollector === 'platform'
  )
    return { status: 'ACTIVE', chargesEnabled: true };
  return { status: 'ONBOARDING', chargesEnabled: false };
}

function validateHttpsOrLocalUrl(value: string): string {
  const url = new URL(urlInputSchema.parse(value));
  if (
    url.username !== '' ||
    url.password !== '' ||
    (url.protocol !== 'https:' &&
      !(
        url.protocol === 'http:' &&
        ['localhost', '127.0.0.1'].includes(url.hostname)
      ))
  ) {
    throw new TypeError('Return URLs must use HTTPS or a localhost origin');
  }
  return url.toString();
}

export function createBachsProvider(
  config: BachsProviderConfig,
): BachsProvider {
  const webhookSecrets = config.webhookSecrets ?? [];
  if (webhookSecrets.length > 5)
    throw new TypeError('At most five Bachs webhook secrets may be configured');
  if (
    webhookSecrets.some((secret) => secret.length < 16 || /[\r\n]/.test(secret))
  ) {
    throw new TypeError('Invalid Bachs webhook secret');
  }

  const client = new BachsApiClient(config);

  async function getAccount(accountReference: string) {
    providerIdentifier(accountReference, 'account reference');
    const account = await client.request({
      method: 'GET',
      path: `/v1/accounts/${encodeURIComponent(accountReference)}`,
      schema: accountSchema,
    });
    return normalizedAccount(account);
  }

  async function holdLocalCurrency(accountReference: string) {
    providerIdentifier(accountReference, 'account reference');
    const path = `/v1/accounts/${encodeURIComponent(accountReference)}`;
    const account = await client.request({
      method: 'GET',
      path,
      schema: accountSchema,
    });
    const localCurrency = account.country
      ? LOCAL_CURRENCY[account.country]
      : undefined;
    if (!localCurrency || account.balance_currencies?.includes(localCurrency))
      return normalizedAccount(account);
    const updated = await client.request({
      method: 'POST',
      path,
      // Adds the currency and leaves the others held: USD always stays.
      body: { balance_currencies: { [localCurrency]: true } },
      operationReference: accountReference,
      schema: accountSchema,
    });
    return normalizedAccount(updated);
  }

  /**
   * The person's legal name as `fields.persons` on POST /v1/accounts/{id}. Create's own first_name
   * and last_name only label the account and do not satisfy `persons.name`, and create silently
   * ignores fields it does not read (https://docs.bachs.io/connect/accounts.md,
   * https://docs.bachs.io/api-reference/accounts/create-an-account.md,
   * https://docs.bachs.io/connect/requirements.md "The persons shape").
   */
  /**
   * POST /v1/accounts: the old format (`configuration`) first and, if the partner refuses it, the
   * new one (top-level `capabilities`) under its own key. Everything else is the same in both.
   */
  function createAccount(
    idempotencyKey: string,
    fields: Record<string, string | undefined>,
    configuration: object,
    capabilities: object,
  ) {
    const send = (key: string, persona: object) =>
      client.request({
        method: 'POST',
        path: '/v1/accounts',
        idempotencyKey: key,
        operationReference: key,
        body: {
          ...fields,
          ...persona,
          responsibilities: { fees: { collector: 'platform' } },
          ...NO_DASHBOARD_REFUNDS,
        },
        schema: accountSchema,
      });
    return keyedWithNewConnect(
      'create_account',
      idempotencyKey,
      (key, format) =>
        send(key, format === 'old' ? { configuration } : { capabilities }),
      config.onNote,
    );
  }

  async function namePerson(
    accountReference: string,
    legalName: { first: string; last: string },
    operation: string,
  ) {
    const named = await client.request({
      method: 'POST',
      path: `/v1/accounts/${encodeURIComponent(accountReference)}`,
      idempotencyKey: operation,
      operationReference: operation,
      body: {
        fields: {
          persons: [
            {
              first_name: legalName.first,
              last_name: legalName.last,
              // The person opening the account is its representative.
              relationship: { representative: true },
            },
          ],
        },
      },
      schema: accountSchema,
    });
    if (named.id !== accountReference)
      throw new BachsProtocolError(
        'Bachs answered the name with another account',
      );
    return normalizedAccount(named);
  }

  /** What every checkout on TipMe's own account checks before sending (Pro and You collect). */
  function checkedOwnCheckout(input: {
    amountMinor: bigint;
    idempotencyKey: string;
    successUrl: string;
    cancelUrl: string;
  }): { successUrl: string; cancelUrl: string } {
    if (input.amountMinor <= 0n)
      throw new RangeError('Checkout amount must be positive');
    if (!/^[\w.:-]{1,255}$/.test(input.idempotencyKey))
      throw new TypeError('Invalid Bachs idempotency key');
    return {
      successUrl: validateHttpsOrLocalUrl(input.successUrl),
      cancelUrl: validateHttpsOrLocalUrl(input.cancelUrl),
    };
  }

  /** Both methods, in today's order: what an omitted `paymentMethods` sends. */
  const ALL_PARTNER_METHODS = ['NGN_CARD', 'NGN_BANK_TRANSFER'];

  /** Maps TipMe's methods to the partner's, in the order given. Empty or unknown is refused. */
  function partnerMethods(methods: readonly CheckoutMethod[]): string[] {
    if (methods.length === 0)
      throw new TypeError('A checkout needs at least one payment method');
    if (new Set(methods).size !== methods.length)
      throw new TypeError('A checkout payment method may be listed only once');
    return methods.map((method) => {
      if (method === 'card') return 'NGN_CARD';
      if (method === 'bank_transfer') return 'NGN_BANK_TRANSFER';
      throw new TypeError(`Unknown checkout payment method: ${String(method)}`);
    });
  }

  /**
   * A checkout on TipMe's own account (paid Pro, You collect): no X-Account-Id, no platform fee,
   * naira methods only, TipMe bears the fee. `extra` goes last (Pro's saved card).
   */
  async function ownCheckout(
    input: OwnCheckoutInput,
  ): Promise<HostedCollectCheckout> {
    const checkout = await createOwnCheckout(input, checkoutCreatedSchema);
    let checkoutUrl: string;
    try {
      checkoutUrl = bachsHostedUrl(checkout.checkout_url);
    } catch (error) {
      if (error instanceof BachsProtocolError)
        throw new UncertainProviderOutcomeError(
          input.reference,
          'Bachs created a checkout but returned an unsafe URL',
          { cause: 'unsafe_url' },
        );
      throw error;
    }
    return { ...ownCheckoutOf(checkout), checkoutUrl };
  }

  /** The same checkout for TipMe's own page. An answer with no usable secret is an unknown outcome. */
  async function ownEmbeddedCheckout(
    input: OwnCheckoutInput,
  ): Promise<EmbeddedCollectCheckout> {
    const checkout = await createOwnCheckout(
      input,
      embeddedCreatedSchema,
      'embedded',
    );
    const clientSecret = usableSecret(checkout.client_secret);
    if (!clientSecret)
      throw new UncertainProviderOutcomeError(
        input.reference,
        'Bachs created a checkout but returned no usable secret',
        { cause: 'unexpected_shape' },
      );
    return { ...ownCheckoutOf(checkout), checkoutUrl: null, clientSecret };
  }

  function ownCheckoutOf(checkout: {
    checkout_id: string;
    expires_at?: string | null | undefined;
  }): { providerReference: `platform:${string}`; expiresAt: Date } {
    return {
      providerReference: `${PLATFORM_PREFIX}${providerIdentifier(checkout.checkout_id, 'checkout reference')}`,
      expiresAt:
        statedTime(checkout.expires_at) ??
        new Date(Date.now() + CHECKOUT_MINUTES * 60_000),
    };
  }

  /** The one request that opens a checkout on TipMe's own account, for either page. */
  async function createOwnCheckout<T extends { status: string }>(
    input: OwnCheckoutInput,
    schema: z.ZodType<T>,
    ui: 'hosted' | 'embedded' = 'hosted',
  ): Promise<T> {
    let checkout: T;
    try {
      checkout = await client.request({
        method: 'POST',
        path: '/v1/checkout-sessions',
        // No X-Account-Id: the checkout is on TipMe's own account, and no platform fee.
        idempotencyKey: input.idempotencyKey,
        operationReference: input.reference,
        body: {
          ...(ui === 'embedded' ? { ui_mode: 'embedded' } : {}),
          pricing: {
            amount: minorToDecimal(input.amountMinor, input.currency ?? 'NGN'),
            currency: input.currency ?? 'NGN',
          },
          reference: input.reference,
          success_url: input.successUrl,
          ...(ui === 'embedded' ? {} : { cancel_url: input.cancelUrl }),
          customer_creation: 'if_required',
          payment_method_types: input.partnerMethods ?? ALL_PARTNER_METHODS,
          customer_bears_fee: false,
          expires_in_minutes: CHECKOUT_MINUTES,
          ...input.extra,
        },
        schema,
      });
    } catch (error) {
      // TipMe's own account can't take payments here (live needs it verified): definite.
      if (
        error instanceof BachsApiError &&
        error.providerCode === 'ACCOUNT_NOT_ACTIVATED'
      )
        throw new PlatformCheckoutUnavailableError(error.providerCode);
      throw error;
    }
    if (checkout.status.toLowerCase() !== 'open')
      throw new UncertainProviderOutcomeError(
        input.reference,
        'Bachs created a checkout in an unexpected state',
        { cause: 'unexpected_state' },
      );
    return checkout;
  }

  // You collect: a tip's checkout on TipMe's own account. The same request as Pro's, with the
  // attempt as reference and nothing saved; TipMe is the merchant and bears the fee.
  function openCollectCheckout(
    input: CollectCheckoutInput & { ui?: 'hosted' },
  ): Promise<HostedCollectCheckout>;
  function openCollectCheckout(
    input: (CollectCheckoutInput | DollarCheckoutInput) & { ui: 'embedded' },
  ): Promise<EmbeddedCollectCheckout>;
  async function openCollectCheckout(
    input: (CollectCheckoutInput | DollarCheckoutInput) & {
      ui?: 'hosted' | 'embedded';
    },
  ): Promise<HostedCollectCheckout | EmbeddedCollectCheckout> {
    let checked: { successUrl: string; cancelUrl: string };
    let methods: string[] | undefined;
    try {
      if (input.currency === 'USD') {
        // Tips from abroad: a card in dollars, on TipMe's own page and nowhere else.
        if (input.ui !== 'embedded')
          throw new TypeError('Dollars are paid on TipMe’s own page only');
        if (
          input.paymentMethods?.length !== 1 ||
          input.paymentMethods[0] !== 'international_card'
        )
          throw new TypeError('Dollars are paid by an international card only');
        methods = ['USD_CARD'];
      } else {
        if (input.currency !== 'NGN')
          throw new TypeError('TipMe takes tips in naira or dollars only');
        if (input.paymentMethods)
          methods = partnerMethods(input.paymentMethods);
      }
      if (![undefined, 'hosted', 'embedded'].includes(input.ui))
        throw new TypeError('Unknown checkout page');
      providerIdentifier(input.attemptId, 'attempt reference');
      checked = checkedOwnCheckout(input);
    } catch (error) {
      throw new BachsRequestNotSentError(
        error instanceof Error ? error.message : 'Invalid Bachs checkout',
        { cause: error },
      );
    }
    const request = {
      reference: input.attemptId,
      amountMinor: input.amountMinor,
      idempotencyKey: input.idempotencyKey,
      ...checked,
      ...(methods ? { partnerMethods: methods } : {}),
      ...(input.currency === 'USD' ? { currency: input.currency } : {}),
    };
    return input.ui === 'embedded'
      ? ownEmbeddedCheckout(request)
      : ownCheckout(request);
  }

  /** One checkout as the partner has it now: a GET, on the account that opened it. */
  function readCheckout<T>(
    providerReference: string,
    schema: z.ZodType<T>,
  ): Promise<T> {
    const scoped = parseScopedCheckoutReference(providerReference);
    return client.request({
      method: 'GET',
      path: `/v1/checkout-sessions/${encodeURIComponent(scoped.checkoutId)}`,
      ...(scoped.accountReference
        ? { accountReference: scoped.accountReference }
        : {}),
      schema,
    });
  }

  /** A tip's charge on its recipient's account, read as that account, for a staff refund. */
  async function readTipCharge(providerReference: string): Promise<{
    chargeReference: string;
    method: 'card' | 'bank_transfer' | 'other';
    refundable: boolean;
  }> {
    const scoped = parseScopedCheckoutReference(providerReference);
    if (!scoped.accountReference)
      throw new BachsRequestNotSentError(
        'A tip refund needs the recipient’s account',
      );
    const checkout = await client.request({
      method: 'GET',
      path: `/v1/checkout-sessions/${encodeURIComponent(scoped.checkoutId)}`,
      accountReference: scoped.accountReference,
      schema: checkoutSessionSchema,
    });
    const chargeReference = checkout.charge?.payment_id ?? checkout.charge?.id;
    if (!chargeReference) throw new TipRefundRefusedError('not_refundable');
    const payment = await client.request({
      method: 'GET',
      path: `/v1/payments/${encodeURIComponent(providerIdentifier(chargeReference, 'charge'))}`,
      accountReference: scoped.accountReference,
      schema: paymentSchema,
    });
    const method = paymentMethodOf(payment);
    const kind =
      method === 'NGN_BANK_TRANSFER'
        ? ('bank_transfer' as const)
        : method === 'NGN_CARD'
          ? ('card' as const)
          : ('other' as const);
    return {
      chargeReference: payment.payment_id,
      method: kind,
      refundable: kind !== 'bank_transfer' && payment.is_refundable === true,
    };
  }

  /** A payment on TipMe's own account, read directly (an off-session charge has no checkout). */
  async function readPlatformPayment(paymentId: string) {
    const payment = await client.request({
      method: 'GET',
      path: `/v1/payments/${encodeURIComponent(paymentId)}`,
      schema: paymentSchema,
    });
    const status = statusValue(payment.status);
    if (payment.currency !== 'NGN')
      return {
        status,
        amountMinor: 0n,
        currency: payment.currency,
        feeMinor: 0n,
        feePaidBy: 'platform' as const,
        chargeReference: payment.payment_id,
      };
    const amountMinor = providerAmountToMinor(
      payment.amount_paid ?? payment.amount,
      payment.currency,
    );
    const fee = payment.fees ?? null;
    if (fee && fee.currency !== payment.currency)
      throw new BachsProtocolError(
        'Bachs processing fee currency differs from payment currency',
      );
    const feeMinor = fee ? providerAmountToMinor(fee.amount, fee.currency) : 0n;
    const waitingForFee = status === 'succeeded' && fee === null;
    return {
      status: waitingForFee ? ('pending' as const) : status,
      amountMinor,
      currency: payment.currency,
      feeMinor,
      feePaidBy: 'platform' as const,
      ...(waitingForFee ? { collected: true as const } : {}),
      method: 'NGN_CARD' as const,
      chargeReference: payment.payment_id,
    };
  }

  return {
    name: client.environment === 'live' ? 'bachs-live' : 'bachs-sandbox',
    environment: client.environment,
    capabilities,

    async initializePayment(input) {
      // Checked before anything is sent: a refusal here means Bachs never saw the request.
      let idempotencyKey: string;
      let successUrl: string;
      let cancelUrl: string;
      let methods: string[];
      try {
        if (
          !input.recipientAccountReference ||
          input.tipmeShareMinor === undefined ||
          !input.successUrl ||
          !input.cancelUrl
        ) {
          throw new TypeError(
            'Bachs checkout requires an account, complete TipMe share, success URL, and cancel URL',
          );
        }
        providerIdentifier(
          input.recipientAccountReference,
          'account reference',
        );
        if (input.amountMinor <= 0n)
          throw new RangeError('Checkout amount must be positive');
        if (
          input.tipmeShareMinor < 0n ||
          input.tipmeShareMinor >= input.amountMinor
        ) {
          throw new RangeError(
            'TipMe share must be non-negative and less than the tip',
          );
        }

        idempotencyKey =
          input.idempotencyKey ?? `tipme-checkout-${input.attemptId}`;
        if (!/^[\w.:-]{1,255}$/.test(idempotencyKey))
          throw new TypeError('Invalid Bachs idempotency key');

        successUrl = validateHttpsOrLocalUrl(input.successUrl);
        cancelUrl = validateHttpsOrLocalUrl(input.cancelUrl);
        methods = input.paymentMethods
          ? partnerMethods(input.paymentMethods)
          : ALL_PARTNER_METHODS;
      } catch (error) {
        throw new BachsRequestNotSentError(
          error instanceof Error ? error.message : 'Invalid Bachs checkout',
          { cause: error },
        );
      }
      const body: Record<string, unknown> = {
        pricing: {
          amount: minorToDecimal(input.amountMinor, input.currency),
          currency: input.currency,
        },
        reference: input.attemptId,
        success_url: successUrl,
        cancel_url: cancelUrl,
        customer_creation: 'if_required',
        // TipMe quotes and books naira only: Bachs must not offer crypto or other currencies.
        payment_method_types: methods,
        expires_in_minutes: CHECKOUT_MINUTES,
      };
      if (input.tipmeShareMinor > 0n) {
        body['platform_fee'] = minorToDecimal(
          input.tipmeShareMinor,
          input.currency,
        );
      }

      const checkout = await client.request({
        method: 'POST',
        path: '/v1/checkout-sessions',
        accountReference: input.recipientAccountReference,
        idempotencyKey,
        operationReference: input.attemptId,
        body,
        schema: checkoutCreatedSchema,
      });
      if (checkout.status.toLowerCase() !== 'open') {
        throw new UncertainProviderOutcomeError(
          input.attemptId,
          'Bachs created a checkout in an unexpected state',
          { cause: 'unexpected_state' },
        );
      }

      let checkoutUrl: string;
      try {
        checkoutUrl = bachsHostedUrl(checkout.checkout_url);
      } catch (error) {
        if (error instanceof BachsProtocolError) {
          throw new UncertainProviderOutcomeError(
            input.attemptId,
            'Bachs created a checkout but returned an unsafe URL',
            { cause: 'unsafe_url' },
          );
        }
        throw error;
      }

      return {
        providerReference: scopedCheckoutReference(
          input.recipientAccountReference,
          checkout.checkout_id,
        ),
        checkoutUrl,
      };
    },

    async initializePlatformCheckout(input) {
      // Checked before anything is sent: a refusal here means Bachs never saw the request.
      let checked: { successUrl: string; cancelUrl: string };
      try {
        if (input.currency !== 'NGN')
          throw new TypeError('TipMe sells Pro in naira only');
        providerIdentifier(input.purchaseId, 'purchase reference');
        checked = checkedOwnCheckout(input);
      } catch (error) {
        throw new BachsRequestNotSentError(
          error instanceof Error ? error.message : 'Invalid Bachs checkout',
          { cause: error },
        );
      }
      return ownCheckout({
        reference: input.purchaseId,
        amountMinor: input.amountMinor,
        idempotencyKey: input.idempotencyKey,
        ...checked,
        // Auto-renew opt-in: the card is saved on this customer as they pay.
        ...(input.saveCard
          ? {
              extra: {
                customer: {
                  customer_id: providerIdentifier(
                    input.saveCard.customerReference,
                    'customer reference',
                  ),
                },
                save_payment_method: true,
              },
            }
          : {}),
      });
    },

    initializeCollectCheckout: openCollectCheckout,

    checkoutScriptUrl: CHECKOUT_SCRIPTS[config.environment],

    async findPayment(attemptId) {
      throw new UncertainProviderOutcomeError(
        attemptId,
        'Bachs does not support checkout lookup by TipMe operation reference',
      );
    },

    async getCheckoutUrl(providerReference) {
      const checkout = await readCheckout(
        providerReference,
        checkoutSessionSchema,
      );
      if (!checkout.checkout_url)
        throw new BachsProtocolError(
          'Bachs did not return the hosted checkout URL',
        );
      return bachsHostedUrl(checkout.checkout_url);
    },

    async readCheckoutSession(providerReference): Promise<CheckoutSession> {
      const checkout = await readCheckout(
        providerReference,
        checkoutOpeningSchema,
      );
      const open = !FINAL_CHECKOUT.has(checkout.status.toLowerCase());
      const expiresAt = statedTime(checkout.expires_at);
      // The address decides: only a payment opened for TipMe's own page has none.
      if (checkout.checkout_url)
        return {
          ui: 'hosted',
          checkoutUrl: bachsHostedUrl(checkout.checkout_url),
          open,
          expiresAt,
        };
      // Finished: the partner may no longer give the secret, and nobody needs it.
      if (!open) return { ui: 'embedded', clientSecret: null, open, expiresAt };
      const clientSecret = usableSecret(checkout.client_secret);
      if (!clientSecret)
        throw new BachsProtocolError(
          'Bachs returned neither a checkout URL nor a usable secret',
        );
      return { ui: 'embedded', clientSecret, open, expiresAt };
    },

    // POST /v1/refunds on TipMe's own account. The same idempotency_key on the same payment returns
    // the existing refund for 24 hours; a 409 or 5xx may mean one exists: uncertain.
    async refundPlatformCharge(input) {
      let body: Record<string, unknown>;
      try {
        if (input.amountMinor <= 0n)
          throw new RangeError('Refund amount must be positive');
        if (!/^[\w.:-]{1,128}$/.test(input.reference))
          throw new TypeError('Invalid refund reference');
        if (!/^[\w.:-]{1,255}$/.test(input.idempotencyKey))
          throw new TypeError('Invalid idempotency key');
        body = {
          charge_id: providerIdentifier(input.chargeReference, 'charge'),
          amount: minorToDecimal(input.amountMinor, input.currency ?? 'NGN'),
          reference: input.reference,
          reason: 'Customer requested cancellation',
          idempotency_key: input.idempotencyKey,
        };
      } catch (error) {
        throw new BachsRequestNotSentError(
          error instanceof Error ? error.message : 'Invalid refund',
          { cause: error },
        );
      }
      let refund: z.infer<typeof refundCreatedSchema>;
      try {
        refund = await client.request({
          method: 'POST',
          path: '/v1/refunds',
          idempotencyKey: input.idempotencyKey,
          operationReference: input.reference,
          body,
          schema: refundCreatedSchema,
        });
      } catch (error) {
        // The guide's 400s (not refundable, no balance, too much) create nothing.
        if (error instanceof BachsApiError && error.statusCode === 400)
          throw new ProRefundRefusedError(error.providerCode);
        if (error instanceof BachsApiError)
          throw new UncertainProviderOutcomeError(
            input.reference,
            `the payment provider returned HTTP ${error.statusCode}`,
            { cause: 'http_error', httpStatus: error.statusCode },
          );
        throw error;
      }
      const status = refund.status.toLowerCase();
      return {
        refundReference: refund.refund_id,
        status:
          status === 'success' || status === 'paid' || status === 'succeeded'
            ? 'paid'
            : status === 'failed'
              ? 'failed'
              : 'processing',
      };
    },

    // Staff "Refund tip" (owner, 14 Nov 2026): the tip's checkout, then its payment, both read as
    // the recipient's account (X-Account-Id). Never as TipMe: a refund names the account's charge.
    async readAccountCharge(providerReference) {
      return readTipCharge(providerReference);
    },

    // POST /v1/refunds as the recipient's account (sandbox evidence, 14 Nov 2026): only that account
    // is debited, by exactly `amount`; the platform fee is not refunded; the same key returns the
    // same refund. One refund per payment, so the amount is final (the tip minus TipMe's fee).
    async refundAccountCharge(input) {
      let scoped: { accountReference: string; checkoutId: string };
      try {
        if (input.amountMinor <= 0n)
          throw new RangeError('Refund amount must be positive');
        if (!/^[\w.:-]{1,128}$/.test(input.reference))
          throw new TypeError('Invalid refund reference');
        if (!/^[\w.:-]{1,255}$/.test(input.idempotencyKey))
          throw new TypeError('Invalid idempotency key');
        const parsed = parseScopedCheckoutReference(input.providerReference);
        if (!parsed.accountReference)
          throw new TypeError('A tip refund needs the recipient’s account');
        scoped = {
          accountReference: parsed.accountReference,
          checkoutId: parsed.checkoutId,
        };
      } catch (error) {
        throw new BachsRequestNotSentError(
          error instanceof Error ? error.message : 'Invalid refund',
          { cause: error },
        );
      }
      const charge = await readTipCharge(input.providerReference);
      if (charge.method === 'bank_transfer')
        throw new TipRefundRefusedError('bank_transfer');
      if (!charge.refundable) throw new TipRefundRefusedError('not_refundable');
      let refund: z.infer<typeof refundCreatedSchema>;
      try {
        refund = await client.request({
          method: 'POST',
          path: '/v1/refunds',
          accountReference: scoped.accountReference,
          idempotencyKey: input.idempotencyKey,
          operationReference: input.reference,
          body: {
            charge_id: providerIdentifier(charge.chargeReference, 'charge'),
            amount: minorToDecimal(input.amountMinor, 'NGN'),
            reference: input.reference,
            idempotency_key: input.idempotencyKey,
          },
          schema: refundCreatedSchema,
        });
      } catch (error) {
        // The guide's 400s (not refundable, no balance, too much) create nothing.
        if (error instanceof BachsApiError && error.statusCode === 400)
          throw new TipRefundRefusedError('refused', error.providerCode);
        if (error instanceof BachsApiError)
          throw new UncertainProviderOutcomeError(
            input.reference,
            `the payment provider returned HTTP ${error.statusCode}`,
            { cause: 'http_error', httpStatus: error.statusCode },
          );
        throw error;
      }
      const status = refund.status.toLowerCase();
      return {
        refundReference: refund.refund_id,
        status:
          status === 'success' || status === 'paid' || status === 'succeeded'
            ? 'paid'
            : status === 'failed'
              ? 'failed'
              : 'processing',
      };
    },

    // POST /v1/conversions/quotes on TipMe's own account: a price only, and the one its dollars would
    // really be exchanged at. Nothing is ever made from this quote, so it moves no money. A fresh key each
    // time: a repeated one could answer with an old rate.
    async readExchangeRate(input) {
      if (input.from !== 'USD' || input.to !== 'NGN')
        throw new BachsRequestNotSentError('TipMe reads dollars to naira only');
      const key = `tipme-rate-${randomUUID()}`;
      const quote = await client.request({
        method: 'POST',
        path: '/v1/conversions/quotes',
        idempotencyKey: key,
        operationReference: key,
        body: { from_currency: 'USD', to_currency: 'NGN', amount: '100.00' },
        schema: exchangeQuoteSchema,
      });
      const rateMinor = rateToMinor(quote.exchange_rate);
      const expiresAt = statedTime(quote.expires_at);
      if (
        quote.from_currency !== 'USD' ||
        quote.to_currency !== 'NGN' ||
        rateMinor === undefined ||
        !expiresAt ||
        expiresAt.getTime() <= Date.now()
      )
        throw new BachsProtocolError(
          'Bachs did not return a current rate for dollars to naira',
        );
      return { rateMinor };
    },

    async quoteExchange({ dollarsMinor }) {
      const key = `tipme-exchange-quote-${randomUUID()}`;
      const quote = await client.request({
        method: 'POST',
        path: '/v1/conversions/quotes',
        idempotencyKey: key,
        operationReference: key,
        body: {
          from_currency: 'USD',
          to_currency: 'NGN',
          amount: minorToDecimal(dollarsMinor, 'USD'),
        },
        schema: exchangeQuoteSchema,
      });
      const expiresAt = statedTime(quote.expires_at);
      const nairaMinor = nairaDown(quote.to_amount);
      if (
        quote.from_currency !== 'USD' ||
        quote.to_currency !== 'NGN' ||
        providerAmountToMinor(quote.from_amount, 'USD') !== dollarsMinor ||
        nairaMinor <= 0n ||
        !expiresAt ||
        expiresAt.getTime() <= Date.now()
      )
        throw new BachsProtocolError(
          'Bachs did not return a current quote for these dollars',
        );
      return {
        quoteReference: quote.quote_id,
        dollarsMinor,
        nairaMinor,
        expiresAt,
      };
    },

    // POST /v1/conversions. Its page does not say the Idempotency-Key is honoured there, so nothing
    // relies on it: an unknown outcome is looked up by its quote, never sent again.
    async makeExchange(input) {
      let told: z.infer<typeof exchangeSchema>;
      try {
        told = await client.request({
          method: 'POST',
          path: '/v1/conversions',
          idempotencyKey: input.idempotencyKey,
          operationReference: input.idempotencyKey,
          body: {
            from_currency: 'USD',
            to_currency: 'NGN',
            amount: minorToDecimal(input.dollarsMinor, 'USD'),
            quote_id: input.quoteReference,
          },
          schema: exchangeSchema,
        });
      } catch (error) {
        if (!(error instanceof BachsApiError)) throw error;
        if ([400, 401, 403, 404, 422].includes(error.statusCode))
          throw new ExchangeRefusedError(error.providerCode);
        throw new UncertainProviderOutcomeError(
          input.idempotencyKey,
          `the payment provider returned HTTP ${error.statusCode}`,
          { cause: 'http_error', httpStatus: error.statusCode },
        );
      }
      const answer = exchangeOf(told, input);
      if (!answer)
        throw new UncertainProviderOutcomeError(
          input.idempotencyKey,
          'the payment provider answered with another exchange',
          { cause: 'unexpected_state' },
        );
      return answer;
    },

    async findExchange(input) {
      const readable = (told: z.infer<typeof exchangeSchema>) => {
        const answer = exchangeOf(told, input);
        if (!answer)
          throw new BachsProtocolError(
            'Bachs returned an exchange TipMe can not read as its own',
          );
        return answer;
      };
      if (input.exchangeReference)
        return readable(
          await client.request({
            method: 'GET',
            path: `/v1/conversions/${encodeURIComponent(input.exchangeReference)}`,
            schema: exchangeSchema,
          }),
        );
      const mine: ExchangeAnswer[] = [];
      let read = 0;
      for (let page = 0; page < EXCHANGE_PAGES; page += 1) {
        const { total, items } = await client.request({
          method: 'GET',
          path: `/v1/conversions?from_currency=USD&to_currency=NGN&limit=${EXCHANGE_PAGE}&offset=${read}`,
          schema: exchangeListSchema,
        });
        for (const item of items)
          if (item.quote_id === input.quoteReference) mine.push(readable(item));
        // One since then that says no quote may be this one: never "none".
        const nameless = items.some(
          (item) =>
            !item.quote_id &&
            !(
              Date.parse(item.created_at) <
              input.askedAt.getTime() - EXCHANGE_CLOCK_MS
            ),
        );
        if (nameless || mine.length > 1) break;
        read += items.length;
        if (read >= total) return mine[0] ?? null;
        if (items.length === 0) break;
      }
      throw new BachsProtocolError(
        'Bachs did not return one clear answer about an exchange',
      );
    },

    // POST /v1/customers on TipMe's own account.
    async createPlatformCustomer(input) {
      const customer = await client.request({
        method: 'POST',
        path: '/v1/customers',
        idempotencyKey: input.idempotencyKey,
        operationReference: input.idempotencyKey,
        body: { email: input.email, name: input.name },
        schema: customerSchema,
      });
      return {
        customerReference: providerIdentifier(
          customer.customer_id,
          'customer reference',
        ),
      };
    },

    // POST /v1/charges: off-session, once per Idempotency-Key. A refused card is a 201 `failed`.
    async chargeSavedCard(input) {
      let body: Record<string, unknown>;
      try {
        if (input.currency !== 'NGN')
          throw new TypeError('TipMe sells Pro in naira only');
        if (!/^[\w.:-]{1,255}$/.test(input.idempotencyKey))
          throw new TypeError('Invalid idempotency key');
        body = {
          customer: providerIdentifier(input.customerReference, 'customer'),
          payment_method: providerIdentifier(
            input.paymentMethodReference,
            'payment method',
          ),
          amount: minorToDecimal(input.amountMinor, 'NGN'),
          currency: 'NGN',
          description: 'TipMe Pro',
          reference: providerIdentifier(input.reference, 'reference'),
        };
      } catch (error) {
        throw new BachsRequestNotSentError(
          error instanceof Error ? error.message : 'Invalid charge',
          { cause: error },
        );
      }
      let charge: z.infer<typeof chargeSchema>;
      try {
        charge = await client.request({
          method: 'POST',
          path: '/v1/charges',
          idempotencyKey: input.idempotencyKey,
          operationReference: input.reference,
          body,
          schema: chargeSchema,
        });
      } catch (error) {
        if (
          error instanceof BachsApiError &&
          error.statusCode < 500 &&
          error.providerCode &&
          SAVED_CARD_REFUSALS.has(error.providerCode)
        )
          throw new SavedCardRefusedError(error.providerCode);
        if (error instanceof BachsApiError)
          throw new UncertainProviderOutcomeError(
            input.reference,
            `the payment provider returned HTTP ${error.statusCode}`,
            { cause: 'http_error', httpStatus: error.statusCode },
          );
        throw error;
      }
      const status = statusValue(charge.status);
      return {
        providerReference: `${PLATFORM_CHARGE_PREFIX}${providerIdentifier(charge.payment_id, 'charge reference')}`,
        // `processing` is not success: only the read-back says it was paid.
        status: status === 'failed' ? 'failed' : 'pending',
      };
    },

    // GET /v1/payments?search=<our reference>, as the saved-card guide says to after a lost answer
    // (guides/payments/charge-a-saved-card, "Errors"). The endpoint's own page doesn't list `search`,
    // so a list of other payments may mean it was ignored: only an empty one is "not found".
    async findSavedCardCharge({ reference }) {
      const query = new URLSearchParams({
        search: providerIdentifier(reference, 'reference'),
      });
      const { items, pagination } = await client.request({
        method: 'GET',
        path: `/v1/payments?${query}`,
        schema: paymentListSchema,
      });
      if (items.length === 0 && !pagination.has_more && pagination.total === 0)
        return null;
      const [charge, another] = items.filter(
        (item) => item.reference === reference,
      );
      if (!charge?.id || another)
        throw new BachsProtocolError(
          'Bachs did not answer a payment search by reference clearly',
        );
      return {
        providerReference: `${PLATFORM_CHARGE_PREFIX}${providerIdentifier(charge.id, 'charge reference')}`,
      };
    },

    async verifyTransaction(providerReference, expectation) {
      if (providerReference.startsWith(PLATFORM_CHARGE_PREFIX))
        return readPlatformPayment(
          providerIdentifier(
            providerReference.slice(PLATFORM_CHARGE_PREFIX.length),
            'charge reference',
          ),
        );
      const scopedReference = parseScopedCheckoutReference(providerReference);

      const checkout = await client.request({
        method: 'GET',
        path: `/v1/checkout-sessions/${encodeURIComponent(scopedReference.checkoutId)}`,
        ...(scopedReference.accountReference
          ? { accountReference: scopedReference.accountReference }
          : {}),
        schema: checkoutSessionSchema,
      });
      const checkoutStatus = checkout.status.toLowerCase();
      if (checkoutStatus === 'expired' || checkoutStatus === 'cancelled')
        return {
          status: 'failed',
          ended: true,
          amountMinor: providerAmountToMinor(
            checkout.amount,
            checkout.currency,
          ),
          currency: checkout.currency,
          feeMinor: 0n,
          feePaidBy: 'unknown',
        };
      if (
        checkoutStatus !== 'completed' ||
        !['paid', 'succeeded'].includes(
          checkout.payment_status?.toLowerCase() ?? '',
        )
      ) {
        return {
          status: 'pending',
          amountMinor: providerAmountToMinor(
            checkout.amount,
            checkout.currency,
          ),
          currency: checkout.currency,
          feeMinor: 0n,
          feePaidBy: 'unknown',
        };
      }

      const paymentReference =
        checkout.charge?.payment_id ?? checkout.charge?.id;
      if (!paymentReference) {
        // Completed and paid, but the charge is not linked yet: money was taken.
        return {
          status: 'pending',
          amountMinor: providerAmountToMinor(
            checkout.amount,
            checkout.currency,
          ),
          currency: checkout.currency,
          feeMinor: 0n,
          feePaidBy: 'unknown',
          collected: true,
        };
      }

      const payment = await client.request({
        method: 'GET',
        path: `/v1/payments/${encodeURIComponent(paymentReference)}`,
        ...(scopedReference.accountReference
          ? { accountReference: scopedReference.accountReference }
          : {}),
        schema: paymentSchema,
      });
      if (payment.currency !== checkout.currency) {
        // Taken in another currency (e.g. crypto) although the quote is naira. Report the
        // definite outcome with its real currency: it can never match the quote, so TipMe holds
        // it as a mismatch and raises a money issue instead of booking it.
        const outcome = statusValue(payment.status);
        return {
          status: outcome,
          amountMinor: 0n,
          currency: payment.currency,
          feeMinor: 0n,
          feePaidBy: feePaidBy(payment.fee_paid_by),
        };
      }
      const amount = payment.amount_paid ?? payment.amount;
      const amountMinor = providerAmountToMinor(amount, payment.currency);
      const providerStatus = statusValue(payment.status);
      const fee = payment.fees ?? null;
      const feeMinor =
        fee && fee.currency === payment.currency
          ? providerAmountToMinor(fee.amount, fee.currency)
          : 0n;
      if (fee && fee.currency !== payment.currency)
        throw new BachsProtocolError(
          'Bachs processing fee currency differs from payment currency',
        );

      // TipMe's own checkout (paid Pro): TipMe is the merchant and bears the fee, with no platform
      // fee to check. Its fee is the read-back's; with none yet, the money is held as collected.
      if (scopedReference.accountReference === null) {
        const dollars = payment.currency === 'USD';
        const named = paymentMethodOf(payment);
        const method: PaidMethod | undefined =
          dollars && named === 'NGN_CARD' ? 'USD_CARD' : named;
        // Tips from abroad: TipMe books the dollars it holds. Ones the partner has already turned
        // into something else are not those, so the payment waits for a person.
        const elsewhere =
          dollars &&
          providerStatus === 'succeeded' &&
          payment.settlement_currency &&
          payment.settlement_currency !== payment.currency
            ? payment.settlement_currency
            : null;
        const held =
          providerStatus === 'succeeded' &&
          (fee === null || elsewhere !== null);
        return {
          status: held ? 'pending' : providerStatus,
          amountMinor,
          currency: payment.currency,
          feeMinor,
          feePaidBy: 'platform',
          ...(held ? { collected: true as const } : {}),
          ...(elsewhere ? { settlementCurrency: elsewhere } : {}),
          ...(method ? { method } : {}),
          chargeReference: payment.payment_id,
        };
      }

      const platformFeeMinor =
        payment.platform_fee === null || payment.platform_fee === undefined
          ? 0n
          : providerAmountToMinor(payment.platform_fee, payment.currency);
      const actualFeeBearer = feePaidBy(payment.fee_paid_by);
      const verifiedPlatformFee =
        expectation !== undefined &&
        platformFeeMinor === expectation.platformFeeMinor;
      const verifiedProcessingFee =
        actualFeeBearer === 'platform' && fee !== null;
      // Bachs took the money, but the fee evidence that lets TipMe book it is not final (or
      // does not match): hold it pending, and say it was collected so it is never expired.
      const unverifiedSuccess =
        providerStatus === 'succeeded' &&
        (!verifiedPlatformFee || !verifiedProcessingFee);
      // Bachs converted it to a currency the account holds; it then never says who paid the fee.
      const settledElsewhere =
        payment.settlement_currency &&
        payment.settlement_currency !== payment.currency
          ? payment.settlement_currency
          : undefined;

      const method = paymentMethodOf(payment);
      return {
        status: unverifiedSuccess ? 'pending' : providerStatus,
        amountMinor,
        currency: payment.currency,
        feeMinor,
        feePaidBy: actualFeeBearer,
        platformFeeMinor,
        ...(unverifiedSuccess ? { collected: true as const } : {}),
        ...(settledElsewhere ? { settlementCurrency: settledElsewhere } : {}),
        ...(method ? { method } : {}),
      };
    },

    verifyWebhook(
      rawBody,
      headers,
      now,
    ): WebhookVerification<NormalizedProviderEvent> {
      return verifyBachsWebhook(
        rawBody,
        headers,
        webhookSecrets,
        now,
        config.platformOrganizationId,
      );
    },

    async createRecipientAccount(input) {
      const validInput = accountInputSchema.parse(input);
      const fields = {
        contact_email: validInput.contactEmail,
        country: validInput.country,
        display_name: validInput.displayName,
        entity_type: validInput.entityType,
      };
      const account = await createAccount(
        validInput.idempotencyKey,
        fields,
        {
          merchant: {
            capabilities: {
              ngn_card_collection: { requested: true },
              bank_transfer: { requested: true },
            },
          },
          ...PAYOUT_CONFIGURATION,
        },
        NEW_DIRECT_CAPABILITIES,
      );
      return normalizedAccount(account);
    },

    async createReceiveOnlyAccount(input) {
      const validInput = accountInputSchema.parse({
        ...input,
        entityType: 'company',
      });
      const account = await createAccount(
        validInput.idempotencyKey,
        {
          contact_email: validInput.contactEmail,
          country: validInput.country,
          display_name: validInput.displayName,
          entity_type: 'company',
        },
        { ...PAYOUT_CONFIGURATION },
        NEW_PAYOUT_CAPABILITIES,
      );
      return normalizedAccount(account);
    },

    // You collect: POST /v1/accounts as an individual with only the recipient persona, then the
    // person's legal name (namePerson).
    async createReceiveOnlyPersonAccount(input) {
      let valid: z.infer<typeof personAccountInputSchema>;
      try {
        valid = personAccountInputSchema.parse(input);
      } catch (error) {
        throw new BachsRequestNotSentError('Invalid person account', {
          cause: error,
        });
      }
      const { first, last } = valid.legalName;
      const created = await createAccount(
        valid.idempotencyKey,
        {
          contact_email: valid.contactEmail,
          country: valid.country,
          entity_type: 'individual',
          first_name: first,
          last_name: last,
        },
        { ...PAYOUT_CONFIGURATION },
        NEW_PAYOUT_CAPABILITIES,
      );
      const accountReference = providerIdentifier(
        created.id,
        'account reference',
      );
      // Kept by the caller before anything else is sent: a later failure must never lead to a
      // second create for this person (Task 4 note).
      await input.onCreated?.(accountReference);
      // Always sent, whatever the requirements list: an absent entry proves nothing about the
      // person (it may be eventually_due, or not computed yet). Its own key makes a retry replay the
      // same write rather than add a second person.
      return namePerson(
        accountReference,
        valid.legalName,
        `${valid.idempotencyKey}.name`,
      );
    },

    async nameReceiveOnlyPerson(input) {
      let valid: z.infer<typeof personNameInputSchema>;
      try {
        valid = personNameInputSchema.parse(input);
        providerIdentifier(valid.accountReference, 'account reference');
      } catch (error) {
        throw new BachsRequestNotSentError('Invalid person name', {
          cause: error,
        });
      }
      return namePerson(
        valid.accountReference,
        valid.legalName,
        valid.idempotencyKey,
      );
    },

    async createOnboardingLink(input) {
      const accountReference = input.accountReference;
      providerIdentifier(accountReference, 'account reference');
      const refreshUrl = validateHttpsOrLocalUrl(input.refreshUrl);
      const returnUrl = validateHttpsOrLocalUrl(input.returnUrl);
      const link = (type: 'onboarding' | 'payout_destination') =>
        client.request({
          method: 'POST',
          path: `/v1/accounts/${encodeURIComponent(accountReference)}/account-links`,
          body: {
            type,
            refresh_url: refreshUrl,
            return_url: returnUrl,
          },
          operationReference: accountReference,
          schema: accountLinkSchema,
        });
      // New Connect: an account that only receives money gets a payout_destination link, and an
      // onboarding link for it is refused (https://docs.bachs.io/connect/onboarding.md).
      const result = await withNewConnectFallback(
        'account_link',
        () => link('onboarding'),
        () => link('payout_destination'),
        config.onNote,
        isSellerLinkRefusal,
        'An onboarding link was refused for a payout-only account; sent a payout destination link',
      );
      return bachsHostedUrl(result.url);
    },

    getRecipientAccount: getAccount,
    holdLocalCurrency,

    ...createBachsPayouts(client, config.apiKey, config.onNote),
    ...createBachsDisputes(client),
  };
}

export { LIVE_API_ORIGIN, SANDBOX_API_ORIGIN };
