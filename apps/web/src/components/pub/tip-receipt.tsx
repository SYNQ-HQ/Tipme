'use client';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { firstNameOf, type TipStatusView } from '@tipme/contracts';
import { COLLECT_COPY } from '@tipme/contracts/copy';
import { CARD } from '@/app/pay/[tipId]/pay-pieces';
import { FINAL, useTipReceipt } from '@/app/tip/[tipId]/use-tip-receipt';
import { returnHostOf } from '@/components/developer-return-link';
import { Heart } from '@/components/dashboard-redesign/heart';
import { HeartButton } from '@/components/dashboard-redesign/heart-button';
import { NavIcon } from '@/components/dashboard-poster/nav-icon';
import { refundOf, STATEMENT_WORDS } from '@/components/charged';
import { Money } from '@/components/money';
import { usePaymentMode } from '@/components/payment-mode-context';
import { BACK } from '@/components/tip-receipt-poster/tip-receipt-parts';
import { useReceiptLook } from '@/components/tip-receipt-poster/use-receipt-look';
import { CONNECTION_COPY } from '@/lib/connection-copy';
import { dateTimeOf } from '@/lib/lagos-time';
import { paymentModeCopy } from '@/lib/payment-mode-copy';
import { pendingBusinessOf } from '@/lib/pending-tip';
import { receiptScene } from '@/lib/receipt-scene';
import { awaitsReturnLink, safeReturnHref } from '@/lib/return-back';
import { PubCarry, PubIcon } from './pub-carry';
import { PubFace } from './pub-face';
import { PubButton, PubNote, pubButton } from './pub-parts';
import { PubQuiet } from './pub-quiet';
import { ReceiptNoteForm, ReceiptStop } from './receipt-note';

// The redesigned receipt (approved on the review board, 25 Dec 2026), behind the public_redesign
// switch. Only the drawing is new: the token, the checks, what makes a tip paid, telling the site
// that opened it, the note and the choices are today's (useTipReceipt and the hooks beside it).

/** Nothing changes while we can't see it: said wherever TipMe can't be reached. */
const SAFE_LATER =
  'Your tip is safe to check later: nothing changes while we can’t see it.';

export function TipReceiptLoading() {
  return (
    <div
      className="pub-two pub-two--mid"
      role="status"
      aria-label="Loading your tip"
    >
      <div className="pub-after">
        <span
          className="pub-bone"
          style={{ width: 96, height: 96, borderRadius: '50%' }}
        />
        <span className="pub-bone" style={{ width: '80%', height: 56 }} />
        <span className="pub-bone" style={{ width: '60%', height: 22 }} />
      </div>
      <div className="pub-card pub-after">
        <span className="pub-bone" style={{ width: '50%', height: 28 }} />
        <span className="pub-bone" style={{ height: 48 }} />
        <span className="pub-bone" style={{ height: 56 }} />
      </div>
    </div>
  );
}

const home = (
  <Link className={pubButton('go')} href="/">
    Go to TipMe
  </Link>
);
const puzzled = (
  <div className="pub-one__heart">
    <HeartButton mood="wonder" />
  </div>
);

/** What is said while a tip isn't paid. No state here says or looks as if it is. */
function waitingWords(
  tip: TipStatusView,
  {
    stopped,
    online,
    site,
  }: Record<'stopped' | 'online', boolean> & {
    site: string | null;
  },
): { title: string; words: string } {
  const { displayName } = tip.recipient;
  const first = tip.team ? displayName : firstNameOf(displayName);
  if (tip.state === 'declined')
    return {
      title: 'This payment didn’t go through',
      words: `Your tip to ${first} wasn’t sent. ${
        site
          ? `To try again, go back to ${site} and start a new tip.`
          : tip.charge
            ? 'Try another card.'
            : 'Try another card, or pay by bank transfer.'
      }`,
    };
  if (tip.state === 'cancelled')
    return {
      title: 'This tip expired',
      words:
        'It wasn’t confirmed in time, so it was cancelled. If money left your account anyway, keep this receipt link and contact TipMe.',
    };
  const through = tip.state === 'collected';
  const title = through
    ? 'Your payment went through'
    : tip.state === 'checking' || stopped
      ? 'Still checking'
      : 'Checking your payment';
  const noSecond = through ? ' You don’t need to pay again.' : '';
  if (!online)
    return {
      title,
      words: `We’ll carry on when you’re back online.${noSecond}`,
    };
  if (stopped)
    return {
      title,
      words: `This is taking longer than usual.${noSecond} Keep your receipt link and check back later.`,
    };
  if (through)
    return { title, words: `We’re confirming the last details.${noSecond}` };
  return {
    title,
    words:
      tip.state === 'checking'
        ? 'Our payment partner hasn’t confirmed it yet. We only say it arrived once it has.'
        : 'This usually takes a moment.',
  };
}

