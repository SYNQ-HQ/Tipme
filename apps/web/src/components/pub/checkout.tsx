'use client';
import { useId } from 'react';
import Link from 'next/link';
import { firstNameOf, type HostedCheckoutView as View } from '@tipme/contracts';
import {
  MESSAGE_LIMIT,
  NAME_LIMIT,
  tabStorage,
  useHostedCheckout,
} from '@/app/checkout/[id]/use-hosted-checkout';
import { HeartButton } from '@/components/dashboard-redesign/heart-button';
import { NavIcon } from '@/components/dashboard-poster/nav-icon';
import { returnHostOf } from '@/components/developer-return-link';
import { Money } from '@/components/money';
import { useReceiptLook } from '@/components/tip-receipt-poster/use-receipt-look';
import { formatNaira } from '@/lib/demo-amount';
import {
  nextWordsOf,
  paidHere,
  SHARE_LINK,
  shareLineOf,
  tipFromOf,
  wordsEditable,
} from '@/lib/hosted-checkout-notes';
import { possessive } from '@/lib/oauth/scope-words';
import { safeReturnHref } from '@/lib/return-back';
import { PubFace } from './pub-face';
import { PubButton, PubNote, pubButton } from './pub-parts';
import { PubQuiet } from './pub-quiet';

// The redesigned checkout another app or site opens (approved on the review board, 25 Dec 2026),
// behind the dashboard_redesign switch: the payment page, one step earlier. Only the drawing is new:
// the reads, the supporter's words and Pay are today's (useHostedCheckout), and so is every rule
// about what may be said when (lib/hosted-checkout-notes.ts).

/** The page still being read: its shape, said once. */
export function CheckoutLoading() {
  return (
    <div
      className="pub-two pub-two--mid"
      role="status"
      aria-label="Loading your tip"
    >
      <span className="pub-bone" style={{ height: 60, width: '70%' }} />
      <div className="pub-card pub-pay__bones">
        {['60%', '100%', '100%', '100%'].map((width, row) => (
          <span key={row} className="pub-bone" style={{ height: 56, width }} />
        ))}
      </div>
    </div>
  );
}

/** Back to the site that sent them, in this tab; nothing when it gave no address to go back to. */
function Back({ view, plain }: { view: View; plain?: boolean }) {
  const href = view.returnUrl && safeReturnHref(view.returnUrl);
  return href ? (
    <a
      className={pubButton(plain ? 'plain' : 'go')}
      href={href}
      rel="noreferrer"
    >
      Back to {returnHostOf(href)}
    </a>
  ) : null;
}

const heart = (mood: 'glad' | 'wonder') => (
  <div className="pub-one__heart">
    <HeartButton mood={mood} />
  </div>
);

export function Checkout() {
  const { read, view, note, busy, pressed, words, setWords, reload, pay } =
    useHostedCheckout();
  const handle = view?.recipientHandle ?? null;
  // The creator's page style, as paying and the receipt have it; a business is lilac.
  const asked = useReceiptLook(handle, !view?.recipientVerifiedBusiness, true);
  const look = handle ? asked : null;

  if (read.kind === 'not-found')
    return (
      <PubQuiet
        title="We couldn’t find this tip link"
        heart={heart('wonder')}
        actions={
          <Link className={pubButton('go')} href="/">
            Go to TipMe
          </Link>
        }
      >
        The link may be incomplete or mistyped. Go back to the site you came
        from and start your tip again.
      </PubQuiet>
    );
  if (read.kind === 'unavailable')
    return (
      <PubQuiet
        title="This page is unavailable"
        actions={
          <PubButton kind="go" onClick={reload}>
            Try again
          </PubButton>
        }
      >
        We couldn’t load this tip just now. Check your connection, then try
        again.
      </PubQuiet>
    );
  // The tip waits for its page's look (a moment at most), so it never changes style while open.
  if (!view || look === 'pending') return <CheckoutLoading />;
  return (
    <>
      {look && <style>{look.css}</style>}
      <div
        className="pub-flow pub-check"
        data-status={view.status}
        data-look={look?.style ?? 'lilac'}
      >
        {view.status === 'pending' || view.status === 'paying' ? (
          <ToPay {...{ view, note, busy, pressed, words, setWords, pay }} />
        ) : (
          <Over view={view} />
        )}
      </div>
    </>
  );
}

/** A checkout that can't be paid any more: expired, paid, or its payment failed. */
function Over({ view }: { view: View }) {
  const { status, tipId, recipientDisplayName: name } = view;
  const host = view.returnHost ?? 'the site you came from';
  const here = status === 'paid' && paidHere(tabStorage(), tipId);
  const [title, say]: [string, string] =
    status === 'expired'
      ? // A checkout expires only while Pay was never pressed, so nothing was charged.
        [
          'This tip link has expired',
          `Tip links can be paid for 60 minutes. You weren’t charged. Go back to ${host} to start a new tip.`,
        ]
      : status === 'paid'
        ? // Never on its own to the receipt: only the tab that paid holds its token.
          [
            'This tip is already paid',
            here
              ? 'There’s nothing more to pay.'
              : 'There’s nothing more to pay. Your receipt is in the tab you paid from, or at the receipt link you copied.',
          ]
        : [
            'This payment didn’t go through',
            `Your tip to ${name} wasn’t sent. To try again, go back to ${host} and start a new tip.`,
          ];
  return (
    <PubQuiet
      title={title}
      heart={status === 'paid' && heart('glad')}
      after={
        <div className="pub-mini pub-mini--in">
          <PubFace src={view.recipientAvatarPath} name={name} size={40} />
          <p>
            <b>
              <Money minor={view.amountMinor} /> to {name}
            </b>
          </p>
        </div>
      }
      actions={
        (here || view.returnUrl) && (
          <>
            {here && (
              <Link className={pubButton('go')} href={`/tip/${tipId}`}>
                See your receipt
              </Link>
            )}
            <Back view={view} plain={here} />
          </>
        )
      }
    >
      {say}
    </PubQuiet>
  );
}

