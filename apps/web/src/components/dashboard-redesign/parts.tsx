'use client';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import {
  AMOUNT,
  signOf,
  useAmountsHidden,
} from '@/components/dashboard-poster/hidden-amount';
import { formatNaira } from '@/lib/demo-amount';
import type { TagTone } from '@/lib/redesign-tips';

// The small pieces every rebuilt screen uses, as the approved board draws them.

/**
 * An amount in kobo as naira, or dots while the person hides amounts (the eye on Home): the real
 * figure is then nowhere in the page, for eyes or for a screen reader.
 */
export function Money({ minor }: { minor: string | number | bigint }) {
  const hidden = useAmountsHidden();
  if (!hidden) return <span className="money">{formatNaira(minor)}</span>;
  return <Hidden />;
}

function Hidden({ sign = '₦' }: { sign?: '₦' | '$' }) {
  return (
    <span className="money">
      <span aria-hidden="true">{sign}••••</span>
      <span className="sr-only">Amount hidden</span>
    </span>
  );
}

const AMOUNTS = new RegExp(`(${AMOUNT.source})`);

/** A sentence made elsewhere with amounts in it: each is hidden as <Money> hides one. */
export function Sentence({ text }: { text: string }) {
  const hidden = useAmountsHidden();
  return text.split(AMOUNTS).map((part, i) =>
    // The odd parts are the amounts.
    i % 2 === 0 ? (
      part
    ) : hidden ? (
      <Hidden key={i} sign={signOf(part)} />
    ) : (
      <span key={i} className="money">
        {part}
      </span>
    ),
  );
}

export function Tag({
  tone,
  children,
}: {
  tone: TagTone;
  children: ReactNode;
}) {
  return <span className={`dr-tag dr-tag--${tone}`}>{children}</span>;
}

/** One line of a sheet: what it is, and its value. Inside a <dl>. */
export function Pair({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="dr-pair">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** How far money got, step by step: said in words too, never by colour alone. */
export function Steps({
  steps,
}: {
  steps: { label: string; small: string; state: 'done' | 'next' | 'bad' }[];
}) {
  return (
    <ol className="dr-steps">
      {steps.map((step) => (
        <li key={step.label} data-state={step.state}>
          <i>
            {step.state !== 'next' && (
              <NavIcon name={step.state === 'bad' ? 'x' : 'check'} />
            )}
          </i>
          <span>
            {step.label}
            <span className="sr-only">
              {step.state === 'done'
                ? '. Done'
                : step.state === 'next'
                  ? '. Not yet'
                  : ''}
            </span>
            <small>{step.small}</small>
          </span>
        </li>
      ))}
    </ol>
  );
}

/** A grey block standing in for something still loading. */
export function Bone({
  height,
  width = '100%',
}: {
  height: number;
  width?: string;
}) {
  return <span className="dr-bone" style={{ height, width }} />;
}

/** A read that failed with nothing to show: say so, try again, or tell us. */
export function LoadFailedCard({ onRetry }: { onRetry: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  return (
    <section className="dr-card" role="alert">
      <p className="dr-lead">That didn’t load.</p>
      <p className="dr-quiet">
        Your money is safe. Check your connection and try again.
      </p>
      <div className="dr-acts">
        <button
          type="button"
          className="dr-btn dr-btn--white dr-btn--small"
          aria-busy={busy}
          onClick={() => {
            if (busy) return;
            setBusy(true);
            void onRetry().finally(() => setBusy(false));
          }}
        >
          Try again
        </button>
        <Link className="dr-btn dr-btn--small" href="/dashboard/help">
          Tell us
        </Link>
      </div>
    </section>
  );
}

/** A link in a card's top right corner. */
export function CardLink({
  href,
  children,
}: {
  href: string;
  children: string;
}) {
  return (
    <Link className="dr-cardlink" href={href}>
      {children}
    </Link>
  );
}

/** A row that leads somewhere, or only says something when it has nowhere to go. */
export function GoRow({
  title,
  small,
  href,
  mark,
  after,
}: {
  title: ReactNode;
  small?: ReactNode;
  href?: string;
  /** Before the words: a setup step's tick. */
  mark?: ReactNode;
  /** Beside the title: the dot for something new. */
  after?: ReactNode;
}) {
  const inside = (
    <>
      {mark}
      <span className="dr-row__words">
        <b>
          {title}
          {after}
        </b>
        {small && <small>{small}</small>}
      </span>
      {href && <NavIcon name="chev" />}
    </>
  );
  return href ? (
    <Link className="dr-row dr-row--go" href={href}>
      {inside}
    </Link>
  ) : (
    <div className="dr-row dr-row--go">{inside}</div>
  );
}
