'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  developersTabCurrent,
  developersTabs,
} from '@/lib/developers/ops-developers-tabs';
import { useOpsAccess } from '@/lib/ops-client';
import { apiFetch } from '@/lib/session-client';

// Ops → Developers' tabs: step 10's Overview, Key lookup, Limits and Leak alerts (boards O1–O4), and
// step 8's Apps (A7) while the oauth_apps switch is on. Its queue answers 404 while the switch is
// off, as the admin shell's menu probe reads it.

/** The pills under each Developers head, for whoever may read them. */
export function DevelopersTabs() {
  const access = useOpsAccess();
  const pathname = usePathname();
  const [oauthApps, setOauthApps] = useState(false);
  useEffect(() => {
    let live = true;
    void apiFetch('/v1/ops/developers/apps?state=under').then((result) => {
      if (live) setOauthApps(result.ok);
    });
    return () => {
      live = false;
    };
  }, []);
  const tabs = developersTabs(access.permissions, oauthApps);
  if (tabs.length === 0) return null;
  return (
    <nav aria-label="Developers" className="ops-fil dp-rv">
      {tabs.map((tab) => {
        const current = developersTabCurrent(tab.href, pathname);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={current ? 'page' : undefined}
            className={`dp-pill ops-pill-sm ${current ? 'dp-pill-black' : 'ops-pill-chip'}`}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
