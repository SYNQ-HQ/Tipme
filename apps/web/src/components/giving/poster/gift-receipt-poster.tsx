'use client';
import type { CSSProperties, ReactNode } from 'react';
import Link from 'next/link';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { useGiftReceipt } from '@/app/gift/[giftId]/use-gift-receipt';
import { GIFT_FINAL } from '@/components/giving/gift-receipt-card';
import { Sticker } from '@/components/landing/sticker';
import { API_ORIGIN } from '@/lib/avatar-source';
import { CONNECTION_COPY } from '@/lib/connection-copy';
import { givingImageSource } from '@/lib/giving/giving-look-css';
import { dateTimeOf } from '@/lib/lagos-time';
import {
  giverReceiptView,
  receiptConnectionLost,
} from '@/lib/poster-giving-receipt';
import { GiftReceiptPaper } from './gift-receipt-paper';
import { Say, Star } from './give-poster-frame';

// The poster giver's receipt behind the dashboard_poster switch (the Giving board's G7, approved 15
// Dec 2026: L1 calm, the receipt on paper, on the base scene, light or dark as the device is). Public:
// the logo-only frame around it is give-poster-frame.tsx. Presentation only: the token, the polling,
// the reconnect check, "Check again" and the copy link are today's (useGiftReceipt, moved out of
// gift-status-view.tsx unchanged), and so is every word. Styles: give-poster.css (.gvp) for the page,
// gift-receipt-paper.css (.gkp) for the paper.

const COPY = GIVING_COPY.receipt;

/** The board's slip icons (giving1.js GI.warn, the reference's clock). Decoration. */
const WARN =
  'M12 9v4M12 17h.01M10.3 3.9L2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z';
const CLOCK = 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2';
/** The board's copy icon (the reference's P.copy). */
const COPY_ICON = 'M9 9h11v11H9zM5 15H4V4h11v1';

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={d} />
    </svg>
  );
}

/** A notice on paper (board .gslip): "Connection lost" in red, "taking longer" in amber. */
function ReceiptSlip({
  tone,
  title,
  children,
  actions,
  className,
}: {
  tone: 'error' | 'waiting';
  title?: string;
  children: ReactNode;
  actions?: ReactNode;
  className: string;
}) {
  return (
    // Today's error slip (Slip tone="error") is role="alert", so losing the
    // connection is still announced; the waiting slip stays a plain block, as today.
    <div
      className={`gvr-slip gvr-slip--${tone} gvp-in ${className}`}
      role={tone === 'error' ? 'alert' : undefined}
    >
      <span className="gvr-slip__ic">
        <Icon d={tone === 'error' ? WARN : CLOCK} />
      </span>
      <div className="gvr-slip__txt">
        {title && <b>{title}</b>}
        <span>{children}</span>
        {actions && <div className="gvr-slip__btns">{actions}</div>}
      </div>
    </div>
  );
}

/** A screen with no receipt to show (board hd): the chip, the heading, the sentence, the action. */
function Head({
  chip,
  title,
  say,
  phrase,
  children,
}: {
  chip: string;
  title: string;
  say: string;
  phrase: string;
  children: ReactNode;
}) {
  return (
    <section className="gvp-hd" data-gift-receipt="head">
      <span className="gvp-spec gvp-in">
        <Star />
        {chip}
      </span>
      <h1 className="gvp-hi gvp-in">{title}</h1>
      <Say text={say} phrase={phrase} />
      <div className="gvp-acts gvp-in">{children}</div>
    </section>
  );
}

/** Loading the receipt (board g.skeleton, six rows): said once to a screen reader. */
export function GiftReceiptPosterLoading() {
  return (
    <div className="gvr-wait gvp-in" data-gift-receipt="loading">
      <div role="status" aria-label={COPY.loadingLabel}>
        <span className="gvr-sr">{COPY.loadingLabel}</span>
        {[0, 1, 2, 3, 4, 5].map((row) => (
          <div className="gvr-wait__row" key={row} aria-hidden="true">
            <span
              className="gvr-sk"
              style={{ width: `${40 + ((row * 17) % 45)}%` } as CSSProperties}
            />
            <span className="gvr-sk gvr-sk--end" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** The giver's receipt, in each of today's states. */
export function GiftReceiptPoster() {
  const { screen, noAnswer, online, stopped, copied, copyReceipt, checkAgain } =
    useGiftReceipt();
  const view = giverReceiptView(screen.kind, noAnswer, stopped);

  if (view === 'unreachable')
    return (
      <Head
        chip={COPY.pageTitle}
        title={COPY.noAnswerTitle}
        say={COPY.noAnswerHelp}
        phrase="nothing changes"
      >
        <button type="button" className="gvp-pill" onClick={checkAgain}>
          {COPY.checkAgain}
        </button>
      </Head>
    );
  if (view === 'loading') return <GiftReceiptPosterLoading />;
  if (view === 'incomplete')
    return (
      <Head
        chip={COPY.pageTitle}
        title={COPY.incompleteTitle}
        say={COPY.incompleteHelp}
        phrase="full receipt link"
      >
        <Link className="gvp-pill" href="/">
          {GIVING_COPY.page.goToTipMe}
        </Link>
      </Head>
    );
  if (screen.kind !== 'gift')
    // Not found (board g.lost): today's words as the chip, the giant "Lost." and the way home.
    return (
      <section className="gvp-hd" data-gift-receipt="not-found">
        <Sticker
          kind="heart"
          className="gvp-stk"
          style={{ top: '6%', right: '4%', '--sr': '-16deg' } as CSSProperties}
        />
        <h1 className="gvp-spec gvp-in">
          <Star />
          {COPY.notFoundTitle}
        </h1>
        <div className="gvp-word gvp-in gvp-in--l" aria-hidden="true">
          Lost.
        </div>
        <Say text={COPY.notFoundHelp} phrase="incomplete or mistyped" />
        <div className="gvp-acts gvp-in">
          <Link className="gvp-pill" href="/">
            {GIVING_COPY.page.goToTipMe}
          </Link>
        </div>
      </section>
    );

  const { receipt } = screen;
  const final = GIFT_FINAL.has(receipt.status);
  return (
    <div className="gvr" data-gift-receipt="gift">
      {receiptConnectionLost(noAnswer, online, final) && (
        <ReceiptSlip tone="error" title="Connection lost" className="gvr-conn">
          {online
            ? CONNECTION_COPY.receiptNoAnswer
            : CONNECTION_COPY.receiptOffline}
        </ReceiptSlip>
      )}
      <GiftReceiptPaper
        receipt={receipt}
        date={dateTimeOf(receipt.createdAt)}
        logoSrc={givingImageSource(receipt.organisation.logoPath, API_ORIGIN)}
      >
        {receipt.status === 'failed' && (
          <Link
            className="gkp-give"
            href={`/give/${receipt.organisation.slug}`}
          >
            {COPY.giveAgain(receipt.organisation.name)}
          </Link>
        )}
        <div className="gkp-btns">
          <button
            type="button"
            className="gkp-pill"
            onClick={() => void copyReceipt()}
          >
            <Icon d={COPY_ICON} />
            {copied ? COPY.linkCopied : COPY.copyLink}
          </button>
        </div>
        <p className="gkp-hint">{COPY.keepLink}</p>
      </GiftReceiptPaper>
      {stopped && !final && (
        <ReceiptSlip
          tone="waiting"
          className="gvr-slow"
          actions={
            <button type="button" className="gvr-ghost" onClick={checkAgain}>
              {COPY.checkAgain}
            </button>
          }
        >
          {COPY.stillChecking}
        </ReceiptSlip>
      )}
    </div>
  );
}
