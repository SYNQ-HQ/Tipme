import type { ReactNode } from 'react';
import Link from 'next/link';
import { Wordmark } from '@/components/brand';
import { PosterSticker } from '@/components/dashboard-poster/poster-sticker';
import { AccountPosterStyles } from './account-poster-styles';

// The poster account pages (the account board, approved with its board-question defaults on 15 Dec
// 2026: account.css .acs, .acp, .acc, .acpr, .acgo, .acdone; account1.js poster, card, proms, stage,
// go, goLink, skel, sw), behind the dashboard_poster switch. The doorway between the landing page and
// the poster dashboard: a poster block (purple, or ink for account-trouble pages) beside one calm
// card. Presentation only: each page keeps today's logic in a hook its old view shares.
//
// Shared by every account page in the poster style (the claim link, email confirmation, recovery,
// page reset and referral link here; sign in, sign up and the welcome can use the same frame).
// Styles: account-poster.css, every rule under main.ap or the logo-only header (.ap-topwrap), loaded
// through AccountPosterStyles so a prefetch of these routes never preloads it.

/** The board's line icons (the reference's P.check, P.arrow and GI.warn). Decoration. */
export const ICON = {
  check: 'M5 12.5l4.5 4.5L19 7.5',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  warn: 'M12 9v4M12 17h.01M10.3 3.9L2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
} as const;

export function Icon({ d }: { d: string }) {
  return (
    <svg
      className="ap-i"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path d={d} />
    </svg>
  );
}

/**
 * The page around every state: the logo-only header (the tip-page rule; the site's header and footer
 * step aside), then the page's own main region on the calm base scene, light or dark as the device is.
 */
export function AccountPosterFrame({
  label,
  children,
}: {
  /** Which page and state, for the e2e tests and the photos. */
  label: string;
  children: ReactNode;
}) {
  return (
    <>
      <AccountPosterStyles />
      <div className="ap-topwrap">
        <header className="ap-top">
          <Link href="/" className="ap-logo" aria-label="TipMe home">
            <Wordmark className="ap-mark" label={null} />
          </Link>
        </header>
      </div>
      <main id="main" tabIndex={-1} className="ap" data-account-poster={label}>
        <div className="ap-w">{children}</div>
      </main>
    </>
  );
}

/** A headline with its one highlighted word (board hl: the last time the word appears). */
export function highlighted(text: string, word?: string): ReactNode {
  if (!word) return text;
  const at = text.lastIndexOf(word);
  if (at < 0) return text;
  return (
    <>
      {text.slice(0, at)}
      <em>{word}</em>
      {text.slice(at + word.length)}
    </>
  );
}

/** The board's "small headline" rule: a long title, or one long word, drops a size. */
const isLong = (title: string) =>
  title.length > 26 || title.split(' ').some((word) => word.length > 11);

export type PosterProps = {
  /** Ink (black) for trouble pages; purple otherwise. */
  ink?: boolean;
  chip?: string;
  title: string;
  /** The one highlighted word in the title. */
  highlight?: string;
  lede?: ReactNode;
  /** The done tick above the title (pops once; still under reduced motion). */
  done?: boolean;
  /** The heart sticker: on a purple poster unless told otherwise; never on ink. */
  sticker?: boolean;
};

/** The poster block (board .acp): chip, giant headline, one sentence. */
export function Poster({
  ink = false,
  chip,
  title,
  highlight,
  lede,
  done = false,
  sticker,
}: PosterProps) {
  const withSticker = sticker ?? (!ink && !done);
  return (
    <section
      className={`ap-poster${ink ? ' ap-poster--ink' : ''}`}
      aria-labelledby="ap-title"
    >
      {withSticker && (
        <PosterSticker kind="heart" style={{ ['--sr' as string]: '12deg' }} />
      )}
      {chip && <span className="ap-chip">{chip}</span>}
      {done && (
        <span className="ap-done" aria-hidden="true">
          <Icon d={ICON.check} />
        </span>
      )}
      <h1
        id="ap-title"
        tabIndex={-1}
        className={`ap-h1${isLong(title) ? ' ap-h1--s' : ''}`}
      >
        {highlighted(title, highlight)}
      </h1>
      {lede && <p className="ap-lede">{lede}</p>}
    </section>
  );
}

/**
 * The poster beside one calm card (board .acs): poster left and card right on a desktop, a short
 * poster on top on a phone; the promises under the poster (desktop) or the card (phone). `solo`
 * stacks the two in one centred column (the email confirmation).
 */
export function AccountStage({
  poster,
  promises,
  solo = false,
  cardLabel,
  children,
}: {
  poster: PosterProps;
  promises?: readonly string[];
  solo?: boolean;
  cardLabel?: string;
  children: ReactNode;
}) {
  return (
    <div className={`ap-s${solo ? ' ap-s--solo' : ''}`}>
      <Poster {...poster} />
      <section className="ap-card" aria-label={cardLabel}>
        {children}
      </section>
      {promises && (
        <ul className="ap-promises" aria-label="What to expect">
          {promises.map((promise) => (
            <li key={promise}>
              <Icon d={ICON.check} />
              {promise}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The card's waiting state (board skel): a status with its words for screen readers. */
export function CardSkeleton({ label }: { label: string }) {
  return (
    <div className="ap-sk" role="status" aria-label={label}>
      <span className="ap-sr">{label}</span>
      <span className="ap-gsk" />
      <span className="ap-gsk ap-gsk--f" />
      <span className="ap-gsk" style={{ width: '80%' }} />
      <span className="ap-gsk ap-gsk--b" />
    </div>
  );
}

/** A notice in the card (board .gslip): error, or done. */
export function CardSlip({
  tone,
  title,
  children,
}: {
  tone: 'error' | 'done';
  title: string;
  children: ReactNode;
}) {
  return (
    // Today's Slip: an error is an alert, anything else a status.
    <div
      className={`ap-slip ap-slip--${tone}`}
      role={tone === 'error' ? 'alert' : 'status'}
    >
      <span className="ap-slip__ic">
        <Icon d={tone === 'error' ? ICON.warn : ICON.check} />
      </span>
      <div className="ap-slip__txt">
        <b>{title}</b>
        <span>{children}</span>
      </div>
    </div>
  );
}

/** The big round action as a link (board goLink). */
export function GoLink({
  href,
  children,
  secondary = false,
}: {
  href: string;
  children: ReactNode;
  secondary?: boolean;
}) {
  return (
    <Link className={`ap-go${secondary ? ' ap-go--sec' : ''}`} href={href}>
      {children}
    </Link>
  );
}

/** The busy dots inside a pressed button (board .acdots). Decoration: the button says aria-busy. */
export function BusyDots() {
  return (
    <span className="ap-dots" aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}
