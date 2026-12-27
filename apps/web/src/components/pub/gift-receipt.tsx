'use client';
import Link from 'next/link';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { useGiftReceipt } from '@/app/gift/[giftId]/use-gift-receipt';
import { CARD } from '@/app/pay/[tipId]/pay-pieces';
import { NavIcon } from '@/components/dashboard-poster/nav-icon';
import { Heart } from '@/components/dashboard-redesign/heart';
import { HeartButton } from '@/components/dashboard-redesign/heart-button';
import { GIFT_FINAL } from '@/components/giving/gift-receipt-card';
import { Money } from '@/components/money';
import { useGiftLook } from '@/components/tip-receipt-poster/use-receipt-look';
import { API_ORIGIN } from '@/lib/avatar-source';
import { CONNECTION_COPY } from '@/lib/connection-copy';
import { giftWords } from '@/lib/giving/give-one';
import { givingImageSource } from '@/lib/giving/giving-look-css';
import { dateTimeOf } from '@/lib/lagos-time';
import { giverReceiptView } from '@/lib/poster-giving-receipt';
import { PubCarry } from './pub-carry';
import { PubOrg } from './pub-org';
import { PubButton, PubNote, pubButton } from './pub-parts';
import { PubQuiet } from './pub-quiet';

// The redesigned giver's receipt (batch 11, approved on the review board, 27 Dec 2026), behind the
// public_redesign switch, in the organisation's own style. Only the drawing is new: the token, the
// checks and what makes a gift confirmed are today's (useGiftReceipt).

const COPY = GIVING_COPY.receipt;
/** A longer name is said once, in the heading, and not again in the link under it. */
const LONG_NAME = 24;

export function GiftReceiptLoading() {
  return (
    <div className="pub-two pub-two--mid" role="status">
      <h1 className="sr-only">{COPY.loadingLabel}</h1>
      <div className="pub-after">
        <span
          className="pub-bone"
          style={{ width: 96, height: 96, borderRadius: 27 }}
        />
        <span className="pub-bone" style={{ width: '80%', height: 56 }} />
        <span className="pub-bone" style={{ width: '60%', height: 22 }} />
      </div>
      <div className="pub-card pub-after">
        <span className="pub-bone" style={{ width: '50%', height: 28 }} />
        {[1, 2, 3, 4].map((row) => (
          <span key={row} className="pub-bone" style={{ height: 26 }} />
        ))}
        <span className="pub-bone" style={{ height: 56 }} />
      </div>
    </div>
  );
}

const home = (
  <Link className={pubButton('go')} href="/">
    {GIVING_COPY.page.goToTipMe}
  </Link>
);
const wondering = (
  <div className="pub-one__heart">
    <HeartButton mood="wonder" />
  </div>
);

