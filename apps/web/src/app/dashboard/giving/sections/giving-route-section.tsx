'use client';
import { useEffect, useRef, useState } from 'react';
import type { GivingRouteView } from '@tipme/contracts';
import { GIVING_ROUTE_COPY } from '@tipme/contracts/copy';
import { Button, Skeleton, StateLine } from '@tipme/ui';
import {
  loadOwnRoute,
  refreshDirectAccount,
  startDirectAccount,
} from '@/lib/giving/giving-route-api';
import {
  routeCard,
  type RouteCardAction,
} from '@/lib/giving/giving-route-card';
import { refusalOf } from '@/lib/giving/setup-api';
import type { SectionProps } from '../giving-shell';

const COPY = GIVING_ROUTE_COPY.dashboard;
const BUTTON: Record<RouteCardAction, string> = {
  set_up: COPY.account.setUp,
  continue: COPY.account.continue,
  check_again: COPY.account.checkAgain,
};

/** Coming back from the account's set-up page: read the account again first, once. */
const returning = () =>
  new URLSearchParams(window.location.search).get('direct-account') ===
  'return';

const withoutReturnMark = () => {
  const url = new URL(window.location.href);
  url.searchParams.delete('direct-account');
  history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
};

/**
 * "How gifts reach you" (Giving phase 2, slice 2): the route TipMe set for the organisation, which
 * only TipMe can change, and the organisation's own account with its one next step.
 */
export function RouteSection({ organisation }: SectionProps) {
  const id = organisation.id;
  const [view, setView] = useState<GivingRouteView | null | undefined>(
    undefined,
  );
  const [line, setLine] = useState<{ tone: 'error' | 'status'; text: string }>({
    tone: 'status',
    text: '',
  });
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // The return refresh is a POST: asked once, and every run (a StrictMode rerun, a remount) shows
  // that same answer instead of a read that might beat it.
  const pending = useRef<ReturnType<typeof refreshDirectAccount> | null>(null);

  useEffect(() => {
    let live = true;
    void (async () => {
      if (!pending.current && returning()) {
        pending.current = refreshDirectAccount(id);
        // Dropped at once, so a remount doesn't ask again.
        withoutReturnMark();
      }
      const result = await (pending.current ?? loadOwnRoute(id));
      if (!live) return;
      if (result.ok) setView(result.data);
      else {
        setView(null);
        setLine({ tone: 'error', text: refusalOf(result).form });
      }
    })();
    return () => {
      live = false;
    };
  }, [id, attempt]);

  if (view === undefined) return <Skeleton label={COPY.title} />;
  if (view === null)
    return (
      <div className="business-details">
        {line.text && <StateLine tone="error">{line.text}</StateLine>}
        <Button
          variant="secondary"
          onClick={() => {
            // A fresh read, not the return refresh's old answer.
            pending.current = null;
            setView(undefined);
            setLine({ tone: 'status', text: '' });
            setAttempt((n) => n + 1);
          }}
        >
          {COPY.account.checkAgain}
        </Button>
      </div>
    );

  const card = routeCard(view, organisation.role);
  const act = async (action: RouteCardAction) => {
    if (busy) return;
    setBusy(true);
    setLine({ tone: 'status', text: '' });
    if (action === 'check_again') {
      const result = await refreshDirectAccount(id);
      setBusy(false);
      if (result.ok) setView(result.data);
      else setLine({ tone: 'error', text: refusalOf(result).form });
      return;
    }
    const result = await startDirectAccount(id);
    if (result.ok && result.data.onboardingUrl) {
      window.location.assign(result.data.onboardingUrl);
      return;
    }
    setBusy(false);
    if (result.ok) {
      // No page to go to: the state it answered is the news.
      const refreshed = await refreshDirectAccount(id);
      if (refreshed.ok) setView(refreshed.data);
      return;
    }
    setLine({ tone: 'error', text: refusalOf(result).form });
  };

  return (
    <div className="business-details giving-route">
      <p>{card.line}</p>
      <p className="tm-hint">{COPY.setByTipme}</p>
      {card.account && (
        <p data-testid="giving-route-account">{card.account.text}</p>
      )}
      {card.account?.action && (
        <div className="giving-actions">
          <Button
            variant={
              card.account.action === 'check_again' ? 'secondary' : 'continue'
            }
            disabled={busy}
            onClick={() => void act(card.account!.action!)}
          >
            {BUTTON[card.account.action]}
          </Button>
        </div>
      )}
      <StateLine tone={line.tone}>{line.text}</StateLine>
    </div>
  );
}
