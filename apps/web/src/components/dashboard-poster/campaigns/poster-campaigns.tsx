'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { useCampaigns } from '@/app/dashboard/campaigns/use-campaigns';
import { trackOwnPage } from '@/lib/analytics';
import { readDashboardLite } from '@/lib/dashboard-lite';
import { campaignsPhase, fullReason } from '@/lib/poster-campaigns';
import { reducedMotion } from '../effects';
import { Pill } from '../pill';
import { StickerBomb } from '../sticker-bomb';
import { burst } from '../withdraw/burst';
import { PosterToast } from '../withdraw/toast';
import { CampaignsHead } from './campaigns-head';
import { CampaignsTable } from './campaigns-table';
import { CampaignsTape } from './campaigns-tape';
import { NewCampaignSheet } from './new-campaign-sheet';

const LIST = '/dashboard/campaigns';
const NEW = '/dashboard/campaigns/new';
const noSubscribe = () => () => {};

/**
 * The poster Campaigns behind the dashboard_poster switch: the reference's #/campaigns on the ink
 * scene. Presentation only: every read comes from useCampaigns() and the one request from
 * useCreateCampaign(), the hooks today's pages call too. /dashboard/campaigns/new opens the New
 * campaign sheet over the list; the sheet's open and close move the URL, as Tips' sheet does.
 */
export function PosterCampaigns() {
  const { origin, panel, showStopped, setShowStopped } = useCampaigns();
  const list = panel.data;
  const phase = campaignsPhase({ failed: panel.error === 'load', list });
  const path = usePathname();
  const here = (path ?? '').replace(/\/$/, '');
  const open = here === NEW;
  const [toast, setToast] = useState<string | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const lite = useSyncExternalStore(
    noSubscribe,
    () => readDashboardLite(window),
    () => false,
  );

  // The button that opened the sheet gets focus back on every way of closing.
  const opener = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);
  const closing = useRef(false);
  const pushed = useRef(false);
  useEffect(() => {
    closing.current = false;
    if (wasOpen.current && !open) {
      const el = opener.current;
      if (el?.isConnected) el.focus();
      opener.current = null;
    }
    wasOpen.current = open;
    // Closed by the browser's Back: the pushed entry is gone.
    if (!open) pushed.current = false;
  }, [open]);

  const openNew = () => {
    const active = document.activeElement;
    opener.current =
      active instanceof HTMLElement && active !== document.body ? active : null;
    pushed.current = true;
    history.pushState(null, '', NEW);
  };
  // Closing returns the URL to the list without a reload: Back when the button pushed the entry,
  // else (a /new link) the entry is replaced.
  const closeNew = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    if (pushed.current) {
      pushed.current = false;
      history.back();
    } else history.replaceState(null, '', LIST);
  }, []);

  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setToast('Link copied');
      // Every campaign's link is the page's own.
      if (list)
        trackOwnPage('recipient_shared_link', {
          handle: list.handle,
          surface: 'dashboard',
        });
    } catch {
      setToast('We couldn’t copy it. Copy the link from the list.');
    }
  };

  const full = list ? list.used >= list.limit : false;
  const newReason = list && full ? fullReason(list.limit) : null;

  // Next keeps a page you navigated away from (hidden) under cacheComponents, so a campaign's own
  // page (/dashboard/campaigns/<id>) would still have this poster in the DOM behind it: render
  // nothing off the list and the sheet.
  if (here !== LIST && here !== NEW) return null;

  return (
    <div className="dp dpc">
      <CampaignsHead list={list} onNew={openNew} newReason={newReason} />
      <CampaignsTape list={list} />
      {phase === 'failed' ? (
        <section className="dp-failed" aria-labelledby="dpc-failed">
          <h2 id="dpc-failed">That didn’t load.</h2>
          <div className="dp-failed-acts">
            <Pill tone="white" onClick={() => void panel.reload()}>
              Try again
            </Pill>
            <Link className="dp-failed-link" href="/dashboard/help">
              Tell us
            </Link>
          </div>
        </section>
      ) : phase === 'loading' || !list ? (
        <div
          className="dpc-card dpc-loading"
          role="status"
          aria-busy="true"
          data-testid="campaigns-loading"
        >
          Loading your campaigns
        </div>
      ) : (
        <CampaignsTable
          list={list}
          origin={origin}
          showStopped={showStopped}
          onShowStopped={setShowStopped}
          onCopy={(url) => void copy(url)}
        />
      )}
      <StickerBomb />
      {open && (
        <NewCampaignSheet
          onClose={closeNew}
          onCreated={() => {
            closeNew();
            setToast('Campaign created');
            if (!reducedMotion() && !lite && canvas.current)
              burst(canvas.current);
            void panel.reload();
          }}
        />
      )}
      <canvas ref={canvas} className="dpc-burst" aria-hidden="true" />
      {toast && <PosterToast text={toast} onDone={() => setToast(null)} />}
    </div>
  );
}
