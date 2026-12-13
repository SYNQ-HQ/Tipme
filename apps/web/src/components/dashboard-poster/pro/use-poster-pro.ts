'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { MyPro, ProPurchase } from '@tipme/contracts';
import { useLiveEvents } from '@/components/live/live-provider';
import {
  readMyPro,
  readPrice,
  readPurchase,
  returningPurchase,
  startPurchase,
  turnOffAutoRenew,
  type PriceState,
} from '@/lib/pro-buy';
import { createOnce, resetsBusyOnPageshow, turnedPro } from '@/lib/poster-pro';

/** Re-read the plan on these (Settings does the same for a followed purchase). */
const PRO_SIGNALS = ['pro.changed', 'profile.changed'] as const;

/** How the purchase this tab sent to the checkout ended, if it did (Settings' FollowedSlip). */
export type ReturnedPurchase = 'confirming' | 'failed' | 'expired' | 'review';

const OPEN: ProPurchase['status'][] = ['PENDING', 'COLLECTING', 'UNKNOWN'];

/**
 * The reads and the one request of the poster Pro. Nothing is decided here that /pro's ProOffer and
 * Settings' plan do not decide: the price is `readPrice()` (the one staff set), the plan is
 * `GET /v1/me/pro`, a month is bought with `startPurchase()` (it goes to the hosted checkout and
 * back to Settings), and auto-renew is turned off with `turnOffAutoRenew()`. The screen only draws.
 */
export function usePosterPro() {
  const [price, setPrice] = useState<PriceState>({ kind: 'loading' });
  const [mine, setMine] = useState<MyPro | null>(null);
  const [mineFailed, setMineFailed] = useState(false);
  const [returned, setReturned] = useState<ReturnedPurchase | null>(null);
  const [justTurnedPro, setJustTurnedPro] = useState(false);
  const lastPlan = useRef<MyPro['plan'] | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const once = useRef(createOnce());

  // Back from the hosted checkout can show this page again from the cache: free the key.
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => {
      if (!resetsBusyOnPageshow(e)) return;
      once.current.leave();
      setBusy(false);
    };
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, []);

  const load = useCallback(async () => {
    const [priceRead, mineRead] = await Promise.all([readPrice(), readMyPro()]);
    setPrice(priceRead);
    if (mineRead.ok) {
      // "You're Pro." plays its moment only when the API's plan moves from Free to Pro while this
      // screen is open: never from a stored flag or a return from the checkout alone.
      if (turnedPro(lastPlan.current, mineRead.data.plan))
        setJustTurnedPro(true);
      lastPlan.current = mineRead.data.plan;
      setMine(mineRead.data);
      setMineFailed(false);
    } else setMineFailed(true);
    // A purchase this tab sent to the checkout: read only, never forgotten here (Settings follows it).
    const purchaseId = returningPurchase();
    if (!purchaseId) {
      setReturned(null);
      return;
    }
    const purchase = await readPurchase(purchaseId);
    if (!purchase.ok) {
      setReturned(null);
      return;
    }
    const status = purchase.data.status;
    if (OPEN.includes(status)) setReturned('confirming');
    else if (status === 'FAILED') setReturned('failed');
    else if (status === 'EXPIRED') setReturned('expired');
    else if (status === 'REVIEW') setReturned('review');
    else setReturned(null);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- nothing is set before the await
    void load();
  }, [load]);
  useLiveEvents(PRO_SIGNALS, load);

  /** Opens the purchase at the price that was shown and goes to the checkout (a no-op on failure). */
  const buy = useCallback(
    async (amountMinor: string): Promise<boolean> => {
      if (!once.current.enter()) return false;
      setBusy(true);
      setProblem('');
      const result = await startPurchase(amountMinor);
      if (result.ok) return true;
      once.current.leave();
      setBusy(false);
      setProblem(result.message);
      if (result.priceChanged) void load();
      return false;
    },
    [load],
  );

  const stopRenewing = useCallback(async (): Promise<boolean> => {
    setBusy(true);
    const result = await turnOffAutoRenew();
    setBusy(false);
    if (result.ok)
      setMine((now) =>
        now
          ? { ...now, autoRenew: { ...now.autoRenew, on: result.data.on } }
          : now,
      );
    return result.ok;
  }, []);

  return {
    price,
    mine,
    mineFailed,
    returned,
    justTurnedPro,
    clearTurnedPro: () => setJustTurnedPro(false),
    busy,
    problem,
    clearProblem: () => setProblem(''),
    load,
    buy,
    stopRenewing,
  };
}
