'use client';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { returnHostOf } from '@/components/developer-return-link';
import { firstNameOf } from '@tipme/contracts';
import { COLLECT_COPY } from '@tipme/contracts/copy';
import { AvatarImage } from '@/components/avatar';
import { Money } from '@/components/money';
import { usePaymentMode } from '@/components/payment-mode-context';
import { FINAL, useTipReceipt } from '@/app/tip/[tipId]/use-tip-receipt';
import { hasAvatar } from '@/lib/avatar-source';
import { CONNECTION_COPY } from '@/lib/connection-copy';
import { dateTimeOf } from '@/lib/lagos-time';
import { paymentModeCopy } from '@/lib/payment-mode-copy';
import { readPendingTip } from '@/lib/pending-tip';
import { receiptScene } from '@/lib/receipt-scene';
import { awaitsReturnLink } from '@/lib/return-back';
import {
  Icon,
  ReceiptNote,
  ReceiptRecognition,
  ReturnBack,
  TICK,
  WARN,
} from './tip-receipt-parts';
import { useReceiptLook } from './use-receipt-look';

// The poster tip receipt behind the dashboard_poster switch (the public board's R1, owner 16 Dec
// 2026): L1 calm, in the creator's Page Studio style (Classic when there is none), light or dark as
// the page's style says; only a tip the API says is paid gets the tick (one pop, Q7), the heading
// and the receipt paper. Presentation only: the token, the checks, the reconnect check, "Check
// again", the celebration, the copy link, "Forget", the note and the choices are today's
// (useTipReceipt and the hooks beside it, moved out of today's view unchanged), and so is every
// word. The frame around it (logo-only header, plain footer, Q1) is tip-receipt-frame.tsx; the
// styles are tip-receipt-poster.css, under .tpr.

/** The business the tip form noted on this device for this tip, if any (presentation only). */
function pendingBusinessOf(tipId: string): string | null {
  try {
    return readPendingTip(sessionStorage, tipId).business;
  } catch {
    return null;
  }
}

/** A screen with no tip to show (board quiet): the heading, the sentence and the way on. */
function Quiet({
  title,
  children,
  action,
  state,
}: {
  title: string;
  children: ReactNode;
  action: ReactNode;
  state: string;
}) {
  return (
    <div className="tpr-r tpr-r--one" data-tpr={state}>
      <div>
        <section className="tpr-wait">
          <h1>{title}</h1>
          <p>{children}</p>
          <div className="tpr-acts">{action}</div>
        </section>
      </div>
    </div>
  );
}

/** Loading the tip (board r1 loading): said once to a screen reader. */
export function TipReceiptPosterLoading() {
  return (
    <div className="tpr-r tpr-r--one" data-tpr="loading">
      <div>
        <section className="tpr-wait" role="status">
          <span className="tpr-sr">Loading your tip</span>
          <span
            className="tpr-sk"
            aria-hidden="true"
            style={{ height: 46, width: '70%', borderRadius: 12 }}
          />
          <span
            className="tpr-sk"
            aria-hidden="true"
            style={{ height: 18, width: '90%' }}
          />
          <span
            className="tpr-sk"
            aria-hidden="true"
            style={{ height: 18, width: '60%' }}
          />
        </section>
      </div>
    </div>
  );
}

