import { tipmePaidMessage } from '@tipme/contracts/tip-link';

/** The tips this page load has already announced, so a re-render or a new check never repeats one. */
const announced = new Set<string>();

/**
 * Public API step 7: the receipt tells the page that opened it (the tip button's popup or tab, or
 * the card's frame) that the tip was paid, with `tipme:paid`. Only from a status the API confirmed
 * as paid, once per tip per page load, best effort. The message carries the public tip id, the
 * amount and the currency, never a name. Sent to any origin: the opener is a site we don't know,
 * and nothing in the message is private. Returns whether it was sent.
 */
export function postTipmePaid(
  view: {
    state: string;
    publicId?: string;
    amountMinor: string;
    currency: string;
  },
  win: { opener: unknown } = window,
  sent: Set<string> = announced,
): boolean {
  if (view.state !== 'paid' || !view.publicId) return false;
  const message = tipmePaidMessage({
    publicId: view.publicId,
    amountMinor: view.amountMinor,
    currency: view.currency,
  });
  if (!message || sent.has(message.tip)) return false;
  const opener = win.opener as Pick<Window, 'closed' | 'postMessage'> | null;
  if (!opener || opener.closed) return false;
  try {
    opener.postMessage(message, '*');
  } catch {
    return false;
  }
  sent.add(message.tip);
  return true;
}
