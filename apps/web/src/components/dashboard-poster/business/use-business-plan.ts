'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { BusinessPro, ProPurchase } from '@tipme/contracts';
import { useLiveEvents, useLiveStatus } from '@/components/live/live-provider';
import {
  businessPurchaseMemory,
  loadBusinessPro,
  readBusinessPurchase,
  startBusinessPurchase,
  turnOffBusinessAutoRenew,
} from '@/lib/business/pro-api';
import {
  endedAs,
  keptOutcome,
  type FollowedPayment,
} from '@/lib/business/pro-plan';
import { createOnce, resetsBusyOnPageshow } from '@/lib/poster-pro';
import { startProConfirmLoop } from '@/lib/pro-confirm-loop';

/** The API says this on a confirmed month, a lapse and every other change to the business. */
const SIGNALS = ['business.changed'] as const;
const OPEN: ProPurchase['status'][] = ['PENDING', 'COLLECTING', 'UNKNOWN'];

/**
 * The reads and requests of Business → Plan, for one business (the screen is keyed by it). The plan
 * is `GET …/pro`; a payment, the one this tab sent to the checkout or any still open, is read back on
 * the same loop as personal Pro's (pro-confirm-loop) until the server has its answer. Nothing here
 * takes a return from the checkout for a payment.
 */
export function useBusinessPlan(businessId: string, manager: boolean) {
  const [pro, setPro] = useState<BusinessPro | null>(null);
  /** `off`: Business Pro is switched off here (404): there is no Plan screen. */
  const [read, setRead] = useState<'loading' | 'ready' | 'failed' | 'off'>(
    'loading',
  );
  /** How the followed payment ended, when it did not pay for the month. */
  const [outcome, setOutcome] = useState<FollowedPayment | null>(null);
  const [gaveUp, setGaveUp] = useState(false);
  /** A payment was confirmed, or the plan turned to Pro, while this screen was open. */
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const once = useRef(createOnce());
  const last = useRef<BusinessPro | null>(null);

  /** False when there was no answer: what is shown stays, and the payment's loop asks again. */
  const load = useCallback(async (): Promise<boolean> => {
    const result = await loadBusinessPro(businessId);
    if (!result.ok) {
      setRead((now) =>
        now === 'ready' ? now : result.status === 404 ? 'off' : 'failed',
      );
      return result.status === 404;
    }
    const before = last.current;
    last.current = result.data;
    if (before?.plan === 'free' && result.data.plan === 'pro')
      setConfirmed(true);
    setOutcome((shown) => keptOutcome(shown, before, result.data));
    setPro(result.data);
    setRead('ready');
    return true;
  }, [businessId]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- nothing is set before the await
    void load();
  }, [load]);

  // Back from the hosted checkout can show this page again from the cache: free the key, re-read.
  useEffect(() => {
    const onShow = (event: PageTransitionEvent) => {
      if (!resetsBusyOnPageshow(event)) return;
      once.current.leave();
      setBusy(false);
      void load();
    };
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, [load]);

  // The payment to follow: this tab's own, else one still open. Kept once found, so its end is read
  // even after the plan's read stops listing it.
  const [following, setFollowing] = useState<string | null>(null);
  const openId = pro?.openPurchase?.purchaseId ?? null;
  useEffect(() => {
    if (manager) return;
    const id = businessPurchaseMemory(businessId).returning() ?? openId;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- storage is read after mounting
    if (id) setFollowing(id);
  }, [businessId, manager, openId]);

  const [round, setRound] = useState(0);
  const connected = useLiveStatus() === 'connected';
  const connectedRef = useRef(connected);
  const loop = useRef<ReturnType<typeof startProConfirmLoop> | null>(null);
  useEffect(() => {
    connectedRef.current = connected;
    loop.current?.setConnected(connected);
  }, [connected]);
  useLiveEvents(SIGNALS, async () => {
    await Promise.all([load(), loop.current?.signal()]);
  });
  useEffect(() => {
    if (!following) return;
    const memory = businessPurchaseMemory(businessId);
    // This tab's own payment, or one opened after the saved card was refused: not the automatic charge.
    const byHand =
      memory.returning() === following ||
      last.current?.autoRenew.refused === true;
    let stopped = false;
    const running = startProConfirmLoop({
      read: async () => {
        const result = await readBusinessPurchase(businessId, following);
        if (stopped) return 'done';
        if (!result.ok && result.status !== 404) return 'failed';
        if (result.ok && OPEN.includes(result.data.status)) return 'open';
        // The payment has its answer and the plan must show it: not read, both are asked again.
        const shown = await load();
        if (stopped) return 'done';
        if (!shown) return 'failed';
        memory.forget();
        const status = result.ok ? result.data.status : null;
        setOutcome(
          endedAs(status, {
            byHand,
            refused: last.current?.autoRenew.refused === true,
          }),
        );
        if (status === 'PAID') setConfirmed(true);
        setFollowing(null);
        return 'done';
      },
      setTimeout: (fn, ms) => window.setTimeout(fn, ms),
      clearTimeout: (timer) => window.clearTimeout(timer as number),
      now: () => Date.now(),
      connected: connectedRef.current,
      onGiveUp: () => setGaveUp(true),
    });
    loop.current = running;
    return () => {
      stopped = true;
      running.stop();
      if (loop.current === running) loop.current = null;
    };
  }, [businessId, following, load, round]);

  /** Opens a month at the price that was shown and goes to the checkout. */
  const buy = useCallback(
    async (amountMinor: string, autoRenew: boolean): Promise<void> => {
      if (!once.current.enter()) return;
      setBusy(true);
      setProblem('');
      const result = await startBusinessPurchase(businessId, amountMinor, {
        autoRenew,
      });
      if (result.ok) return;
      once.current.leave();
      setBusy(false);
      setProblem(result.message);
      // A changed price, or the switch, the owner or another owner's payment: show what is true now.
      void load();
    },
    [businessId, load],
  );

  const stopRenewing = useCallback(async (): Promise<boolean> => {
    setBusy(true);
    const result = await turnOffBusinessAutoRenew(businessId);
    if (result.ok) await load();
    setBusy(false);
    return result.ok;
  }, [businessId, load]);

  return {
    pro,
    read,
    followed: following ? (gaveUp ? 'gave-up' : 'confirming') : outcome,
    /** Thanks are said only for this: the API's plan, and the API's word that the payment is in. */
    thanks: confirmed && pro?.plan === 'pro',
    thanked: useCallback(() => setConfirmed(false), []),
    busy,
    problem,
    clearProblem: useCallback(() => setProblem(''), []),
    retry: useCallback(() => {
      setRead('loading');
      void load();
    }, [load]),
    checkAgain: useCallback(() => {
      setGaveUp(false);
      setRound((n) => n + 1);
    }, []),
    buy,
    stopRenewing,
  };
}
