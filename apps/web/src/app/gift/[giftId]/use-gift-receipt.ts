'use client';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useParams } from 'next/navigation';
import type { GiftReceipt } from '@tipme/contracts';
import { GIFT_FINAL } from '@/components/giving/gift-receipt-card';
import { useOnline } from '@/components/use-online';
import { giftReceipt } from '@/lib/api-client';
import { onReconnect } from '@/lib/connection';
import { currentGiftToken, giftTokenKey } from '@/lib/giving/pending-gift';
import { nextCheckDelay } from '@/lib/status-polling';

// TipMe Giving, Task 12: the giver's receipt, polled like a tip's. The page only ever shows what the
// API reports: it is "checking" until the server has read the payment back, whatever the address or
// the way the giver arrived (§8). Shared by today's page and the poster Gift receipt (the Giving
// board's G7), moved out of gift-status-view.tsx unchanged.

export type Screen =
  | { kind: 'loading' }
  | { kind: 'incomplete' }
  | { kind: 'not-found' }
  | { kind: 'gift'; receipt: GiftReceipt };

const noSubscription = () => () => undefined;

export function useGiftReceipt() {
  const { giftId } = useParams<{ giftId: string }>();
  // undefined while rendering on the server (loading), null when the link has no token.
  const token = useSyncExternalStore(
    noSubscription,
    () => {
      try {
        return currentGiftToken(giftId, location.hash, sessionStorage);
      } catch {
        return currentGiftToken(giftId, location.hash, undefined);
      }
    },
    () => undefined,
  );
  const [result, setResult] = useState<Screen>({ kind: 'loading' });
  // Online but the API didn't answer; told apart from the browser being offline.
  const [noAnswer, setNoAnswer] = useState(false);
  const online = useOnline();
  const [stopped, setStopped] = useState(false);
  const [round, setRound] = useState(0);
  const [copied, setCopied] = useState(false);
  const screen: Screen = token === null ? { kind: 'incomplete' } : result;

  // Keep the token for this tab, then take it out of the address bar (and history).
  useEffect(() => {
    if (!token || !location.hash) return;
    try {
      sessionStorage.setItem(giftTokenKey(giftId), token);
      history.replaceState(null, '', location.pathname);
    } catch {
      // Without session storage the fragment stays: it is the only copy of the token.
    }
  }, [giftId, token]);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const started = Date.now();
    let next = 0;
    const poll = async (attempt: number) => {
      timer = undefined;
      const answer = await giftReceipt(giftId, token);
      if (cancelled) return;
      if (answer.ok) {
        setNoAnswer(false);
        setResult({ kind: 'gift', receipt: answer.data });
        if (GIFT_FINAL.has(answer.data.status)) return;
      } else if (answer.status === 404) {
        setResult({ kind: 'not-found' });
        return;
      } else {
        setNoAnswer(true);
      }
      const delay = nextCheckDelay(attempt, Date.now() - started);
      if (delay === null) {
        setStopped(true);
        return;
      }
      next = attempt + 1;
      timer = setTimeout(() => void poll(next), delay);
    };
    // Back online: check at once instead of waiting out the timer.
    let disarm = () => {};
    const arm = () => {
      disarm = onReconnect(window, () => {
        arm();
        if (timer === undefined) return;
        clearTimeout(timer);
        timer = undefined;
        void poll(next);
      });
    };
    arm();
    void poll(0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      disarm();
    };
  }, [giftId, token, round]);

  const copyReceipt = async () => {
    if (!token) return;
    try {
      await navigator.clipboard.writeText(
        `${location.origin}/gift/${giftId}#t=${token}`,
      );
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  const checkAgain = () => {
    setStopped(false);
    setRound((n) => n + 1);
  };

  return {
    screen,
    noAnswer,
    online,
    stopped,
    copied,
    copyReceipt,
    checkAgain,
  };
}
