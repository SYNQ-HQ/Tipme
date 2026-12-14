'use client';
import Link from 'next/link';
import type { CampaignList, CampaignResults } from '@tipme/contracts';
import { Money } from '@/components/money';
import { campaignLink } from '@/lib/campaign-link';
import { resultWords, rowSub } from '@/lib/poster-campaigns';
import { NavIcon } from '../nav-icons';

function Cells({ results }: { results: CampaignResults }) {
  const w = resultWords(results);
  return (
    <>
      <td className="n vis num" data-label="Visits">
        {w.visits}
      </td>
      <td className="n tp num" data-label="Tips">
        {w.few ? <span className="dpc-fewer">{w.tips}</span> : w.tips}
      </td>
      <td className="n rc num" data-label="Received">
        {w.receivedMinor === null ? (
          <span className="dpc-fewer">Fewer than 3</span>
        ) : (
          <Money minor={w.receivedMinor} />
        )}
      </td>
    </>
  );
}

function Actions({
  name,
  url,
  qrHref,
  onCopy,
}: {
  name: string;
  url: string;
  qrHref: string;
  onCopy: (url: string) => void;
}) {
  return (
    <td className="n act">
      <div className="dpc-actions">
        <button
          type="button"
          className="dpc-iconbtn"
          aria-label={`Copy link for ${name}`}
          onClick={() => onCopy(url)}
        >
          <NavIcon name="copy" />
        </button>
        <Link
          className="dpc-iconbtn"
          href={qrHref}
          aria-label={`QR code for ${name}`}
        >
          <NavIcon name="qr" />
        </Link>
      </div>
    </td>
  );
}

/**
 * The card with the table (reference .card > .tbl): the page link first, then each campaign, with
 * the copy and QR buttons, and today's "Stopped campaigns" toggle. The QR button opens the
 * campaign's own page, where its QR is (the reference's per-place QR screen is today's page).
 */
export function CampaignsTable({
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
  const rows = showStopped ? list.campaigns : running;
  const base = origin || '';
  return (
    <>
      <div className="dpc-card dp-rv">
        <div className="dpc-cardhead">
          <span className="dpc-mute">Last 30 days</span>
        </div>
        <table className="dpc-tbl">
          <thead>
            <tr>
              <th scope="col">Campaign</th>
              <th scope="col">Link</th>
              <th scope="col" className="n">
                Visits
              </th>
              <th scope="col" className="n">
                Tips
              </th>
              <th scope="col" className="n">
                Received
              </th>
              <th scope="col" className="n">
                <span className="dp-sr">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr data-testid="campaign-row" data-kind="page">
              <th scope="row" className="cname">
                <b>Your page link</b>
                <small>Not from a campaign</small>
              </th>
              <td className="lk num">
                {origin
                  ? `${origin.replace(/^https?:\/\//, '')}/@${list.handle}`
                  : `/@${list.handle}`}
              </td>
              <Cells results={list.pageLink} />
              <Actions
                name="your page"
                url={`${base}/@${list.handle}`}
                qrHref="/dashboard/qr"
                onCopy={onCopy}
              />
            </tr>
            {rows.map((c) => {
              const link = campaignLink(base, list.handle, c.slug);
              return (
                <tr
                  key={c.id}
                  data-testid="campaign-row"
                  data-kind="campaign"
                  data-stopped={c.stoppedAt ? '' : undefined}
                >
                  <th scope="row" className="cname">
                    <b>{c.name}</b>
                    <small>{rowSub(c)}</small>
                  </th>
                  <td className="lk num">
                    {origin ? link.label : `/@${list.handle}/${c.slug}`}
                  </td>
                  <Cells results={c} />
                  <Actions
                    name={c.name}
                    url={link.url}
                    qrHref={`/dashboard/campaigns/${c.id}`}
                    onCopy={onCopy}
                  />
                </tr>
              );
            })}
          </tbody>
        </table>
        {stopped.length > 0 && (
          <p className="dpc-stopped">
            Stopped campaigns: {stopped.length} ·{' '}
            <button
              type="button"
              className="dpc-link"
              aria-expanded={showStopped}
              onClick={() => onShowStopped(!showStopped)}
            >
              {showStopped ? 'Hide' : 'Show'}
            </button>
          </p>
        )}
      </div>
      <p className="dpc-note dp-rv">
        Counts only. TipMe doesn’t know who opened a link, and a tip’s supporter
        isn’t shown here. Under 3 tips shows “Fewer than 3”, so no single
        supporter can be picked out.
      </p>
    </>
  );
}
