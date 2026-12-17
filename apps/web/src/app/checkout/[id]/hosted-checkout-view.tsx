'use client';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import type { HostedCheckoutView as View } from '@tipme/contracts';
import { Button, Skeleton, Slip } from '@tipme/ui';
import { hostedCheckoutPay, hostedCheckoutRead } from '@/lib/api-client';
import { statusTokenKey } from '@/lib/pending-tip';
import { Money } from '@/components/money';
import { DeveloperReturnLink } from '@/components/developer-return-link';

const FINAL: Record<
  'paid' | 'failed' | 'expired',
  { title: string; body: string; tone: 'done' | 'error' | 'neutral' }
> = {
  paid: {
    tone: 'done',
    title: 'Tip sent',
    body: 'Your payment went through. Thank you.',
  },
  failed: {
    tone: 'error',
    title: 'Payment not completed',
    body: 'Nothing was sent. Go back to the site to try again.',
  },
  expired: {
    tone: 'neutral',
    title: 'This tip link has expired',
    body: 'Tip links can be paid for 60 minutes. Go back to the site for a new one.',
  },
};

/** Why Pay didn't open the payment page, in words. */
function payProblem(code: string): string {
  if (code === 'TIPPING_NOT_OPEN')
    return 'Tips can’t be taken here right now. Please try again later.';
  if (code === 'TIP_NOT_PAYABLE')
    return 'This tip can’t be paid any more. Go back to the site for a new one.';
  if (code === 'RATE_LIMITED')
    return 'Too many tries from this connection. Please wait a minute, then try again.';
  if (code === 'NETWORK')
    return 'We couldn’t reach TipMe. Check your connection and try again.';
  return 'Something went wrong. Please try again.';
}

/** A developer's checkout: the tip and its total, then Pay. Never the message or anything internal. */
export function HostedCheckoutView() {
  const { id } = useParams<{ id: string }>();
  const [view, setView] = useState<View | null>(null);
  const [failed, setFailed] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void hostedCheckoutRead(id).then((result) => {
      if (result.ok) setView(result.data);
      else
        setFailed(
          result.status === 404
            ? 'This tip link doesn’t exist.'
            : 'This page is unavailable. Please try again.',
        );
    });
  }, [id]);

  const pay = async () => {
    setBusy(true);
    setProblem('');
    const result = await hostedCheckoutPay(id);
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
      location.assign(result.data.checkoutUrl);
      return;
    }
    setBusy(false);
    setProblem(payProblem(result.code));
    // It may have expired or been paid meanwhile: show what it is now.
    const fresh = await hostedCheckoutRead(id);
    if (fresh.ok) setView(fresh.data);
  };

  const final =
    view && view.status !== 'pending' && view.status !== 'paying'
      ? FINAL[view.status]
      : null;

  return (
    <section className="mock-provider" aria-labelledby="hosted-checkout-title">
      <p className="mock-provider__label">Tip via TipMe</p>
      <h1 id="hosted-checkout-title">Send your tip</h1>
      {failed && (
        <Slip tone="error" title="Tip unavailable">
          {failed}
        </Slip>
      )}
      {!view && !failed && <Skeleton label="Loading your tip" />}
      {view && (
        <>
          <p>
            {`To ${view.recipientDisplayName}`}
            {view.supporterName ? ` · from ${view.supporterName}` : ''}
          </p>
          <dl className="hosted-checkout__sum">
            <div>
              <dt>Tip</dt>
              <dd>
                <Money minor={Number(view.amountMinor)} />
              </dd>
            </div>
            <div>
              <dt>Total</dt>
              <dd className="mock-provider__amount">
                <Money code minor={Number(view.amountMinor)} />
              </dd>
            </div>
          </dl>
          {final && (
            <Slip tone={final.tone} title={final.title}>
              {final.body}
            </Slip>
          )}
          <div aria-live="polite">
            {problem && (
              <Slip tone="error" title="Payment not started">
                {problem}
              </Slip>
            )}
          </div>
          {(view.status === 'pending' || view.status === 'paying') && (
            <Button
              type="button"
              disabled={busy}
              aria-busy={busy}
              onClick={() => void pay()}
            >
              {view.status === 'paying' ? 'Continue to payment' : 'Pay'}
            </Button>
          )}
          {view.returnUrl ? (
            <DeveloperReturnLink href={view.returnUrl} />
          ) : (
            view.returnHost &&
            view.status === 'pending' && (
              <p className="hosted-checkout__note">
                {`You’ll see your receipt, then a link back to ${view.returnHost}.`}
              </p>
            )
          )}
        </>
      )}
    </section>
  );
}
