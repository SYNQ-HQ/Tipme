'use client';
import { usePathname } from 'next/navigation';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { useOnline } from '@/components/use-online';
import { formatNaira } from '@/lib/demo-amount';
import { dateOf } from '@/lib/lagos-time';
import { readDashboardLite } from '@/lib/dashboard-lite';
import { PRO } from '@/lib/dashboard-nav';
import { offersProPurchase } from '@/lib/pro-offer';
import {
  ASK_FOR_PRO,
  inGrace,
  PLAN_HREF,
  unfinishedCheckout,
} from '@/lib/pro-buy';
import {
  heading,
  keepPercent,
  payLabel,
  priceView,
  proStatus,
  proUnlocks,
  savingsLine,
} from '@/lib/poster-pro';
import { usePlanFees } from '@/lib/use-plan-fees';
import { Banner } from '../banner';
import { Chip } from '../chip';
import { buzz, reducedMotion } from '../effects';
import { GiantMoney } from '../giant-money';
import { Pill } from '../pill';
import { PosterSticker } from '../poster-sticker';
import { Tape } from '../tape';
import { burst } from '../withdraw/burst';
import { PosterToast } from '../withdraw/toast';
import { CheckoutSheet } from './checkout-sheet';
import { usePosterPro, type ReturnedPurchase } from './use-poster-pro';

const noSubscribe = () => () => {};

/** What the purchase this tab sent to the checkout came to (Settings' FollowedSlip, same words). */
const RETURNED: Record<ReturnedPurchase, { title: string; words: string }> = {
  confirming: {
    title: 'We’re confirming your payment',
    words:
      'We’re waiting for our payment partner to confirm it. This page updates by itself, and your plan changes only once it’s confirmed.',
  },
  failed: {
    title: 'The payment didn’t go through',
    words: 'Your plan hasn’t changed. You can try again.',
  },
  expired: {
    title: 'This payment timed out',
    words: 'Your plan hasn’t changed. You can start again.',
  },
  review: {
    title: 'We’re checking this payment',
    words:
      'Something about it needs a person to look. We’ll email you when it’s sorted.',
  },
};

/**
 * The poster Pro behind the dashboard_poster switch (SCREENS §14, the reference's #/pro on the
 * purple scene). It serves only /dashboard/pro: Next keeps a previous route mounted but hidden, so
 * on any other path it draws nothing and asks for nothing.
 */
export function PosterPro() {
  const path = usePathname();
  return path === PRO ? <ProScreen /> : null;
}

/**
 * Presentation only. The price is the one /pro reads (readPrice), the plan is /v1/me/pro, and the
 * month is bought with today's startPurchase(): usePosterPro() holds all of that. No price, fee or
 * saving is written here. "You're Pro." shows only when the API says the plan is Pro.
 */
