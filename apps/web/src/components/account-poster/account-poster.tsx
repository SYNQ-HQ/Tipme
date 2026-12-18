import type { CSSProperties, ReactNode, Ref } from 'react';
import Link from 'next/link';
import { Wordmark } from '@/components/brand';
import { AccountPosterStyles } from './account-poster-styles';
import { HeartSticker } from './heart-sticker';

// The poster account pages' one frame and shared pieces (the account boards, approved with every
// board-question default on 15 Dec 2026), behind the dashboard_poster switch: a poster block
// (purple, or ink) beside one calm card, under the logo-only header. Presentation only: each page
// keeps today's logic in a hook its old view shares. Ported from the boards' account1.js (poster,
// card, proms, prog, go, goLink, skel, sw) and account.css.
//
// Two sets of pages draw it, and the frame's `set` names which:
// - entry (A1–A7): sign in, sign up and the welcome. Their forms are the poster's own
//   (PosterEmailCodeForm, the handle and business steps).
// - link (A8–A12): the claim link, email confirmation, recovery, page reset and referral link.
//   Their cards hold today's form pieces (EmailCodeForm, InputField, CodeField), restyled.
// Styles: account-poster.css, every rule under .acx (the page) or .acx-topwrap (its header); the
// rules for each set's card contents under .acx--entry or .acx--link. Loaded through
// AccountPosterStyles, so a prefetch of these routes never preloads it.

/** The boards' line icons (P.check, P.arrow and GI.warn). Decoration. */
export const ICON = {
  check: 'M5 12.5l4.5 4.5L19 7.5',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  info: 'M12 8h.01M11 12h1v5h1M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
  warn: 'M12 9v4M12 17h.01M10.3 3.9L2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
} as const;

