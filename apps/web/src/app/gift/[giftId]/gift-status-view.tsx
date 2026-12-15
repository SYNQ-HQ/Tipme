'use client';
import Link from 'next/link';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { ActionLink, Button, Card, Skeleton, Slip } from '@tipme/ui';
import { BusinessLogoTile } from '@/components/business/business-logo-tile';
import {
  GIFT_FINAL,
  GiftReceiptCard,
} from '@/components/giving/gift-receipt-card';
import { Money } from '@/components/money';
import { API_ORIGIN } from '@/lib/avatar-source';
import { CONNECTION_COPY } from '@/lib/connection-copy';
import { givingImageSource } from '@/lib/giving/giving-look-css';
import { dateTimeOf } from '@/lib/lagos-time';
import { useGiftReceipt } from './use-gift-receipt';

// TipMe Giving, Task 12: the giver's receipt, polled like a tip's. The page only ever shows what the
// API reports: it is "checking" until the server has read the payment back, whatever the address or
// the way the giver arrived (§8). Standard TipMe look, header the logo alone. The token, the polling
// and the copy link are the shared hook's (use-gift-receipt.ts, moved out of this file unchanged).

export function GiftStatusView() {
  const copy = GIVING_COPY.receipt;
  const { screen, noAnswer, online, stopped, copied, copyReceipt, checkAgain } =
    useGiftReceipt();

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
