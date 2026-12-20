'use client';
import { useState, type ReactNode } from 'react';
import type { AppReviewState, PublicApiScope } from '@tipme/contracts';
import { reviewTag } from '@/lib/developers/app-words';
import { appLetter, appLogoSrc } from '@/lib/oauth/scope-words';
import { Tag } from '../parts';

// Developers → Apps' small shared pieces (boards A1–A4): the app's logo or letter tile, its review tag and
// the "Coming later" placeholder for step 9 (app fees and earnings).

/** The app's logo when it has one (fix round 1), else its first letter on the board's tile. */
export function AppTile({
  name,
  tone,
  logo,
  preview,
}: {
  name: string;
  tone?: 'k' | 'w';
  logo?: string | null;
  /** A picked file's local address (blob:), shown before it is uploaded on save (fix round 2). */
  preview?: string | null;
}) {
  // A logo that stops being served (a suspended or deleted app, fix round 2, N-3) falls back to the letter.
  const [broken, setBroken] = useState<string | null>(null);
  const served = appLogoSrc(logo);
  const src = preview ?? (served && served !== broken ? served : null);
  return (
    <span
      className={`dpa-tile${tone ? ` ${tone}` : ''}${src ? ' img' : ''}`}
      aria-hidden="true"
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- a small API-served logo, already 256 px
        <img
          src={src}
          alt=""
          width={44}
          height={44}
          onError={() => {
            if (!preview) setBroken(src);
          }}
        />
      ) : (
        appLetter(name)
      )}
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