/** A line icon, 20px unless its place sizes it; `weight` is the stroke. Decoration. */
export function Icon({ d, weight = 2 }: { d: string; weight?: number }) {
  return (
    <svg
      className="acx-i"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d={d}
        fill="none"
        stroke="currentColor"
        strokeWidth={weight}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** The entry board's check (I('check')). */
export const CheckIcon = () => <Icon d={ICON.check} weight={2.6} />;

/** The entry board's arrow (I('arrow')). */
export const ArrowIcon = () => <Icon d={ICON.arrow} weight={2.2} />;

/**
 * The page around every state: the logo-only header (the tip-page rule; the site's header and
 * footer step aside, account-poster.css), then the page's own main region on the calm base scene.
 */
export function AccountPosterFrame({
  set,
  label,
  children,
}: {
  /** Which pages: sign in, sign up (entry); or a page opened from a link (link). */
  set: 'entry' | 'link';
  /** Which page and state, for the e2e tests and the photos. */
  label: string;
  children: ReactNode;
}) {
  return (
    <>
      <AccountPosterStyles />
      <div className="acx-topwrap">
        <header className="acx-top">
          <Link href="/" className="acx-logo" aria-label="TipMe home">
            <Wordmark className="acx-mark" label={null} />
          </Link>
        </header>
      </div>
      <main
        id="main"
        tabIndex={-1}
        className={`acx acx--${set}`}
        data-account-poster={label}
      >
        <div className="acx-w">{children}</div>
      </main>
    </>
  );
}

/** Splits a headline around its one highlighted word (the board's hl(): the last match). */
export function headlineParts(
  text: string,
  word: string | undefined,
): [string, string, string] {
  const at = word ? text.lastIndexOf(word) : -1;
  if (!word || at < 0) return [text, '', ''];
  return [text.slice(0, at), word, text.slice(at + word.length)];
}

/** The board's smaller headline (.ach1.s): over 26 letters, or a word over 11. */
export const longHeadline = (text: string) =>
  text.length > 26 || text.split(' ').some((word) => word.length > 11);

export type PosterProps = {
  /** Ink (black) for trouble pages and business sign-up; purple otherwise. */
  ink?: boolean;
  chip?: string;
  title: string;
  /** The one highlighted word in the title (black on purple, lilac on ink: the 12 Dec type rule). */
  highlight?: string;
  /** The headline's id (the poster is labelled by it). */
  titleId?: string;
  lede?: ReactNode;
  /** The done tick above the title (pops once; still under reduced motion). */
  done?: boolean;
  /** The heart sticker: on a purple poster unless told otherwise; never on ink or a done one. */
  sticker?: boolean;
  /** Before the headline (the welcome's own tick). */
  pre?: ReactNode;
  /** After the headline (the username link). */
  mid?: ReactNode;
  /** After the lede (the link to come, from the landing claim). */
  after?: ReactNode;
  /** The headline is for screen readers only (A5: the link is the giant thing). */
  srTitle?: boolean;
  /** Where a step change moves focus (the welcome). */
  titleRef?: Ref<HTMLHeadingElement>;
};

/** The poster block (board .acp): chip, giant headline with its one word, one sentence. */
export function AccountPoster({
  ink = false,
  chip,
  title,
  highlight,
  titleId = 'acx-title',
  lede,
  done = false,
  sticker = !ink && !done,
  pre,
  mid,
  after,
  srTitle = false,
  titleRef,
}: PosterProps) {
  const [before, hl, rest] = headlineParts(title, highlight);
  return (
    <section
      className={ink ? 'acx-p acx-p--ink' : 'acx-p'}
      aria-labelledby={titleId}
    >
      {sticker && <HeartSticker />}
      {chip && <span className="acx-chip">{chip}</span>}
      {done && (
        <span className="acx-done" aria-hidden="true">
          <Icon d={ICON.check} weight={3.2} />
        </span>
      )}
      {pre}
      <h1
        className={
          srTitle
            ? 'sr-only'
            : longHeadline(title)
              ? 'acx-h1 acx-h1--s'
              : 'acx-h1'
        }
        id={titleId}
        ref={titleRef}
        tabIndex={-1}
      >
        {before}
        {hl && <em>{hl}</em>}
        {rest}
      </h1>
      {mid}
      {lede && <p className="acx-lede">{lede}</p>}
      {after}
    </section>
  );
}

/**
 * The link to come, huge on the poster (board .aclink): hidden from screen readers, as today's
 * handle line is (the field and the status line carry it). It shrinks to fit, so a 30-letter
 * username stays on one line with no sideways scroll.
 */
export function HandleLink({ host, handle }: { host: string; handle: string }) {
  const shown = handle || 'yourusername';
  return (
    <p className="acx-link" aria-hidden="true">
      <small>{host}/@</small>
      <b style={{ '--n': Math.max(4, shown.length) } as CSSProperties}>
        <i>{shown}</i>
      </b>
    </p>
  );
}

/** Sign-up's three promises. */
export const SIGN_UP_PROMISES = [
  'No card or bank account to start',
  'You’ll add your bank account before your first withdrawal.',
  'Your email stays private',
  'Skip anything and finish later',
] as const;

/** The promises (board proms()): stamps under the poster, or under the card on phones. */
export function Promises({ items }: { items: readonly string[] }) {
  return (
    <ul className="acx-pr" aria-label="What to expect">
      {items.map((promise) => (
        <li key={promise}>
          <CheckIcon />
          {promise}
        </li>
      ))}
    </ul>
  );
}

/**
 * The poster beside one calm card (board stage()): poster left and card right on a desktop, a
 * short poster on top on a phone; the promises under the poster (desktop) or the card (phone).
 * `solo` stacks the two in one centred column (the email confirmation).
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
    <div className={solo ? 'acx-s acx-s--solo' : 'acx-s'}>
      <AccountPoster {...poster} />
      <section className="acx-c" aria-label={cardLabel}>
        {children}
      </section>
      {promises && <Promises items={promises} />}
    </div>
  );
}

/** Where someone is in a short flow (board prog()); the current step is announced as such. */
export function AccountProgress({
  label,
  steps,
  current,
}: {
  label: string;
  steps: readonly string[];
  current: number;
}) {
  return (
    <ol className="acx-prog" aria-label={label}>
      {steps.map((step, index) => (
        <li
          key={step}
          className={
            index < current ? 'is-done' : index === current ? 'is-now' : ''
          }
          aria-current={index === current ? 'step' : undefined}
        >
          <span>
            {index < current && <CheckIcon />}
            {step}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** The busy dots inside a pressed button (board .acdots). Decoration: the button says aria-busy. */
export function BusyDots() {
  return (
    <span className="acx-dots" aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}

/**
 * The big round button (board go()): purple (red or outlined by className), three dots while busy,
 * and the arrow where the board shows one. The words change with the state, as today.
 */
export function GoButton({
  children,
  busy = false,
  disabled = false,
  arrow = false,
  type = 'submit',
  onClick,
  className,
}: {
  children: ReactNode;
  busy?: boolean;
  disabled?: boolean;
  arrow?: boolean;
  type?: 'submit' | 'button';
  onClick?: () => void;
  className?: string;
}) {
  return (
    <button
      type={type}
      className={className ? `acx-go ${className}` : 'acx-go'}
      disabled={disabled || busy}
      aria-busy={busy}
      onClick={onClick}
    >
      {busy && <BusyDots />}
      {children}
      {arrow && !busy && <ArrowIcon />}
    </button>
  );
}

/** The big round action as a link (board goLink); outlined when it is the second way. */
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
    <Link className={secondary ? 'acx-go acx-go--sec' : 'acx-go'} href={href}>
      {children}
    </Link>
  );
}

/** The card's waiting state (board skel()): a status with its words for screen readers. */
export function CardSkeleton({ label }: { label: string }) {
  return (
    <div className="acx-sk" role="status" aria-label={label}>
      <span className="sr-only">{label}</span>
      <span className="acx-skb" />
      <span className="acx-skb acx-skb--f" />
      <span className="acx-skb acx-skb--w" />
      <span className="acx-skb acx-skb--b" />
    </div>
  );
}

/** A notice in the card (board .gslip): error, or done. */
export function CardSlip({
  tone,
  title,
  children,
}: {
  tone: 'error' | 'done' | 'info';
  title: string;
  children: ReactNode;
}) {
  return (
    // Today's Slip: an error is an alert, anything else a status.
    <div
      className={`acx-slip acx-slip--${tone}`}
      role={tone === 'error' ? 'alert' : 'status'}
    >
      <span className="acx-slip__ic">
        <Icon
          d={
            tone === 'error'
              ? ICON.warn
              : tone === 'info'
                ? ICON.info
                : ICON.check
          }
        />
      </span>
      <div className="acx-slip__txt">
        <b>{title}</b>
        <span>{children}</span>
      </div>
    </div>
  );
}
