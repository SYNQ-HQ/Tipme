/* eslint-disable @next/next/no-html-link-for-pages -- leaving the payment page is always a full load */
import type { ReactNode } from 'react';
import { Wordmark } from '@/components/brand';
import { PubPayStyles } from './pub-pay-styles';
import { PubStyles } from './pub-styles';

/**
 * PubFrame for TipMe's own payment page: the same logo, page and foot, with links that load the next
 * page whole. The payment page's policy must not follow the visitor (Next.js keeps the first page's),
 * and it may not fetch other pages ahead.
 */
export function PayFrame({
  label = 'pay',
  children,
}: {
  /** `data-pub`: which looks may dress it (lib/pub-look.ts). */
  label?: 'pay' | 'gift-pay';
  children: ReactNode;
}) {
  return (
    <>
      <PubStyles />
      <PubPayStyles />
      <div className="pub" data-tone="lilac" data-pub={label}>
        <header className="pub-head">
          <a href="/" className="pub-logo" aria-label="TipMe home">
            <Wordmark className="pub-mark" label={null} />
          </a>
        </header>
        <main id="main" tabIndex={-1} className="pub-main">
          {children}
        </main>
        <footer className="pub-foot">
          <a href="/legal/privacy">Privacy</a>
          <a href="/legal/terms">Terms</a>
        </footer>
      </div>
    </>
  );
}
