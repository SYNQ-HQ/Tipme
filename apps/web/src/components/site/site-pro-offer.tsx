'use client';
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { Pill, type PillVariant } from '@/components/landing/pill';
import { Sticker } from '@/components/landing/sticker';
import { PRO_SIGN_IN, useProOffer } from '@/components/marketing/use-pro-offer';
import { Money } from '@/components/money';
import { dateOf } from '@/lib/lagos-time';
import { ASK_FOR_PRO, PLAN_HREF } from '@/lib/pro-buy';

/**
 * The price on Home's black Pro block and, on a phone, the buy key at the foot once it has scrolled
 * away. What it asks and when buying shows are today's (useProOffer); no price is held here.
 */
export function SiteProOffer() {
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
  const [inView, setInView] = useState(true);
  const block = useRef<HTMLElement>(null);

  useEffect(() => {
    const node = block.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) =>
      setInView(Boolean(entry?.isIntersecting)),
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const getPro = (label: ReactNode, variant: PillVariant = 'purple') =>
    viewer.kind === 'signed-in' ? (
      <Pill
        variant={variant}
        aria-busy={busy}
        disabled={busy}
        onClick={() => void buy()}
      >
        {label}
      </Pill>
    ) : (
      <Pill href={PRO_SIGN_IN} variant={variant}>
        {label}
      </Pill>
    );

  return (
    <>
      <section
        ref={block}
        className="plan pro st-offer"
        aria-labelledby="pro-offer-title"
      >
        <Sticker
          kind="heart"
          style={{ top: -30, right: 24, '--sr': '-14deg' } as CSSProperties}
        />
        <h2 id="pro-offer-title" className="pname">
          TipMe Pro<span className="sr"> price</span>
        </h2>
        {price.kind === 'loading' && (
          <div className="price st-offer__wait" role="status">
            <span className="sr">Loading the price</span>
            <ins className="money" aria-hidden="true">
              ₦
            </ins>
          </div>
        )}
        {price.kind === 'price' && (
          <div className="price">
            <ins>
              <Money minor={price.price.amountMinor} />
            </ins>
            <span className="per">a month</span>
          </div>
        )}
        {price.kind === 'none' && (
          <p className="st-card__big">Price coming soon</p>
        )}
        {price.kind === 'error' && (
          <div role="alert">
            <p className="st-card__big">We couldn’t load the price</p>
            <Pill variant="white" onClick={() => void load()}>
              Try again
            </Pill>
          </div>
        )}
        {settled && price.kind !== 'error' && (
          <>
            {onPro ? (
              <>
                <p className="fee">
                  {mine?.source === 'paid' && mine.current
                    ? `You’re on Pro · paid until ${dateOf(mine.current.endsAt)}`
                    : 'You’re on Pro'}
                </p>
                <Pill href={PLAN_HREF} variant="white">
                  Manage
                </Pill>
              </>
            ) : billingOn ? (
              <>
                <p className="fee">
                  One plan, everything below. Cancel any time.
                </p>
                {getPro('Get Pro')}
                {problem && (
                  <p className="st-offer__problem" role="alert">
                    {problem}
                  </p>
                )}
                <p className="st-offer__small">
                  Pay by card or bank transfer, through our payment partner.
                </p>
              </>
            ) : (
              <>
                <p className="fee" role="status">
                  <strong>Pro is coming soon to buy.</strong> We’ll show how to
                  pay here when it’s ready.
                </p>
                <a className="pill pill-white" href={ASK_FOR_PRO}>
                  Ask for Pro
                </a>
                <p className="st-offer__small">
                  Until then, the TipMe team can turn Pro on for your page.
                </p>
              </>
            )}
          </>
        )}
      </section>
      {settled && !onPro && billingOn && amount && (
        <div className="st-foot" hidden={inView}>
          {getPro(
            <span>
              Get Pro · <Money minor={amount} /> a month
            </span>,
          )}
        </div>
      )}
    </>
  );
}
