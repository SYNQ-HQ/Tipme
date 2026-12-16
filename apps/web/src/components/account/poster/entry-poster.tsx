'use client';
import Link from 'next/link';
import {
  useEffect,
  useRef,
  type CSSProperties,
  type ReactNode,
  type Ref,
} from 'react';
import { Wordmark } from '@/components/brand';
import { Sticker } from '@/components/landing/sticker';
import { EntrySheet } from './entry-sheet';

// The poster account pages' shared pieces (the account entry board A1–A7, approved with every
// board-question default on 15 Dec 2026), behind the dashboard_poster switch. Presentation only:
// the steps around them are today's hooks (use-email-code.ts, use-handle-claim.ts, ...). The look
// is entry-poster.css, every rule under .acx. Ported from the board's account1.js (poster, card,
// proms, prog, field, code, go) and its account.css.

/** The board's check (I('check')). Decoration. */
export function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M5 12.5l4.5 4.5L19 7.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** The board's arrow (I('arrow')). Decoration. */
export function ArrowIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M5 12h14M13 6l6 6-6 6"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * The signed-out pages' frame (A1–A5): the logo-only header (the tip-page rule; board notes) and
 * the page's own main region. The site's header and footer step aside (entry-poster.css).
 */
export function EntryFrame({
  children,
  label,
}: {
  children: ReactNode;
  /** The page, for the e2e tests and the photos. */
  label: string;
}) {
  return (
    <>
      <EntrySheet />
      <div className="acx-topwrap">
        <header className="acx-top">
          <Link href="/" className="acx-logo" aria-label="TipMe home">
            <Wordmark className="acx-mark" label={null} />
          </Link>
        </header>
      </div>
      <main id="main" tabIndex={-1} className="acx" data-entry-poster={label}>
        <div className="acx-w">{children}</div>
      </main>
    </>
  );
}

const SPIN_MS = 700;

/**
 * The poster's heart sticker: a press spins it (board effect 1 of 3), never under reduced motion.
 * Decorative: hidden from screen readers and never focusable.
 */
export function HeartSticker() {
  const box = useRef<HTMLSpanElement>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const spin = () => {
    const el = box.current?.firstElementChild;
    if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    el.classList.remove('acx-spin');
    void (el as HTMLElement).offsetWidth;
    el.classList.add('acx-spin');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(
      () => el.classList.remove('acx-spin'),
      SPIN_MS,
    );
  };
  return (
    <span ref={box} className="acx-stkbox" onPointerDown={spin}>
      <Sticker kind="heart" className="acx-stk" />
    </span>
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

/**
 * The poster block (board poster()): purple, or ink for business sign-up. A chip, one headline with
 * one highlighted word (black on purple, lilac on ink: the 12 Dec type rule), a lede, the sticker.
 */
export function EntryPoster({
  ink = false,
  chip,
  title,
  highlight,
  titleId,
  lede,
  sticker = true,
  pre,
  mid,
  after,
  srTitle = false,
  titleRef,
}: {
  ink?: boolean;
  chip: string;
  title: string;
  highlight?: string;
  titleId: string;
  lede?: ReactNode;
  sticker?: boolean;
  /** Before the headline (the done tick). */
  pre?: ReactNode;
  /** After the headline (the username link). */
  mid?: ReactNode;
  /** After the lede (the link to come, from the landing claim). */
  after?: ReactNode;
  /** The headline is for screen readers only (A5: the link is the giant thing). */
  srTitle?: boolean;
  /** Where a step change moves focus (the welcome). */
  titleRef?: Ref<HTMLHeadingElement>;
}) {
  const [before, hl, rest] = headlineParts(title, highlight);
  return (
    <section
      className={ink ? 'acx-p acx-p--ink' : 'acx-p'}
      aria-labelledby={titleId}
    >
      {sticker && <HeartSticker />}
      <span className="acx-chip">{chip}</span>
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

const PROMISES = [
  'No card or bank details to start',
  'Your email stays private',
  'Skip anything and finish later',
] as const;

/** The three promises (board proms()): stamps under the poster, or under the card on phones. */
export function Promises() {
  return (
    <ul className="acx-pr" aria-label="What to expect">
      {PROMISES.map((promise) => (
        <li key={promise}>
          <CheckIcon />
          {promise}
        </li>
      ))}
    </ul>
  );
}

/** The poster beside one calm card (board stage()); promises below on sign-up. */
export function EntryStage({
  poster,
  children,
  promises = false,
  cardLabel,
}: {
  poster: ReactNode;
  children: ReactNode;
  promises?: boolean;
  cardLabel?: string;
}) {
  return (
    <div className="acx-s">
      {poster}
      <section className="acx-c" aria-label={cardLabel}>
        {children}
      </section>
      {promises && <Promises />}
    </div>
  );
}

/** Where someone is in a short flow (board prog()); the current step is announced as such. */
export function EntryProgress({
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

/**
 * The purple primary button (board go()): three dots while busy, and the arrow where the board
 * shows one. The words change with the state (Sending…, Checking…), as today.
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
      {busy && (
        <span className="acx-dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      )}
      {children}
      {arrow && !busy && <ArrowIcon />}
    </button>
  );
}

/** The skeleton card (board skel()): a status with its label. */
export function EntrySkeleton({ label }: { label: string }) {
  return (
    <div className="acx-sk" role="status">
      <span className="sr-only">{label}</span>
      <span className="acx-skb" />
      <span className="acx-skb acx-skb--f" />
      <span className="acx-skb acx-skb--w" />
      <span className="acx-skb acx-skb--b" />
    </div>
  );
}
