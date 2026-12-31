'use client';
import { useId, type ReactNode } from 'react';
import { usePayEmail } from '@/app/pay/[tipId]/use-pay';
import {
  BANK,
  CARD,
  LOCK,
  clockOf,
  grouped,
  isLow,
  useCopied,
  useTimeLeft,
} from '@/app/pay/[tipId]/pay-pieces';
import { PaidTotal } from '@/components/charged';
import { NavIcon } from '@/components/dashboard-poster/nav-icon';
import { Money } from '@/components/money';
import type {
  PayFlow,
  PayMethod,
  PayState,
  PayView,
  TransferDetails,
} from '@/lib/pay/pay-flow';
import { PubIcon } from './pub-carry';
import { PubNote, pubButton } from './pub-parts';

// The card of the redesigned payment page, for a tip (pay-screens.tsx) and for a gift
// (gift-pay-screens.tsx): the same places, buttons and rules. What differs is passed in as words.

export interface PayProps<V extends PayView> {
  flow: PayFlow<V>;
  state: PayState<V>;
  view: V;
}
export interface PayingWords {
  /** Said first when the bank refused: what didn't happen. */
  declined: string;
  /** Under an email that was already known. */
  ownEmail: string;
  /** In place of the choice, when only a transfer is offered. */
  onlyBank: ReactNode;
  /** Just above Pay, for a card. */
  beforePay?: ReactNode;
}
export interface TransferWords {
  /** The heart, still, while the money is on its way. */
  carry: ReactNode;
  receiptLink: () => string;
  /** Whose account it is, under the buttons. */
  whose?: string;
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
export function PayButton({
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

/** The connection went while money may have been moving. */
export function Lost<V extends PayView>({
  flow,
  state,
}: Omit<PayProps<V>, 'view'>) {
  return (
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
}

/**
 * Choosing, paying by card and the bank's step. One component for all of them: the partner's frames
 * would start again if their places left the page.
 */
export function Paying<V extends PayView>({
  flow,
  state,
  view,
  words,
}: PayProps<V> & { words: PayingWords }) {
  const { stage, method, note, emailSent, boxes, refused } = state;
  const { own, email, field, setTyped } = usePayEmail(state);
  const id = useId();
  const total = <PaidTotal tip={view} />;
  // From abroad: card only, in the partner's one box, and the bank's step has no other way beside it.
  const abroad = Boolean(view.charge);
  const form = stage === 'form';
  const step = stage === 'step';
  const byCard = method === 'card';
  const badEmail = note === 'email';
  const hint = badEmail
    ? 'Enter your email, like name@example.com.'
    : own && email === own
      ? words.ownEmail
      : null;
  const badCard = form && note === 'card';
  return (
    <>
      {form && note === 'declined' && (
        <PubNote tone="bad" title="This payment was declined">
          {/* From abroad, the partner's box says what to do next itself. */}
          {words.declined}
          {!abroad && ' Try again, use another card, or pay by bank transfer.'}
        </PubNote>
      )}
      {step && refused && (
        <PubNote tone="warn" title="We couldn’t cancel this payment">
          It may still go through, so don’t pay another way. You can still
          finish it here.
        </PubNote>
      )}
      {step ? null : emailSent && !abroad ? (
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
            value={emailSent ?? email}
            readOnly={!form || emailSent !== null}
            aria-invalid={badEmail || undefined}
            aria-describedby={hint ? `${id}-hint` : undefined}
            onChange={(event) => {
              setTyped(event.target.value);
              flow.typed();
            }}
          />
          {hint && (
            <p
              className={badEmail ? 'tm-field-error' : 'tm-hint'}
              id={`${id}-hint`}
            >
              {hint}
            </p>
          )}
        </div>
      )}
      {!step &&
        !abroad &&
        (view.methods.includes('card') ? (
          <Ways method={method} choose={flow.choose} disabled={!form} />
        ) : (
          words.onlyBank
        ))}
      {form && !byCard && (
        <p className="pub-lede">
          You’ll get an account number to send exactly {total} to.
        </p>
      )}
      {step && (
        <div className="pub-pay__step">
          <h2 tabIndex={-1} data-pay-heading>
            {abroad
              ? 'Approve it with your bank'
              : state.step === 'pin'
                ? 'Enter your card PIN'
                : 'Enter the code from your bank'}
          </h2>
          <p className="pub-lede">
            {abroad ? (
              'Your bank wants to check it’s you. Follow what it asks here.'
            ) : (
              <>
                {state.step === 'pin' ? (
                  <>Your bank asks for it to approve {total}.</>
                ) : (
                  'Your bank sent it to your phone or email.'
                )}{' '}
                TipMe never sees it.
              </>
            )}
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
      {abroad ? (
        <div
          className="pub-pay__card"
          role="group"
          aria-labelledby={`${id}-card`}
          aria-describedby={badCard ? `${id}-card-bad` : undefined}
          hidden={step}
        >
          {/* The box has its own heading. */}
          <span className="sr-only" id={`${id}-card`}>
            Card
          </span>
          <div
            className="pub-pay__boxes"
            data-one
            data-loading={!boxes || undefined}
          >
            {!boxes && (
              <span className="sr-only" role="status">
                Loading the card box
              </span>
            )}
            <div data-place="card" />
          </div>
        </div>
      ) : (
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
      )}
      {!step && (
        <div aria-live="polite">
          {badCard && (
            <p className="tm-field-error pub-pay__wrong" id={`${id}-card-bad`}>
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
      {byCard && !step && words.beforePay}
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

/** Paying by bank transfer. "I’ve sent it" changes only the words, never what is paid. */
export function Transfer<V extends PayView>({
  flow,
  state,
  view,
  words,
}: PayProps<V> & { words: TransferWords }) {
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
        <div className="pub-pay__carry">{words.carry}</div>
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
          <PayButton go onPress={() => copy(words.receiptLink())}>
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
      {!low && !refused && words.whose && <Safe>{words.whose}</Safe>}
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
