'use client';
import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from 'react';
import { useParams } from 'next/navigation';
import type { TipPaymentView } from '@tipme/contracts';
import { Money } from '@/components/money';
import { Icon } from '@/components/tip-receipt-poster/tip-receipt-parts';
import { useReceiptLook } from '@/components/tip-receipt-poster/use-receipt-look';
import {
  checkoutApiUrl,
  openTipPayment,
  tipPayment,
  tipStatus,
} from '@/lib/api-client';
import { readBoxLook } from '@/lib/pay/box-look';
import { dropHandedEmail, handedEmail } from '@/lib/pay/own-email';
import {
  loadPartnerScript,
  type PageCheckout,
  type PartnerElement,
  type PartnerPart,
} from '@/lib/pay/partner-script';
import {
  createPayFlow,
  type PayFlag,
  type PayFlow,
  type PayMethod,
  type PayState,
} from '@/lib/pay/pay-flow';
import { currentToken, keepToken, withToken } from '@/lib/receipt-token';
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
  TimeLeft,
  Trust,
  useTimeLeft,
  Who,
} from './pay-pieces';

// TipMe's own payment page (boards PY1–PY4). The rules are lib/pay/pay-flow.ts; this file wires them to
// the browser and draws each stage. The email is held here until the partner's script takes it: it is
// sent nowhere else, and the payment's secret never reaches this file's state.

const LOADING: PayState = {
  stage: 'loading',
  view: null,
  method: 'card',
  boxes: false,
  note: null,
  emailSent: null,
  step: 'code',
  long: false,
  transfer: null,
  refused: false,
  busy: false,
};
const never = () => () => undefined;
const flagKey = (tipId: string) => `tipme.pay.${tipId}`;

/** Resolves once `read` gives something: the page draws the partner's places when its look is in. */
async function appear<T>(read: () => T | null | undefined): Promise<T> {
  for (;;) {
    const found = read();
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

function usePayFlow(tipId: string, root: RefObject<HTMLDivElement | null>) {
  const [flow, setFlow] = useState<PayFlow | null>(null);
  const state = useSyncExternalStore(
    flow?.subscribe ?? never,
    () => flow?.get() ?? LOADING,
    () => LOADING,
  );
  useEffect(() => {
    const token = currentToken(tipId);
    if (token) keepToken(tipId, token);
    const own = token ?? '';
    let boxes: PartnerElement[] = [];
    let bank: PartnerElement | null = null;
    const mount = async (checkout: PageCheckout, part: PartnerPart) => {
      const target = await appear(() =>
        root.current?.querySelector<HTMLElement>(`[data-place="${part}"]`),
      );
      target.replaceChildren();
      const element = checkout.create(part);
      await element.mount(target);
      return element;
    };
    const made = createPayFlow<PageCheckout>({
      tipId,
      readPayment: () => tipPayment(tipId, own),
      openPayment: (ui) => openTipPayment(tipId, own, ui),
      readStatus: () => tipStatus(tipId, own),
      loadScript: (url) =>
        loadPartnerScript(
          url,
          checkoutApiUrl('') || location.origin,
          async () => readBoxLook(await appear(() => root.current)),
        ),
      mountBank: async (checkout) => {
        bank?.destroy();
        bank = await mount(checkout, 'verification');
      },
      mountBoxes: async (checkout) => {
        boxes = await Promise.all([
          mount(checkout, 'cardNumber'),
          mount(checkout, 'cardExpiry'),
          mount(checkout, 'cardCvc'),
        ]);
      },
      clearBoxes: () => {
        for (const box of boxes.splice(0)) box.destroy();
      },
      go: (url) => location.assign(withToken(url, tipId, own)),
      replace: (url) => location.replace(url),
      online: () => navigator.onLine,
      readFlag: () => {
        try {
          const flag = sessionStorage.getItem(flagKey(tipId));
          return flag === 'transfer' || flag === 'accepted' ? flag : null;
        } catch {
          return null;
        }
      },
      writeFlag: (flag: PayFlag | null) => {
        try {
          if (flag) sessionStorage.setItem(flagKey(tipId), flag);
          else sessionStorage.removeItem(flagKey(tipId));
        } catch {
          // Without it a reload asks our API and the partner, which know more anyway.
        }
      },
      now: () => Date.now(),
      setTimeout: (fn, ms) => window.setTimeout(fn, ms),
      clearTimeout: (timer) => window.clearTimeout(timer as number),
    });
    // The flow lives as long as the page: made here because it reads this tab's token.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setFlow(made);
    made.start(token !== null);
    const seen = () => {
      if (document.visibilityState === 'visible') made.visible();
    };
    // Restored whole by Back: what it shows may be long over.
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) made.start(token !== null);
    };
    document.addEventListener('visibilitychange', seen);
    addEventListener('offline', made.offline);
    addEventListener('online', made.backOnline);
    addEventListener('pageshow', restored);
    return () => {
      made.stop();
      document.removeEventListener('visibilitychange', seen);
      removeEventListener('offline', made.offline);
      removeEventListener('online', made.backOnline);
      removeEventListener('pageshow', restored);
    };
  }, [tipId, root]);
  return { flow, state };
}

