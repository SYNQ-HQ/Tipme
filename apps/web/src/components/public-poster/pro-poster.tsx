'use client';
import Link from 'next/link';
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { Money } from '@/components/money';
import { Tape } from '@/components/dashboard-poster/tape';
import { PRO_SIGN_IN, useProOffer } from '@/components/marketing/use-pro-offer';
import { formatNaira } from '@/lib/demo-amount';
import { dateOf } from '@/lib/lagos-time';
import { proUnlocks } from '@/lib/poster-pro';
import { ASK_FOR_PRO, PLAN_HREF } from '@/lib/pro-buy';
import type { ProFeatureGroup } from '@/lib/pro-features';
import { BusyDots, PosterSticker, TickIcon, WarnIcon } from './poster-parts';
import { PublicPosterStyles } from './public-poster-styles';

/** The stamps' leans (board stamps()). */
const LEANS = [-2.5, 2, -1.5, 3, -2, 1.5];

export type ProPosterProps = {
  /** TipMe's live rates, read by the page from Ops (never written here). */
  freePercent: number;
  proPercent: number;
  /** Today's lists, from the page: what Pro adds, what Free keeps, the questions. */
  groups: ProFeatureGroup[];
  keeps: string[];
  faq: { q: string; a: string }[];
};

/**
 * /pro in the poster look (the public pages board's P1, approved 16 Dec 2026), behind the
 * dashboard_poster switch: the purple poster (chip, headline, the giant monthly price, one
 * sentence, a white pill), the tape and stamps of what Pro unlocks, then today's lists on the base
 * scene below. Presentation only: the price, who is looking and buying are today's (useProOffer),
 * and the price and rates are read live, never held here.
 */
