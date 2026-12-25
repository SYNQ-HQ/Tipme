'use client';
import Link from 'next/link';
import type { CSSProperties } from 'react';
import { formatNaira } from '@/lib/demo-amount';
import { struckOldPrice } from '@/lib/poster-settings';
import { PosterSticker } from '@/components/dashboard-poster/poster-sticker';
import { useBusinessOffer } from './use-business-offer';

/**
 * The business band (reference `.biz`): for people who could add a business. Only while TipMe for
 * businesses answers (the roles read is 404 while BUSINESS_ENABLED is off) and the person manages
 * none yet, as today's "Add your business" link. The price, and the old price struck through next to
 * it, come from the API only (the same stored value as Settings' Business card; owner, 13 Dec
 * 2026); without a price the line is left out.
 */
export function BusinessBand() {
  const { show, priceMinor, oldMinor } = useBusinessOffer();
  if (!show) return null;
  // The stored old price, struck only while it is above today's.
  const was = struckOldPrice(priceMinor, oldMinor);
  return (
    <section className="dp-biz dp-rs" aria-labelledby="dp-biz">
      <PosterSticker
        kind="bell"
        style={
          { bottom: '-26px', right: '6%', '--sr': '-8deg' } as CSSProperties
        }
      />
      <div>
        <h2 id="dp-biz" className="dp-sech">
          One QR for each place.
          <br />
          Tips reach your staff.
        </h2>
        {priceMinor !== null && (
          <div className="dp-bizline">
            Business is now{' '}
            {was !== null && (
              <>
                <del>{formatNaira(was)}</del>{' '}
              </>
            )}
            <span className="dp-num">{formatNaira(priceMinor)}</span> a month.
          </div>
        )}
      </div>
      <Link className="dp-lpill dp-w dp-bizgo" href="/dashboard/business/apply">
        Add your business
      </Link>
    </section>
  );
}
