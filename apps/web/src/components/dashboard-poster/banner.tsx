import Link from 'next/link';
import type { ReactNode } from 'react';
import type { BannerIcon } from '@/lib/poster-banners';
import { NavIcon } from './nav-icons';

/**
 * A notice as the reference's banner (COMPONENTS §15): an icon tile, a bold line, one sentence and
 * one black pill. White with dark words on Home's purple.
 */
export function Banner({
  icon,
  title,
  children,
  action,
  testId,
}: {
  icon: BannerIcon;
  title: ReactNode;
  children?: ReactNode;
  action?:
    { label: string; href: string } | { label: string; onClick: () => void };
  testId?: string;
}) {
  return (
    <div className="dp-banner" role="status" data-testid={testId}>
      <div className="dp-banner-ic">
        <NavIcon name={icon} />
      </div>
      <div className="dp-banner-txt">
        <b>{title}</b>
        {children && <small>{children}</small>}
      </div>
      {action &&
        ('href' in action ? (
          <Link className="dp-banner-pill" href={action.href}>
            {action.label}
          </Link>
        ) : (
          <button
            type="button"
            className="dp-banner-pill"
            onClick={action.onClick}
          >
            {action.label}
          </button>
        ))}
    </div>
  );
}