export function TipReceiptPoster({ pilotNotice }: { pilotNotice?: ReactNode }) {
  const copy = paymentModeCopy(usePaymentMode());
  const {
    tipId,
    token,
    screen,
    noAnswer,
    online,
    stopped,
    live,
    celebration,
    forgotten,
    copied,
    copyReceipt,
    forget,
    checkAgain,
  } = useTipReceipt();
  // A tip made at a business wears the business look (ink); a personal tip the creator's style.
  const scene =
    screen.kind === 'tip'
      ? receiptScene(screen.view, pendingBusinessOf(tipId))
      : 'studio';
  const look = useReceiptLook(
    screen.kind === 'tip' ? screen.view.recipient.handle : null,
    scene === 'studio',
  );

  if (screen.kind === 'loading' && (noAnswer || stopped))
    return (
      <Quiet
        state="unreachable"
        title="We can’t reach TipMe right now"
        action={
          <button
            type="button"
            className="tpr-pill tpr-pill--pp"
            onClick={checkAgain}
          >
            Check again
          </button>
        }
      >
        Your tip is safe to check later: nothing changes while we can’t see it.
        Check your connection, then try again.
      </Quiet>
    );
  if (screen.kind === 'incomplete')
    return (
      <Quiet
        state="incomplete"
        title="This receipt link is incomplete"
        action={
          <Link className="tpr-glink" href="/">
            Go to TipMe
          </Link>
        }
      >
        The private part of the link is missing, so we can’t show this tip. Open
        the full receipt link you copied, or use the same browser tab you tipped
        from.
      </Quiet>
    );
  if (screen.kind === 'not-found')
    return (
      <Quiet
        state="not-found"
        title="We couldn’t find this tip"
        action={
          <Link className="tpr-glink" href="/">
            Go to TipMe
          </Link>
        }
      >
        The receipt link may be incomplete or mistyped.
      </Quiet>
    );
  // The tip waits for its page's look (a moment, at most LOOK_WAIT_MS), so it never changes style
  // while open.
  if (screen.kind === 'loading' || look === 'pending')
    return <TipReceiptPosterLoading />;

  const { view: tip } = screen;
  const name = tip.recipient.displayName;
  const initial = Array.from(name.trim())[0]?.toUpperCase() ?? '';
  // Their photo when the API sends one (only while it is public), else their initial.
  const photo = tip.recipient.avatarPath;
  const amount = <Money minor={tip.amountMinor} />;
  const profile = `/@${tip.recipient.handle}`;
  const paid = tip.state === 'paid';
  const retry = tip.state === 'declined' || tip.state === 'cancelled';
  const showForget = (celebration || tip.recognised) && !forgotten;
  const showRecognition = Boolean(tip.recognised && token);
  // A tip made through a developer's checkout (board C8): "Back to <site>" replaces Done (paid) and
  // Try again (a new try starts on the site); while not final, one line says the link will appear.
  const back = tip.returnUrl ?? null;
  const site = tip.returnHost ?? (back ? returnHostOf(back) : null);
  const fromSite = site !== null;

  const copyButton = (
    <button
      type="button"
      className="tpr-pill tpr-pill--ol"
      onClick={() => void copyReceipt()}
    >
      {copied ? 'Receipt link copied' : 'Copy receipt link'}
    </button>
  );
  const notices = (
    <>
      {forgotten && (
        <p className="tpr-hint tpr-forgot" role="status">
          Forgotten. This phone no longer remembers your tips or keys.
        </p>
      )}
      {(noAnswer || (!online && !FINAL.has(tip.state))) && (
        <div className="tpr-slip" role="alert">
          <Icon d={WARN} />
          <span>
            <b>Connection lost</b>
            {online
              ? CONNECTION_COPY.receiptNoAnswer
              : CONNECTION_COPY.receiptOffline}
          </span>
        </div>
      )}
      {stopped && !FINAL.has(tip.state) && (
        <>
          <p className="tpr-more">
            This is taking longer than usual. Keep your receipt link and check
            back later.
          </p>
          <button
            type="button"
            className="tpr-pill tpr-pill--ol"
            onClick={checkAgain}
          >
            Check again
          </button>
        </>
      )}
    </>
  );

  // One tree for every state, so the live region stays mounted from waiting to paid, declined or
  // expired and only its words change (as today's view).
  return (
    <>
      {scene === 'studio' && look && <style>{look.css}</style>}
      {copy.receiptBanner && (
        <p className="tpr-pretend">{copy.receiptBanner}</p>
      )}
      <div
        className="tpr-r"
        data-tpr="tip"
        data-state={tip.state}
        data-live={live}
        data-scene={scene}
        data-look={scene === 'studio' ? (look?.style ?? 'classic') : undefined}
      >
        <div>
          {paid ? (
            <div className="tpr-av" aria-hidden="true">
              {hasAvatar(photo) ? (
                <AvatarImage
                  className="tpr-av__face"
                  src={photo}
                  name={name}
                  width={120}
                  height={120}
                  sizes="120px"
                />
              ) : (
                <span className="tpr-av__face">{initial}</span>
              )}
              <i>
                <Icon d={TICK} />
              </i>
            </div>
          ) : null}
          <section className={paid ? 'tpr-lead' : 'tpr-wait'}>
            <div
              role="status"
              aria-live="polite"
              className="tpr-live"
              data-status-live
            >
              {tip.state === 'waiting' && (
                <>
                  <span className="tpr-pulse" data-pulse aria-hidden="true" />
                  <h1>Checking your payment</h1>
                  <p>
                    This usually takes a moment. We’ll show you as soon as it’s
                    confirmed.
                  </p>
                </>
              )}
              {tip.state === 'checking' && (
                <>
                  <span className="tpr-pulse" data-pulse aria-hidden="true" />
                  <h1>Still checking</h1>
                  <p>
                    Our payment partner hasn’t confirmed your {amount} tip yet.
                    We keep checking, and we only show success once it’s
                    confirmed.
                  </p>
                </>
              )}
              {tip.state === 'collected' && (
                <>
                  {/* Not the paid styling: the tip is not confirmed until the details are final. */}
                  <h1>Your payment went through</h1>
                  <p>
                    Our payment partner has taken your {amount}. We’re
                    confirming the final details with them, and this receipt
                    will show the tip as complete once that’s done. You don’t
                    need to pay again.
                  </p>
                </>
              )}
              {paid && (
                <>
                  <h1>{name} got your tip.</h1>
                  <p className="tpr-leadline">
                    {tip.appFee ? (
                      <>
                        <Money minor={tip.appFee.paidMinor} /> (your {amount}{' '}
                        tip and {tip.appFee.appName}’s{' '}
                        <Money minor={tip.appFee.feeMinor} /> fee), confirmed by
                        our payment partner.
                      </>
                    ) : (
                      <>{amount}, confirmed by our payment partner.</>
                    )}
                  </p>
                </>
              )}
              {tip.state === 'declined' && (
                <>
                  <h1>This payment didn’t go through</h1>
                  <p>
                    {fromSite
                      ? `Your tip to ${name} wasn’t sent. To try again, go back to ${site} and start a new tip.`
                      : `Your tip to ${name} wasn’t sent. You can try again with another card or bank.`}
                  </p>
                </>
              )}
              {tip.state === 'cancelled' && (
                <>
                  <h1>This tip expired</h1>
                  <p>
                    It wasn’t confirmed in time, so it was cancelled. If money
                    left your account anyway, keep this receipt link and contact
                    TipMe.
                  </p>
                </>
              )}
            </div>
          </section>
          {paid && back && (
            <div className="tpr-backw">
              <ReturnBack href={back} />
            </div>
          )}
          {/* Outside the live region, so the announcement stays short. Older APIs send no line. */}
          {paid && tip.thanks && (
            <figure className="tpr-paper tpr-ty" data-style={tip.thanks.style}>
              <blockquote>
                <p>{tip.thanks.line}</p>
              </blockquote>
              {tip.thanks.signature && (
                <figcaption>{tip.thanks.signature}</figcaption>
              )}
            </figure>
          )}
          {paid &&
            token &&
            tip.businessNote?.open &&
            !tip.businessNote.written && (
              <ReceiptNote
                tipId={tipId}
                token={token}
                person={tip.businessNote.person}
                business={tip.businessNote.business}
              />
            )}
        </div>
        {paid ? (
          <div>
            <section
              className="tpr-rc"
              role="region"
              aria-labelledby="receipt-title"
            >
              <h2 id="receipt-title">
                Your receipt
                {tip.completedAt && <span>{dateTimeOf(tip.completedAt)}</span>}
              </h2>
              <div className="tpr-rc__amt" aria-hidden="true">
                {amount}
              </div>
              <dl>
                <div>
                  <dt>Your tip</dt>
                  <dd>{amount}</dd>
                </div>
                {tip.appFee && (
                  <>
                    <div>
                      <dt>{tip.appFee.appName}’s fee</dt>
                      <dd>
                        <Money minor={tip.appFee.feeMinor} />
                      </dd>
                    </div>
                    <div className="tpr-rc__paidtot">
                      <dt>You paid</dt>
                      <dd>
                        <Money minor={tip.appFee.paidMinor} />
                      </dd>
                    </div>
                  </>
                )}
                <div>
                  <dt>To</dt>
                  <dd>@{tip.recipient.handle}</dd>
                </div>
                {tip.reference && (
                  <div>
                    <dt>Reference</dt>
                    <dd>{tip.reference}</dd>
                  </div>
                )}
              </dl>
              {/* You collect (spec §2.2, ruling P16): TipMe took this payment, so the card statement
                  says TipMe. Only when the API says so; older APIs send nothing. */}
              {tip.collectedByTipMe && (
                <>
                  <p className="tpr-rc__paid">{COLLECT_COPY.receipt(name)}</p>
                  {/* Flow fixes #24: one plain line, no timing and no licence. */}
                  <p className="tpr-rc__paid" data-testid="receipt-pass-on">
                    {COLLECT_COPY.receiptPassOn(name)}
                  </p>
                </>
              )}
              {tip.refund && (
                <p className="tpr-rc__refund" data-testid="receipt-refund">
                  Refunded <Money minor={Number(tip.refund.refundedMinor)} />{' '}
                  (TipMe’s fee is kept)
                </p>
              )}
              {pilotNotice}
              {celebration && (
                <aside className="tpr-rec" aria-label="Your tips">
                  <span aria-hidden="true">✳</span>
                  <p>{celebration}</p>
                </aside>
              )}
              {copyButton}
              {!back && (
                <Link className="tpr-pill tpr-pill--pp" href={profile}>
                  Done
                </Link>
              )}
              {/* The supporter's choices about this tip. Older APIs send no `recognised`. */}
              {(showRecognition || showForget) && (
                <section className="tpr-ch" aria-label="Your choices">
                  {showRecognition && token && (
                    <ReceiptRecognition
                      tipId={tipId}
                      token={token}
                      handle={tip.recipient.handle}
                      name={firstNameOf(name)}
                    />
                  )}
                  {showForget && (
                    <button
                      type="button"
                      className="tpr-glink"
                      onClick={forget}
                    >
                      Forget my tips and keys on this phone
                    </button>
                  )}
                </section>
              )}
            </section>
            <Link className="tpr-own" href="/sign-up">
              Know someone who deserves a tip too? Get your own TipMe page
            </Link>
            {notices}
          </div>
        ) : (
          // Beside the live region on a desktop, under it on a phone: the figures the page already
          // has, then the next steps. A wrapper only; the live region above never moves.
          <div className="tpr-side">
            {tip.state === 'declined' && (
              // Decoration: the heading says it, so screen readers skip the stamp.
              <span className="tpr-not" aria-hidden="true">
                Not
                <br />
                sent
              </span>
            )}
            <p className="tpr-big">{amount}</p>
            {tip.reference && (
              <p className="tpr-ref">Reference {tip.reference}</p>
            )}
            {pilotNotice}
            {notices}
            {retry && back ? (
              <ReturnBack href={back} />
            ) : retry && !fromSite ? (
              <Link className="tpr-pill tpr-pill--pp" href={profile}>
                Try again
              </Link>
            ) : null}
            {copyButton}
            {awaitsReturnLink(tip.state) && site && (
              <p className="tpr-more">
                A link back to {site} appears here once your payment is
                confirmed or doesn’t go through.
              </p>
            )}
          </div>
        )}
      </div>
    </>
  );
}
