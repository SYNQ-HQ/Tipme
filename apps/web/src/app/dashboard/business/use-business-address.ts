'use client';
import { useSearchParams } from 'next/navigation';
import { useCallback, useState, useSyncExternalStore } from 'react';
import { PLAN_HASH } from '@/lib/business/pro-api';

const watchHash = (changed: () => void) => {
  window.addEventListener('hashchange', changed);
  window.addEventListener('popstate', changed);
  return () => {
    window.removeEventListener('hashchange', changed);
    window.removeEventListener('popstate', changed);
  };
};

/**
 * What the Business page's address asks for: a business (`?business=`), and its plan (`#plan`, where
 * the checkout, the mails and the bell lead). The address is the only record of the business chosen,
 * so a reload, Back and a copied link all agree with the screen.
 */
export function useBusinessAddress() {
  // A move by the app's own links fires no hashchange. It gives a new set of search params, even when
  // only the hash changed, so this draws again; and since the hash is read by a new function each
  // time, React reads it once more after the address has moved.
  const asked = useSearchParams().get('business');
  const hash = useSyncExternalStore(
    watchHash,
    () => window.location.hash,
    () => '',
  );
  // "Skip to content" goes to #main on whichever screen is open: it never closes the plan.
  const [wasPlan, setWasPlan] = useState(false);
  const plan = hash === PLAN_HASH || (hash === '#main' && wasPlan);
  if (plan !== wasPlan) setWasPlan(plan);

  const choose = useCallback((businessId: string) => {
    const url = new URL(window.location.href);
    url.searchParams.set('business', businessId);
    window.history.replaceState(null, '', url);
  }, []);
  return { asked, plan, choose };
}
