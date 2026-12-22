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
export function TipReceiptFrame({
  children,
  fullLoad = false,
}: {
  children: ReactNode;
  /**
   * Links load the next page whole: TipMe's own payment page, whose policy must not follow the
   * visitor (Next.js keeps the first page's), and which may not fetch other pages ahead.
   */
  fullLoad?: boolean;
}) {
  const To = fullLoad ? 'a' : Link;
  return (
    <div className="tpr" data-tip-receipt-poster>
      <TipReceiptStyles />
      <div className="tpr-w">
        <header className="tpr-top">
          <To href="/" className="tpr-logo" aria-label="TipMe home">
            <Wordmark className="tpr-mark" label={null} />
          </To>
        </header>
      </div>
      <main id="main" tabIndex={-1} className="tpr-main">
        <div className="tpr-w">{children}</div>
      </main>
      <div className="tpr-w">
        <footer className="tpr-foot">
          <nav aria-label="Footer">
            <To href="/sign-up">Create your page</To>
            <To href="/legal/privacy">Privacy</To>
            <To href="/legal/terms">Terms</To>
          </nav>
        </footer>
      </div>
    </div>
  );
}
