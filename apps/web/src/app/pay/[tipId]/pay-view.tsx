'use client';
import { useId, type ReactNode } from 'react';
import type { TipPaymentView } from '@tipme/contracts';
import { PaidTotal } from '@/components/charged';
import { Money } from '@/components/money';
import { Icon } from '@/components/tip-receipt-poster/tip-receipt-parts';
import { useReceiptLook } from '@/components/tip-receipt-poster/use-receipt-look';
import type { PayFlow, PayMethod, PayState } from '@/lib/pay/pay-flow';
import {
  AccountDetails,
  backOf,
  BackLink,
  BANK,
  CARD,
  CopyLinkButton,
  FieldError,
  GhostButton,
  isLow,
  MainButton,
  Note,
  PayCard,
  PayLoading,
  Quiet,
  receiptLinkOf,
  ReceiptLink,
  TimeLeft,
  Trust,
  useTimeLeft,
  Who,
} from './pay-pieces';
import { usePayEmail, usePayPage } from './use-pay';

// TipMe's own payment page (boards PY1–PY4). The rules are lib/pay/pay-flow.ts, wired to
// the browser by use-pay.ts; this file draws each stage.

export function PayView() {
  const { tipId, root, flow, state } = usePayPage();
  const { stage, view } = state;
  const handle = view?.recipient.handle ?? null;
  const asked = useReceiptLook(handle);
  const look = handle ? asked : null;

  // The page waits for its look (a moment at most), so it never changes style while open.
  if (!flow || stage === 'loading' || look === 'pending') return <PayLoading />;
  return (
    <>
      {look && <style>{look.css}</style>}
      <div
        className="tpr-ck pay"
        ref={root}
        data-pay={stage}
        data-look={look?.style ?? 'classic'}
        data-own={look ? '' : undefined}
      >
        <Screen flow={flow} state={state} tipId={tipId} />
      </div>
    </>
  );
}

function Screen({
  flow,
  state,
  tipId,
}: {
  flow: PayFlow;
  state: PayState;
  tipId: string;
}) {
  const { stage, view } = state;
  switch (stage) {
    case 'form':
    case 'working':
    case 'step':
    case 'getting':
    case 'lost':
    case 'transfer':
    case 'sent':
    case 'ask':
      return view && <Card {...{ flow, state, view, tipId }} />;
    default:
      return <Around {...{ flow, state, tipId }} />;
  }
}

