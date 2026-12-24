'use client';
import { useState, type ReactNode } from 'react';
import { useOnline } from '@/components/use-online';
import type { NavLink } from '@/lib/dashboard-nav';
import { AccountMenu, type AccountMenuData } from './account-menu';
import { RedesignFrameView, type Who } from './frame-view';

/**
 * The redesigned dashboard's frame and its account menu. The menu's sheet is the shared one
 * (poster-sheet.tsx: focus, Escape, the swipe and a send in flight are its own), dressed by this
 * design's stylesheet; so is the bell's.
 */
export function RedesignFrame({
  pathname,
  tabs,
  more,
  needsFix,
  newUpdates,
  who,
  menu,
  bell,
  banners,
  children,
}: {
  pathname: string;
  tabs: readonly NavLink[];
  /** Every page the phone menu lacks. */
  more: readonly NavLink[];
  needsFix: ReadonlySet<string>;
  newUpdates: boolean;
  who: Who | null;
  menu: AccountMenuData;
  bell: ReactNode;
  banners: ReactNode;
  children: ReactNode;
}) {
  const online = useOnline();
  const [moreOpen, setMoreOpen] = useState(false);
  return (
    <>
      <RedesignFrameView
        pathname={pathname}
        tabs={tabs}
        needsFix={needsFix}
        who={who}
        bell={bell}
        online={online}
        banners={banners}
        moreOpen={moreOpen}
        onMore={() => setMoreOpen(true)}
      >
        {children}
      </RedesignFrameView>
      <AccountMenu
        open={moreOpen}
        onClose={() => setMoreOpen(false)}
        pathname={pathname}
        who={who}
        more={more}
        needsFix={needsFix}
        newUpdates={newUpdates}
        data={menu}
      />
    </>
  );
}
