'use client';
import { useEffect, useRef, useState } from 'react';
import type {
  GivingOrganisationDetail,
  GivingRouteView,
} from '@tipme/contracts';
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
 * only TipMe can change, and the organisation's own account with its one next step. Shared by
 * today's section and the poster's (the Giving board's G14), moved out of giving-route-section.tsx
 * unchanged: the read (or, back from the account's set-up page, one refresh), the owner's set-up
 * and continue, and Check again.
 */
export function useGivingRoute(organisation: GivingOrganisationDetail) {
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

  /** After a failed read: a fresh read, not the return refresh's old answer. */
  const retry = () => {
    pending.current = null;
    setView(undefined);
    setLine({ tone: 'status', text: '' });
    setAttempt((n) => n + 1);
  };

  // Back from our payment partner's page may restore this page from the back/forward cache, still
  // busy (as use-plan.ts handles for Giving Pro): the buttons are ready again.
  useEffect(() => {
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) setBusy(false);
    };
    addEventListener('pageshow', restored);
    return () => removeEventListener('pageshow', restored);
  }, []);

  const card = view ? routeCard(view, organisation.role) : null;

  /** Answers how it stands now, when it was read again. */
  const act = async (
    action: RouteCardAction,
  ): Promise<GivingRouteView | null> => {
    if (busy) return null;
    setBusy(true);
    setLine({ tone: 'status', text: '' });
    if (action === 'check_again') {
      const result = await refreshDirectAccount(id);
      setBusy(false);
      if (result.ok) setView(result.data);
      else setLine({ tone: 'error', text: refusalOf(result).form });
      return result.ok ? result.data : null;
    }
    const result = await startDirectAccount(id);
    if (result.ok && result.data.onboardingUrl) {
      window.location.assign(result.data.onboardingUrl);
      return null;
    }
    setBusy(false);
    if (result.ok) {
      // No page to go to: the state it answered is the news.
      const refreshed = await refreshDirectAccount(id);
      if (refreshed.ok) setView(refreshed.data);
      return refreshed.ok ? refreshed.data : null;
    }
    setLine({ tone: 'error', text: refusalOf(result).form });
    return null;
  };

  return { view, card, line, busy, retry, act };
}
