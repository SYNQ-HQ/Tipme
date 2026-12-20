'use client';
import type { ReactNode } from 'react';
import type { AppReviewState, PublicApiScope } from '@tipme/contracts';
import { reviewTag } from '@/lib/developers/app-words';
import { appLetter } from '@/lib/oauth/scope-words';
import { Tag } from '../parts';

// Developers → Apps' small shared pieces (boards A1–A4): the app's letter tile, its review tag and
// the "Coming later" placeholder for step 9 (app fees and earnings).

export function AppTile({ name, tone }: { name: string; tone?: 'k' | 'w' }) {
  return (
    <span className={`dpa-tile${tone ? ` ${tone}` : ''}`} aria-hidden="true">
      {appLetter(name)}
    </span>
  );
}

/** Board a1/a5 tiles rotate purple, black and outlined by place. */
export const tileTone = (i: number): 'k' | 'w' | undefined =>
  i % 3 === 1 ? 'k' : i % 3 === 2 ? 'w' : undefined;

export function ReviewTag({
  state,
  changes = false,
}: {
  state: AppReviewState;
  changes?: boolean;
}) {
  const tag = reviewTag(state, changes);
  if (!tag.tone) return <span className="dpd-tag">{tag.label}</span>;
  return (
    <Tag tone={tag.tone} dot={tag.dot}>
      {tag.label}
    </Tag>
  );
}

/** Step 9's place (board soon()): no number and no button. */
export function Soon({ children }: { children: ReactNode }) {
  return (
    <div className="dpa-soon">
      <span className="dpa-later">Coming later</span>
      <span>{children}</span>
    </div>
  );
}

export const scopeCode = (scope: PublicApiScope) => (
  <code key={scope} className="dpd-mono">
    {scope}
  </code>
);
