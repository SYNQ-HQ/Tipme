import type { ReactNode } from 'react';
import Link from 'next/link';
import { Wordmark } from '@/components/brand';
import { sayParts } from '@/lib/giving/give-poster';
import './give-poster.css';

// The poster public giving pages' frame (the Giving board's G2 and G7, approved 15 Dec 2026): the
// logo-only header (board Q5, the tip-page rule) and the page's own main region, on the calm base
// scene (give-poster.css, under .gvp). Moved out of give-poster.tsx unchanged, so /give and the
// giver's receipt (/gift/<id>) share it.

/** The board's four-point star in the chip (STAR). Decoration. */
export function Star() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        d="M12 2l2.2 7.8L22 12l-7.8 2.2L12 22l-2.2-7.8L2 12l7.8-2.2z"
      />
    </svg>
  );
}

/** The page around every state: the logo-only header, then the page's own main region. */
export function PosterFrame({
  children,
  label,
}: {
  children: ReactNode;
  /** The state, for the e2e test and the photos. */
  label: string;
}) {
  return (
    <>
      <div className="gvp-topwrap">
        <header className="gvp-top">
          <Link href="/" className="gvp-logo" aria-label="TipMe home">
            <Wordmark className="gvp-mark" label={null} />
          </Link>
        </header>
      </div>
      <main id="main" tabIndex={-1} className="gvp" data-give-poster={label}>
        <div className="gvp-w">{children}</div>
      </main>
    </>
  );
}

/** The sentence under a big word, its one phrase coloured. */
export function Say({ text, phrase }: { text: string; phrase: string }) {
  const [before, hl, after] = sayParts(text, phrase);
  return (
    <p className="gvp-say gvp-in">
      {before}
      {hl && <em>{hl}</em>}
      {after}
    </p>
  );
}
