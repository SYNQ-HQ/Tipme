'use client';
import dynamic from 'next/dynamic';

/**
 * Loads tip-receipt-poster.css only where the poster tip receipt renders. Imported by the page, the
 * sheet would be linked with the route, and with the switch off too; behind next/dynamic it is
 * linked, render-blocking, only in the HTML of a page that shows the poster receipt, as the account
 * poster's sheet is (account-poster-styles.tsx).
 */
const Sheet = dynamic(() => import('./tip-receipt-sheet'));

export function TipReceiptStyles() {
  return <Sheet />;
}
