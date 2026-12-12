import type { ReactNode } from 'react';
import { SiteFooter } from '@/components/site-chrome';

/**
 * Every address but Home. A layout, not the page, holds the shared footer: it stays mounted from
 * one address to the next (one footer, its state kept), as when the root layout drew it.
 */
export default function SiteFooterLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <>
      <SiteFooter />
      {children}
    </>
  );
}
