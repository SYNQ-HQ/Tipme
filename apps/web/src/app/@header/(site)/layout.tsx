import type { ReactNode } from 'react';
import { SiteHeader } from '@/components/site-chrome';

/**
 * Every address but Home. A layout, not the page, holds the shared header: it stays mounted from
 * one address to the next (one header, its state kept), as when the root layout drew it.
 */
export default function SiteHeaderLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <>
      <SiteHeader />
      {children}
    </>
  );
}
