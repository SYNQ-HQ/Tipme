import type { CSSProperties } from 'react';
import { BUSINESS_NOTE_TAGS } from '@tipme/contracts';
import { IndigoQr } from '@/components/marketing/indigo-qr';
import { CustomerDemo } from './customer-demo';

// PLACEHOLDER (sample business, owner to approve): made up, used only inside the demos.
export const SAMPLE_BUSINESS = 'Ada’s Kitchen';
export const SAMPLE_LOCATION = 'Lekki';
/** The one-tap tags a business's customers can add to a note. */
export const SAMPLE_TAGS = BUSINESS_NOTE_TAGS.map((tag) => tag.label);

/**
 * The customer demo to press through, with the location's code tucked under its corner; both
 * bounce, as Home's cards do. /for-businesses' hero and business sign-up's right side (10 Dec
 * 2026). Its styles (customer-demo.css) come with each page's <MarketingSheet>.
 */
export function BusinessVisual({
  business = SAMPLE_BUSINESS,
  location = SAMPLE_LOCATION,
  tags = SAMPLE_TAGS,
  delay,
  className,
}: {
  business?: string;
  location?: string;
  tags?: readonly string[];
  /** The entrance delay (marketing-v2.css's `v2-up`). */
  delay: string;
  className?: string;
}) {
  return (
    <div
      className={['biz-visual v2-up', className].filter(Boolean).join(' ')}
      style={{ '--d': delay } as CSSProperties}
    >
      <div className="biz-visual__float">
        <CustomerDemo business={business} location={location} tags={tags} />
      </div>
      <div className="biz-visual__code" aria-hidden="true">
        <div className="biz-visual__bounce">
          <IndigoQr className="biz-visual__qr" sizes="96px" />
          <span>One code per location</span>
        </div>
      </div>
    </div>
  );
}
