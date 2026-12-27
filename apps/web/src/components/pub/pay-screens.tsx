'use client';
import { useId, type ReactNode } from 'react';
import { firstNameOf, type TipPaymentView } from '@tipme/contracts';
import { usePayEmail, usePayPage } from '@/app/pay/[tipId]/use-pay';
import {
  BANK,
  CARD,
  LOCK,
  ReceiptLink,
  backOf,
  clockOf,
  grouped,
  isLow,
  receiptLinkOf,
  useCopied,
  useTimeLeft,
} from '@/app/pay/[tipId]/pay-pieces';
import { HeartButton } from '@/components/dashboard-redesign/heart-button';
import { NavIcon } from '@/components/dashboard-poster/nav-icon';
import { Money } from '@/components/money';
import { useReceiptLook } from '@/components/tip-receipt-poster/use-receipt-look';
import { formatNaira } from '@/lib/demo-amount';
import type {
  PayFlow,
  PayMethod,
  PayState,
  TransferDetails,
} from '@/lib/pay/pay-flow';
import { pendingBusinessOf } from '@/lib/pending-tip';
import { PubCarry, PubIcon } from './pub-carry';
import { PubFace } from './pub-face';
import { PubNote, pubButton } from './pub-parts';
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

/** The page still being read: its shape, said once. */
export function PayScreensLoading() {
  return (
    <div
      className="pub-pay"
      data-pay="loading"
      role="status"
      aria-label="Loading your payment"
    >
      <div className="pub-two pub-two--mid">
        <span className="pub-bone" style={{ height: 60, width: '70%' }} />
        <div className="pub-card pub-pay__bones">
          <span className="pub-bone" style={{ height: 56, width: '60%' }} />
          {[73, 54, 73, 73, 56].map((height, row) => (
            <span key={row} className="pub-bone" style={{ height }} />
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Working, it keeps its place and the keyboard's focus (aria-disabled, not disabled); when it can't
 * work yet it is disabled, never hidden.
 */
function PayButton({
  go = false,
  busy = false,
  disabled = false,
  onPress,
  children,
}: {
  go?: boolean;
  /** While it works: the words, or only that it does. */
  busy?: string | boolean;
  disabled?: boolean;
  onPress?: () => void;
  children?: ReactNode;
}) {
  return (
    <button
      type="button"
      className={pubButton(go ? 'go' : 'plain')}
      disabled={disabled}
      aria-busy={typeof busy === 'string' || undefined}
      aria-disabled={busy ? true : undefined}
      onClick={() => {
        if (!busy) onPress?.();
      }}
    >
      {typeof busy === 'string' ? (
        <>
          <span className="pub-dots" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          {busy}
        </>
      ) : (
        children
      )}
    </button>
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
  const { recipient, appFee, returnHost } = view;
  const back = backOf(view);
  let inner: ReactNode;
  if (stage === 'lost')
    inner = (
      <>
        <div tabIndex={-1} data-pay-heading>
          <PubNote tone="warn" title="We lost the connection">
            Your payment may have gone through, so don’t pay again yet. We’ll
            check as soon as you’re back online.
          </PubNote>
        </div>
        <div className="pub-acts">
          <PayButton
            go
            busy={state.busy && 'Checking'}
            onPress={() => void flow.check()}
          >
            Check again
          </PayButton>
        </div>
      </>
    );
  else if (stage === 'transfer' || stage === 'sent' || stage === 'ask')
    inner = <Transfer {...{ flow, state, view, tipId }} />;
  else inner = <Paying {...{ flow, state, view }} />;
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
        <p
          className="pub-amount"
          data-long={formatNaira(view.totalMinor).length > 8 || undefined}
        >
          <Money minor={view.totalMinor} />
        </p>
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
  if (!fee) return null;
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

/**
 * Choosing, paying by card and the bank's step. One component for all of them: the partner's frames
 * would start again if their places left the page.
 */
function Paying({ flow, state, view }: Props & { view: TipPaymentView }) {
  const { stage, method, note, emailSent, boxes, refused } = state;
  const { own, email, field, setTyped } = usePayEmail(state);
  const id = useId();
  const total = <Money minor={view.totalMinor} />;
  const form = stage === 'form';
  const step = stage === 'step';
  const byCard = method === 'card';
  const badEmail = note === 'email';
  const badCard = form && note === 'card';
  return (
    <>
      {form && note === 'declined' && (
        <PubNote tone="bad" title="This payment was declined">
          Your tip wasn’t sent. Try again, use another card, or pay by bank
          transfer.
        </PubNote>
      )}
      {step && refused && (
        <PubNote tone="warn" title="We couldn’t cancel this payment">
          It may still go through, so don’t pay another way. You can still
          finish it here.
        </PubNote>
      )}
      {step ? null : emailSent ? (
        <dl className="pub-rows">
          <div>
            <dt>Email</dt>
            <dd>{emailSent}</dd>
          </div>
        </dl>
      ) : (
        <div className="tm-field">
          <label htmlFor={`${id}-email`}>Email for this payment</label>
          <input
            ref={field}
            id={`${id}-email`}
            type="email"
            autoComplete="email"
            inputMode="email"
            className="tm-input"
            placeholder="name@example.com"
            value={email}
            readOnly={!form}
            aria-invalid={badEmail || undefined}
            aria-describedby={`${id}-hint`}
            onChange={(event) => {
              setTyped(event.target.value);
              flow.typed();
            }}
          />
          <p
            className={badEmail ? 'tm-field-error' : 'tm-hint'}
            id={`${id}-hint`}
          >
            {badEmail
              ? 'Enter your email, like name@example.com.'
              : own && email === own
                ? 'From your TipMe account. Our payment partner needs it.'
                : 'Our payment partner needs it. TipMe doesn’t keep it.'}
          </p>
        </div>
      )}
      {!step &&
        (view.methods.includes('card') ? (
          <Ways method={method} choose={flow.choose} disabled={!form} />
        ) : (
          <p className="pub-pay__only">
            <PubIcon d={BANK} />
            Pay by bank transfer
          </p>
        ))}
      {form && !byCard && (
        <p className="pub-lede">
          You’ll get an account number to send exactly {total} to.
        </p>
      )}
      {step && (
        <div className="pub-pay__step">
          <h2 tabIndex={-1} data-pay-heading>
            {state.step === 'pin'
              ? 'Enter your card PIN'
              : 'Enter the code from your bank'}
          </h2>
          <p className="pub-lede">
            {state.step === 'pin' ? (
              <>Your bank asks for it to approve {total}.</>
            ) : (
              'Your bank sent it to your phone or email.'
            )}{' '}
            TipMe never sees it.
          </p>
        </div>
      )}
      {/* The partner's own places: always here, so its frames are never cut off mid-payment. */}
      <div
        className="pub-pay__bank"
        data-off={!step || undefined}
        inert={!step}
        data-place="verification"
      />
      <div
        className="pub-pay__boxes"
        hidden={!byCard || step}
        data-loading={!boxes || undefined}
      >
        {!boxes && (
          <span className="sr-only" role="status">
            Loading the card boxes
          </span>
        )}
        <div data-place="cardNumber" />
        <div data-place="cardExpiry" />
        <div data-place="cardCvc" />
      </div>
      {!step && (
        <div aria-live="polite">
          {badCard && (
            <p className="tm-field-error pub-pay__wrong">
              Fill in your card number, expiry date and security code.
            </p>
          )}
          {stage === 'working' && (
            <p className="pub-lede">
              {state.long
                ? 'Your bank is taking longer than usual. Keep this page open, and don’t pay again.'
                : 'This can take 10 seconds or so. Keep this page open.'}
            </p>
          )}
          {stage === 'getting' && (
            <p className="sr-only">Getting your account details.</p>
          )}
        </div>
      )}
      {byCard && !step && <RefundLine view={view} />}
      <div className="pub-acts">
        {step ? (
          // While the bank may still take this payment, no other way is offered.
          view.methods.length > 1 &&
          !refused && (
            <PayButton busy={state.busy} onPress={() => void flow.change()}>
              Use another way to pay
            </PayButton>
          )
        ) : (
          <PayButton
            go
            busy={
              stage === 'working'
                ? 'Paying'
                : stage === 'getting'
                  ? 'Getting your account details'
                  : false
            }
            disabled={form && !boxes}
            onPress={() => void flow.pay(email)}
          >
            {byCard ? <span>Pay {total}</span> : 'Show account details'}
          </PayButton>
        )}
      </div>
      {!step && byCard && (
        <Safe>
          Your card details go straight to our payment partner. TipMe never sees
          them.
        </Safe>
      )}
    </>
  );
}

const Safe = ({ children }: { children: ReactNode }) => (
  <p className="pub-pay__safe">
    <PubIcon d={LOCK} />
    <span>{children}</span>
  </p>
);

function Ways({
  method,
  choose,
  disabled,
}: {
  method: PayMethod;
  choose: (method: PayMethod) => void;
  disabled: boolean;
}) {
  const name = useId();
  return (
    <fieldset className="pub-ways" disabled={disabled}>
      <legend>How do you want to pay?</legend>
      <div>
        {(
          [
            ['card', CARD, 'Card'],
            ['bank_transfer', BANK, 'Bank transfer'],
          ] as const
        ).map(([value, icon, label]) => (
          <label key={value}>
            <input
              type="radio"
              name={name}
              checked={value === method}
              onChange={() => choose(value)}
            />
            <PubIcon d={icon} />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Paying by bank transfer. "I’ve sent it" changes only the words, never the tip. */
function Transfer({
  flow,
  state,
  view,
  tipId,
}: Props & { view: TipPaymentView; tipId: string }) {
  const { stage, transfer, refused } = state;
  const left = useTimeLeft(transfer?.until ?? null);
  const [copied, copy] = useCopied();
  const total = <Money minor={view.totalMinor} />;
  if (!transfer) return null;
  if (stage === 'ask')
    return (
      <>
        <h2 className="pub-pay__say" tabIndex={-1} data-pay-heading>
          Have you sent the money?
        </h2>
        <p className="pub-lede">
          Only change if you haven’t. This account number will stop working.
        </p>
        <div className="pub-acts">
          <PayButton
            go
            busy={state.busy && 'One moment'}
            onPress={() => void flow.change()}
          >
            I haven’t sent it. Change
          </PayButton>
          <PayButton busy={state.busy} onPress={flow.keep}>
            Keep the account details
          </PayButton>
        </div>
      </>
    );
  if (stage === 'sent')
    return (
      <>
        <div className="pub-pay__carry">
          <PubCarry
            still
            from={BANK}
            amountMinor={view.amountMinor}
            name={view.recipient.displayName}
            src={view.recipient.avatarPath}
          />
        </div>
        <h2 tabIndex={-1} data-pay-heading>
          Waiting for your transfer
        </h2>
        <p className="pub-lede">
          Your receipt opens as soon as the money arrives. You don’t need to
          send it again.
        </p>
        <p className="pub-lede">
          You can close this page. Copy your receipt link first, so you can
          check later.
        </p>
        <div className="pub-acts">
          <PayButton go onPress={() => copy(receiptLinkOf(tipId))}>
            <NavIcon name={copied ? 'check' : 'copy'} />
            <span aria-live="polite">
              {copied ? 'Copied' : 'Copy your receipt link'}
            </span>
          </PayButton>
          <PayButton onPress={flow.show}>Show the account details</PayButton>
        </div>
        <Clock left={left} />
      </>
    );
  const low = isLow(left);
  return (
    <>
      {refused && (
        <PubNote tone="warn" title="We couldn’t cancel this transfer">
          Your money may still arrive, so don’t pay another way. If you haven’t
          sent it, you can still use these details.
        </PubNote>
      )}
      <h2 className="pub-pay__say" tabIndex={-1} data-pay-heading>
        Send exactly {total} from your bank app
      </h2>
      <Account details={transfer} />
      <Clock left={left} />
      {low && (
        <p className="pub-lede">
          If you haven’t started the transfer, don’t send it now. Wait for the
          time to end, then start again.
        </p>
      )}
      <div className="pub-acts">
        <PayButton go onPress={flow.sent}>
          I’ve sent it
        </PayButton>
        {!refused && view.methods.length > 1 && (
          <PayButton onPress={flow.ask}>Use another way to pay</PayButton>
        )}
      </div>
      {/* The name on the account may not be TipMe's or the person's: say whose it is. */}
      {!low && !refused && (
        <Safe>
          The account details come from our payment partner. Your tip is
          confirmed once they receive the money.
        </Safe>
      )}
    </>
  );
}

/** Where to send the money. */
function Account({ details }: { details: TransferDetails }) {
  const [copied, copy] = useCopied();
  return (
    <dl className="pub-acc">
      <div>
        <dt>Account number</dt>
        <dd>
          <span className="pub-acc__number money">
            {grouped(details.accountNumber)}
          </span>
          <button
            type="button"
            className="pub-b pub-acc__copy"
            onClick={() => copy(details.accountNumber)}
          >
            <NavIcon name={copied ? 'check' : 'copy'} />
            <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
            <span className="sr-only"> account number</span>
          </button>
        </dd>
      </div>
      <div>
        <dt>Bank</dt>
        <dd>{details.bank}</dd>
      </div>
      <div>
        <dt>Account name</dt>
        <dd>{details.accountName}</dd>
      </div>
    </dl>
  );
}

function Clock({ left }: { left: number }) {
  const { time, said } = clockOf(left);
  const low = isLow(left);
  return (
    <>
      <p className="pub-pay__left" data-low={low || undefined}>
        <span>{low ? 'Almost out of time' : 'Time left to send it'}</span>
        <b className="money" role="timer">
          {time}
        </b>
      </p>
      <span className="sr-only" aria-live="polite">
        {said}
      </span>
    </>
  );
}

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
        name={view.recipient.displayName}
        src={view.recipient.avatarPath}
      />
    );
  const tip = view && (
    <div className="pub-mini pub-mini--in">
      <PubFace
        src={view.recipient.avatarPath}
        name={view.recipient.displayName}
        size={40}
      />
      <p>
        <b>
          <Money minor={view.amountMinor} /> to {view.recipient.displayName}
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
            ? 'Our payment partner is taking longer than usual. You don’t need to pay again. Your receipt updates by itself.'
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
