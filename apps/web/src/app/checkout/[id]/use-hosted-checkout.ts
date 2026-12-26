'use client';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import type { HostedCheckoutView as View } from '@tipme/contracts';
import { hostedCheckoutPay, hostedCheckoutRead } from '@/lib/api-client';
import {
  payBodyOf,
  payFeeOf,
  payNoteOf,
  type PayNote,
} from '@/lib/hosted-checkout-notes';
import { handOverEmail, readOwnEmail } from '@/lib/pay/own-email';
import { statusTokenKey } from '@/lib/pending-tip';
import { withToken } from '@/lib/receipt-token';

export const NAME_LIMIT = 60;
export const MESSAGE_LIMIT = 280;

type Read =
  | { kind: 'loading' }
  | { kind: 'not-found' }
  | { kind: 'unavailable' }
  | { kind: 'view'; view: View };

/** This tab's storage, when the browser allows it. */
export function tabStorage(): Storage | undefined {
  try {
    return sessionStorage;
  } catch {
    return undefined;
  }
}

/**
 * The hosted checkout's whole logic, shared by today's page and the redesign: the reads, the
 * supporter's words, and Pay, the one way to the payment.
 */
export function useHostedCheckout() {
  const { id } = useParams<{ id: string }>();
  const [read, setRead] = useState<Read>({ kind: 'loading' });
  const [round, setRound] = useState(0);
  const [note, setNote] = useState<PayNote | null>(null);
  const [busy, setBusy] = useState(false);
  // Pay was pressed in this tab: the fields and sharing line are gone for good (review I-B), and
  // "Tip from" shows what the supporter left (review I-A).
  const [pressed, setPressed] = useState(false);
  // C1's fields: pre-filled once from the checkout, then the supporter's.
  const [words, setWords] = useState<{ name: string; message: string } | null>(
    null,
  );

  useEffect(() => {
    let active = true;
    void hostedCheckoutRead(id).then((result) => {
      if (!active) return;
      if (!result.ok) {
        setRead({
          kind: result.status === 404 ? 'not-found' : 'unavailable',
        });
        return;
      }
      setRead({ kind: 'view', view: result.data });
      // C1's fields start from the site's words once; after that they are the supporter's.
      setWords(
        (kept) =>
          kept ?? {
            name: result.data.supporterName ?? '',
            message: result.data.message ?? '',
          },
      );
    });
    return () => {
      active = false;
    };
  }, [id, round]);

  const view = read.kind === 'view' ? read.view : null;
  const pay = async () => {
    setPressed(true);
    setBusy(true);
    setNote(null);
    // Step 9 (review I-2): the app's fee goes with the words only when this page showed one.
    const ownEmail = readOwnEmail();
    const result = await hostedCheckoutPay(id, {
      ...(view ? payBodyOf(view, words ?? { name: '', message: '' }) : {}),
      ...payFeeOf(view),
    });
    if (result.ok) {
      try {
        // The receipt token stays in this tab: it never travels through the payment partner's pages.
        sessionStorage.setItem(
          statusTokenKey(result.data.tipId),
          result.data.statusToken,
        );
      } catch {
        // Without session storage the receipt asks for its full link; the payment still works.
      }
      await handOverEmail(result.data.tipId, ownEmail);
      location.assign(
        withToken(
          result.data.checkoutUrl,
          result.data.tipId,
          result.data.statusToken,
        ),
      );
      return;
    }
    setBusy(false);
    setNote(payNoteOf(result.code, view?.returnHost ?? null));
    // It may have expired, been paid or started meanwhile: show what it is now.
    const fresh = await hostedCheckoutRead(id);
    if (fresh.ok) setRead({ kind: 'view', view: fresh.data });
  };

  const reload = () => {
    setRead({ kind: 'loading' });
    setRound((n) => n + 1);
  };
  return { read, view, note, busy, pressed, words, setWords, reload, pay };
}
