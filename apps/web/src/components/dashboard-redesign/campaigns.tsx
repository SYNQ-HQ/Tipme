'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import type { CampaignList, CampaignResults } from '@tipme/contracts';
import { useRecipient } from '@/components/account/recipient-context';
import { useCampaigns } from '@/app/dashboard/campaigns/use-campaigns';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { useOnline } from '@/components/use-online';
import { trackOwnPage } from '@/lib/analytics';
import { campaignLink } from '@/lib/campaign-link';
import { madeOn } from '@/lib/poster-campaigns';
import { PLAN_HREF } from '@/lib/pro-buy';
import { campaignFull, cells, placesUsed } from '@/lib/redesign-campaigns';
import { LookBackStale } from './look-back-parts';
import { NewCampaignSheet } from './new-campaign-sheet';
import { Bone, LoadFailedCard, Money } from './parts';
import { copyLink, Toast, useToast } from './toast';

const LIST = '/dashboard/campaigns';
const NEW = '/dashboard/campaigns/new';

/**
 * The redesigned Campaigns (approved on the review board, 24 Dec 2026): a link and a QR code for each
 * place, and what each one brought. Drawing only: the reads are useCampaigns() and the one request
 * useCreateCampaign(), the hooks today's pages call too. /dashboard/campaigns/new opens the sheet.
 */
export function RedesignCampaigns() {
  const { origin, panel, showStopped, setShowStopped } = useCampaigns();
  const { profile } = useRecipient();
  const online = useOnline();
  const list = panel.data;
  const { text, say } = useToast();
  const here = (usePathname() ?? '').replace(/\/$/, '');
  const sheet = useNewSheet(here === NEW);
  // Next keeps a page you left hidden in the document: draw nothing behind another screen.
  if (here !== LIST && here !== NEW) return null;

  const full = list
    ? campaignFull({
        used: list.used,
        limit: list.limit,
        pro: profile.plan === 'pro',
      })
    : null;
  const copy = async (url: string) => {
    if ((await copyLink(url, say)) && list)
      trackOwnPage('recipient_shared_link', {
        handle: list.handle,
        surface: 'dashboard',
      });
  };
  return (
    <>
      <div className="dr-title">
        <h1>Campaigns</h1>
        <button
          type="button"
          className="dr-btn dr-btn--white dr-btn--small"
          disabled={!list || !online}
          onClick={sheet.show}
        >
          <NavIcon name="plus" />
          New campaign
        </button>
      </div>
      {!list ? (
        panel.error ? (
          <LoadFailedCard onRetry={panel.reload} />
        ) : (
          <section className="dr-card dr-bones" role="status">
            <span className="sr-only">Loading your campaigns</span>
            {[1, 2, 3, 4].map((n) => (
              <Bone key={n} height={52} />
            ))}
          </section>
        )
      ) : (
        <>
          <p className="dr-tips__line">
            A link and QR code for each place you share, so you can see which
            one brings tips.
          </p>
          {full && (
            <div className="dr-notice">
              <span>
                <b>{full.title}</b>
                {full.words}
              </span>
              {full.pro && (
                <Link
                  className="dr-btn dr-btn--black dr-btn--small"
                  href={PLAN_HREF}
                >
                  See Pro
                </Link>
              )}
            </div>
          )}
          {panel.error && <LookBackStale onRetry={panel.reload} />}
          <Places
            list={list}
            origin={origin}
            showStopped={showStopped}
            onShowStopped={setShowStopped}
            onCopy={(url) => void copy(url)}
          />
        </>
      )}
      {sheet.open && list && (
        <NewCampaignSheet
          full={full}
          onClose={sheet.close}
          onCreated={() => {
            sheet.close();
            say('Campaign created');
            void panel.reload();
          }}
        />
      )}
      <Toast text={text} />
    </>
  );
}

/**
 * The sheet's address. The button adds an entry to the history and closing goes back over it; a
 * link's own entry is replaced, so closing never leaves the dashboard. Focus goes back to the button.
 */
