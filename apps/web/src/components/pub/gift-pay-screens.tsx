'use client';
/* eslint-disable @next/next/no-html-link-for-pages -- leaving the payment page is always a full load */
import type { MouseEvent, ReactNode } from 'react';
import { useGiftPayPage } from '@/app/pay/[tipId]/use-pay';
import { BANK, CARD } from '@/app/pay/[tipId]/pay-pieces';
import { HeartButton } from '@/components/dashboard-redesign/heart-button';
import { Money } from '@/components/money';
import { useGiftLook } from '@/components/tip-receipt-poster/use-receipt-look';
import { API_ORIGIN } from '@/lib/avatar-source';
import { formatNaira } from '@/lib/demo-amount';
import {
  giftReceiptLink,
  giftReceiptPath,
  giftSource,
  giftTokenHere,
  withGiftToken,
  type GiftPay,
} from '@/lib/giving/gift-pay';
import { givingImageSource } from '@/lib/giving/giving-look-css';
import type { PayFlow, PayState } from '@/lib/pay/pay-flow';
import {
  Lost,
  PayButton,
  Paying,
  PayScreensLoading,
  Transfer,
} from './pay-parts';
import { PubCarry } from './pub-carry';
import { PubOrg } from './pub-org';
import { pubButton } from './pub-parts';
import { PubQuiet } from './pub-quiet';

// Paying a gift on TipMe's own page (batch 17, approved on the review board, 28 Dec 2026), behind the
// own_checkout_gifts switch, in the organisation's own style. The rules and the partner's frames are
// the tips' payment page's (lib/pay/pay-flow.ts, pay-parts.tsx); the words are the board's.

type Props = {
  flow: PayFlow<GiftPay>;
  state: PayState<GiftPay>;
  giftId: string;
};

/** A longer name is said once, and not again in the way back under it. */
const LONG_NAME = 24;
const backTo = (name: string) =>
  `Back to ${name.length > LONG_NAME ? 'their page' : `${name}’s page`}`;
const givePage = (view: GiftPay) => `/give/${view.organisation.slug}`;
const logoOf = (view: GiftPay) =>
  givingImageSource(view.organisation.logoPath, API_ORIGIN);
const orgOf = (view: GiftPay) => (
  <PubOrg name={view.organisation.name} src={logoOf(view)} />
);

export function GiftPayScreens() {
  const { giftId, root, flow, state } = useGiftPayPage<GiftPay>(giftSource);
  const { stage, view } = state;
  const slug = view?.organisation.slug ?? null;
  const asked = useGiftLook(slug);
  const look = slug ? asked : null;
  // The page waits for its look (a moment at most): the partner's boxes take their colours from it.
  if (!flow || stage === 'loading' || look === 'pending')
    return <PayScreensLoading />;
  let screen: ReactNode;
  switch (stage) {
    case 'form':
    case 'working':
    case 'step':
    case 'getting':
    case 'lost':
    case 'transfer':
    case 'sent':
    case 'ask':
      screen = view && <OnCard {...{ flow, state, view, giftId }} />;
      break;
    default:
      screen = <Around {...{ flow, state, giftId }} />;
  }
  return (
    <>
      {look && <style>{look.css}</style>}
      <div
        className="pub-pay"
        ref={root}
        data-pay={stage}
        data-look={look?.style ?? 'lilac'}
      >
        {screen}
      </div>
    </>
  );
}

function Carry({
  view,
  from,
  still,
}: {
  view: GiftPay;
  from: string;
  still: boolean;
}) {
  return (
    <PubCarry
      still={still}
      from={from}
      amountMinor={view.amountMinor}
      name={view.organisation.name}
      face={orgOf(view)}
    />
  );
}

/** The stages about paying: who and what it is for, and the card with the amount. */
function OnCard({ flow, state, view, giftId }: Props & { view: GiftPay }) {
  const { stage } = state;
  const { organisation, category, branch } = view;
  let inner: ReactNode;
  if (stage === 'lost') inner = <Lost {...{ flow, state }} />;
  else if (stage === 'transfer' || stage === 'sent' || stage === 'ask')
    inner = (
      <Transfer
        {...{ flow, state, view }}
        words={{
          carry: <Carry still view={view} from={BANK} />,
          receiptLink: () => giftReceiptLink(giftId),
        }}
      />
    );
  else
    inner = (
      <Paying
        {...{ flow, state, view }}
        words={{
          declined: 'Your gift wasn’t sent.',
          ownEmail:
            'Our payment partner needs it. It’s the one you gave for your receipt.',
          onlyBank: <h2 className="pub-pay__say">Pay by bank transfer</h2>,
        }}
      />
    );
  return (
    <div className="pub-two pub-two--mid">
      <div>
        <div className="pub-mini">
          {orgOf(view)}
          <p>
            <small>You’re giving to </small>
            <b>{organisation.name}</b>
          </p>
        </div>
        <p className="pub-pay__for">
          For {category}
          {branch && `, ${branch}`}
        </p>
        {/* The way back is not offered while money may be moving. */}
        {stage === 'form' && (
          <p className="pub-pay__back">
            <a className="pub-link" href={givePage(view)} rel="noreferrer">
              {backTo(organisation.name)}
            </a>
          </p>
        )}
      </div>
      <section className="pub-card" aria-labelledby="pay-title">
        <h1 id="pay-title" className="sr-only" tabIndex={-1} data-pay-heading>
          Pay your gift
        </h1>
        <p
          className="pub-amount"
          data-long={formatNaira(view.totalMinor).length > 8 || undefined}
        >
          <Money minor={view.totalMinor} />
        </p>
        {inner}
      </section>
    </div>
  );
}

