'use client';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import type { TestCheckoutView as View } from '@tipme/contracts';
import { Skeleton, Slip } from '@tipme/ui';
import { testCheckoutDecide, testCheckoutRead } from '@/lib/api-client';
import { Money } from '@/components/money';

const OUTCOME: Record<
  Exclude<View['status'], 'pending'>,
  { title: string; body: string; tone: 'done' | 'error' | 'neutral' }
> = {
  paid: {
    tone: 'done',
    title: 'Test payment made',
    body: 'No money moved. The developer’s test checkout is now paid.',
  },
  failed: {
    tone: 'error',
    title: 'Test payment failed',
    body: 'No money moved. The developer’s test checkout is now failed.',
  },
  expired: {
    tone: 'neutral',
    title: 'This test payment has expired',
    body: 'Test checkouts can be paid for 60 minutes. Ask the site for a new one.',
  },
};

/** Where the return link goes, in words: the site's host only. */
const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return 'the site';
  }
};

/** A stand-in for TipMe's hosted checkout, for developers' test keys. Never real money. */
export function TestCheckoutView() {
  const { id } = useParams<{ id: string }>();
  const [view, setView] = useState<View | null>(null);
  const [failed, setFailed] = useState('');
  const [busy, setBusy] = useState(false);
  const [loads, setLoads] = useState(0);

  useEffect(() => {
    void testCheckoutRead(id).then((result) => {
      if (result.ok) setView(result.data);
      else
        setFailed(
          result.status === 404
            ? 'This test payment doesn’t exist.'
            : 'The test payment page is unavailable. Please try again.',
        );
    });
  }, [id, loads]);

  const decide = async (outcome: 'pay' | 'fail') => {
    setBusy(true);
    const result = await testCheckoutDecide(id, outcome);
    setBusy(false);
    if (result.ok) {
      setView(result.data);
      return;
    }
    // Expired since it loaded (or anything else): read again for what it is now.
    setView(null);
    setLoads((n) => n + 1);
  };

  const outcome =
    view && view.status !== 'pending' ? OUTCOME[view.status] : null;

  return (
    <section className="mock-provider" aria-labelledby="test-checkout-title">
      <p className="mock-provider__label">Test payment page · no real money</p>
      <h1 id="test-checkout-title">Confirm test payment</h1>
      {failed && (
        <Slip tone="error" title="Payment unavailable">
          {failed}
        </Slip>
      )}
      {!view && !failed && <Skeleton label="Loading the test payment" />}
      {view && (
        <>
          <p className="mock-provider__amount">
            <Money
              code
              minor={Number(view.appFee?.totalMinor ?? view.amountMinor)}
            />
          </p>
          {view.appFee && (
            // Board F5 (round 4): an app's fee on top, as test money.
            <p data-testid="test-checkout-app-fee">
              Tip <Money minor={Number(view.amountMinor)} /> ·{' '}
              {view.appFee.appName}’s fee{' '}
              <Money minor={Number(view.appFee.feeMinor)} />, added by the app,
              not TipMe
            </p>
          )}
          <p>
            {`To ${view.recipientDisplayName}, via TipMe`}
            {view.supporterName ? ` · from ${view.supporterName}` : ''}
          </p>
          {outcome && (
            <Slip tone={outcome.tone} title={outcome.title}>
              {outcome.body}
            </Slip>
          )}
          {view.status === 'pending' && (
            <fieldset className="mock-provider__outcomes" disabled={busy}>
              <legend>Choose what happens</legend>
              <button
                type="button"
                className="mock-provider__button"
                onClick={() => void decide('pay')}
              >
                <strong>Pay (test)</strong>
                <span>The test checkout is paid.</span>
              </button>
              <button
                type="button"
                className="mock-provider__button"
                onClick={() => void decide('fail')}
              >
                <strong>Fail (test)</strong>
                <span>The test checkout fails.</span>
              </button>
            </fieldset>
          )}
          {view.returnUrl && (
            <p>
              <a href={view.returnUrl} rel="noreferrer">
                Back to {hostOf(view.returnUrl)}
              </a>
            </p>
          )}
        </>
      )}
    </section>
  );
}
