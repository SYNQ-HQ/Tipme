'use client';
import { useState, type ReactNode } from 'react';
import { PosterSheet } from '@/components/dashboard-poster/poster-sheet';
import { useOnline } from '@/components/use-online';
import type { NavLink } from '@/lib/dashboard-nav';
import { LOOK_LABEL, LOOKS, type Look } from '@/lib/dashboard-redesign';
import { Avatar, RedesignFrameView, type Who } from './frame-view';
import { MoreLinks } from './more-links';

/**
 * The redesigned dashboard's frame and its More sheet. The sheet is the shared one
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
  look,
  onLook,
  badge,
  bell,
  account,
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
  look: Look;
  onLook: (look: Look) => void;
  /** Test mode's badge, or nothing. */
  badge: ReactNode;
  bell: ReactNode;
  /** The account switcher, or Sign out. */
  account: ReactNode;
  banners: ReactNode;
  children: ReactNode;
}) {
  const online = useOnline();
  const [moreOpen, setMoreOpen] = useState(false);
  const close = () => setMoreOpen(false);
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
      <PosterSheet
        open={moreOpen}
        onClose={close}
        title={who?.name ?? 'More'}
        className="dr-more"
      >
        {who && (
          <p className="dr-more__who">
            <Avatar who={who} size={34} />
            <span>
              @{who.handle}, on {who.pro ? 'Pro' : 'Free'}
            </span>
          </p>
        )}
        <MoreLinks
          more={more}
          needsFix={needsFix}
          newUpdates={newUpdates}
          onClose={close}
        />
        <fieldset className="dr-looks">
          <legend>Dashboard colour</legend>
          {LOOKS.map((each) => (
            <button
              key={each}
              type="button"
              aria-pressed={look === each}
              onClick={() => onLook(each)}
            >
              {LOOK_LABEL[each]}
            </button>
          ))}
        </fieldset>
        {badge}
        {account}
      </PosterSheet>
    </>
  );
}
