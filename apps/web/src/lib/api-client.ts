import type {
  DollarTipQuoteRequest,
  GiftPaymentOpened,
  GiftPaymentView,
  GiftReceipt,
  GiftStart,
  HostedCheckoutPayment,
  HostedCheckoutView,
  GiftStarted,
  ProfileReportReason,
  ProPrice,
  PublicPlanFees,
  PublicProPrice,
  TipIntentCreated,
  TipQuote,
  TestCheckoutView,
  TipPaymentOpened,
  TipPaymentView,
  TipStatusView,
} from '@tipme/contracts';
import { PREVIEW_REQUIRED, previewRefused } from './preview-expired.ts';

/** The TipMe API, called from the browser (CORS allows only this web app's origin). */
const API_ORIGIN =
  process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:4000';

/** A path on the API, for the checkout and receipt routes. */
export const checkoutApiUrl = (path: string): string => `${API_ORIGIN}${path}`;

/**
 * The checkout and receipt routes' credentials: none (they are never credentialed), except the
 * preview cookie on staging and previews, which every call must carry (PR-010).
 */
export const checkoutCredentials = (): RequestCredentials =>
  process.env.NEXT_PUBLIC_PREVIEW_GATE === 'on'
    ? 'include'
    : API_ORIGIN === ''
      ? 'same-origin'
      : 'omit';

/** `NETWORK` means the API could not be reached; the request can be retried as is. */
export type ApiFailure = {
  ok: false;
  status: number;
  code: string;
};
export type ApiResult<T> = { ok: true; data: T } | ApiFailure;

async function call<T>(path: string, init: RequestInit): Promise<ApiResult<T>> {
  let response: Response;
  try {
    response = await fetch(`${API_ORIGIN}${path}`, {
      ...init,
      // Statuses and prices are always fresh; nothing here may be cached.
      cache: 'no-store',
      // Staging/preview: every call carries the preview cookie (PR-010).
      credentials: checkoutCredentials(),
    });
  } catch {
    return { ok: false, status: 0, code: 'NETWORK' };
  }
  const body = (await response.json().catch(() => null)) as {
    data?: T;
    error?: { code?: string };
  } | null;
  // Staging: the preview ticket ran out; the page is going to the password page, and the caller
  // hears "couldn't reach TipMe" (status 0), as preview-expired.ts says.
  if (previewRefused(response.status, body))
    return { ok: false, status: 0, code: PREVIEW_REQUIRED };
  if (response.ok && body && 'data' in body)
    return { ok: true, data: body.data as T };
  return {
    ok: false,
    status: response.status,
    code: body?.error?.code ?? 'INTERNAL_ERROR',
  };
}

const json = (body: unknown, headers: Record<string, string> = {}) => ({
  method: 'POST',
  headers: { 'content-type': 'application/json', ...headers },
  body: JSON.stringify(body),
});

export const quoteTip = (
  handle: string,
  amountMinor: number,
  businessMemberId?: string,
) =>
  call<TipQuote>(
    '/v1/tip-quotes',
    json({
      handle,
      amountMinor: String(amountMinor),
      currency: 'NGN',
      // A tip at a business: its share, if one is agreed, comes back on the quote.
      ...(businessMemberId ? { businessMemberId } : {}),
    }),
  );

/** A tip from abroad (ADR-0018), in cents: the answer says what the card is charged (`charge`). */
export const quoteDollarTip = (handle: string, amountMinor: number) =>
  call<TipQuote>(
    '/v1/tip-quotes',
    json({
      handle,
      chargeCurrency: 'USD',
      amountMinor: String(amountMinor),
    } satisfies DollarTipQuoteRequest),
  );

/** One idempotency key per draft: a retry or double tap with it can never create a second tip. */
export const createTip = (
  idempotencyKey: string,
  body: { quoteId: string; message?: string },
) =>
  call<TipIntentCreated>(
    '/v1/tip-intents',
    json(body, { 'idempotency-key': idempotencyKey }),
  );

/** The receipt token travels only in this header, never in a URL the server sees. */
export const tipStatus = (tipId: string, token: string) =>
  call<TipStatusView>(`/v1/tips/${encodeURIComponent(tipId)}/status`, {
    headers: { authorization: `Bearer ${token}` },
  });

/** TipMe's own payment page: what it shows, with the receipt token as the status read. */
export const tipPayment = (tipId: string, token: string) =>
  call<TipPaymentView>(`/v1/tips/${encodeURIComponent(tipId)}/payment`, {
    headers: { authorization: `Bearer ${token}` },
  });

/** Opens the tip's payment, or returns the one already open. The answer's secret is never kept. */
export const openTipPayment = (
  tipId: string,
  token: string,
  ui: 'embedded' | 'hosted',
) =>
  call<TipPaymentOpened>(
    `/v1/tips/${encodeURIComponent(tipId)}/payment`,
    json({ ui }, { authorization: `Bearer ${token}` }),
  );

/** The same for a gift, with its receipt token (TipMe's own payment page, /give/pay/<gift>). */
export const giftPayment = (giftId: string, token: string) =>
  call<GiftPaymentView>(`/v1/gifts/${encodeURIComponent(giftId)}/payment`, {
    headers: { authorization: `Bearer ${token}` },
  });

