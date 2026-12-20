'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { can, useOpsAccess } from '@/lib/ops-client';

// Ops → Developers' tabs (public API step 8, board A7): one tab now, Apps. Step 10 adds the
// Developers overview, key lookup and limits beside it (its plan extends this list).

export const OPS_DEVELOPERS_TABS: {
  href: string;
  label: string;
  needs: string[];
}[] = [
  {
    href: '/ops/developers/apps',
    label: 'Apps',
    needs: ['developers.view', 'developers.manage'],
  },
];

/** The pills under each Developers head, for whoever may read each one. */
export function DevelopersTabs() {
  const access = useOpsAccess();
  const pathname = usePathname();
  const tabs = OPS_DEVELOPERS_TABS.filter((tab) =>
    tab.needs.some((permission) => can(access, permission)),
  );
  if (tabs.length === 0) return null;
  const current = (href: string) =>
    pathname === href || pathname.startsWith(`${href}/`);
  return (
    <nav aria-label="Developers" className="ops-fil dp-rv">
      {tabs.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          aria-current={current(tab.href) ? 'page' : undefined}
          className={`dp-pill ops-pill-sm ${current(tab.href) ? 'dp-pill-black' : 'ops-pill-chip'}`}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