type Logic = ReturnType<typeof useHostedCheckout>;

/** Who the tip is for, the amount, the supporter's words until Pay is pressed, and Pay. */
function ToPay({
  view,
  note,
  busy,
  pressed,
  words,
  setWords,
  pay,
}: { view: View } & Pick<
  Logic,
  'note' | 'busy' | 'pressed' | 'words' | 'setWords' | 'pay'
>) {
  const id = useId();
  const { recipientDisplayName: name, returnHost: host } = view;
  const business = view.recipientVerifiedBusiness === true;
  const appFee = view.appFee ?? null;
  const totalMinor = appFee?.totalMinor ?? view.amountMinor;
  const total = <Money minor={totalMinor} />;
  const next = nextWordsOf(view);
  const shown = note ?? (view.status === 'paying' ? next.started : null);
  const dead = shown?.dead === true;
  const editing = wordsEditable(view, shown, pressed);
  const typed = words ?? { name: '', message: '' };
  const from = editing ? null : tipFromOf(view, typed.name, pressed);
  const press = busy
    ? next.own
      ? 'Opening your payment'
      : next.busy
    : shown && !shown.carryOn
      ? 'Try again'
      : shown && !shown.newTotal
        ? 'Continue to payment'
        : null;
  return (
    <div className="pub-two pub-two--mid">
      <div>
        {host && (
          <p className="pub-pay__site">
            Started on <b>{host}</b>
          </p>
        )}
        <div className="pub-mini">
          <PubFace src={view.recipientAvatarPath} name={name} size={52} />
          <h1>
            <small>You’re tipping </small>
            <b>{name}</b>
            {(business || view.recipientHandle) && (
              <small>
                {business ? 'Verified business' : `@${view.recipientHandle}`}
              </small>
            )}
          </h1>
        </div>
        {host && !dead && (
          <p className="pub-check__next">
            You’ll see your receipt, then a link back to {host}.
          </p>
        )}
      </div>
      <section className="pub-card" aria-labelledby={`${id}-tip`}>
        <h2 className="sr-only" id={`${id}-tip`}>
          Your tip
        </h2>
        <p
          className="pub-amount"
          data-long={formatNaira(totalMinor).length > 8 || undefined}
        >
          {total}
        </p>
        {(appFee || from) && (
          <dl className="pub-rows">
            {appFee && (
              <>
                <div>
                  <dt>Tip</dt>
                  <dd>
                    <Money minor={view.amountMinor} />
                  </dd>
                </div>
                <div>
                  <dt>
                    {possessive(appFee.appName)} fee
                    <small>Added by the app, not TipMe</small>
                  </dt>
                  <dd>
                    <Money minor={appFee.feeMinor} />
                  </dd>
                </div>
              </>
            )}
            {from && (
              <div>
                <dt>Tip from</dt>
                <dd>{from}</dd>
              </div>
            )}
          </dl>
        )}
        {editing && (
          <div className="pub-check__words">
            <label className="sr-only" htmlFor={`${id}-message`}>
              Personal message (optional)
            </label>
            <textarea
              id={`${id}-message`}
              className="pub-say"
              rows={3}
              maxLength={MESSAGE_LIMIT}
              placeholder={`Say something to ${business ? name : firstNameOf(name)}, if you like`}
              value={typed.message}
              aria-describedby={typed.message ? `${id}-count` : undefined}
              onChange={(event) =>
                setWords({ ...typed, message: event.target.value })
              }
            />
            {typed.message && (
              <p className="pub-count" id={`${id}-count`}>
                {typed.message.length} of {MESSAGE_LIMIT}
              </p>
            )}
            <div className="pub-line">
              <label htmlFor={`${id}-name`}>
                From<span className="sr-only">, your name (optional)</span>
              </label>
              <input
                id={`${id}-name`}
                maxLength={NAME_LIMIT}
                autoComplete="name"
                placeholder="your name, if you like"
                value={typed.name}
                aria-describedby={`${id}-anon`}
                onChange={(event) =>
                  setWords({ ...typed, name: event.target.value })
                }
              />
            </div>
            <p className="pub-hint" id={`${id}-anon`}>
              Leave it empty to stay anonymous.
            </p>
          </div>
        )}
        {shown && !busy && (
          <PubNote
            tone={shown.tone === 'calm' ? 'info' : shown.tone}
            title={shown.title}
          >
            {shown.body}
          </PubNote>
        )}
        <div className="pub-acts">
          {dead ? (
            <Back view={view} />
          ) : (
            <PubButton kind="go" busy={busy} onClick={() => void pay()}>
              {press ?? <span>Pay {total}</span>}
            </PubButton>
          )}
        </div>
        {editing && (
          <p className="pub-check__share">
            {/* A new tab, so the supporter's words stay here. */}
            <a href={SHARE_LINK} target="_blank" rel="noopener">
              <span>
                {shareLineOf(view)}
                <span className="sr-only"> (opens in a new tab)</span>
              </span>
            </a>
          </p>
        )}
        {!dead && (!next.own || editing) && (
          <p className="pub-pay__safe">
            <NavIcon name="lock" />
            <span>
              {next.own ? 'Next, pay by card or bank transfer.' : next.trust}
            </span>
          </p>
        )}
      </section>
    </div>
  );
}