/** The screens away from the card. No face where the payment failed, or where someone is stopped. */
function Around({ flow, state, giftId }: Props) {
  const { stage, view, long, method } = state;
  const receipt = (label: string) => (
    <a
      className={pubButton('go')}
      href={giftReceiptPath(giftId)}
      onClick={(event: MouseEvent<HTMLAnchorElement>) => {
        // Where this browser keeps nothing, the link carries the receipt's token in its fragment.
        const token = giftTokenHere(giftId);
        if (token)
          event.currentTarget.href = withGiftToken(
            giftReceiptPath(giftId),
            giftId,
            token,
          );
      }}
    >
      {label}
    </a>
  );
  const toPage = (label: string, kind: 'go' | 'plain' = 'go') =>
    view && (
      <a className={pubButton(kind)} href={givePage(view)} rel="noreferrer">
        {label}
      </a>
    );
  const retry = (
    <PayButton go onPress={flow.retry}>
      Try again
    </PayButton>
  );
  const carry = (still = false) =>
    view && (
      <Carry view={view} still={still} from={method === 'card' ? CARD : BANK} />
    );
  const gift = view && (
    <div className="pub-mini pub-mini--in">
      {orgOf(view)}
      <p>
        <b>
          <Money minor={view.amountMinor} /> to {view.organisation.name}
        </b>
      </p>
    </div>
  );
  const heart = (mood: 'glad' | 'wonder') => (
    <div className="pub-one__heart">
      <HeartButton mood={mood} />
    </div>
  );
  switch (stage) {
    case 'confirming':
      return (
        <PubQuiet
          heart={carry(long)}
          title={long ? 'Still confirming your gift' : 'Confirming your gift'}
          actions={long && receipt('Go to your receipt')}
        >
          {long
            ? 'Our payment partner is taking longer than usual. You don’t need to give again. Your receipt updates by itself.'
            : 'Your receipt opens by itself. You don’t need to give again.'}
        </PubQuiet>
      );
    case 'expired':
      return (
        <PubQuiet
          title="These account details have expired"
          after={gift}
          actions={
            <>
              {receipt('See your receipt')}
              {toPage('Start a new gift', 'plain')}
            </>
          }
        >
          Don’t send money to them now. If you’ve already sent it, don’t give
          again. Keep your receipt link, and contact TipMe if the receipt
          doesn’t update.
        </PubQuiet>
      );
    case 'fallback':
      return (
        <PubQuiet
          heart={carry()}
          title="Taking you to our payment partner"
          actions={<PayButton go busy="Taking you there" />}
        >
          The payment form didn’t load here, so you’ll pay on their secure page
          instead. It’s the same gift and the same amount.
        </PubQuiet>
      );
    case 'hold':
      return (
        <PubQuiet
          title="Gifts can’t be taken right now"
          after={gift}
          actions={
            <>
              {retry}
              {toPage('Back to their page', 'plain')}
            </>
          }
        >
          No money was taken. Please try again later.
        </PubQuiet>
      );
    case 'closed':
      return (
        <PubQuiet
          title={`${view?.organisation.name ?? 'This organisation'} isn’t taking gifts now`}
          after={gift}
          actions={toPage('Back to their page')}
        >
          It changed after you started. No money was taken.
        </PubQuiet>
      );
    case 'old':
      return (
        <PubQuiet
          title="This gift can’t be paid any more"
          after={gift}
          actions={toPage('Start a new gift')}
        >
          Too much time has passed since you started it. No money was taken.
        </PubQuiet>
      );
    case 'paid':
      return (
        <PubQuiet
          heart={heart('glad')}
          title="You’ve already paid this gift"
          after={gift}
          actions={receipt('See your receipt')}
        >
          There’s nothing more to pay.
        </PubQuiet>
      );
    case 'key':
      return (
        <PubQuiet
          heart={heart('wonder')}
          title="We can’t open this payment here"
          actions={
            <a className={pubButton('go')} href="/">
              Go to TipMe
            </a>
          }
        >
          Payment pages only open in the tab where the gift was started. Go back
          to that tab, or start a new gift.
        </PubQuiet>
      );
    // `unopened` too: asking again opens the same payment (one key), so it is safe to.
    default:
      return (
        <PubQuiet
          title="We couldn’t load this payment"
          after={gift}
          actions={retry}
        >
          Check your connection, then try again. Nothing was started just now.
        </PubQuiet>
      );
  }
}
