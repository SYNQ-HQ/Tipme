import type { CSSProperties, ReactNode } from 'react';
import { businessHref, naira, percentOff, PRICES } from '@/lib/landing/copy';
import { Pill } from './pill';
import { Sticker } from './sticker';
import { StyledQr } from './styled-qr';

/** What a business button renders, given its label. The page passes one that follows the release flags. */
export type BusinessCta = (label: string) => ReactNode;

export const defaultBusinessCta: BusinessCta = (label) => (
  <Pill href={businessHref(false)} variant="black">
    {label}
  </Pill>
);

const QRS = [
  { style: 'round-heart', r: '-8deg', par: '0.18' },
  { style: 'diamond', r: '4deg', par: '-0.12' },
  { style: 'square-t', r: '-3deg', par: '0.06' },
] as const;

/** The purple business band: one QR for each place, tips reach staff. */
export function BusinessBand({
  businessCta = defaultBusinessCta,
}: {
  businessCta?: BusinessCta;
}) {
  return (
    <div className="wrap">
      <section
        className="biz rs"
        id="business"
        data-scene="base"
        aria-labelledby="bizH"
      >
        <Sticker
          kind="bell"
          style={{ bottom: -30, right: '5%', '--sr': '-8deg' } as CSSProperties}
        />
        <div className="bizcopy">
          <h2 className="h2" id="bizH">
            One QR for each place. Tips reach your staff.
          </h2>
          <ul>
            <li>Branches</li>
            <li>Staff tip pages</li>
            <li>Split tips across staff</li>
            <li>Printed QR codes</li>
          </ul>
          <div className="bizprice">
            {/* Read aloud in the pricing cards' order: was, the discount, now. */}
            <span className="sr">{`Was ${naira(PRICES.business.was)}, ${percentOff(PRICES.business.was, PRICES.business.now)}% off, now ${naira(PRICES.business.now)} a month`}</span>
            <span aria-hidden="true">
              Now <span>{naira(PRICES.business.now)}</span> a month{' '}
              <del>{naira(PRICES.business.was)}</del>{' '}
              <span className="off">{`${percentOff(PRICES.business.was, PRICES.business.now)}% off`}</span>
            </span>
          </div>
          {businessCta('Start with your business →')}
        </div>
        <div className="qrs" aria-hidden="true">
          {QRS.map((q) => (
            <div
              key={q.style}
              style={{ '--r': q.r } as CSSProperties}
              data-par={q.par}
            >
              <StyledQr style={q.style} seed={11} label="Placeholder QR code" />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