/** The stages drawn on the tip card (PY1, PY2, PY3). */
function Card({
  flow,
  state,
  view,
  tipId,
}: {
  flow: PayFlow;
  state: PayState;
  view: TipPaymentView;
  tipId: string;
}) {
  const { stage } = state;
  // The way back is not offered while money may be moving.
  const back = stage === 'form';
  let inner: ReactNode;
  if (stage === 'lost')
    inner = (
      <>
        <div tabIndex={-1} data-pay-heading className="pay-say">
          <Note tone="warn" title="We lost the connection">
            Your payment may have gone through, so don’t pay again yet. We’ll
            check as soon as you’re back online.
          </Note>
        </div>
        <MainButton
          busy={state.busy && 'Checking'}
          onPress={() => void flow.check()}
        >
          Check again
        </MainButton>
      </>
    );
  else if (stage === 'transfer' || stage === 'sent' || stage === 'ask')
    inner = <Transfer {...{ flow, state, view, tipId }} />;
  else inner = <Paying {...{ flow, state, view }} />;
  return (
    <div className="tpr-r">
      <Who view={view} back={back} />
      <div>
        <PayCard view={view}>{inner}</PayCard>
        {back && (
          <span className="pay-narrow">
            <BackLink view={view} />
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * Choosing, paying by card and the bank's step. One component for all of them: the partner's frames
 * would start again if their places left the page.
 */
function Paying({
  flow,
  state,
  view,
}: {
  flow: PayFlow;
  state: PayState;
  view: TipPaymentView;
}) {
  const { stage, method, note, emailSent, boxes } = state;
  const { own, email, field, setTyped } = usePayEmail(state);
  const id = useId();
  const total = <PaidTotal tip={view} />;
  // From abroad: card only, in the partner's one box.
  const abroad = Boolean(view.charge);
  const form = stage === 'form';
  const step = stage === 'step';
  const byCard = method === 'card';
  const both = view.methods.includes('card');

  return (
    <>
      <div className="tpr-plive" aria-live="polite">
        {form && note === 'declined' && (
          <Note tone="bad" title="This payment was declined">
            {abroad
              ? 'Your tip wasn’t sent. Try again, or use another card.'
              : 'Your tip wasn’t sent. Try again, use another card, or pay by bank transfer.'}
          </Note>
        )}
        {step && state.refused && (
          <Note tone="warn" title="We couldn’t cancel this payment">
            It may still go through, so don’t pay another way. You can still
            finish it here.
          </Note>
        )}
      </div>
      {step ? null : emailSent ? (
        <p className="pay-to">
          <span>Email</span>
          <b>{emailSent}</b>
        </p>
      ) : (
        <div className="tpr-fld">
          <label htmlFor={`${id}-email`}>Email for this payment</label>
          <input
            ref={field}
            id={`${id}-email`}
            type="email"
            autoComplete="email"
            inputMode="email"
            value={email}
            readOnly={!form}
            className={note === 'email' ? 'pay-bad' : undefined}
            aria-invalid={note === 'email' || undefined}
            aria-describedby={
              note === 'email' || (own && email === own)
                ? `${id}-hint`
                : undefined
            }
            onChange={(event) => {
              setTyped(event.target.value);
              flow.typed();
            }}
          />
          {note === 'email' ? (
            <FieldError id={`${id}-hint`}>
              Enter your email, like name@example.com.
            </FieldError>
          ) : (
            own &&
            email === own && (
              <p className="tpr-fld__hint" id={`${id}-hint`}>
                From your TipMe account.
              </p>
            )
          )}
        </div>
      )}
      {form &&
        !abroad &&
        (both ? (
          <Methods method={method} choose={flow.choose} />
        ) : (
          <p className="pay-one">
            <Icon d={BANK} />
            Pay by bank transfer
          </p>
        ))}
      {form && !byCard && (
        <p className="pay-p">
          Next, you’ll see an account number to send exactly {total} to from
          your bank app.
        </p>
      )}
      {stage === 'getting' && (
        <>
          <div className="tpr-plive" aria-live="polite">
            <p className="tpr-stat">Getting your account details.</p>
          </div>
          {[1, 2, 3].map((row) => (
            <span key={row} className="pay-sk" style={{ height: 62 }} />
          ))}
        </>
      )}
      {step && (
        <div className="pay-step">
          <h3 tabIndex={-1} data-pay-heading>
            {abroad
              ? 'Approve it with your bank'
              : state.step === 'pin'
                ? 'Enter your card PIN'
                : 'Enter the code from your bank'}
          </h3>
          <p>
            {abroad ? (
              'Your bank wants to check it’s you. Follow what it asks here.'
            ) : (
              <>
                {state.step === 'pin' ? (
                  <>Your bank asks for it to approve {total}.</>
                ) : (
                  'Your bank sends it to the phone number or email it has for you.'
                )}{' '}
                It goes straight to our payment partner. TipMe never sees it.
              </>
            )}
          </p>
        </div>
      )}
      {/* The partner's own places: always here, so its frames are never cut off mid-payment. */}
      <div
        className={step ? 'pay-box' : 'pay-box pay-box--off'}
        inert={!step}
        data-place="verification"
      />
      <div
        className="pay-frs"
        hidden={!byCard || step}
        data-loading={!boxes || undefined}
      >
        {!boxes && (
          <span className="tpr-sr" role="status">
            Loading the card boxes
          </span>
        )}
        {abroad ? (
          <div data-place="card" />
        ) : (
          <>
            <div data-place="cardNumber" />
            <div data-place="cardExpiry" />
            <div data-place="cardCvc" />
          </>
        )}
      </div>
      {!step && stage !== 'getting' && (
        <div className="tpr-plive" aria-live="polite">
          {form && note === 'card' && (
            <FieldError>
              Fill in your card number, expiry date and security code.
            </FieldError>
          )}
          {stage === 'working' && (
            <p className="tpr-stat">
              {state.long ? (
                'Still working. Your bank is taking longer than usual. Keep this page open, and don’t pay again.'
              ) : (
                <>
                  Paying {total}. This can take 10 seconds or so. Keep this page
                  open.
                </>
              )}
            </p>
          )}
        </div>
      )}
      {step ? (
        view.methods.length > 1 && (
          <GhostButton busy={state.busy} onPress={() => void flow.change()}>
            Use another way to pay
          </GhostButton>
        )
      ) : (
        <MainButton
          busy={
            stage === 'working'
              ? 'Paying'
              : stage === 'getting'
                ? 'One moment'
                : false
          }
          disabled={form && !boxes}
          onPress={() => void flow.pay(email)}
        >
          {byCard ? <span>Pay {total}</span> : 'Show account details'}
        </MainButton>
      )}
      {(form || stage === 'working') && !byCard && <Trust />}
    </>
  );
}

function Methods({
  method,
  choose,
}: {
  method: PayMethod;
  choose: (method: PayMethod) => void;
}) {
  const name = useId();
  return (
    <fieldset className="pay-how">
      <legend>How do you want to pay?</legend>
      <div className="pay-opts">
        {(
          [
            ['card', CARD, 'Card'],
            ['bank_transfer', BANK, 'Bank transfer'],
          ] as const
        ).map(([value, icon, label]) => (
          <label
            key={value}
            className={`pay-opt${value === method ? ' pay-opt--on' : ''}`}
          >
            <input
              type="radio"
              name={name}
              checked={value === method}
              onChange={() => choose(value)}
            />
            <Icon d={icon} />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Paying by bank transfer (PY3). "I’ve sent it" changes only the words, never the tip. */
function Transfer({
  flow,
  state,
  view,
  tipId,
}: {
  flow: PayFlow;
  state: PayState;
  view: TipPaymentView;
  tipId: string;
}) {
  const { stage, transfer, refused } = state;
  const left = useTimeLeft(transfer?.until ?? null);
  const total = <Money minor={view.totalMinor} />;
  if (!transfer) return null;
  if (stage === 'ask')
    return (
      <>
        <div className="pay-step">
          <h3 tabIndex={-1} data-pay-heading>
            Have you sent the money?
          </h3>
          <p>
            Only change if you haven’t. This account number will stop working,
            and you’ll pay another way.
          </p>
        </div>
        <div className="pay-row">
          <MainButton
            busy={state.busy && 'One moment'}
            onPress={() => void flow.change()}
          >
            I haven’t sent it. Change
          </MainButton>
          <GhostButton busy={state.busy} onPress={flow.keep}>
            Keep the account details
          </GhostButton>
        </div>
      </>
    );
  if (stage === 'sent')
    return (
      <>
        <div className="pay-step">
          <span className="tpr-pulse" aria-hidden="true" />
          <h3 tabIndex={-1} data-pay-heading>
            Waiting for your transfer
          </h3>
          <p>
            We’ll show your receipt as soon as our payment partner receives{' '}
            {total}. You don’t need to send it again.
          </p>
          <p>
            You can close this page. Copy your receipt link first, so you can
            check later.
          </p>
        </div>
        <div className="pay-row">
          <CopyLinkButton link={() => receiptLinkOf(tipId)} />
          <GhostButton onPress={flow.show}>
            Show the account details
          </GhostButton>
        </div>
        <TimeLeft left={left} />
      </>
    );
  const low = isLow(left);
  return (
    <>
      <div className="tpr-plive" aria-live="polite">
        {refused && (
          <Note tone="warn" title="We couldn’t cancel this transfer">
            Your money may still arrive, so don’t pay another way. If you
            haven’t sent it, you can still use these details.
          </Note>
        )}
      </div>
      <h3 className="pay-h" tabIndex={-1} data-pay-heading>
        Send exactly {total} from your bank app
      </h3>
      <AccountDetails details={transfer} />
      <TimeLeft left={left} />
      {low && (
        <p className="pay-p">
          If you haven’t started the transfer, don’t send it now. Wait for the
          time to end, then start again.
        </p>
      )}
      <div className="pay-row">
        <MainButton onPress={flow.sent}>I’ve sent it</MainButton>
        {!refused && view.methods.length > 1 && (
          <GhostButton onPress={flow.ask}>Use another way to pay</GhostButton>
        )}
      </div>
      {!low && !refused && <Trust />}
    </>
  );
}

/** The screens with no tip card (PY4, Confirming, and a transfer's time running out). */
function Around({
  flow,
  state,
  tipId,
}: {
  flow: PayFlow;
  state: PayState;
  tipId: string;
}) {
  const { stage, view, long } = state;
  const name = view?.recipient.displayName ?? '';
  const site = view ? backOf(view).site : null;
  const receipt = (label: string) => (
    <ReceiptLink tipId={tipId} className="tpr-pill tpr-pill--pp">
      {label}
    </ReceiptLink>
  );
  // A developer's checkout is started again on their site, which made it.
  const again = (outline: boolean) =>
    view && (
      <a
        className={`tpr-pill ${outline ? 'tpr-pill--ol' : 'tpr-pill--pp'}`}
        href={backOf(view).href}
        rel="noreferrer"
      >
        {site ? `Back to ${site}` : 'Start a new tip'}
      </a>
    );
  const retry = (
    <button
      type="button"
      className="tpr-pill tpr-pill--pp"
      onClick={flow.retry}
    >
      Try again
    </button>
  );
  const from = site ? `Go back to ${site} to start a new tip.` : null;
  switch (stage) {
    case 'confirming':
      return (
        <Quiet
          view={view}
          pulse
          title="Confirming your tip"
          actions={long && receipt('Go to your receipt')}
        >
          {long
            ? 'Our payment partner is still confirming it. You don’t need to pay again. You can wait on your receipt, which updates by itself.'
            : 'Your payment was accepted. Your receipt opens as soon as our payment partner confirms it. You don’t need to pay again.'}
        </Quiet>
      );
    case 'expired':
      return (
        <Quiet
          view={view}
          title="These account details have expired"
          actions={
            <>
              {receipt('See your receipt')}
              {again(true)}
            </>
          }
        >
          Don’t send money to them now. If you’ve already sent it, don’t pay
          again. Keep your receipt link, and contact TipMe if the receipt
          doesn’t update.
        </Quiet>
      );
    case 'fallback':
      return (
        <Quiet
          view={view}
          title="Taking you to our payment partner"
          actions={
            <button
              type="button"
              className="tpr-pill tpr-pill--pp"
              disabled
              aria-busy="true"
            >
              <span className="tpr-dots" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              Taking you there
            </button>
          }
        >
          The payment form didn’t load here, so you’ll pay on our payment
          partner’s secure page instead. It’s the same tip and the same amount.
        </Quiet>
      );
    case 'hold':
      return (
        <Quiet
          view={view}
          title="Tips can’t be taken right now"
          actions={
            <>
              {retry}
              {view && <BackLink view={view} />}
            </>
          }
        >
          You haven’t been charged. Please try again later.
        </Quiet>
      );
    case 'old':
      return (
        <Quiet
          view={view}
          title="This tip can’t be paid any more"
          actions={again(false)}
        >
          {`Too much time has passed since you started it. You haven’t been charged. ${from ?? `Start a new tip from ${name}’s page.`}`}
        </Quiet>
      );
    // Not on the board: the partner never said whether this payment started, so it can't be used.
    case 'unopened':
      return (
        <Quiet
          view={view}
          title="We couldn’t start this payment"
          actions={again(false)}
        >
          {`You haven’t been charged. ${from ?? `Start a new tip from ${name}’s page.`}`}
        </Quiet>
      );
    case 'paid':
      return (
        <Quiet
          view={view}
          title="You’ve already paid this tip"
          actions={receipt('See your receipt')}
        >
          There’s nothing more to pay. Your receipt has the details.
        </Quiet>
      );
    case 'key':
      return (
        <Quiet
          view={null}
          title="We can’t open this payment here"
          actions={
            // eslint-disable-next-line @next/next/no-html-link-for-pages -- leaving is always a full load
            <a className="tpr-glink" href="/">
              Go to TipMe
            </a>
          }
        >
          Payment pages only open in the browser tab where the tip was started.
          Go back to that tab, or start a new tip.
        </Quiet>
      );
    default:
      return (
        <Quiet
          view={view}
          title="We couldn’t load this payment"
          actions={retry}
        >
          Check your connection, then try again. Nothing was started just now.
        </Quiet>
      );
  }
}