export function PayView() {
  const { tipId } = useParams<{ tipId: string }>();
  const root = useRef<HTMLDivElement>(null);
  const { flow, state } = usePayFlow(tipId, root);
  const { stage, view } = state;
  const handle = view?.recipient.handle ?? null;
  const asked = useReceiptLook(handle);
  const look = handle ? asked : null;

  // A new step says its own heading; within one card the first screen is left alone.
  const before = useRef(stage);
  useEffect(() => {
    const from = before.current;
    before.current = stage;
    if (from === stage || from === 'loading' || stage === 'loading') return;
    // Paying keeps the button in place, and a refusal is read out beside it.
    if (stage === 'working' || stage === 'getting') return;
    if (stage === 'form' && (from === 'working' || from === 'getting')) return;
    const headings =
      root.current?.querySelectorAll<HTMLElement>('[data-pay-heading]');
    headings?.[headings.length - 1]?.focus({ preventScroll: false });
  }, [stage]);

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
  const [typed, setTyped] = useState<string | null>(null);
  const { tipId } = useParams<{ tipId: string }>();
  // Their TipMe account's email, when they came here signed in (lib/pay/own-email.ts).
  const [own] = useState(() => handedEmail(tipId));
  const email = typed ?? own ?? '';
  const field = useRef<HTMLInputElement>(null);
  const id = useId();
  const total = <Money minor={view.totalMinor} />;
  const form = stage === 'form';
  const step = stage === 'step';
  const byCard = method === 'card';
  const both = view.methods.includes('card');

  useEffect(() => {
    if (note === 'email') field.current?.focus();
  }, [note]);
  useEffect(() => {
    if (emailSent) dropHandedEmail(tipId);
  }, [emailSent, tipId]);

  return (
    <>
      <div className="tpr-plive" aria-live="polite">
        {form && note === 'declined' && (
          <Note tone="bad" title="This payment was declined">
            Your tip wasn’t sent. Try again, use another card, or pay by bank
            transfer.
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
            aria-describedby={`${id}-hint`}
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
            <p className="tpr-fld__hint" id={`${id}-hint`}>
              {own && email === own
                ? 'From your TipMe account. Our payment partner needs it.'
                : 'Our payment partner needs it. TipMe doesn’t keep it.'}
            </p>
          )}
        </div>
      )}
      {form &&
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
            {state.step === 'pin'
              ? 'Enter your card PIN'
              : 'Enter the code from your bank'}
          </h3>
          <p>
            {state.step === 'pin' ? (
              <>Your bank asks for it to approve {total}.</>
            ) : (
              'Your bank sends it to the phone number or email it has for you.'
            )}{' '}
            It goes straight to our payment partner. TipMe never sees it.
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
        <div data-place="cardNumber" />
        <div data-place="cardExpiry" />
        <div data-place="cardCvc" />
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
      {(form || stage === 'working') && <Trust bank={!byCard} />}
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
          <CopyLinkButton
            link={() => {
              const link = `${location.origin}/tip/${tipId}`;
              const token = currentToken(tipId);
              return token ? `${link}#t=${token}` : link;
            }}
          />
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
      {!low && !refused && <Trust bank />}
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
    <a
      className="tpr-pill tpr-pill--pp"
      href={`/tip/${tipId}`}
      onClick={(event) => {
        // Where this browser keeps nothing, the link carries the receipt's token in its fragment.
        const token = currentToken(tipId);
        if (token)
          event.currentTarget.href = withToken(`/tip/${tipId}`, tipId, token);
      }}
    >
      {label}
    </a>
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
