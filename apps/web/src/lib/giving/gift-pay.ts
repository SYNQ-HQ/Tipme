import type { GiftPaymentView, GiftReceiptStatus } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import type { ApiResult } from '../api-client.ts';
import { giftPayment, giftReceipt, openGiftPayment } from '../api-client.ts';
import type { PayView } from '../pay/pay-flow.ts';
import { carryToken } from '../receipt-token.ts';
import { currentGiftToken, giftTokenKey } from './pending-gift.ts';

// A gift on TipMe's own payment page (/give/pay/<gift>, owner, 28 Dec 2026): the same rules as a
// tip's (lib/pay/pay-flow.ts), over the gift's own calls, words and receipt.

/** A gift as the payment page's rules read it. */
export type GiftPay = Omit<GiftPaymentView, 'status'> & PayView;

/** Where a gift stands, as the rules say it. Only our API's word, never the browser's. */
export const payStateOf = (status: GiftReceiptStatus): PayView['state'] =>
  status === 'pending'
    ? 'waiting'
    : status === 'failed'
      ? 'declined'
      : // A gift given back was paid: nothing more is taken for it.
        'paid';

export function giftPayOf({ status, ...view }: GiftPaymentView): GiftPay {
  // The giver pays the gift and nothing more.
  return { ...view, state: payStateOf(status), totalMinor: view.amountMinor };
}

const mapped = <T, U>(
  result: ApiResult<T>,
  to: (data: T) => U,
): ApiResult<U> => (result.ok ? { ok: true, data: to(result.data) } : result);

const storage = (): Storage | undefined => {
  try {
    return sessionStorage;
  } catch {
    return undefined;
  }
};

/** What a giver is told of the email they leave: TipMe's own payment page asks our partner with it too. */
export const emailUse = (ownPage = false): string =>
  ownPage
    ? 'We use it for your payment and your receipt.'
    : GIVING_COPY.page.emailHint;

export const giftReceiptPath = (giftId: string) => `/gift/${giftId}`;

/**
 * Where a gift goes next, with its receipt token in the fragment only when this browser can't keep it,
 * and only to TipMe's own pages for this gift: never to a partner's address.
 */
export const withGiftToken = (
  url: string,
  giftId: string,
  token: string,
  page: Pick<Location, 'origin'> = location,
  kept: () => string | null = () =>
    sessionStorage.getItem(giftTokenKey(giftId)),
): string =>
  carryToken(
    url,
    token,
    [`/give/pay/${giftId}`, giftReceiptPath(giftId)],
    page,
    kept,
  );

export const giftTokenHere = (giftId: string): string | null =>
  currentGiftToken(giftId, location.hash, storage());

/** What the payment page needs for a gift (app/pay/[tipId]/use-pay.ts `PaySource`). */
export const giftSource = {
  token: giftTokenHere,
  /** Keeps the token for this tab, then takes it out of the address bar (and history). */
  keep(giftId: string, token: string): void {
    if (!location.hash) return;
    try {
      sessionStorage.setItem(giftTokenKey(giftId), token);
      history.replaceState(null, '', location.pathname);
    } catch {
      // Without session storage the fragment stays: it is the only copy of the token.
    }
  },
  read: async (giftId: string, token: string) =>
    mapped(await giftPayment(giftId, token), giftPayOf),
  open: openGiftPayment,
  status: async (giftId: string, token: string) =>
    mapped(await giftReceipt(giftId, token), ({ status }) => ({
      state: payStateOf(status),
    })),
  carry: withGiftToken,
  receiptPath: giftReceiptPath,
};

/** The gift's receipt with its token, to open on another phone. */
export function giftReceiptLink(giftId: string): string {
  const link = `${location.origin}${giftReceiptPath(giftId)}`;
  const token = giftTokenHere(giftId);
  return token ? `${link}#t=${token}` : link;
}