function useNewSheet(open: boolean) {
  const opener = useRef<HTMLElement | null>(null);
  const pushed = useRef(false);
  const closing = useRef(false);
  const wasOpen = useRef(false);
  useEffect(() => {
    closing.current = false;
    if (wasOpen.current && !open) {
      if (opener.current?.isConnected) opener.current.focus();
      opener.current = null;
      pushed.current = false;
    }
    wasOpen.current = open;
  }, [open]);
  const show = useCallback(() => {
    opener.current = document.activeElement as HTMLElement | null;
    pushed.current = true;
    history.pushState(null, '', NEW);
  }, []);
  const close = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    if (pushed.current) history.back();
    else history.replaceState(null, '', LIST);
  }, []);
  return { open, show, close };
}

function Places({
  list,
  origin,
  showStopped,
  onShowStopped,
  onCopy,
}: {
  list: CampaignList;
  origin: string;
  showStopped: boolean;
  onShowStopped: (show: boolean) => void;
  onCopy: (url: string) => void;
}) {
  const running = list.campaigns.filter((c) => !c.stoppedAt);
  const stopped = list.campaigns.filter((c) => c.stoppedAt);
  const pageUrl = `${origin}/@${list.handle}`;
  return (
    <section className="dr-card" aria-labelledby="dr-places">
      <div className="dr-places__top">
        <h2 id="dr-places">Last 30 days</h2>
        <span>{placesUsed(list.used, list.limit)}</span>
      </div>
      <table className="dr-places">
        <thead>
          <tr>
            <th scope="col">Place</th>
            <th scope="col">Visits</th>
            <th scope="col">Tips</th>
            <th scope="col">You kept</th>
            <th scope="col">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          <Place
            name="Your page link"
            small={pageUrl.replace(/^https?:\/\//, '')}
            results={list.pageLink}
            url={pageUrl}
            qrHref="/dashboard/qr"
            onCopy={onCopy}
          />
          {[...running, ...(showStopped ? stopped : [])].map((c) => (
            <Place
              key={c.id}
              name={c.name}
              small={`/${c.slug}${c.stoppedAt ? `. Stopped ${madeOn(c.stoppedAt)}` : ''}`}
              href={`${LIST}/${c.id}`}
              results={c}
              url={campaignLink(origin, list.handle, c.slug).url}
              qrHref={`/dashboard/qr?c=${c.slug}`}
              onCopy={onCopy}
            />
          ))}
        </tbody>
      </table>
      {list.campaigns.length === 0 && (
        <div className="dr-places__none">
          <p className="dr-lead">No campaigns yet</p>
          <p className="dr-quiet">
            Make one for your counter, your Instagram bio or a flyer.
          </p>
        </div>
      )}
      {stopped.length > 0 && (
        <button
          type="button"
          className="dr-btn dr-btn--small dr-places__stopped"
          aria-expanded={showStopped}
          onClick={() => onShowStopped(!showStopped)}
        >
          {showStopped ? 'Hide' : 'Show'} {stopped.length} stopped{' '}
          {stopped.length === 1 ? 'campaign' : 'campaigns'}
        </button>
      )}
      <p className="dr-quiet dr-places__fine">
        A place with 1 or 2 tips shows “Fewer than 3”, so no single supporter
        can be picked out.
      </p>
    </section>
  );
}

function Place({
  name,
  small,
  href,
  results,
  url,
  qrHref,
  onCopy,
}: {
  name: string;
  small: string;
  href?: string;
  results: CampaignResults;
  url: string;
  qrHref: string;
  onCopy: (url: string) => void;
}) {
  const shown = cells(results);
  const of = href ? name : 'your page link';
  return (
    <tr>
      <th scope="row">
        {href ? <Link href={href}>{name}</Link> : <b>{name}</b>}
        <small>{small}</small>
      </th>
      <Cell label="Visits" none="Not counted yet">
        {shown.visits}
      </Cell>
      <td data-label="Tips">{shown.tips ?? 'Fewer than 3'}</td>
      <Cell label="You kept" none="Not shown">
        {shown.keptMinor !== null && <Money minor={shown.keptMinor} />}
      </Cell>
      <td className="dr-places__acts">
        <button
          type="button"
          aria-label={`Copy the link for ${of}`}
          onClick={() => onCopy(url)}
        >
          Copy link
        </button>
        <Link href={qrHref} aria-label={`QR code for ${of}`}>
          QR
        </Link>
      </td>
    </tr>
  );
}

const Cell = ({
  label,
  none,
  children,
}: {
  label: string;
  none: string;
  children: ReactNode;
}) => (
  <td data-label={label}>
    {children || <span className="dr-places__no">{none}</span>}
  </td>
);
