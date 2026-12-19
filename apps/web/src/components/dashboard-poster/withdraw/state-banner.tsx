import type { ReactNode } from 'react';
import type { StateBannerIcon } from '@/lib/poster-withdraw-states';
import { NavIcon } from '../nav-icons';
import { Hideable } from '../hidden-amount';

/** The reference's icons the shared icon map lacks (every-screen.html, `P.bank`, `P.plus`). */
const EXTRA = {
  bank: 'M3 10l9-6 9 6M5 10v8M19 10v8M9 10v8M15 10v8M3 20h18',
  plus: 'M12 5v14M5 12h14',
} as const;

/** A 20px stroke icon: the frame's own, or the bank and plus the reference adds. */
export function StateIcon({
  name,
}: {
  name: StateBannerIcon | 'plus' | 'share' | 'shield';
}) {
  if (name === 'bank' || name === 'plus')
    return (
      <svg
        className="dps-i"
        viewBox="0 0 24 24"
        aria-hidden="true"
        focusable="false"
      >
        <path d={EXTRA[name]} />
      </svg>
    );
  return <NavIcon name={name} />;
}

/**
 * The reference's banner (COMPONENTS §15; every-screen.html 176–181, 1532–1536) on Withdraw: Home's
 * `.dp-banner` look, with the reference's amber "Checking" tag at the end and, for a ready quote's
 * notices, a link.
 */
export function StateBanner({
  icon,
  title,
  body,
  tag = null,
  action,
  testId,
}: {
  icon: StateBannerIcon | 'shield';
  title: ReactNode;
  body?: ReactNode;
  tag?: string | null;
  action?: ReactNode;
  testId?: string;
}) {
  return (
    <div className="dp-banner" role="status" data-testid={testId}>
      <div className="dp-banner-ic">
        <StateIcon name={icon} />
      </div>
      <div className="dp-banner-txt">
        {/* Its amounts hide with Hide balance (G2 fix round 1). */}
        <b>
          <Hideable>{title}</Hideable>
        </b>
        {body ? (
          <small>
            <Hideable>{body}</Hideable>
          </small>
        ) : null}
      </div>
      {tag && (
        <span className="dpw-tag dpw-tag-warn">
          <i className="dpw-dot" aria-hidden="true" />
          {tag}
        </span>
      )}
      {action}
    </div>
  );
}
