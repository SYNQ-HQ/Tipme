'use client';
import type { ReactNode } from 'react';
import { firstNameOf, type TipPaymentView } from '@tipme/contracts';
import { usePayPage } from '@/app/pay/[tipId]/use-pay';
import {
  BANK,
  CARD,
  ReceiptLink,
  backOf,
  receiptLinkOf,
} from '@/app/pay/[tipId]/pay-pieces';
import { CardFeeLine, PaidTotal, TipAmount } from '@/components/charged';
import { HeartButton } from '@/components/dashboard-redesign/heart-button';
import { Money } from '@/components/money';
import { useReceiptLook } from '@/components/tip-receipt-poster/use-receipt-look';
import { formatNaira } from '@/lib/demo-amount';
import { formatDollars } from '@/lib/dollars';
import type { PayFlow, PayState } from '@/lib/pay/pay-flow';
import { pendingBusinessOf } from '@/lib/pending-tip';
import {
  Lost,
  PayButton,
  Paying,
  PayScreensLoading,
  Transfer,
} from './pay-parts';
import { PubCarry, PubIcon } from './pub-carry';
import { PubFace } from './pub-face';
import { pubButton } from './pub-parts';
import { PubQuiet } from './pub-quiet';

// The redesigned payment page (approved on the review board, 25 Dec 2026), behind the
// public_redesign switch. Only the drawing is new: the payment, the partner's frames, the email
// and the receipt's token are today's (use-pay.ts, lib/pay/pay-flow.ts).

type Props = { flow: PayFlow; state: PayState };

