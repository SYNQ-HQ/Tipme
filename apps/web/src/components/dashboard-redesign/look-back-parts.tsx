'use client';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { Bone, GoRow, LoadFailedCard } from './parts';

/** A look back's top: the way to Earnings, its name, and which week or month it is. */
export function LookBackTop({ name, when }: { name: string; when?: string }) {
  return (
    <>
      <Link className="dr-back" href="/dashboard/earnings">
        <NavIcon name="chev" />
        Earnings
      </Link>
      <div className="dr-title dr-title--earn">
        <h1>{name}</h1>
        {when && <span className="dr-title__when">{when}</span>}
      </div>
    </>
  );
}

export function LookBackWaiting({ name }: { name: string }) {
  return (
    <div className="dr-two" role="status">
      <span className="sr-only">Loading {name.toLowerCase()}</span>
      <div className="dr-card dr-bones">
        <Bone height={34} width="60%" />
        <Bone height={20} width="80%" />
        <Bone height={110} />
        <Bone height={44} />
        <Bone height={44} />
      </div>
      <div className="dr-panel dr-bones">
        <Bone height={300} />
        <Bone height={52} />
      </div>
    </div>
  );
}

/** Nothing to look back on here, and where to go instead. */
export function LookBackGone({
  title,
  words,
  href,
  action,
}: {
  title: string;
  words: string;
  href: string;
  action: string;
}) {
  return (
    <section className="dr-card">
      <p className="dr-lead">{title}</p>
      <p className="dr-quiet">{words}</p>
      <div className="dr-acts">
        <Link className="dr-btn dr-btn--white dr-btn--small" href={href}>
          {action}
        </Link>
      </div>
    </section>
  );
}

export const LookBackFailed = LoadFailedCard;

/** The last answer stays on screen when a newer one couldn't be read. */
export function LookBackStale({ onRetry }: { onRetry: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="dr-notice dr-notice--quiet" role="status">
      <span>We couldn’t refresh this. Showing what we last had.</span>
      <button
        type="button"
        className="dr-btn dr-btn--ground dr-btn--small"
        aria-busy={busy}
        onClick={() => {
          if (busy) return;
          setBusy(true);
          void onRetry().finally(() => setBusy(false));
        }}
      >
        Try again
      </button>
    </div>
  );
}

export function Fact({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="dr-fact">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

export const AllTips = () => (
  <section className="dr-card dr-lookback" aria-label="All tips">
    <GoRow
      title="See all tips"
      small="Every tip and note"
      href="/dashboard/tips"
    />
  </section>
);
