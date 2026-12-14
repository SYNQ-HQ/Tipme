'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useOpsPosterOn } from '@/components/ops/ops-poster-frame';
import { OPS_GIVING_TABS } from '@/lib/giving/ops-api';
import { can, useOpsAccess } from '@/lib/ops-client';

/**
 * TipMe Giving's staff area (Task 16, spec §6.7): one menu entry, its screens as tabs. Each tab
 * shows only to whoever can read it; the server checks every call whatever is shown. With the
 * `giving` switch off, every route behind these answers 404.
 */
export default function GivingOpsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const access = useOpsAccess();
  const pathname = usePathname();
  const poster = useOpsPosterOn();
  // The posters (plan 2026-12-14-ops-poster-giving) draw these tabs themselves, as pills under each
  // head (GivingPills).
  if (poster) return <>{children}</>;
  const tabs = OPS_GIVING_TABS.filter((tab) => can(access, tab.needs));
  // An organisation's page sits under the Organisations tab.
  const current = (href: string) =>
    href === '/ops/giving'
      ? pathname === href || pathname.startsWith('/ops/giving/organisations/')
      : pathname === href || pathname.startsWith(`${href}/`);
  return (
    <>
      <nav aria-label="Giving" className="ops-giving-tabs">
        <ul>
          {tabs.map((tab) => (
            <li key={tab.href}>
              <Link
                href={tab.href}
                aria-current={current(tab.href) ? 'page' : undefined}
              >
                {tab.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {children}
    </>
  );
}
