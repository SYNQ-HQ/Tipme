'use client';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useParams } from 'next/navigation';
import type { TipStatusView } from '@tipme/contracts';
import { tipStatus } from '@/lib/api-client';
import { readPendingTip, statusTokenKey } from '@/lib/pending-tip';
import { startReceiptLoop } from '@/lib/receipt-loop';
import { followTip } from '@/lib/tip-live';
import type { LiveStatus } from '@/lib/live-client';
import { forgetSupporterKeys } from '@/lib/supporter-keys';
import { onReconnect } from '@/lib/connection';
import { useOnline } from '@/components/use-online';
import { postTipmePaid } from '@/lib/embed/tipme-paid';
import {
  forgetMyTips,
  recognitionMessage,
  rememberTip,
} from '@/lib/recognition';

// The supporter's receipt at /tip/<tipId>: the token, the checks (polling, or the tip's stream when
// the API says live updates are on), the reconnect check, "Check again", the opt-in celebration, the
// copy link and "Forget my tips". Shared by today's view (status-view.tsx) and the poster receipt
// (the public board's R1, 16 Dec 2026), moved out of status-view.tsx unchanged, so both show only
// what the API reports.

export type Screen =
  | { kind: 'loading' }
  | { kind: 'incomplete' }
  | { kind: 'not-found' }
  | { kind: 'tip'; view: TipStatusView };

export const FINAL = new Set(['paid', 'declined', 'cancelled']);

/** The receipt token: from the #t= fragment, else from this tab's session. Null when absent. */
function currentToken(tipId: string): string | null {
  const fromHash = new URLSearchParams(location.hash.slice(1)).get('t');
  if (fromHash) return fromHash;
  try {
    return sessionStorage.getItem(statusTokenKey(tipId));
  } catch {
    return null;
  }
}
const noSubscription = () => () => undefined;

export function useTipReceipt() {
  const { tipId } = useParams<{ tipId: string }>();
  // undefined while rendering on the server (loading), null when the link has no token.
  const token = useSyncExternalStore(
    noSubscription,
    () => currentToken(tipId),
    () => undefined,
  );
  const [result, setResult] = useState<Screen>({ kind: 'loading' });
  // Online but the API didn't answer; told apart from the browser being offline (Task 16).
  const [noAnswer, setNoAnswer] = useState(false);
  const online = useOnline();
  const [stopped, setStopped] = useState(false);
  const [round, setRound] = useState(0);
  // How the receipt's stream is doing ('idle' without one): tests read it from data-live.
  const [live, setLive] = useState<LiveStatus>('idle');
  const [celebration, setCelebration] = useState<string | null>(null);
  const [forgotten, setForgotten] = useState(false);
  const [copied, setCopied] = useState(false);
  const celebrated = useRef(false);
  const screen: Screen = token === null ? { kind: 'incomplete' } : result;

  // Keep the token for this tab, then take it out of the address bar (and history).
  useEffect(() => {
    if (!token || !location.hash) return;
    try {
      sessionStorage.setItem(statusTokenKey(tipId), token);
      history.replaceState(null, '', location.pathname);
    } catch {
      // Without session storage the fragment stays: it is the only copy of the token.
    }
  }, [tipId, token]);

  // Celebrate once, only for a verified paid tip, only if the supporter opted in on this device.
  const celebrate = (view: TipStatusView) => {
    if (celebrated.current) return;
    celebrated.current = true;
    let pending: ReturnType<typeof readPendingTip> = {
      optIn: false,
      handle: null,
      business: null,
    };
    try {
      pending = readPendingTip(sessionStorage, tipId);
    } catch {
      // No session storage: no opt-in to honour.
    }
    if (!pending.optIn) return;
    let storage: Storage | undefined;
    try {
      storage = localStorage;
    } catch {
      storage = undefined;
    }
    const totals = rememberTip(storage, {
      id: tipId,
      handle: view.recipient.handle,
      at: view.completedAt ?? new Date().toISOString(),
      // Made at a business: the next visit there offers this person first (M8).
      ...(pending.business ? { business: pending.business } : {}),
    });
    setCelebration(recognitionMessage(totals));
  };

  useEffect(() => {
    if (!token) return;
    // One round of checks (src/lib/receipt-loop.ts): polling as before, or following the tip's
    // stream when the API says live updates are on.
    let active = true;
    const loop = startReceiptLoop({
      read: async () => {
        const result = await tipStatus(tipId, token);
        // Left the page meanwhile: show nothing (the loop has stopped and ignores this).
        if (!active) return { kind: 'failed' };
        if (result.ok) {
          setNoAnswer(false);
          setResult({ kind: 'tip', view: result.data });
          if (result.data.state === 'paid') celebrate(result.data);
          return {
            kind: 'ok',
            final: FINAL.has(result.data.state),
            live: result.data.live === true,
          };
        }
        if (result.status === 404) {
          setResult({ kind: 'not-found' });
          return { kind: 'not_found' };
        }
        setNoAnswer(true);
        return { kind: 'failed' };
      },
      follow: ({ onChange, onStatus }) =>
        followTip({ tipId, token, onChange, onStatus }),
      setTimeout: (fn, ms) => window.setTimeout(fn, ms),
      clearTimeout: (timer) => window.clearTimeout(timer as number),
      now: () => Date.now(),
      onLive: setLive,
      onGiveUp: () => setStopped(true),
    });
    // Back online: check at once instead of waiting out the timer.
    let disarm = () => {};
    const arm = () => {
      disarm = onReconnect(window, () => {
        arm();
        loop.reconnected();
      });
    };
    arm();
    return () => {
      active = false;
      loop.stop();
      disarm();
    };
    // celebrate only reads refs and storage; polling restarts on the token or "Check again".
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tipId, token, round]);

  // Public API step 7: a tip made through a tip button tells the page that opened it, once the API
  // says it is paid (postTipmePaid keeps it to once per tip). Here, so both receipts send it.
  const shown = screen.kind === 'tip' ? screen.view : null;
  useEffect(() => {
    if (shown) postTipmePaid(shown);
  }, [shown]);

  const copyReceipt = async () => {
    if (!token) return;
    try {
      await navigator.clipboard.writeText(
        `${location.origin}/tip/${tipId}#t=${token}`,
      );
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  const forget = () => {
    try {
      forgetMyTips(localStorage);
      // Only this browser's copy: a recipient keeps seeing past tips grouped until the supporter
      // uses "Stop {name} recognising me".
      forgetSupporterKeys(localStorage);
    } catch {
      // Nothing stored.
    }
    setCelebration(null);
    setForgotten(true);
  };

  const checkAgain = () => {
    setStopped(false);
    setRound((n) => n + 1);
  };
  return {
    tipId,
    token,
    screen,
    noAnswer,
    online,
    stopped,
    live,
    celebration,
    forgotten,
    copied,
    copyReceipt,
    forget,
    checkAgain,
  };
}
