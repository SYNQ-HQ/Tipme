import type { ReactNode } from 'react';
import Link from 'next/link';
import { Wordmark } from '@/components/brand';
import { PubStyles } from './pub-styles';

/**
 * The page around every redesigned page a signed-out person meets (approved on the review board,
 * 25 Dec 2026), behind the public_redesign switch: TipMe's logo alone at the top (19 Nov 2026),
 * the page, the quiet links at the foot. `join` is the purple of signing up and in; `lilac`, which
 * follows the phone's light or dark, is a page about a tip.
 */
export function PubFrame({
  tone,
  label,
  foot,
  linked = false,
  children,
}: {
  tone: 'join' | 'lilac';
  /** Which page, for the tests and the pictures. */
  label: string;
  /** Before the legal links. */
  foot?: ReactNode;
  /** The page brings the sheet itself: one that must be drawn with no connection (the website's lock). */
  linked?: boolean;
  children: ReactNode;
}) {
  return (
    <>
      {!linked && <PubStyles />}
      <div className="pub" data-tone={tone} data-pub={label}>
        <header className="pub-head">
          <Link href="/" className="pub-logo" aria-label="TipMe home">
            <Wordmark className="pub-mark" label={null} />
          </Link>
        </header>
        <main id="main" tabIndex={-1} className="pub-main">
          {children}
        </main>
        <footer className="pub-foot">
          {foot}
          <Link href="/legal/privacy">Privacy</Link>
          <Link href="/legal/terms">Terms</Link>
        </footer>
      </div>
    </>
  );
}