export function TipReceipt({
  pilotNotice,
  invites = false,
}: {
  pilotNotice?: ReactNode;
  /** The tip_invites switch: someone else they'd like to tip, who isn't on TipMe. */
  invites?: boolean;
}) {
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
  // The creator's page style, but for a tip made at a business: those pages are lilac.
  const read = screen.kind === 'tip' ? screen.view : null;
  const look = useReceiptLook(
    read?.recipient.handle ?? null,
    !read || receiptScene(read, pendingBusinessOf(tipId)) === 'studio',
    true,
  );

  if (screen.kind === 'loading' && (noAnswer || stopped))
    return (
      <PubQuiet
        title="We can’t reach TipMe right now"
        actions={
          <PubButton kind="go" onClick={checkAgain}>
            Check again
          </PubButton>
        }
      >
        {SAFE_LATER} Check your connection, then try again.
      </PubQuiet>
    );
  if (screen.kind === 'incomplete')
    return (
      <PubQuiet
        heart={puzzled}
        title="This receipt link is incomplete"
        actions={home}
      >
        Open the full link you copied, or use the same browser tab you tipped
        from.
      </PubQuiet>
    );
  if (screen.kind === 'not-found')
    return (
      <PubQuiet
        heart={puzzled}
        title="We couldn’t find this tip"
        actions={home}
      >
        The receipt link may be incomplete or mistyped.
      </PubQuiet>
    );

  // The tip waits for its page's look (a moment at most), so it never changes style while open.
  if (screen.kind === 'loading' || look === 'pending')
    return <TipReceiptLoading />;

  const { view: tip } = screen;
  const { displayName: name, handle, avatarPath } = tip.recipient;
  // A team's name is said whole.
  const first = tip.team ? name : firstNameOf(name);
  const profile = `/@${handle}`;
  const paid = tip.state === 'paid';
  const ended = tip.state === 'declined' || tip.state === 'cancelled';
  const waiting = !FINAL.has(tip.state);
  // A tip started on a developer's site goes back there, never to a new tip here.
  const back = safeReturnHref(tip.returnUrl);
  const site = tip.returnHost ?? (back ? returnHostOf(back) : null);
  const said = paid ? null : waitingWords(tip, { stopped, online, site });
  const refunded = tip.refund ?? tip.charge?.refundedMinor;
  const sentBack = paid ? refundOf(tip) : null;
  const refundRow = sentBack && (
    <div data-testid="receipt-refund">
      <dt>
        Refunded
        <small>{sentBack.kept}</small>
      </dt>
      <dd>{sentBack.amount}</dd>
    </div>
  );
  const note = paid && token && tip.businessNote;
  const recognised = Boolean(tip.recognised && token);
  const canForget = Boolean(celebration || tip.recognised) && !forgotten;

  const toSite = back && (
    <a className={pubButton('go')} href={back} rel="noreferrer">
      <PubIcon d={BACK} />
      Back to {returnHostOf(back)}
    </a>
  );
  const slip = (
    <section className="pub-card" aria-labelledby="receipt-title">
      <h2 id="receipt-title" className={paid ? undefined : 'sr-only'}>
        {paid ? 'Your receipt' : 'This tip'}
      </h2>
      {copy.receiptBanner && <p className="pub-lede">{copy.receiptBanner}</p>}
      <dl className="pub-rows">
        {tip.charge ? (
          <>
            <div>
              <dt>{paid ? 'You paid' : 'Total'}</dt>
              <dd>
                <Money minor={tip.charge.totalMinor} currency="USD" />
              </dd>
            </div>
            {refundRow}
          </>
        ) : (
          <div>
            <dt>Your tip</dt>
            <dd>
              <Money minor={tip.amountMinor} />
            </dd>
          </div>
        )}
        {tip.appFee && (
          <>
            <div>
              <dt>{tip.appFee.appName}’s fee</dt>
              <dd>
                <Money minor={tip.appFee.feeMinor} />
              </dd>
            </div>
            <div>
              <dt>{paid ? 'You paid' : 'Total'}</dt>
              <dd>
                <Money minor={tip.appFee.paidMinor} />
              </dd>
            </div>
          </>
        )}
        <div>
          <dt>To</dt>
          <dd>{name}</dd>
        </div>
        {!tip.charge && refundRow}
        {paid && tip.completedAt && (
          <div>
            <dt>Date</dt>
            <dd>
              <time dateTime={tip.completedAt}>
                {dateTimeOf(tip.completedAt)}
              </time>
            </dd>
          </div>
        )}
        {tip.reference && (
          <div>
            <dt>Reference</dt>
            <dd>{tip.reference}</dd>
          </div>
        )}
      </dl>
      {/* TipMe took this payment, so the bank statement says TipMe. Only when the API says so. */}
      {paid && tip.collectedByTipMe && (
        <p className="tm-hint">
          {tip.charge ? STATEMENT_WORDS : COLLECT_COPY.receipt(name)}
        </p>
      )}
      {pilotNotice}
      {waiting && !online ? (
        <PubNote tone="bad" title="You’re offline">
          {SAFE_LATER}
        </PubNote>
      ) : (
        noAnswer && (
          <PubNote tone="bad" title="Connection lost">
            {CONNECTION_COPY.receiptNoAnswer}
          </PubNote>
        )
      )}
      {paid && celebration && <PubNote tone="info">{celebration}</PubNote>}
      <div className="pub-acts">
        {paid || ended ? toSite : null}
        {ended && !site && (
          <Link className={pubButton('go')} href={profile}>
            {tip.state === 'declined' ? 'Try again' : 'Start a new tip'}
          </Link>
        )}
        {stopped && waiting && (
          <PubButton kind="go" onClick={checkAgain}>
            Check again
          </PubButton>
        )}
        <PubButton onClick={() => void copyReceipt()}>
          <NavIcon name={copied ? 'check' : 'copy'} />
          {copied ? 'Receipt link copied' : 'Copy receipt link'}
        </PubButton>
      </div>
      {/* Quiet, and only once their tip has arrived. Not for someone going back to another site. */}
      {invites && paid && !refunded && !site && (
        <div className="pub-else">
          <p className="pub-lede">Someone else you’d like to tip?</p>
          <Link className="pub-link" href="/invite?new=1" prefetch={false}>
            Invite them to TipMe
          </Link>
        </div>
      )}
      {awaitsReturnLink(tip.state) && site && (
        <p className="pub-lede">
          A link back to {site} appears here once your payment is confirmed or
          doesn’t go through.
        </p>
      )}
      {paid && (recognised || canForget) && (
        <section className="pub-choices" aria-label="Your choices">
          {recognised && token && (
            <ReceiptStop
              tipId={tipId}
              token={token}
              handle={handle}
              name={first}
            />
          )}
          {canForget && (
            <button type="button" className="pub-link" onClick={forget}>
              Forget my tips on this phone
            </button>
          )}
        </section>
      )}
      {forgotten && (
        <p className="pub-choices" role="status">
          This phone no longer remembers your tips.
        </p>
      )}
    </section>
  );

  // One tree for every state, so the live region stays mounted from waiting to paid, declined or
  // expired and only its words change: a region that arrives with its words is often not read out.
  return (
    <>
      {look && <style>{look.css}</style>}
      <div
        className="pub-two pub-two--mid"
        data-receipt={tip.state}
        data-look={look?.style ?? 'lilac'}
        data-live={live}
      >
        <div>
          {paid && (
            <div className="pub-land" aria-hidden="true">
              <PubFace src={avatarPath} name={name} size={104} eager />
              {/* The heart lands beside them only once the API says paid, and never on a refund. */}
              {!refunded && (
                <span className="pub-land__heart">
                  <Heart mood="glad" />
                </span>
              )}
            </div>
          )}
          {waiting && (
            <PubCarry
              still={tip.state === 'checking' || stopped || !online || noAnswer}
              from={CARD}
              amountMinor={tip.amountMinor}
              charge={tip.charge}
              name={name}
              src={avatarPath}
            />
          )}
          <div role="status" aria-live="polite" data-status-live>
            <h1 className="pub-big">
              {said
                ? said.title
                : refunded
                  ? 'This tip was refunded'
                  : `${first} has your tip`}
            </h1>
            {said && <p className="pub-big__more">{said.words}</p>}
          </div>
          {paid && tip.thanks && !refunded && (
            <figure className="pub-thanks" data-style={tip.thanks.style}>
              <blockquote>{tip.thanks.line}</blockquote>
              {tip.thanks.signature && (
                <figcaption>{tip.thanks.signature}</figcaption>
              )}
            </figure>
          )}
          {paid && !site && (
            <p className="pub-big__back">
              <Link className="pub-link" href={profile}>
                Back to {first}’s page
              </Link>
            </p>
          )}
        </div>
        <div className="pub-after">
          {note && note.open && !note.written && (
            <ReceiptNoteForm
              tipId={tipId}
              token={token}
              person={note.person}
              business={note.business}
            />
          )}
          {slip}
        </div>
      </div>
    </>
  );
}