export function ProPoster({
  freePercent,
  proPercent,
  groups,
  keeps,
  faq,
}: ProPosterProps) {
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
  const [headInView, setHeadInView] = useState(true);
  const head = useRef<HTMLElement>(null);

  // On a phone the buy key waits at the foot once the price has scrolled away (as today).
  useEffect(() => {
    const node = head.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) =>
      setHeadInView(Boolean(entry?.isIntersecting)),
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const loading = price.kind === 'loading';
  const failed = price.kind === 'error';
  const unlocks = proUnlocks({ freePercent, proPercent });

  const getPro = (label: ReactNode, className: string) =>
    viewer.kind === 'signed-in' ? (
      <button
        type="button"
        className={className}
        aria-busy={busy}
        disabled={busy}
        onClick={() => void buy()}
      >
        {busy && <BusyDots />}
        {label}
      </button>
    ) : (
      <Link className={className} href={PRO_SIGN_IN}>
        {label}
      </Link>
    );

  // The sentence under the price: the plan when on Pro, else the two rates.
  const say =
    loading || failed ? null : onPro ? (
      mine?.source === 'paid' && mine.current ? (
        `You’re on Pro · paid until ${dateOf(mine.current.endsAt)}`
      ) : (
        'You’re on Pro'
      )
    ) : (
      <>
        On Pro, TipMe keeps <em>{proPercent}%</em> of each tip instead of{' '}
        {freePercent}%.
      </>
    );

  const fine =
    !settled || failed || onPro
      ? null
      : billingOn
        ? 'One plan, everything below. Cancel any time. Pay by card or bank transfer, through our payment partner.'
        : 'Until then, the TipMe team can turn Pro on for your page.';

  return (
    <>
      <PublicPosterStyles />
      <main
        id="main"
        tabIndex={-1}
        className="pbx pbx--pro marketing-page"
        data-public-poster="pro"
      >
        <div className="pbx-purple">
          <div className="pbx-w">
            <section ref={head} className="pbx-hd" aria-labelledby="pbx-title">
              <PosterSticker kind="heart" tilt="14deg" />
              {!loading && !failed && (
                <PosterSticker kind="coin" tilt="-10deg" coin />
              )}
              <span className="pbx-chip">
                TipMe Pro <span className="pbx-tag">Pro</span>
              </span>
              <h1 id="pbx-title" className="pbx-h1" tabIndex={-1}>
                Grow your <em>appreciation.</em>
              </h1>

              {price.kind === 'loading' && (
                <div
                  className="pbx-giant"
                  style={{ '--n': 6 } as CSSProperties}
                  role="status"
                  aria-label="Loading the price"
                >
                  <span className="money" aria-hidden="true">
                    ₦
                  </span>
                  <span className="pbx-sk" aria-hidden="true" />
                </div>
              )}
              {price.kind === 'price' && (
                <p
                  className="pbx-giant"
                  style={
                    {
                      '--n': formatNaira(price.price.amountMinor).length + 1.2,
                    } as CSSProperties
                  }
                  data-testid="pro-price"
                >
                  <Money minor={price.price.amountMinor} />
                  <span className="pbx-unit">a month</span>
                </p>
              )}
              {price.kind === 'none' && (
                <p className="pbx-giant pbx-giant--soon">Price coming soon</p>
              )}
              {failed && (
                <div
                  className="pbx-giant"
                  style={{ '--n': 2 } as CSSProperties}
                  aria-hidden="true"
                >
                  <span className="money">₦</span>
                </div>
              )}

              {say && <p className="pbx-say">{say}</p>}

              {failed && (
                <>
                  <p className="pbx-alert" role="alert">
                    <WarnIcon />
                    <span>We couldn’t load the price.</span>
                  </p>
                  <div className="pbx-acts">
                    <button
                      type="button"
                      className="pbx-pill pbx-pill--wt"
                      onClick={() => void load()}
                    >
                      Try again
                    </button>
                  </div>
                </>
              )}

              {settled && !failed && (
                <>
                  {!onPro && !billingOn && (
                    <p className="pbx-lede" role="status">
                      <b>Pro is coming soon to buy.</b> We’ll show how to pay
                      here when it’s ready.
                    </p>
                  )}
                  <div className="pbx-acts">
                    {onPro ? (
                      <Link className="pbx-pill pbx-pill--wt" href={PLAN_HREF}>
                        Manage
                      </Link>
                    ) : billingOn ? (
                      getPro('Get Pro', 'pbx-pill pbx-pill--wt')
                    ) : (
                      <a className="pbx-pill pbx-pill--wt" href={ASK_FOR_PRO}>
                        Ask for Pro
                      </a>
                    )}
                  </div>
                  {!onPro && billingOn && problem && (
                    <p className="pbx-alert" role="alert">
                      <WarnIcon />
                      <span>{problem}</span>
                    </p>
                  )}
                </>
              )}

              {fine && <p className="pbx-fine">{fine}</p>}

              <p className="pbx-lede">
                TipMe helps you receive appreciation. Pro helps it grow: a page
                that looks like you, numbers that make sense, and links that
                show where your tips come from.
              </p>
            </section>
          </div>

          <div className="pbx-tapegap">
            <Tape
              tone="black"
              angle={-2.2}
              items={unlocks.map((u) => ({
                id: u.title,
                content: (
                  <>
                    <b>{u.title}</b> {u.line}
                  </>
                ),
              }))}
            />
          </div>

          <div className="pbx-w">
            <ul className="pbx-stamps" aria-label="What Pro unlocks">
              {unlocks.map((u, i) => (
                <li
                  key={u.title}
                  className={i % 2 ? 'pbx-stamp pbx-stamp--w' : 'pbx-stamp'}
                  style={{ '--r': `${LEANS[i % 6]}deg` } as CSSProperties}
                >
                  <span>{onPro ? 'Unlocked' : 'Unlocks'}</span>
                  <b>{u.title}</b>
                  <small>{u.line}</small>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="pbx-low">
          <div className="pbx-w">
            <h2 className="pbx-h2" id="pbx-adds">
              What Pro <em>adds</em>
            </h2>
            <div className="pbx-grid">
              {groups.map((group) => (
                <section
                  key={group.title}
                  className="pbx-card"
                  aria-label={group.title}
                >
                  <h3>{group.title}</h3>
                  <p>{group.line}</p>
                  <ul className="pbx-items">
                    {group.items.map((item) => (
                      <li key={item.name}>
                        <b>
                          {item.name}
                          {item.coming && (
                            <span className="pbx-soon">Coming</span>
                          )}
                        </b>
                        <span>{item.detail}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>

            <h2 className="pbx-h2">
              Free stays genuinely <em>useful</em>
            </h2>
            <p className="pbx-fine pbx-free-line">
              TipMe — Receive appreciation. These are never behind Pro.
            </p>
            <ul className="pbx-keep">
              {keeps.map((line) => (
                <li key={line}>
                  <TickIcon />
                  {line}
                </li>
              ))}
            </ul>

            <h2 className="pbx-h2">Questions</h2>
            <div className="pbx-faq">
              {faq.map(({ q, a }, i) => (
                <details key={q} open={i === 0}>
                  <summary>{q}</summary>
                  <p>{a}</p>
                </details>
              ))}
            </div>
          </div>
        </div>

        {settled && !onPro && !failed && (
          <div className="pbx-foot" hidden={headInView}>
            {billingOn && amount ? (
              getPro(
                <span>
                  Get Pro · <Money minor={amount} /> a month
                </span>,
                'pbx-pill pbx-pill--pp',
              )
            ) : (
              <span className="pbx-pill pbx-pill--off" aria-disabled="true">
                Coming soon to buy
              </span>
            )}
          </div>
        )}
      </main>
    </>
  );
}
