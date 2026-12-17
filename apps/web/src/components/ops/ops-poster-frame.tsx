'use client';
import Link from 'next/link';
import { createContext, useContext, type ReactNode } from 'react';
import { PosterFrame } from '@/app/dashboard/poster-frame';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import {
  opsMenuCurrent,
  opsMenuGroups,
  type OpsMenuFeatures,
} from '@/lib/ops-menu';
import {
  opsPhoneTabs,
  opsPosterGroups,
  opsPosterRedesigned,
  opsPosterTabs,
  opsSceneFor,
  opsTabCurrent,
} from '@/lib/ops-poster';

/** Whether the admin is drawn in the poster frame: a page that has a poster version shows it. */
export const OpsPosterOn = createContext(false);
export const useOpsPosterOn = () => useContext(OpsPosterOn);

const NO_DOTS: ReadonlySet<string> = new Set();
const APPROVALS = '/ops/approvals';

/**
 * The admin in the poster style (plan 2026-12-14-ops-poster-shell; reference/admin.html): the
 * creator dashboard's own frame (PosterFrame) with the admin's strip, pill tabs, All screens sheet
 * and phone tab bar, on the page's scene from the reference's OSC map. The menu is today's
 * (opsMenuGroups: the same permissions and switched-on features), regrouped. A page not yet drawn
 * as a poster keeps today's content, on a card, so it reads as it does today.
 */
export function OpsPosterFrame({
  permissions,
  features,
  pathname,
  approvals,
  role,
  onLeave,
  children,
}: {
  permissions: readonly string[];
  features?: OpsMenuFeatures;
  pathname: string;
  /** Requests this person could decide now (null: not read). */
  approvals: number | null;
  role: string;
  onLeave: () => void;
  /** The fresh-code prompt and the page. */
  children: ReactNode;
}) {
  const menu = opsMenuGroups(permissions, features);
  const groups = opsPosterGroups(menu);
  const tabs = opsPosterTabs(groups);
  const phone = opsPhoneTabs(groups);
  const open = opsMenuCurrent(
    menu.flatMap((group) => group.links),
    pathname,
  );
  const count = groups.reduce((n, group) => n + group.links.length, 0);
  const waiting = approvals !== null && approvals > 0;
  const tabCurrent = (href: string) => {
    const tab = tabs.find((t) => t.href === href);
    return tab ? opsTabCurrent(tab, pathname) : false;
  };
  const roleWords = role === 'owner' ? 'Owner' : role;
  const tabLink = (
    href: string,
    label: string,
    icon: 'home' | 'help' | 'user2',
  ) => (
    <Link
      href={href}
      aria-current={
        href === '/ops'
          ? pathname === '/ops'
            ? 'page'
            : undefined
          : pathname === href || pathname.startsWith(`${href}/`)
            ? 'page'
            : undefined
      }
    >
      <NavIcon name={icon} />
      {label}
    </Link>
  );

  return (
    <main
      id="main"
      tabIndex={-1}
      className="dashboard-page dps ops-dps"
      data-area="ops"
      data-scene={opsSceneFor(pathname) ?? undefined}
      data-theme="light"
    >
      <PosterFrame
        pathname={pathname}
        tabs={tabs.map((tab) => ({
          href: tab.href,
          label: tab.label,
          phone: false,
        }))}
        more={[]}
        // The reference's dot on Approvals while something waits for this person.
        needsFix={waiting ? new Set([APPROVALS]) : NO_DOTS}
        newUpdates={false}
        who={null}
        theme="light"
        onTheme={() => undefined}
        badge={null}
        bell={
          <Link
            className="dps-icon"
            href={APPROVALS}
            aria-label={
              waiting ? `Approvals (${approvals} waiting for you)` : 'Approvals'
            }
          >
            <NavIcon name="bell" />
            {waiting && <i className="ops-dps-badge" aria-hidden="true" />}
          </Link>
        }
        account={
          <button type="button" className="dps-signout" onClick={onLeave}>
            Leave admin
          </button>
        }
        banners={null}
        logo={{ href: '/ops', label: 'TipMe admin overview' }}
        navLabel="Admin"
        strip={
          <div className="ops-dps-strip" role="note">
            <strong>Admin</strong>
            <span>Staff area · every view and action is recorded</span>
          </div>
        }
        current={tabCurrent}
        allTab={`All ${count}`}
        moreTitle={`All ${count} screens`}
        moreGroups={groups.map((group) => ({
          label: group.label,
          links: group.links.map((link) => ({
            ...link,
            current: open?.href === link.href,
          })),
        }))}
        meLabel={roleWords}
        tabbar={(more) => (
          <>
            {tabLink('/ops', 'Overview', 'home')}
            {phone.issues ? (
              tabLink('/ops/issues', 'Issues', 'help')
            ) : (
              <span aria-hidden="true" />
            )}
            <Link
              className="dps-qrb"
              href={APPROVALS}
              aria-label={
                waiting
                  ? `Approvals (${approvals} waiting for you)`
                  : 'Approvals'
              }
              aria-current={
                pathname === APPROVALS || pathname.startsWith(`${APPROVALS}/`)
                  ? 'page'
                  : undefined
              }
            >
              <NavIcon name="check" />
            </Link>
            {phone.people ? (
              tabLink('/ops/users', 'People', 'user2')
            ) : (
              <span aria-hidden="true" />
            )}
            <button
              type="button"
              aria-haspopup="dialog"
              aria-expanded={more.expanded}
              onClick={more.open}
            >
              <NavIcon name="more" />
              More
            </button>
          </>
        )}
      >
        <OpsPosterOn.Provider value={true}>
          {opsPosterRedesigned(pathname) ? (
            children
          ) : (
            // Today's page as it is, on the reference's calm card (.card): legible on any scene.
            <div className="ops-dps-page ops-page ops-frame__content">
              {children}
            </div>
          )}
        </OpsPosterOn.Provider>
      </PosterFrame>
    </main>
  );
}
