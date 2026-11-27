'use client';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import type { GiftReceipt } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { ActionLink, Button, Card, Skeleton, Slip } from '@tipme/ui';
import { BusinessLogoTile } from '@/components/business/business-logo-tile';
import {
  GIFT_FINAL,
  GiftReceiptCard,
} from '@/components/giving/gift-receipt-card';
import { Money } from '@/components/money';
import { useOnline } from '@/components/use-online';
import { giftReceipt } from '@/lib/api-client';
import { API_ORIGIN } from '@/lib/avatar-source';
import { onReconnect } from '@/lib/connection';
import { CONNECTION_COPY } from '@/lib/connection-copy';
import { givingImageSource } from '@/lib/giving/giving-look-css';
import { currentGiftToken, giftTokenKey } from '@/lib/giving/pending-gift';
import { dateTimeOf } from '@/lib/lagos-time';
import { nextCheckDelay } from '@/lib/status-polling';

// TipMe Giving, Task 12: the giver's receipt, polled like a tip's. The page only ever shows what the
// API reports: it is "checking" until the server has read the payment back, whatever the address or
// the way the giver arrived (§8). Standard TipMe look, header the logo alone.

type Screen =
  | { kind: 'loading' }
  | { kind: 'incomplete' }
  | { kind: 'not-found' }
  | { kind: 'gift'; receipt: GiftReceipt };

const noSubscription = () => () => undefined;

export function GiftStatusView() {
  const copy = GIVING_COPY.receipt;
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

  if (screen.kind === 'loading' && (noAnswer || stopped))
    return (
      <Card className="gift-receipt__plain">
        <h1>{copy.noAnswerTitle}</h1>
        <p>{copy.noAnswerHelp}</p>
        <div className="gift-receipt__actions">
          <Button onClick={checkAgain}>{copy.checkAgain}</Button>
        </div>
      </Card>
    );
  if (screen.kind === 'loading') return <Skeleton label={copy.loadingLabel} />;
  if (screen.kind === 'incomplete')
    return (
      <Card className="gift-receipt__plain">
        <h1>{copy.incompleteTitle}</h1>
        <p>{copy.incompleteHelp}</p>
        <Link href="/">{GIVING_COPY.page.goToTipMe}</Link>
      </Card>
    );
  if (screen.kind === 'not-found')
    return (
      <Card className="gift-receipt__plain">
        <h1>{copy.notFoundTitle}</h1>
        <p>{copy.notFoundHelp}</p>
        <Link href="/">{GIVING_COPY.page.goToTipMe}</Link>
      </Card>
    );

  const { receipt } = screen;
  const final = GIFT_FINAL.has(receipt.status);
  return (
    <GiftReceiptCard
      receipt={receipt}
      amount={<Money minor={receipt.amountMinor} />}
      date={dateTimeOf(receipt.createdAt)}
      logo={
        <BusinessLogoTile
          name={receipt.organisation.name}
          src={givingImageSource(receipt.organisation.logoPath, API_ORIGIN)}
          className="gift-receipt__logo"
        />
      }
    >
      {(noAnswer || (!online && !final)) && (
        <Slip tone="error" title="Connection lost">
          {online
            ? CONNECTION_COPY.receiptNoAnswer
            : CONNECTION_COPY.receiptOffline}
        </Slip>
      )}
      {stopped && !final && (
        <div className="gift-receipt__actions">
          <p>{copy.stillChecking}</p>
          <Button variant="secondary" onClick={checkAgain}>
            {copy.checkAgain}
          </Button>
        </div>
      )}
      <div className="gift-receipt__actions">
        {receipt.status === 'failed' && (
          <ActionLink
            variant="continue"
            href={`/give/${receipt.organisation.slug}`}
          >
            {copy.giveAgain(receipt.organisation.name)}
          </ActionLink>
        )}
        <Button variant="secondary" onClick={() => void copyReceipt()}>
          {copied ? copy.linkCopied : copy.copyLink}
        </Button>
        <p className="gift-receipt__keep">{copy.keepLink}</p>
      </div>
    </GiftReceiptCard>
  );
}
