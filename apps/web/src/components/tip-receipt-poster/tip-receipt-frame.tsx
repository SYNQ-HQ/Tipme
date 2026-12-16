import type { ReactNode } from 'react';
import Link from 'next/link';
import { Wordmark } from '@/components/brand';
import { TipReceiptStyles } from './tip-receipt-styles';

/**
 * The poster tip receipt's page (the public board's R1, owner 16 Dec 2026, Q1): the TipMe logo only
 * in the header, then the receipt, then today's one-line footer (Create your page, Privacy, Terms)
 * as a plain line. The site's own header and footer step aside while it is on screen
 * (tip-receipt-poster.css), so this replaces the full menu and the glass footer of #317.
 */
export function TipReceiptFrame({ children }: { children: ReactNode }) {
  return (
    <div className="tpr" data-tip-receipt-poster>
      <TipReceiptStyles />
      <div className="tpr-w">
        <header className="tpr-top">
          <Link href="/" className="tpr-logo" aria-label="TipMe home">
            <Wordmark className="tpr-mark" label={null} />
          </Link>
        </header>
      </div>
      <main id="main" tabIndex={-1} className="tpr-main">
        <div className="tpr-w">{children}</div>
      </main>
      <div className="tpr-w">
        <footer className="tpr-foot">
          <nav aria-label="Footer">
            <Link href="/sign-up">Create your page</Link>
            <Link href="/legal/privacy">Privacy</Link>
            <Link href="/legal/terms">Terms</Link>
          </nav>
        </footer>
      </div>
    </div>
  );
}
