'use client';
import Link from 'next/link';
import { useEffect, useState, type CSSProperties } from 'react';
import { loadBusinessRoles } from '@/lib/business/roles-api';
import { businessProPrice } from '@/lib/api-client';
import { formatNaira } from '@/lib/demo-amount';
import { PRICES } from '@/lib/landing/copy';
import { PosterSticker } from '@/components/dashboard-poster/poster-sticker';

/** The landing page's struck price, in kobo (owner-approved there; owner override 12 Dec 2026). */
const WAS_MINOR = BigInt(PRICES.business.was) * BigInt(100);

/**
 * The business band (reference `.biz`): for people who could add a business. Only while TipMe for
 * businesses answers (the roles read is 404 while BUSINESS_ENABLED is off) and the person manages
 * none yet, as today's "Add your business" link. The price comes from the API only; without it the
 * line is left out.
 */
export function BusinessBand() {
  const [show, setShow] = useState(false);
  const [priceMinor, setPriceMinor] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    void loadBusinessRoles().then((roles) => {
      if (current) setShow(Boolean(roles && roles.manages.length === 0));
    });
    void businessProPrice().then((result) => {
      if (current && result.ok) setPriceMinor(result.data.amountMinor);
    });
    return () => {
      current = false;
    };
  }, []);
  if (!show) return null;
  // The struck price only while it is above today's, as the landing page shows it.
  const struck =
    priceMinor !== null &&
    /^\d+$/.test(priceMinor) &&
    BigInt(priceMinor) < WAS_MINOR;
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
            {struck && (
              <>
                <del>{formatNaira(WAS_MINOR)}</del>{' '}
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
