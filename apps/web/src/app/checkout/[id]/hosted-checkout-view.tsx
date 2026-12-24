'use client';
import { useEffect, useId, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import type { HostedCheckoutView as View } from '@tipme/contracts';
import { hostedCheckoutPay, hostedCheckoutRead } from '@/lib/api-client';
import { statusTokenKey } from '@/lib/pending-tip';
import { handOverEmail, readOwnEmail } from '@/lib/pay/own-email';
import { withToken } from '@/lib/receipt-token';
import { AvatarImage } from '@/components/avatar';
import { Money } from '@/components/money';
import { hasAvatar } from '@/lib/avatar-source';
import {
  nextWordsOf,
  paidHere,
  payNoteOf,
  payBodyOf,
  payFeeOf,
  SHARE_LINK,
  shareLineOf,
  tipFromOf,
  wordsEditable,
  type PayNote,
} from '@/lib/hosted-checkout-notes';
import {
  Icon,
  ReturnBack,
  TICK,
  WARN,
} from '@/components/tip-receipt-poster/tip-receipt-parts';
import { useReceiptLook } from '@/components/tip-receipt-poster/use-receipt-look';

// The hosted checkout (the public boards C1–C7, owner 17 Dec 2026, "go with defaults"): who the tip
// is for and the amount, then Pay, in the Page Studio style of the page being tipped (as the receipt,
// Classic when there is none). The styles are hosted-checkout.css, on top of the receipt's sheet.
// The checkout's metadata is never on the page. Board C1 (owner, 20 Dec 2026): until Pay, the name and
// message the site sent are editable fields, and one line above Pay says who may see them.

const NAME_LIMIT = 60;
const MESSAGE_LIMIT = 280;

/** The board's icons (P.ext, P.lock, info). Decoration. */
const EXT =
  'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5';
const LOCK = 'M6 11h12v10H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3';
const INFO = 'M12 8h.01M11 12h1v5h1M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z';

type Read =
  | { kind: 'loading' }
  | { kind: 'not-found' }
  | { kind: 'unavailable' }
  | { kind: 'view'; view: View };

function session(): Storage | undefined {
  try {
    return sessionStorage;
  } catch {
    return undefined;
  }
}

const initialOf = (name: string) =>
  Array.from(name.trim())[0]?.toUpperCase() ?? '';

/** The page's photo when it has a public one, else its initial (board .pbini). Decoration. */
function Face({ view, size }: { view: View; size: number }) {
  const name = view.recipientDisplayName;
  const photo = view.recipientAvatarPath;
  return hasAvatar(photo) ? (
    <AvatarImage
      className="tpr-ini"
      src={photo}
      name={name}
      width={size}
      height={size}
      sizes={`${size}px`}
    />
  ) : (
    <span className="tpr-ini">{initialOf(name)}</span>
  );
}

/** Loading the tip (board C1 loading): the skeleton alone, said once. */
export function HostedCheckoutLoading() {
  return (
    <div
      className="tpr-r"
      data-tpr="loading"
      role="status"
      aria-label="Loading your tip"
    >
      <div>
        <span
          className="tpr-sk"
          style={{
            height: 36,
            width: 230,
            maxWidth: '100%',
            borderRadius: 999,
          }}
        />
        <div className="tpr-to">
          <span className="tpr-ini" style={{ background: 'var(--chip)' }} />
          <span
            className="tpr-sk"
            style={{ height: 52, width: '55%', borderRadius: 12 }}
          />
        </div>
        <span className="tpr-sk" style={{ height: 20, width: '40%' }} />
      </div>
      <div>
        <section className="tpr-pay">
          <span className="tpr-sk" style={{ height: 18, width: '30%' }} />
          <span
            className="tpr-sk"
            style={{ height: 64, width: '65%', borderRadius: 12 }}
          />
          <span className="tpr-sk" style={{ height: 18, width: '100%' }} />
          <span className="tpr-sk" style={{ height: 18, width: '100%' }} />
          <span
            className="tpr-sk"
            style={{ height: 58, width: '100%', borderRadius: 999 }}
          />
        </section>
      </div>
    </div>
  );
}

/** A screen with no tip card (board quiet: C4, C5, C7): the heading, the sentence, the way on. */
function Quiet({
  state,
  mark,
  title,
  children,
  sum,
  actions,
  live = false,
}: {
  state: string;
  mark?: ReactNode;
  title: string;
  children: ReactNode;
  sum?: ReactNode;
  actions?: ReactNode;
  live?: boolean;
}) {
  return (
    <div className="tpr-r tpr-r--one" data-tpr={state}>
      <div>
        <section className="tpr-wait tpr-q">
          <div className="tpr-q__say" role={live ? 'status' : undefined}>
            {mark}
            <h1>{title}</h1>
            <p>{children}</p>
            {sum}
          </div>
          {actions && <div className="tpr-acts">{actions}</div>}
        </section>
      </div>
    </div>
  );
}

export function HostedCheckoutView() {
  const { id } = useParams<{ id: string }>();
  const [read, setRead] = useState<Read>({ kind: 'loading' });
  const [round, setRound] = useState(0);
  const [note, setNote] = useState<PayNote | null>(null);
  const [busy, setBusy] = useState(false);
  // Pay was pressed in this tab: the fields and sharing line are gone for good (review I-B), and
  // "Tip from" shows what the supporter left (review I-A).
  const [pressed, setPressed] = useState(false);
  // C1's fields: pre-filled once from the checkout, then the supporter's.
  const [words, setWords] = useState<{ name: string; message: string } | null>(
    null,
  );
  const fieldId = useId();

  useEffect(() => {
    let active = true;
    void hostedCheckoutRead(id).then((result) => {
      if (!active) return;
      if (!result.ok) {
        setRead({
          kind: result.status === 404 ? 'not-found' : 'unavailable',
        });
        return;
      }
      setRead({ kind: 'view', view: result.data });
      // C1's fields start from the site's words once; after that they are the supporter's.
      setWords(
        (kept) =>
          kept ?? {
            name: result.data.supporterName ?? '',
            message: result.data.message ?? '',
          },
      );
    });
    return () => {
      active = false;
    };
  }, [id, round]);

  const view = read.kind === 'view' ? read.view : null;
  const handle = view?.recipientHandle ?? null;
  // The page's look (the receipt's): asked once, Classic without a handle (older APIs).
  const asked = useReceiptLook(handle);
  const look = handle ? asked : null;

  const pay = async () => {
    setPressed(true);
    setBusy(true);
    setNote(null);
    // Step 9 (review I-2): the app's fee goes with the words only when this page showed one.
    const ownEmail = readOwnEmail();
    const result = await hostedCheckoutPay(id, {
      ...(view ? payBodyOf(view, words ?? { name: '', message: '' }) : {}),
      ...payFeeOf(view),
    });
    if (result.ok) {
      try {
        // The receipt token stays in this tab: it never travels through the payment partner's pages.
        sessionStorage.setItem(
          statusTokenKey(result.data.tipId),
          result.data.statusToken,
        );
      } catch {
        // Without session storage the receipt asks for its full link; the payment still works.
      }
      await handOverEmail(result.data.tipId, ownEmail);
      location.assign(
        withToken(
          result.data.checkoutUrl,
          result.data.tipId,
          result.data.statusToken,
        ),
      );
      return;
    }
    setBusy(false);
    setNote(payNoteOf(result.code, view?.returnHost ?? null));
    // It may have expired, been paid or started meanwhile: show what it is now.
    const fresh = await hostedCheckoutRead(id);
    if (fresh.ok) setRead({ kind: 'view', view: fresh.data });
  };

  if (read.kind === 'not-found')
    // Board C7: no checkout, so no creator: Classic, and nothing about the link is echoed.
    return wrap(
      <Quiet
        state="not-found"
        title="We couldn’t find this tip link"
        actions={
          <Link className="tpr-glink" href="/">
            Go to TipMe
          </Link>
        }
      >
        The link may be incomplete or mistyped. Go back to the site you came
        from and start your tip again.
      </Quiet>,
    );
  if (read.kind === 'unavailable')
    return wrap(
      <Quiet
        state="unavailable"
        live
        title="This page is unavailable"
        actions={
          <button
            type="button"
            className="tpr-pill tpr-pill--pp"
            onClick={() => {
              setRead({ kind: 'loading' });
              setRound((n) => n + 1);
            }}
          >
            Try again
          </button>
        }
      >
        We couldn’t load this tip just now. Check your connection, then try
        again.
      </Quiet>,
    );
  // The tip waits for its page's look (a moment at most), so it never changes style while open.
  if (!view || look === 'pending') return <HostedCheckoutLoading />;

  const name = view.recipientDisplayName;
  const amount = <Money minor={view.amountMinor} />;
  // App fees (step 9, board F6): an app's fee on top of the tip. The giant amount stays the tip; the
  // total is the last line, the Pay button and the busy line.
  const appFee = view.appFee ?? null;
  const total = appFee ? <Money minor={appFee.totalMinor} /> : amount;
  const host = view.returnHost;
  const back = view.returnUrl;

  let screen: ReactNode;
  if (view.status === 'expired')
    // Board C4. A checkout expires only while Pay was never pressed, so nothing was charged.
    screen = (
      <Quiet
        state="expired"
        title="This tip link has expired"
        sum={
          <p className="tpr-sum">
            <span className="tpr-ini" aria-hidden="true">
              {initialOf(name)}
            </span>
            <span>
              {amount} tip to {name}
            </span>
          </p>
        }
        actions={back ? <ReturnBack href={back} /> : null}
      >
        {`Tip links can be paid for 60 minutes. You weren’t charged. Go back to ${host ?? 'the site you came from'} to start a new tip.`}
      </Quiet>
    );
  else if (view.status === 'paid') {
    // Board C5: never on its own to the receipt; only the tab that paid holds its token.
    const here = paidHere(session(), view.tipId);
    screen = (
      <Quiet
        state="paid"
        mark={
          <span className="tpr-mk" aria-hidden="true">
            <Icon d={TICK} />
          </span>
        }
        title="This tip is already paid"
        actions={
          here || back ? (
            <>
              {here && view.tipId && (
                <Link
                  className="tpr-pill tpr-pill--pp"
                  href={`/tip/${view.tipId}`}
                >
                  See your receipt
                </Link>
              )}
              {back && <ReturnBack href={back} outline={here} />}
            </>
          ) : null
        }
      >
        {name} got this {amount} tip, confirmed by our payment partner. There’s
        nothing more to pay.
        {here
          ? null
          : ' Your receipt is in the tab you paid from, or at the receipt link you copied.'}
      </Quiet>
    );
  } else if (view.status === 'failed')
    // Not drawn on the boards: the receipt's own words for a payment that didn't go through (C8).
    screen = (
      <Quiet
        state="failed"
        title="This payment didn’t go through"
        actions={back ? <ReturnBack href={back} /> : null}
      >
        {`Your tip to ${name} wasn’t sent. To try again, go back to ${host ?? 'the site you came from'} and start a new tip.`}
      </Quiet>
    );
  else {
    // Boards C1, C2, C3 and C6: the tip card.
    const next = nextWordsOf(view);
    const shown = note ?? (view.status === 'paying' ? next.started : null);
    const dead = shown?.dead === true;
    const carryOn = shown?.carryOn === true || view.status === 'paying';
    const retry = Boolean(shown && !dead && !shown.carryOn);
    const business = view.recipientVerifiedBusiness === true;
    // Until Pay is pressed, the supporter can change or remove the site's words (C1); after, the
    // fields are gone (boards C2, C3, C6 have none), and only from an API that takes the words.
    const editing = wordsEditable(view, shown, pressed);
    const typed = words ?? { name: '', message: '' };
    const from = tipFromOf(view, typed.name, pressed);
    screen = (
      <div className="tpr-r" data-tpr="checkout">
        <div>
          {host && (
            <p className="tpr-from">
              <Icon d={EXT} />
              <span>
                Started on <b>{host}</b>
              </span>
            </p>
          )}
          <div className="tpr-to">
            {business ? (
              <span className="tpr-tile" aria-hidden="true">
                {initialOf(name)}
              </span>
            ) : (
              <span className="tpr-face" aria-hidden="true">
                <Face view={view} size={112} />
              </span>
            )}
            <div className="tpr-to__n">
              <h1>
                <span className="tpr-k">You’re tipping</span> {name}
              </h1>
              {business ? (
                <span className="tpr-vb">
                  <Icon d={TICK} />
                  Verified business
                </span>
              ) : (
                view.recipientHandle && (
                  <span className="tpr-handle">@{view.recipientHandle}</span>
                )
              )}
            </div>
          </div>
          {!editing && from && (
            <p className="tpr-by">
              Tip from <b>{from}</b>
            </p>
          )}
        </div>
        <div>
          <section className="tpr-pay" aria-labelledby="hosted-checkout-tip">
            <h2 id="hosted-checkout-tip">Your tip</h2>
            <p className="tpr-pay__big" aria-hidden="true">
              {amount}
            </p>
            <dl>
              <div>
                <dt>Tip</dt>
                <dd>{amount}</dd>
              </div>
              {appFee && (
                <div className="tpr-pay__fee">
                  <dt>
                    {appFee.appName}’s fee{' '}
                    <small>added by the app, not TipMe</small>
                  </dt>
                  <dd>
                    <Money minor={appFee.feeMinor} />
                  </dd>
                </div>
              )}
              <div className="tpr-pay__tot">
                <dt>Total</dt>
                <dd>{total}</dd>
              </div>
            </dl>
            {editing && (
              <>
                <div className="tpr-fld">
                  <label htmlFor={`${fieldId}-name`}>
                    Your name (optional)
                  </label>
                  <input
                    id={`${fieldId}-name`}
                    type="text"
                    maxLength={NAME_LIMIT}
                    autoComplete="name"
                    value={typed.name}
                    readOnly={busy}
                    aria-describedby={`${fieldId}-name-hint`}
                    onChange={(event) =>
                      setWords({ ...typed, name: event.target.value })
                    }
                  />
                  <p className="tpr-fld__hint" id={`${fieldId}-name-hint`}>
                    {`Shown to ${name} with your tip. Leave it empty to stay anonymous.`}
                  </p>
                </div>
                <div className="tpr-fld">
                  <label htmlFor={`${fieldId}-message`}>
                    Personal message (optional)
                  </label>
                  <textarea
                    id={`${fieldId}-message`}
                    maxLength={MESSAGE_LIMIT}
                    value={typed.message}
                    readOnly={busy}
                    aria-describedby={`${fieldId}-message-hint`}
                    onChange={(event) =>
                      setWords({ ...typed, message: event.target.value })
                    }
                  />
                  <p className="tpr-fld__hint" id={`${fieldId}-message-hint`}>
                    {`${typed.message.length}/${MESSAGE_LIMIT} characters. Sent with your tip.`}
                  </p>
                </div>
              </>
            )}
            <div className="tpr-plive" aria-live="polite">
              {shown && !busy && (
                <div className={`tpr-msg tpr-msg--${shown.tone}`}>
                  <Icon d={shown.tone === 'calm' ? INFO : WARN} />
                  <span>
                    <b>{shown.title}</b>
                    {shown.body}
                  </span>
                </div>
              )}
              {busy && (
                <p className="tpr-stat">
                  {next.own ? (
                    'Opening your payment.'
                  ) : (
                    <>
                      Taking you to our payment partner to pay {total}. Keep
                      this tab open.
                    </>
                  )}
                </p>
              )}
            </div>
            {editing && (
              <p className="tpr-share">
                <Icon d={INFO} />
                {/* A new tab, so the supporter's edits stay here (review m-4). */}
                <a href={SHARE_LINK} target="_blank" rel="noopener">
                  {shareLineOf(view)}
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>
              </p>
            )}
            {busy ? (
              <button
                type="button"
                className="tpr-pill tpr-paybtn"
                disabled
                aria-busy="true"
              >
                <span className="tpr-dots" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
                {next.busy}
              </button>
            ) : dead ? (
              back && <ReturnBack href={back} className="tpr-paybtn" />
            ) : (
              <button
                type="button"
                className={`tpr-pill tpr-paybtn${retry ? ' tpr-pill--ol' : ''}`}
                onClick={() => void pay()}
              >
                {retry ? (
                  'Try again'
                ) : carryOn || next.own ? (
                  'Continue to payment'
                ) : (
                  <span>Pay {total}</span>
                )}
              </button>
            )}
            {!dead && (
              <p className="tpr-trust">
                <Icon d={LOCK} />
                <span>{next.trust}</span>
              </p>
            )}
            {host && !dead && (
              <p className="tpr-next">
                {`You’ll see your receipt, then a link back to ${host}.`}
              </p>
            )}
          </section>
        </div>
      </div>
    );
  }

  return (
    <>
      {look && <style>{look.css}</style>}
      {wrap(screen, view.status, look?.style)}
    </>
  );
}

/** The page's own scope (board .pbck), with what tests read: the status and the look. */
function wrap(screen: ReactNode, status?: string, style = 'classic') {
  return (
    <div
      className="tpr-ck"
      data-checkout
      data-status={status}
      data-look={style}
    >
      {screen}
    </div>
  );
}
