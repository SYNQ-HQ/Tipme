'use client';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { useAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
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
  return (
    <span className="money">
      <span aria-hidden="true">₦••••</span>
      <span className="sr-only">Amount hidden</span>
    </span>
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
