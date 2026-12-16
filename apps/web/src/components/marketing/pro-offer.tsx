'use client';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { ActionLink, Button, Skeleton, Slip } from '@tipme/ui';
import { dateOf } from '@/lib/lagos-time';
import { ASK_FOR_PRO, PLAN_HREF } from '@/lib/pro-buy';
import { Money } from '@/components/money';
import { PRO_SIGN_IN as SIGN_IN, useProOffer } from './use-pro-offer';

/**
 * The /pro page's price block and, on a phone, its foot key (ProPage board). The price is read from
 * the server every time; "Get Pro" shows only when buying is switched on and a price is set.
 */
export function ProOffer({
  freePercent,
  proPercent,
}: {
  freePercent: number;
  proPercent: number;
}) {
  const {
    price,
    viewer,
    busy,
    problem,
    load,
    buy,
    amount,
    mine,
    onPro,
    billingOn,
    settled,
  } = useProOffer();
  const [blockInView, setBlockInView] = useState(true);
  const block = useRef<HTMLElement>(null);

  useEffect(() => {
    const node = block.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) =>
      setBlockInView(Boolean(entry?.isIntersecting)),
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const getPro = (label: ReactNode, className?: string) =>
    viewer.kind === 'signed-in' ? (
      <Button
        variant="continue"
        className={className}
        aria-busy={busy}
        disabled={busy}
        onClick={() => void buy()}
      >
        {label}
      </Button>
    ) : (
      <ActionLink variant="continue" className={className} href={SIGN_IN}>
        {label}
      </ActionLink>
    );

  return (
    <>
      <section
        ref={block}
        className="pro-offer"
        aria-labelledby="pro-offer-title"
      >
        <h2 id="pro-offer-title" className="pro-offer__name">
          TipMe Pro<span className="sr-only"> price</span>
        </h2>
        {price.kind === 'loading' && <Skeleton label="Loading the price" />}
        {price.kind === 'price' && (
          <p className="pro-offer__price">
            <span className="pro-offer__amount">
              <Money minor={price.price.amountMinor} />
            </span>
            <span className="pro-offer__per">a month</span>
          </p>
        )}
        {price.kind === 'none' && (
          <p className="pro-offer__price">
            <span className="pro-offer__amount pro-offer__amount--soon">
              Price coming soon
            </span>
          </p>
        )}
        {price.kind === 'error' && (
          <Slip
            tone="error"
            title="We couldn’t load the price"
            actions={
              <Button variant="secondary" onClick={() => void load()}>
                Try again
              </Button>
            }
          />
        )}
        {settled && price.kind !== 'error' && (
          <>
            {onPro ? (
              <>
                <p className="pro-offer__on">
                  {mine?.source === 'paid' && mine.current
                    ? `You’re on Pro · paid until ${dateOf(mine.current.endsAt)}`
                    : 'You’re on Pro'}
                </p>
                <ActionLink variant="secondary" href={PLAN_HREF}>
                  Manage
                </ActionLink>
              </>
            ) : billingOn ? (
              <>
                <p className="pro-offer__line">
                  One plan, everything below. Cancel any time. On Pro, TipMe
                  keeps {proPercent}% of each tip instead of {freePercent}%.
                </p>
                {getPro('Get Pro', 'pro-offer__go')}
                {problem && (
                  <p className="pro-offer__problem" role="alert">
                    {problem}
                  </p>
                )}
                <p className="pro-offer__small">
                  Pay by card or bank transfer, through our payment partner.
                </p>
              </>
            ) : (
              <>
                <p className="pro-offer__soon" role="status">
                  <strong>Pro is coming soon to buy.</strong> We’ll show how to
                  pay here when it’s ready.
                </p>
                <ActionLink variant="secondary" href={ASK_FOR_PRO}>
                  Ask for Pro
                </ActionLink>
                <p className="pro-offer__small">
                  Until then, the TipMe team can turn Pro on for your page.
                </p>
              </>
            )}
          </>
        )}
      </section>
      {/* On a phone the buy key waits at the foot once the price block has scrolled away. */}
      {settled && !onPro && price.kind !== 'error' && (
        <div className="pro-foot" hidden={blockInView}>
          {billingOn && amount ? (
            getPro(
              <span>
                Get Pro · <Money minor={amount} /> a month
              </span>,
              'pro-foot__key',
            )
          ) : (
            <span
              className="pro-foot__key pro-foot__key--off"
              aria-disabled="true"
            >
              Coming soon to buy
            </span>
          )}
        </div>
      )}
    </>
  );
}
