'use client';
import { usePathname } from 'next/navigation';
import {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type JSX,
  type ReactNode,
} from 'react';
import {
  MyPageSection,
  PageState,
} from '@/app/dashboard/settings/sections/my-page';
import { MakeItYoursSection } from '@/app/dashboard/settings/sections/make-it-yours';
import { NotificationsSection } from '@/app/dashboard/settings/sections/notifications';
import {
  PendingRecovery,
  SecuritySection,
} from '@/app/dashboard/settings/sections/security';
import { TipsExport, WorkExport } from '@/app/dashboard/settings/sections/data';
import { SettingsChapter } from '@/app/dashboard/settings/sections/section';
import { SettingsView } from '@/app/dashboard/settings/settings-view';
import type { RecoveryEmailStatus } from '@tipme/contracts';
import { RecipientContext } from '@/components/account/recipient-context';
import {
  RECOVERY_EMAIL_CHANGED,
  recoveryEmailWanted,
} from '@/lib/owner-attention';
import { readDashboardLite } from '@/lib/dashboard-lite';
import { apiFetch } from '@/lib/session-client';
import {
  POSTER_SETTINGS_SECTIONS,
  keepSection,
  sectionForHash,
  sectionTitle,
  type PosterSettingsSection,
} from '@/lib/poster-settings';
import { CloseAccount } from './close-account';
import { PosterGettingPaid } from './getting-paid';
import { PosterCodesProvider } from './poster-codes';
import { PosterPlan } from './plan';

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
  paid: PosterGettingPaid,
  notifications: NotificationsSection,
  security: SecuritySection,
  plan: PosterPlan,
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
const noSubscribe = () => () => {};

/**
 * One kept section (owner, 13 Dec: drafts survive a section switch). When it is hidden, any sheet
 * left open in it closes: a modal dialog stays in the top layer even inside `display: none`, and
 * would leave the whole page inert. Closing it fires the dialog's close event, so the sheet's own
 * onClose resets its state and it opens afresh next time.
 */
function SectionPane({
  shown,
  children,
}: {
  shown: boolean;
  children: ReactNode;
}) {
  const pane = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (shown) return;
    pane.current
      ?.querySelectorAll<HTMLDialogElement>('dialog[open]')
      .forEach((dialog) => dialog.close());
  }, [shown]);
  return (
    <div ref={pane} className="dpst-pane" hidden={!shown}>
      {children}
    </div>
  );
}

export function PosterSettings() {
  const path = usePathname();
  const recipient = useContext(RecipientContext);
  // Lite mode (MOTION §9), as Tips and Withdraw read it: the sheet stills the pulse and the spring.
  const lite = useSyncExternalStore(
    noSubscribe,
    () => readDashboardLite(window),
    () => false,
  );
  // Next keeps a visited route mounted but hidden: draw nothing on another page.
  if (path && path !== PATH) return null;
  return (
    <div className="dp dpst" data-lite={lite ? '' : undefined}>
      <PosterCodesProvider value>
        {recipient ? <PosterPageSettings /> : <SettingsView />}
      </PosterCodesProvider>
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
          if (current) setNeeds(result.ok && recoveryEmailWanted(result.data));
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
  // The first render already draws the hash's section (review I-2): a link to #recovery never
  // mounts My page and its reads first. This only draws in the browser, after the profile loads.
  const [current, setCurrent] = useState<PosterSettingsSection>(() =>
    typeof location === 'undefined' ? 'page' : sectionForHash(location.hash),
  );
  // Every section visited since Settings opened stays mounted (hidden while another shows), so
  // what was typed and not saved survives a section switch; leaving Settings lets it go.
  const [kept, setKept] = useState<readonly PosterSettingsSection[]>(() => [
    current,
  ]);
  // The part a link points into (#handle), counted so the same link twice scrolls twice.
  const [part, setPart] = useState<{ id: string; n: number } | null>(() => {
    if (typeof location === 'undefined') return null;
    const id = location.hash.slice(1);
    return id && !POSTER_SETTINGS_SECTIONS.some((s) => s.id === id)
      ? { id, n: 0 }
      : null;
  });
  // Said politely when the section changes (review M-2); empty on the first render.
  const [spoken, setSpoken] = useState('');
  const shown = useRef(current);
  const body = useRef<HTMLDivElement>(null);
  const nav = useRef<HTMLElement>(null);
  const first = useRef(true);

  // The hash picks the section; a link to one part (#handle) opens its section, then scrolls to it.
  useEffect(() => {
    const read = () => {
      const next = sectionForHash(location.hash);
      if (next !== shown.current) setSpoken(sectionTitle(next));
      shown.current = next;
      setCurrent(next);
      setKept((was) => keepSection(was, next));
      const id = location.hash.slice(1);
      if (id && !POSTER_SETTINGS_SECTIONS.some((s) => s.id === id))
        setPart((was) => ({ id, n: (was?.n ?? 0) + 1 }));
    };
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);

  // A new section starts at its top: when the body's top is above the screen, bring it back. On a
  // phone the current pill is brought into the row's view, without moving the page.
  useEffect(() => {
    const row = nav.current;
    const pill = row?.querySelector<HTMLElement>('[aria-current]');
    if (row && pill && row.scrollWidth > row.clientWidth) {
      const r = row.getBoundingClientRect();
      const p = pill.getBoundingClientRect();
      row.scrollLeft += p.left - r.left - (r.width - p.width) / 2;
    }
    if (first.current) {
      first.current = false;
      return;
    }
    const el = body.current;
    if (el && el.getBoundingClientRect().top < 0)
      el.scrollIntoView({ block: 'start' });
  }, [current]);

  // After the section holding the part has rendered (this effect runs after that commit), scroll to
  // the part. A card that loads later (Get paid) scrolls itself again once drawn, as today.
  useEffect(() => {
    if (part)
      document.getElementById(part.id)?.scrollIntoView({ block: 'start' });
  }, [part]);

  return (
    <>
      <header className="dpst-head">
        <h1 className="dpst-h1">Settings</h1>
      </header>
      <PendingRecovery />
      <p className="sr-only" aria-live="polite">
        {spoken}
      </p>
      <div className="dpst-grid">
        <nav ref={nav} className="dpst-nav" aria-label="Settings sections">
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
          {kept.map((id) => {
            const Section = SECTION[id];
            return (
              <SectionPane key={id} shown={id === current}>
                <Section />
              </SectionPane>
            );
          })}
        </div>
      </div>
    </>
  );
}