export const openGiftPayment = (
  giftId: string,
  token: string,
  ui: 'embedded' | 'hosted',
) =>
  call<GiftPaymentOpened>(
    `/v1/gifts/${encodeURIComponent(giftId)}/payment`,
    json({ ui }, { authorization: `Bearer ${token}` }),
  );

/** A giver's receipt (TipMe Giving, Task 12): the token travels only in this header, as a tip's does. */
export const giftReceipt = (giftId: string, token: string) =>
  call<GiftReceipt>(`/v1/gifts/${encodeURIComponent(giftId)}/receipt`, {
    headers: { authorization: `Bearer ${token}` },
  });

/**
 * "Stop {name} recognising me", with the receipt's token. 204 whether or not anything was left to
 * stop; a wrong token is 404, like the receipt itself.
 */
export async function stopRecognition(
  tipId: string,
  token: string,
): Promise<{ ok: true } | ApiFailure> {
  let response: Response;
  try {
    response = await fetch(
      `${API_ORIGIN}/v1/tips/${encodeURIComponent(tipId)}/recognition/stop`,
      {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
        cache: 'no-store',
        credentials: checkoutCredentials(),
      },
    );
  } catch {
    return { ok: false, status: 0, code: 'NETWORK' };
  }
  if (response.status === 204) return { ok: true };
  const body = (await response.json().catch(() => null)) as {
    error?: { code?: string };
  } | null;
  if (previewRefused(response.status, body))
    return { ok: false, status: 0, code: PREVIEW_REQUIRED };
  return {
    ok: false,
    status: response.status,
    code: body?.error?.code ?? 'INTERNAL_ERROR',
  };
}

/**
 * Starts a gift (TipMe Giving, Task 18): a guest's, no session. The device key is this tab's random
 * id, for the API's per-device limit only.
 */
export const startGift = (body: GiftStart, deviceKey: string | undefined) =>
  call<GiftStarted>(
    '/v1/gifts',
    json(body, deviceKey ? { 'x-tipme-device': deviceKey } : {}),
  );

export const mockCheckoutSummary = (reference: string) =>
  call<{
    amountMinor: string;
    currency: string;
    recipientDisplayName: string;
    /** A gift's: the methods the server chose for it (Task 18). */
    methods?: ('card' | 'bank_transfer')[];
  }>(`/v1/mock-provider/checkout/${encodeURIComponent(reference)}`, {});

export const mockCheckoutPay = (
  reference: string,
  outcome: string,
  method?: 'card' | 'bank_transfer',
) =>
  call<{ returnUrl: string }>(
    `/v1/mock-provider/checkout/${encodeURIComponent(reference)}`,
    json(method ? { outcome, method } : { outcome }),
  );

/** The pretend pay page for public API test checkouts (step 2): no real money. */
export const testCheckoutRead = (id: string) =>
  call<TestCheckoutView>(`/v1/test-checkouts/${encodeURIComponent(id)}`, {});

export const testCheckoutDecide = (id: string, outcome: 'pay' | 'fail') =>
  call<TestCheckoutView>(
    `/v1/test-checkouts/${encodeURIComponent(id)}`,
    json({ outcome }),
  );

/** TipMe's hosted page for public API live checkouts (step 3): its Pay is the tip page's own flow. */
export const hostedCheckoutRead = (id: string) =>
  call<HostedCheckoutView>(
    `/v1/hosted-checkouts/${encodeURIComponent(id)}`,
    {},
  );

/**
 * Pay, with the name and message the supporter left in C1's fields (owner, 20 Dec 2026) and the app's
 * fee the page showed ('0' with none; step 9, review I-2).
 */
export const hostedCheckoutPay = (
  id: string,
  body: { supporterName?: string; message?: string; appFeeMinor?: string },
) =>
  call<HostedCheckoutPayment>(
    `/v1/hosted-checkouts/${encodeURIComponent(id)}/pay`,
    json(body),
  );

/** The pretend partner's account set-up page (Giving): where the account stands, and moving it. */
export type MockAccountState = 'onboarding' | 'active' | 'restricted';

export const mockOnboardingState = (reference: string) =>
  call<{ state: MockAccountState }>(
    `/v1/mock-provider/accounts/${encodeURIComponent(reference)}`,
    {},
  );

export const mockOnboardingChoose = (
  reference: string,
  outcome: 'finish' | 'leave' | 'restrict',
) =>
  call<{ state: MockAccountState }>(
    `/v1/mock-provider/accounts/${encodeURIComponent(reference)}`,
    json({ outcome }),
  );

/** Paid Pro: the price staff set, and whether buying is open on this copy. 404: no price yet. */
export const proPrice = () => call<PublicProPrice>('/v1/pro/price', {});

/** Business Pro: what a month costs today, for the dashboard's business band. 404: no price yet. */
export const businessProPrice = () =>
  call<ProPrice>('/v1/pro/business-price', {});

/** TipMe's fee per plan as staff set it (owner, 18 Nov 2026), for copy only. */
export const planFees = () => call<PublicPlanFees>('/v1/plan-fees', {});

/** Reporting a page (PR-013): a reason from the list only. The API answers the same either way. */
export const reportPage = (handle: string, reason: ProfileReportReason) =>
  call<{ accepted: true }>(
    `/v1/profiles/${encodeURIComponent(handle)}/report`,
    json({ reason }),
  );
