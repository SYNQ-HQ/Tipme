import type { CSSProperties, ReactNode } from 'react';
import Link from 'next/link';
import { Wordmark } from '@/components/brand';
import { API_ORIGIN, businessLogoSource } from '@/lib/avatar-source';
import { BusinessLogoTile } from '../business-logo-tile';
import { BusinessPosterStyles } from './business-poster-styles';

// The poster business pages' shared pieces (the public pages board, B1–B3, approved 16 Dec 2026):
// the poster look on ink (black) in light and dark alike, the TipMe logo alone in the header (the
// tip-page rule, 19 Nov), behind the dashboard_poster switch. Presentation only: every read, link,
// redirect and the tip form itself are today's. Styles: business-poster.css, under .bzp.

/** The board's pin (PIN), chevron and warning icons. Decoration. */
export function PinIcon() {
  return (
    <svg
      className="bzp-i"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M12 21s-6-5.5-6-11a6 6 0 0 1 12 0c0 5.5-6 11-6 11z" />
      <circle cx="12" cy="10" r="2" />
    </svg>
  );
}

export function ChevronIcon() {
  return (
    <svg
      className="bzp-i"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}

export function WarnIcon() {
  return (
    <svg
      className="bzp-i"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M12 9v4M12 17h.01M10.3 3.9L2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
    </svg>
  );
}

export function EyeIcon() {
  return (
    <svg
      className="bzp-i"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

/**
 * Every poster business page: its sheet, the logo-only header, then the page's main region.
 * `profilePage` keeps today's tip-page classes on the staff page, so the phone's Tip bar (the
 * form's own submit button, fixed at the foot by globals.css) works exactly as today.
 */
export function BusinessPosterFrame({
  label,
  profilePage = false,
  children,
}: {
  /** The state, for the e2e test and the photos. */
  label: string;
  profilePage?: boolean;
  children: ReactNode;
}) {
  return (
    <>
      <BusinessPosterStyles />
      <div className="bzp-topwrap">
        <header className="bzp-top">
          <Link href="/" className="bzp-logo" aria-label="TipMe home">
            <Wordmark className="bzp-mark" label={null} />
          </Link>
        </header>
      </div>
      <main
        id="main"
        tabIndex={-1}
        className={profilePage ? 'bzp profile-page' : 'bzp'}
        data-business-poster={label}
      >
        <div className="bzp-w">{children}</div>
      </main>
    </>
  );
}

/** The business's tile: its uploaded logo, or its initial (board .pbtile). */
export function PosterTile({
  name,
  logoPath,
}: {
  name: string;
  logoPath?: string | undefined;
}) {
  return (
    <BusinessLogoTile
      name={name}
      src={businessLogoSource(logoPath, API_ORIGIN)}
      className="bzp-tile"
    />
  );
}

/** "Verified business" and today's line under it (board ver()). Never approved or licensed (M10). */
export function PosterVerified() {
  return (
    <p className="bzp-ver" data-testid="business-verified">
      <b>
        <svg
          className="bzp-i"
          viewBox="0 0 24 24"
          aria-hidden="true"
          focusable="false"
        >
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
        Verified business
      </b>
      <span>
        TipMe checked this business’s name, address and contact when it joined.
      </span>
    </p>
  );
}

/** The business's name, big, with its line under it (board .pbname). */
export function PosterName({ name, line }: { name: string; line: string }) {
  return (
    <h1
      className="bzp-name"
      style={{ '--n': Array.from(name).length } as CSSProperties}
    >
      {name}
      <small>{line}</small>
    </h1>
  );
}

/** The ask beside the list, its first words coloured (board .pbask). */
export function PosterAsk({ ask, rest }: { ask: string; rest: string }) {
  return (
    <p className="bzp-ask">
      <em>{ask}</em> {rest}
    </p>
  );
}

/** The two columns: the business (sticky on a wide screen), then the list or form (board frame()). */
export function PosterColumns({
  side,
  children,
}: {
  side: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="bzp-biz">
      {side}
      <div className="bzp-pick">{children}</div>
    </div>
  );
}

/** The legal links, and any link before them (board foot()). */
export function PosterFoot({ before }: { before?: ReactNode }) {
  return (
    <footer className="bzp-foot">
      {before}
      <Link href="/legal/privacy">Privacy</Link>
      <Link href="/legal/terms">Terms</Link>
    </footer>
  );
}

/**
 * A quiet screen (board quiet()): a chip, the heading, one sentence with its phrase coloured, the
 * action, and an optional link. Used for "Not taking tips" and "Couldn't load".
 */
export function PosterQuiet({
  label,
  chip,
  title,
  say,
  phrase,
  action,
  foot,
  note,
}: {
  label: string;
  chip: string;
  title: string;
  say: string;
  /** The words of `say` drawn in the accent colour. */
  phrase: string;
  action: ReactNode;
  foot?: ReactNode;
  note?: ReactNode;
}) {
  const at = say.indexOf(phrase);
  return (
    <BusinessPosterFrame label={label}>
      <div className="bzp-quietw">
        {note}
        <section className="bzp-hd">
          <span className="bzp-chip">{chip}</span>
          <h1 className="bzp-h1">{title}</h1>
          <p className="bzp-say">
            {at < 0 ? (
              say
            ) : (
              <>
                {say.slice(0, at)}
                <em>{phrase}</em>
                {say.slice(at + phrase.length)}
              </>
            )}
          </p>
          <div className="bzp-acts">{action}</div>
          {foot && <div className="bzp-quiet">{foot}</div>}
        </section>
      </div>
    </BusinessPosterFrame>
  );
}

/**
 * The page can't take tips (board UNAVAIL, M11): one screen for every reason, so nothing is
 * revealed. Today's words.
 */
export function PosterUnavailable({
  note,
  place,
}: {
  note?: ReactNode;
  /** Only this place takes no tips now, not the business. */
  place?: boolean;
} = {}) {
  return (
    <PosterQuiet
      label="unavailable"
      chip="Not taking tips"
      title={
        place
          ? 'This place isn’t taking tips right now.'
          : 'This business isn’t taking tips on TipMe right now.'
      }
      say="If you came here from a code at a business, please ask a member of staff."
      phrase="ask a member of staff"
      action={
        <Link className="bzp-pill" href="/">
          Go to TipMe
        </Link>
      }
      note={note}
    />
  );
}

/**
 * TipMe couldn't look the page up (board RETRY): today's PageRetry words. A plain link, so it works
 * without scripts and asks again with a full load.
 */
export function PosterRetry({ href }: { href: string }) {
  return (
    <PosterQuiet
      label="unreachable"
      chip="Couldn’t load"
      title="Let’s try that again"
      say="We couldn’t load this page. No appreciation has been sent, so nothing is lost."
      phrase="nothing is lost"
      action={
        <a className="bzp-pill" href={href}>
          Try again
        </a>
      }
      foot={
        <Link className="bzp-glink" href="/">
          Back to TipMe
        </Link>
      }
    />
  );
}
