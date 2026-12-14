'use client';
import Link from 'next/link';
import { useState } from 'react';
import { usePaymentMode } from '@/components/payment-mode-context';
import { paymentModeCopy } from '@/lib/payment-mode-copy';

/**
 * The poster frame's footer (reference: Home's last line and the giant `tipme`): it stands in for
 * the site footer, which the poster frame hides. The year is Lagos's; the payment-mode note is the
 * one the site footer shows (components/footer.tsx), from the client's view of the mode.
 *
 * Rendered by PosterFrame after its children (plan Task 14), on every poster page.
 */
export function PosterFooter() {
  const copy = paymentModeCopy(usePaymentMode());
  const [year] = useState(() =>
    new Date().toLocaleDateString('en-GB', {
      year: 'numeric',
      timeZone: 'Africa/Lagos',
    }),
  );
  return (
    <footer className="dps-foot">
      <p className="dps-foot-line">
        <span>© {year} TipMe. A little tip goes a long way.</span>
        {copy.footerNote && <span>{copy.footerNote}</span>}
        <Link href="/legal/privacy">Privacy</Link>
        <Link href="/legal/terms">Terms</Link>
      </p>
      <div className="dps-mega" aria-hidden="true">
        tip<span>me</span>
      </div>
    </footer>
  );
}
