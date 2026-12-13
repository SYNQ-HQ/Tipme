'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTips, useTipsTape } from '@/app/dashboard/tips/use-tips';
import { POSTER_PAGE, posterTipsPhase } from '@/lib/poster-tips';
import { useOnline } from '@/components/use-online';
import { Banner } from '../banner';
import { Pill } from '../pill';
import { PosterToast } from '../withdraw/toast';
import { TipSheet } from './tip-sheet';
import { TipsBar } from './tips-bar';
import { TipsFeed } from './tips-feed';
import { TipsHead } from './tips-head';
import { TipsTape } from './tips-tape';
import { StickerBomb } from '../sticker-bomb';

/** The tip a /dashboard/tips/<id> path names, or null on the list. */
const tipIdOf = (path: string) =>
  /^\/dashboard\/tips\/([^/]+)\/?$/.exec(path)?.[1] ?? null;

/**
 * The poster Tips behind the dashboard_poster switch (plan 2026-12-13-dashboard-tips-fidelity): the
 * reference's #/tips on the lilac scene. Presentation only: every read and rule comes from
 * useTips(), the hook today's Tips page calls too. `openTipId` is the tip a /dashboard/tips/<id>
 * link opens; a card tap opens one without leaving the page.
 */
export function PosterTips({ openTipId }: { openTipId?: string }) {
  const model = useTips({ limit: POSTER_PAGE });
  const tape = useTipsTape(POSTER_PAGE);
  const online = useOnline();
  // The URL says which tip is open (the reference's #/tips/<id>), so a card tap, Back and a link
  // from one tip to another all agree. Next keeps usePathname in step with pushState/replaceState.
  const path = usePathname();
  const open = path ? tipIdOf(path) : (openTipId ?? null);
  // The element that had focus when a card opened the sheet: focus goes back to it on every way
  // of closing (the native dialog only restores it for Escape, as the parent unmounts the sheet).
  const opener = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);
  // One close at a time: a second X or Escape before Back has landed must not go Back again.
  const closing = useRef(false);
  // The tips whose sheet entry a card tap pushed, and the tip open now (for closeTip).
  const pushedFor = useRef(new Set<string>());
  const openRef = useRef<string | null>(null);
  useEffect(() => {
    openRef.current = open;
  }, [open]);
  useEffect(() => {
    closing.current = false;
    if (wasOpen.current && !open) {
      const el = opener.current;
      if (el?.isConnected) el.focus();
      opener.current = null;
    }
    wasOpen.current = !!open;
  }, [open]);
  const [toast, setToast] = useState<string | null>(null);
  const phase = posterTipsPhase({
    failed: model.error === 'load' && model.items === null,
    items: model.items,
    filter: model.filter,
    searched: model.searched,
  });

  // Everything on screen read again: the list's loaded pages and the tape. The tip sheet calls this
  // after a note is hidden or reported, so the note leaves the cards and the tape.
  const refresh = () => {
    void model.refreshAll();
    void tape.reload();
  };

  // `from` is the card that was tapped (the feed passes its element): a mouse click does not focus a
  // button in Safari or Firefox on a Mac, so the focused element is only the fallback.
  const openTip = (tipId: string, from?: HTMLElement | null) => {
    const active = document.activeElement;
    opener.current =
      from ??
      (active instanceof HTMLElement && active !== document.body
        ? active
        : null);
    // Remembered, so closing knows a card tap made this entry (also after Back then Forward).
    pushedFor.current.add(tipId);
    history.pushState(null, '', `/dashboard/tips/${tipId}`);
  };
  // Closing returns the URL to the list without a reload (the reference's closeSheet). An entry a
  // card tap pushed is left by going Back, so no duplicate is left behind; a tip link's own entry
  // is replaced.
  const closeTip = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    if (openRef.current && pushedFor.current.has(openRef.current))
      history.back();
    else history.replaceState(null, '', '/dashboard/tips');
  }, []);
  const missingTip = useCallback(() => {
    setToast('We couldn’t find that tip');
    closeTip();
  }, [closeTip]);

  return (
    <div className="dp dpt">
      <TipsHead model={model} />
      {!online && (
        <Banner
          icon="info"
          title="You’re offline. Showing what we last had."
          testId="offline"
        />
      )}
      <TipsTape rows={tape.data?.items ?? null} />
      {phase === 'failed' ? (
        // SCREENS §16 failed, as Home's: a black scene block, one white pill and a way to tell us.
        <section className="dp-failed" aria-labelledby="dpt-failed">
          <h2 id="dpt-failed">That didn’t load.</h2>
          <div className="dp-failed-acts">
            <Pill tone="white" onClick={refresh}>
              Try again
            </Pill>
            <Link className="dp-failed-link" href="/dashboard/help">
              Tell us
            </Link>
          </div>
        </section>
      ) : (
        <>
          <TipsBar model={model} />
          <TipsFeed model={model} phase={phase} onOpen={openTip} />
        </>
      )}
      <StickerBomb />
      {open && (
        <TipSheet
          key={open}
          tipId={open}
          onClose={closeTip}
          onMissing={missingTip}
          onChanged={(tipId) => {
            // A hidden or reported note leaves every card (also on Load more pages) and the tape
            // at once, even if the re-read below fails; then everything is read again.
            model.dropNote(tipId);
            tape.dropNote(tipId);
            refresh();
            void model.totals.reload();
          }}
        />
      )}
      {toast && <PosterToast text={toast} onDone={() => setToast(null)} />}
    </div>
  );
}