export function GiftReceipt() {
  const { screen, noAnswer, online, stopped, copied, copyReceipt, checkAgain } =
    useGiftReceipt();
  const receipt = screen.kind === 'gift' ? screen.receipt : null;
  const look = useGiftLook(receipt?.organisation.slug ?? null);
  const view = giverReceiptView(screen.kind, noAnswer, stopped);

  if (view === 'unreachable')
    return (
      <PubQuiet
        title={COPY.noAnswerTitle}
        actions={
          <PubButton kind="go" onClick={checkAgain}>
            {COPY.checkAgain}
          </PubButton>
        }
      >
        Your gift is safe. Check your connection, then try again.
      </PubQuiet>
    );
  if (view === 'incomplete')
    return (
      <PubQuiet heart={wondering} title={COPY.incompleteTitle} actions={home}>
        Open the full link you copied, or use the same browser tab you gave
        from.
      </PubQuiet>
    );
  if (view === 'not-found')
    return (
      <PubQuiet heart={wondering} title={COPY.notFoundTitle} actions={home}>
        {COPY.notFoundHelp}
      </PubQuiet>
    );
  // The gift waits for the organisation's look (a moment at most), so it never changes style while open.
  if (!receipt || look === 'pending') return <GiftReceiptLoading />;

  const { status, organisation, branch, category, amountMinor } = receipt;
  const { name, slug } = organisation;
  const logo = givingImageSource(organisation.logoPath, API_ORIGIN);
  const page = `/give/${slug}`;
  const given = status === 'successful';
  const failed = status === 'failed';
  const waiting = !GIFT_FINAL.has(status);
  const { title, words } = giftWords(receipt, { stopped, online });

  // One tree for every state, so the live region stays mounted from waiting to confirmed and only its
  // words change: a region that arrives with its words is often not read out.
  return (
    <>
      {look && <style>{look.css}</style>}
      <div
        className="pub-two pub-two--mid"
        data-receipt={status}
        data-look={look?.style ?? 'lilac'}
      >
        <div>
          {waiting ? (
            <PubCarry
              still={stopped || !online || noAnswer}
              from={CARD}
              amountMinor={amountMinor}
              name={name}
              face={<PubOrg name={name} src={logo} />}
            />
          ) : (
            <div className="pub-land" aria-hidden="true">
              <PubOrg name={name} src={logo} />
              {/* The heart lands only once the API says confirmed: never on a failed or returned gift. */}
              {given && (
                <span className="pub-land__heart">
                  <Heart mood="glad" />
                </span>
              )}
            </div>
          )}
          <div role="status" aria-live="polite" data-status-live>
            <h1 className="pub-big">{title}</h1>
            {words && <p className="pub-big__more">{words}</p>}
          </div>
          {(given || status === 'refunded') && (
            <p className="pub-big__back">
              <Link className="pub-link" href={page}>
                Back to{' '}
                {name.length > LONG_NAME ? 'their page' : `${name}’s page`}
              </Link>
            </p>
          )}
        </div>
        <section className="pub-card" aria-labelledby="receipt-title">
          <h2
            id="receipt-title"
            className={waiting || failed ? 'sr-only' : undefined}
          >
            {waiting || failed ? 'This gift' : COPY.detailsTitle}
          </h2>
          <dl className="pub-rows">
            <div>
              <dt>Your gift</dt>
              <dd>
                <Money minor={amountMinor} />
              </dd>
            </div>
            <div>
              <dt>To</dt>
              <dd>{name}</dd>
            </div>
            {branch && (
              <div>
                <dt>{COPY.branchLabel}</dt>
                <dd>{branch}</dd>
              </div>
            )}
            <div>
              <dt>For</dt>
              <dd>{category}</dd>
            </div>
            <div>
              <dt>{COPY.dateLabel}</dt>
              <dd>
                <time dateTime={receipt.createdAt}>
                  {dateTimeOf(receipt.createdAt)}
                </time>
              </dd>
            </div>
            <div>
              <dt>{COPY.referenceLabel}</dt>
              <dd>{receipt.reference}</dd>
            </div>
          </dl>
          {given && <p className="tm-hint">{receipt.paidVia}.</p>}
          {waiting && !online ? (
            <PubNote tone="bad" title="You’re offline">
              Your gift is safe. Nothing changes while we can’t see it.
            </PubNote>
          ) : (
            waiting &&
            noAnswer &&
            !stopped && (
              <PubNote tone="bad" title="Connection lost">
                {CONNECTION_COPY.receiptNoAnswer}
              </PubNote>
            )
          )}
          {failed && <p className="tm-hint">{COPY.failedNote}</p>}
          <div className="pub-acts">
            {failed && (
              <Link className={pubButton('go')} href={page}>
                Give again
              </Link>
            )}
            {stopped && waiting && (
              <PubButton kind="go" onClick={checkAgain}>
                {COPY.checkAgain}
              </PubButton>
            )}
            <PubButton onClick={() => void copyReceipt()}>
              <NavIcon name={copied ? 'check' : 'copy'} />
              {copied ? COPY.linkCopied : COPY.copyLink}
            </PubButton>
          </div>
          <p className="tm-hint">
            Keep this link. It’s the only way back to this receipt.
          </p>
        </section>
      </div>
    </>
  );
}