function ProScreen() {
  const model = usePosterPro();
  const fees = usePlanFees();
  const online = useOnline();
  const [sheet, setSheet] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
  const pushed = useRef(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const lite = useSyncExternalStore(
    noSubscribe,
    () => readDashboardLite(window),
    () => false,
  );

  const { mine, mineFailed, price: priceRead } = model;
  const settled = mine !== null || mineFailed;
  const live = fees.state === 'read' ? fees.fees : null;
  const view = priceView(priceRead, mine ? mine.billingOn : null);
  const grace = inGrace(mine?.current ?? null);
  const status = mine ? proStatus(mine, grace, dateOf) : null;
  const onPro = status?.onPro ?? false;
  const canPayNext =
    mine !== null &&
    view.kind === 'price' &&
    view.canBuy &&
    offersProPurchase(mine);
  // Free, or in the days to pay: a month can be bought here when buying is open.
  const canGetPro =
    view.kind === 'price' &&
    view.canBuy &&
    (onPro ? grace && canPayNext : mine !== null);
  const open = mine?.openPurchase ?? null;
  const resume = unfinishedCheckout(open);

  // The sheet is a history entry, so Back closes it (Escape and the X close it too).
  const openSheet = () => {
    const active = document.activeElement;
    opener.current = active instanceof HTMLElement ? active : null;
    history.pushState(null, '', window.location.href);
    pushed.current = true;
    setSheet(true);
  };
  const closeSheet = useCallback(() => {
    setSheet(false);
    model.clearProblem();
    if (pushed.current) {
      pushed.current = false;
      history.back();
    }
    // The dialog gives focus back for Escape; a close from the X or the backdrop does it here.
    const el = opener.current;
    if (el?.isConnected) el.focus();
  }, [model]);
  useEffect(() => {
    if (!sheet) return;
    const onPop = () => {
      pushed.current = false;
      setSheet(false);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [sheet]);

  // The moment: only when the API's plan moved from Free to Pro while this screen was open.
  const { justTurnedPro, clearTurnedPro } = model;
  useEffect(() => {
    if (!justTurnedPro) return;
    buzz([14, 40, 22]);
    if (!reducedMotion() && !lite && canvas.current) burst(canvas.current);
  }, [justTurnedPro, lite]);

  const pay = async () => {
    if (view.kind !== 'price') return;
    await model.buy(view.amountMinor);
  };

  const [renewMessage, setRenewMessage] = useState<string | null>(null);
  const renewOn = Boolean(mine?.autoRenew?.on);
  const stopRenewing = async () => {
    setRenewMessage(
      (await model.stopRenewing())
        ? 'Auto-renew is off'
        : 'We couldn’t turn auto-renew off. Please try again.',
    );
  };

  const keep = live ? keepPercent(live.proPercent) : null;
  // The server's own number (GET /v1/me/pro), or nothing: never worked out here.
  const saved = savingsLine(mine);
  const old = view.kind === 'price' ? view.oldAmountMinor : null;
  const unlocks = proUnlocks(live);
  const stamped = onPro ? 'Unlocked' : 'Unlocks';

  return (
    <div className="dp dppro">
      <section className="dppro-hd" aria-labelledby="dppro-hi">
        <PosterSticker
          kind="heart"
          style={
            { top: '4%', right: '7%', '--sr': '14deg' } as React.CSSProperties
          }
        />
        <PosterSticker
          kind="coin"
          symbol="₦"
          style={
            { top: '34%', right: '3%', '--sr': '-10deg' } as React.CSSProperties
          }
        />
        <div className="dp-rl dppro-chips">
          <Chip>{onPro ? 'You’re on Pro' : 'TipMe Pro'}</Chip>
          {old && (
            <span className="dppro-tag" data-testid="pro-price-drop">
              Price drop
            </span>
          )}
        </div>
        <h1 id="dppro-hi" className="dp-hi dp-rl" tabIndex={-1}>
          {heading({ planKnown: mine !== null, onPro })}
        </h1>

        {view.kind === 'price' && (
          <div className="dppro-price dp-rl" data-testid="pro-price">
            <GiantMoney minor={view.amountMinor} />
            {old && (
              <del className="dppro-was" data-testid="pro-old-price">
                <span className="dp-sr">was </span>
                {formatNaira(old)}
              </del>
            )}
            <span className="dppro-unit">a month</span>
          </div>
        )}
        {saved && (
          <p className="dp-say dp-rl" data-testid="pro-savings">
            {saved.before}
            <em>{saved.amount}</em>
            {saved.after}
          </p>
        )}
        {view.kind === 'loading' && (
          <div className="dppro-price dp-rl" aria-busy="true">
            <span className="dp-sr">Loading the price</span>
            <span className="dppro-soon" aria-hidden="true">
              …
            </span>
          </div>
        )}
        {view.kind === 'unconfirmed' && view.why === 'none' && (
          <div className="dppro-price dp-rl" data-testid="pro-price-soon">
            <span className="dppro-soon">Price coming soon</span>
          </div>
        )}

        {(status?.line || (live && settled)) && (
          <p className="dp-say dp-rl" data-testid="pro-sentence">
            {status?.line ? `${status.line} ` : ''}
            {live && (
              <>
                {onPro ? 'TipMe keeps ' : 'On Pro, TipMe keeps '}
                <em>{live.proPercent}%</em> of each tip
                {onPro ? '.' : ` instead of ${live.freePercent}%.`}
              </>
            )}
          </p>
        )}
        {status?.next && <p className="dp-say dp-rl">{status.next}</p>}

        {settled && (
          <div className="dp-acts dp-rl">
            {onPro ? (
              <>
                <Pill tone="white" href={PLAN_HREF}>
                  Manage my plan
                </Pill>
                <Pill tone="black" href="/dashboard/studio">
                  Open Page Studio
                </Pill>
                {canGetPro && (
                  <Pill
                    tone="outline"
                    onClick={openSheet}
                    disabled={!online}
                    reason="You’re offline"
                  >
                    {payLabel({ onPro, grace })}
                  </Pill>
                )}
                {renewOn && (
                  <Pill
                    tone="outline"
                    onClick={() => void stopRenewing()}
                    disabled={model.busy}
                  >
                    Turn off auto-renew
                  </Pill>
                )}
              </>
            ) : canGetPro ? (
              <>
                <Pill
                  tone="white"
                  onClick={openSheet}
                  disabled={!online}
                  reason="You’re offline"
                >
                  Go Pro
                </Pill>
                <Pill tone="outline" href="/pro">
                  Compare plans
                </Pill>
              </>
            ) : mine ? (
              <>
                <Pill tone="white" href={ASK_FOR_PRO}>
                  Ask for Pro
                </Pill>
                <Pill tone="outline" href="/pro">
                  Compare plans
                </Pill>
              </>
            ) : (
              <Pill tone="outline" href="/pro">
                Compare plans
              </Pill>
            )}
          </div>
        )}
      </section>

      {!online && (
        <Banner
          icon="info"
          title="You’re offline. Showing what we last had."
          testId="offline"
        />
      )}
      {view.kind === 'unconfirmed' && view.why === 'error' && (
        <Banner
          icon="info"
          title="We couldn’t load the price"
          action={{ label: 'Try again', onClick: () => void model.load() }}
          testId="pro-price-error"
        >
          Nothing is shown until we can read the real price.
        </Banner>
      )}
      {mineFailed && !mine && (
        <Banner
          icon="info"
          title="We couldn’t load your plan"
          action={{ label: 'Try again', onClick: () => void model.load() }}
          testId="pro-plan-error"
        >
          We don’t know your plan yet, so nothing here changes it.
        </Banner>
      )}
      {settled && !onPro && view.kind === 'price' && !view.canBuy && (
        <Banner
          icon="clock"
          title="Pro is coming soon to buy"
          testId="pro-soon"
        >
          We’ll show how to pay here when it’s ready. Until then, the TipMe team
          can turn Pro on for your page.
        </Banner>
      )}
      {status?.grace && (
        <Banner
          icon="clock"
          title="Your Pro month has ended"
          testId="pro-grace"
        >
          {status.grace}
        </Banner>
      )}
      {model.returned && (
        <Banner
          icon="info"
          title={RETURNED[model.returned].title}
          testId="pro-returned"
          action={
            model.returned === 'failed' || model.returned === 'expired'
              ? canGetPro
                ? { label: 'Try again', onClick: openSheet }
                : undefined
              : undefined
          }
        >
          {RETURNED[model.returned].words}
        </Banner>
      )}
      {!model.returned && resume && (
        <Banner
          icon="info"
          title="Your payment isn’t finished"
          action={{ label: 'Continue to payment', href: resume }}
          testId="pro-open"
        >
          If you didn’t finish paying, you can pick up where you left off.
        </Banner>
      )}

      <div className="dppro-tapegap">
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

      <ul className="dppro-stamps dp-rv" aria-label="What Pro unlocks">
        {unlocks.map((u, i) => (
          <li
            key={u.title}
            className={`dppro-stamp${i % 2 ? ' dppro-stamp-w' : ''}`}
            style={
              {
                '--r': `${[-2.5, 2, -1.5, 3, -2, 1.5][i % 6]}deg`,
              } as React.CSSProperties
            }
          >
            <span>{stamped}</span>
            <b>{u.title}</b>
            <small>{u.line}</small>
          </li>
        ))}
      </ul>
      {keep === null && fees.state === 'failed' && (
        <p className="dppro-fine">
          We couldn’t read TipMe’s current rates, so the fee isn’t shown.
        </p>
      )}

      {view.kind === 'price' && (
        <CheckoutSheet
          open={sheet}
          onClose={closeSheet}
          amountMinor={view.amountMinor}
          nextMonth={onPro}
          grace={grace}
          fees={live}
          busy={model.busy}
          online={online}
          problem={model.problem}
          onPay={() => void pay()}
        />
      )}
      <canvas ref={canvas} className="dppro-burst" aria-hidden="true" />
      {(renewMessage || justTurnedPro) && (
        <PosterToast
          text={renewMessage ?? 'Welcome to Pro'}
          onDone={() => {
            setRenewMessage(null);
            clearTurnedPro();
          }}
        />
      )}
    </div>
  );
}
