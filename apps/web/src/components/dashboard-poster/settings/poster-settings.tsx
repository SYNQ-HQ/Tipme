'use client';
import { usePathname } from 'next/navigation';
import { useContext, useEffect, useRef, useState, type JSX } from 'react';
import {
  MyPageSection,
  PageState,
} from '@/app/dashboard/settings/sections/my-page';
import { MakeItYoursSection } from '@/app/dashboard/settings/sections/make-it-yours';
import { GettingPaidSection } from '@/app/dashboard/settings/sections/getting-paid';
import { NotificationsSection } from '@/app/dashboard/settings/sections/notifications';
import {
  PendingRecovery,
  SecuritySection,
} from '@/app/dashboard/settings/sections/security';
import { PlanSection } from '@/app/dashboard/settings/sections/plan';
import { TipsExport, WorkExport } from '@/app/dashboard/settings/sections/data';
import { SettingsChapter } from '@/app/dashboard/settings/sections/section';
import { SettingsView } from '@/app/dashboard/settings/settings-view';
import type { RecoveryEmailStatus } from '@tipme/contracts';
import { RecipientContext } from '@/components/account/recipient-context';
import { RECOVERY_EMAIL_CHANGED } from '@/lib/owner-attention';
import { apiFetch } from '@/lib/session-client';
import {
  POSTER_SETTINGS_SECTIONS,
  sectionForHash,
  type PosterSettingsSection,
} from '@/lib/poster-settings';
import { CloseAccount } from './close-account';

const PATH = '/dashboard/settings';

/**
 * Your data and page, as the reference's: your data, your page's live switch, and closing the
 * account last, as a red-tinted pill confirmed in a sheet (today's inline delete form moves into
 * that sheet unchanged).
 */
function PosterDataSection() {
  return (
    <SettingsChapter id="data">
      <TipsExport />
      <WorkExport />
      <PageState />
      <CloseAccount />
    </SettingsChapter>
  );
}

/** Today's section components, unchanged: the poster only frames and restyles them. */
const SECTION: Record<PosterSettingsSection, () => JSX.Element> = {
  page: MyPageSection,
  yours: MakeItYoursSection,
  paid: GettingPaidSection,
  notifications: NotificationsSection,
  security: SecuritySection,
  plan: PlanSection,
  data: PosterDataSection,
};

/**
 * The poster Settings behind the dashboard_poster switch (SCREENS.md §8; the reference's
 * #/settings): L1 on the frame's own scene, the "Settings" headline, the section nav (a column on
 * the left on a desktop, a scrolling pill row on a phone) and one section at a time, picked by the
 * hash so today's links (#paid, #handle, #recovery…) still land. Every card inside is today's
 * component with its own reads and rules; the poster Settings sheet restyles them as 32px cards.
 * A login with no page keeps today's account-only Settings inside the same frame.
 */
export function PosterSettings() {
  const path = usePathname();
  const recipient = useContext(RecipientContext);
  // Next keeps a visited route mounted but hidden: draw nothing on another page.
  if (path && path !== PATH) return null;
  return (
    <div className="dp dpst">
      {recipient ? <PosterPageSettings /> : <SettingsView />}
    </div>
  );
}

/**
 * Whether the account still has no confirmed recovery email: the reference's dot on Sign-in and
 * security. The same read and event as the frame's Settings dot (dashboard-shell).
 */
function useNeedsRecoveryEmail() {
  const [needs, setNeeds] = useState(false);
  useEffect(() => {
    let current = true;
    const refresh = () =>
      void apiFetch<RecoveryEmailStatus>('/v1/me/recovery-email').then(
        (result) => {
          if (current) setNeeds(result.ok && !result.data.confirmed);
        },
      );
    refresh();
    window.addEventListener(RECOVERY_EMAIL_CHANGED, refresh);
    return () => {
      current = false;
      window.removeEventListener(RECOVERY_EMAIL_CHANGED, refresh);
    };
  }, []);
  return needs;
}

function PosterPageSettings() {
  const needsRecovery = useNeedsRecoveryEmail();
  const [current, setCurrent] = useState<PosterSettingsSection>('page');
  const body = useRef<HTMLDivElement>(null);
  const first = useRef(true);

  // The hash picks the section; a link to one part (#handle) opens its section, then scrolls to it
  // once it is drawn (a card that loads later, like Get paid, scrolls itself as today).
  useEffect(() => {
    const read = () => {
      setCurrent(sectionForHash(location.hash));
      const id = location.hash.slice(1);
      if (id && !POSTER_SETTINGS_SECTIONS.some((s) => s.id === id))
        requestAnimationFrame(() =>
          document.getElementById(id)?.scrollIntoView({ block: 'start' }),
        );
    };
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);

  // A new section starts at its top: when the body's top is above the screen, bring it back.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const el = body.current;
    if (el && el.getBoundingClientRect().top < 0)
      el.scrollIntoView({ block: 'start' });
  }, [current]);

  const Section = SECTION[current];
  return (
    <>
      <header className="dpst-head">
        <h1 className="dpst-h1">Settings</h1>
      </header>
      <PendingRecovery />
      <div className="dpst-grid">
        <nav className="dpst-nav" aria-label="Settings sections">
          {POSTER_SETTINGS_SECTIONS.map(({ id, title }) => (
            <a
              key={id}
              href={`#${id}`}
              aria-current={current === id ? 'location' : undefined}
            >
              {title}
              {id === 'security' && needsRecovery && (
                <i className="dpst-dot">
                  <span className="sr-only"> (needs your attention)</span>
                </i>
              )}
            </a>
          ))}
        </nav>
        <div ref={body} className="dpst-body settings-chapters">
          <Section key={current} />
        </div>
      </div>
    </>
  );
}
