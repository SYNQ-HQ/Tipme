'use client';
import type { CampaignList } from '@tipme/contracts';
import { placesChip, totalVisits } from '@/lib/poster-campaigns';
import { Chip } from '../chip';
import { Pill } from '../pill';
import { PosterSticker } from '../poster-sticker';
import { useCountUp } from '../lower/use-count-up';

/**
 * The poster Campaigns' head (reference lhd on #/campaigns): chip, heading, the visits of the last
 * 30 days, one sentence, the New campaign pill and a bell sticker. The count and the chip come from
 * the API's list. While it loads the number's room is kept but nothing is drawn: never a 0 the API
 * did not give.
 */
export function CampaignsHead({
  list,
  onNew,
  newReason,
}: {
  list: CampaignList | null;
  onNew: () => void;
  /** Why a new campaign cannot be made now; null when it can. */
  newReason: string | null;
}) {
  const total = list ? totalVisits(list) : null;
  const counted = useCountUp(total);
  return (
    <section className="dpc-hd" aria-labelledby="dpc-hi">
      <PosterSticker
        kind="bell"
        style={
          { top: '6%', right: '5%', '--sr': '10deg' } as React.CSSProperties
        }
      />
      <div className="dp-rl">
        <Chip>{list ? placesChip(list.used, list.limit) : 'Last 30 days'}</Chip>
      </div>
      <h1 id="dpc-hi" className="dp-hi dp-rl" tabIndex={-1}>
        Put it where people are.
      </h1>
      <div
        className="dpc-big dp-rl"
        data-testid="campaigns-visits"
        data-pending={list ? undefined : ''}
      >
        {list && total === null ? (
          <>
            <span aria-hidden="true">–</span>
            <span className="dp-sr">Not counted yet</span>
          </>
        ) : (
          <span>{list ? (counted ?? 0) : 0}</span>
        )}
        <span className="dpc-unit">visits</span>
      </div>
      <p className="dp-say dp-rl">
        A link and QR code for <em>each place</em> you share, so you can see
        which one brings in tips.
      </p>
      {list && (
        <div className="dpc-acts dp-rl">
          <Pill
            tone="purple"
            icon="plus"
            onClick={onNew}
            disabled={newReason !== null}
            {...(newReason ? { reason: newReason } : {})}
          >
            New campaign
          </Pill>
        </div>
      )}
      {list && newReason && (
        <p className="dpc-reason" data-testid="campaigns-full">
          {newReason}
        </p>
      )}
    </section>
  );
}