export function PayScreens() {
  const { tipId, root, flow, state } = usePayPage({ waits: true });
  const { stage, view } = state;
  const handle = view?.recipient.handle ?? null;
  // The creator's page style, but for a tip made at a business: those pages are lilac.
  const asked = useReceiptLook(handle, !pendingBusinessOf(tipId), true);
  const look = handle ? asked : null;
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
      screen = view && <OnCard {...{ flow, state, view, tipId }} />;
      break;
    default:
      screen = <Around {...{ flow, state, tipId }} />;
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

/** The stages about paying: who it is for, and the card with the amount. */
function OnCard({
  flow,
  state,
  view,
  tipId,
}: Props & { view: TipPaymentView; tipId: string }) {
  const { stage } = state;
  const { recipient, appFee, returnHost, charge } = view;
  const figures = charge
    ? formatDollars(charge.totalMinor)
    : formatNaira(view.totalMinor);
  const back = backOf(view);
  let inner: ReactNode;
  if (stage === 'lost') inner = <Lost {...{ flow, state }} />;
  else if (stage === 'transfer' || stage === 'sent' || stage === 'ask')
    inner = (
      <Transfer
        {...{ flow, state, view }}
        words={{
          carry: (
            <PubCarry
              still
              from={BANK}
              amountMinor={view.amountMinor}
              name={recipient.displayName}
              src={recipient.avatarPath}
            />
          ),
          receiptLink: () => receiptLinkOf(tipId),
          // The name on the account may not be TipMe's or the person's: say whose it is.
          whose:
            'The account details come from our payment partner. Your tip is confirmed once they receive the money.',
        }}
      />
    );
  else
    inner = (
      <Paying
        {...{ flow, state, view }}
        words={{
          declined: 'Your tip wasn’t sent.',
          ownEmail: 'From your TipMe account.',
          onlyBank: (
            <p className="pub-pay__only">
              <PubIcon d={BANK} />
              Pay by bank transfer
            </p>
          ),
          beforePay: <RefundLine view={view} />,
        }}
      />
    );
  return (
    <div className="pub-two pub-two--mid">
      <div>
        {returnHost && (
          <p className="pub-pay__site">
            Started on <b>{returnHost}</b>
          </p>
        )}
        <div className="pub-mini">
          <PubFace
            src={recipient.avatarPath}
            name={recipient.displayName}
            size={52}
            eager
          />
          <p>
            <small>You’re tipping </small>
            <b>{recipient.displayName}</b>
          </p>
        </div>
        {/* The way back is not offered while money may be moving. */}
        {stage === 'form' && (
          <p className="pub-pay__back">
            <a className="pub-link" href={back.href} rel="noreferrer">
              {back.site ? back.label : backTo(view)}
            </a>
          </p>
        )}
      </div>
      <section className="pub-card" aria-labelledby="pay-title">
        <h1 id="pay-title" className="sr-only" tabIndex={-1} data-pay-heading>
          Pay your tip
        </h1>
        <p className="pub-amount" data-long={figures.length > 8 || undefined}>
          <PaidTotal tip={view} />
        </p>
        {charge && <CardFeeLine charge={charge} className="pub-pay__plus" />}
        {appFee && (
          <dl className="pub-rows">
            <div>
              <dt>Tip</dt>
              <dd>
                <Money minor={view.amountMinor} />
              </dd>
            </div>
            <div>
              <dt>
                {appFee.appName}’s fee
                <small>Added by the app, not TipMe</small>
              </dt>
              <dd>
                <Money minor={appFee.feeMinor} />
              </dd>
            </div>
          </dl>
        )}
        {inner}
      </section>
    </div>
  );
}

/** What a refund gives back, said before paying: nothing when TipMe takes no fee on this tip. */
function RefundLine({ view }: { view: TipPaymentView }) {
  const { amountMinor, refundFeeMinor: fee, appFee } = view;
  if (!fee || view.charge) return null;
  return (
    <p className="pub-pay__refund">
      If this tip is refunded, you get back{' '}
      <Money minor={BigInt(amountMinor) - BigInt(fee)} />. TipMe keeps its{' '}
      <Money minor={fee} /> fee{appFee && `, and ${appFee.appName} keep theirs`}
      .
    </p>
  );
}

const backTo = (view: TipPaymentView) =>
  `Back to ${firstNameOf(view.recipient.displayName)}’s page`;

/** The screens away from the card. No face where the payment failed, or where someone is stopped. */
function Around({ flow, state, tipId }: Props & { tipId: string }) {
  const { stage, view, long, method } = state;
  const site = view ? backOf(view).site : null;
  const receipt = (label: string) => (
    <ReceiptLink tipId={tipId} className={pubButton('go')}>
      {label}
    </ReceiptLink>
  );
  // A developer's checkout is started again on their site, which made it.
  const again = (kind: 'go' | 'plain') =>
    view && (
      <a className={pubButton(kind)} href={backOf(view).href} rel="noreferrer">
        {site ? `Back to ${site}` : 'Start a new tip'}
      </a>
    );
  const retry = (
    <PayButton go onPress={flow.retry}>
      Try again
    </PayButton>
  );
  const onSite = site ? ` Go back to ${site} to start a new tip.` : '';
  const carry = (still = false) =>
    view && (
      <PubCarry
        still={still}
        from={method === 'card' ? CARD : BANK}
        amountMinor={view.amountMinor}
        charge={view.charge}
        name={view.recipient.displayName}
        src={view.recipient.avatarPath}
      />
    );
  // The approved dollar screens say only what happened and the way on.
  const tip = view && !view.charge && (
    <div className="pub-mini pub-mini--in">
      <PubFace
        src={view.recipient.avatarPath}
        name={view.recipient.displayName}
        size={40}
      />
      <p>
        <b>
          <TipAmount tip={view} /> to {view.recipient.displayName}
        </b>
      </p>
    </div>
  );
  switch (stage) {
    case 'confirming':
      return (
        <PubQuiet
          heart={carry(long)}
          title={long ? 'Still confirming your tip' : 'Confirming your tip'}
          actions={long && receipt('Go to your receipt')}
        >
          {long
            ? view?.charge
              ? 'This is taking longer than usual. You don’t need to pay again.'
              : 'Our payment partner is taking longer than usual. You don’t need to pay again. Your receipt updates by itself.'
            : 'Your receipt opens by itself. You don’t need to pay again.'}
        </PubQuiet>
      );
    case 'expired':
      return (
        <PubQuiet
          title="These account details have expired"
          after={tip}
          actions={
            <>
              {receipt('See your receipt')}
              {again('plain')}
            </>
          }
        >
          Don’t send money to them now. If you’ve already sent it, don’t pay
          again. Keep your receipt link, and contact TipMe if the receipt
          doesn’t update.
        </PubQuiet>
      );
    case 'fallback':
      // Something to say first, so the page waits to be pressed (`waits`).
      if (view?.refundFeeMinor)
        return (
          <PubQuiet
            title="Pay on our payment partner’s page"
            after={tip}
            actions={
              <>
                <RefundLine view={view} />
                <PayButton
                  go
                  busy={
                    state.away === null
                      ? 'One moment'
                      : state.away === 'going' && 'Taking you there'
                  }
                  onPress={flow.leave}
                >
                  Go there and pay
                </PayButton>
              </>
            }
          >
            The payment form didn’t load here, so you’ll pay on their secure
            page instead. It’s the same tip and the same amount.
          </PubQuiet>
        );
      return (
        <PubQuiet
          heart={carry()}
          title="Taking you to our payment partner"
          actions={<PayButton go busy="Taking you there" />}
        >
          The payment form didn’t load here, so you’ll pay on their secure page
          instead. It’s the same tip and the same amount.
        </PubQuiet>
      );
    case 'hold':
      return (
        <PubQuiet
          title="Tips can’t be taken right now"
          after={tip}
          actions={
            <>
              {retry}
              {view && (
                <a
                  className={pubButton()}
                  href={backOf(view).href}
                  rel="noreferrer"
                >
                  {site ? backOf(view).label : backTo(view)}
                </a>
              )}
            </>
          }
        >
          You haven’t been charged. Please try again later.
        </PubQuiet>
      );
    case 'old':
      return (
        <PubQuiet
          title="This tip can’t be paid any more"
          after={tip}
          actions={again('go')}
        >
          Too much time has passed since you started it. You haven’t been
          charged.{onSite}
        </PubQuiet>
      );
    // The partner never said whether this payment started, so it can't be used.
    case 'unopened':
      return (
        <PubQuiet
          title="We couldn’t start this payment"
          after={tip}
          actions={again('go')}
        >
          You haven’t been charged.{onSite}
        </PubQuiet>
      );
    case 'paid':
      return (
        <PubQuiet
          heart={
            <div className="pub-one__heart">
              <HeartButton mood="glad" />
            </div>
          }
          title="You’ve already paid this tip"
          after={tip}
          actions={receipt('See your receipt')}
        >
          There’s nothing more to pay.
        </PubQuiet>
      );
    case 'key':
      return (
        <PubQuiet
          heart={
            <div className="pub-one__heart">
              <HeartButton mood="wonder" />
            </div>
          }
          title="We can’t open this payment here"
          actions={
            // eslint-disable-next-line @next/next/no-html-link-for-pages -- leaving is always a full load
            <a className={pubButton('go')} href="/">
              Go to TipMe
            </a>
          }
        >
          Payment pages only open in the tab where the tip was started. Go back
          to that tab, or start a new tip.
        </PubQuiet>
      );
    default:
      return (
        <PubQuiet
          title="We couldn’t load this payment"
          after={tip}
          actions={retry}
        >
          Check your connection, then try again. Nothing was started just now.
        </PubQuiet>
      );
  }
}
