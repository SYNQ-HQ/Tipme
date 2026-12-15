import Link from 'next/link';
import type { ReactNode } from 'react';
import { NavIcon } from './nav-icons';

// Purple is the reference's .pill.p (the admin Overview's Approvals pill).
export type PosterPillTone = 'white' | 'black' | 'outline' | 'purple';

/**
 * A poster action: white first, black second, outlined third, with the reference's icon before
 * the label. A link when it has an href. Disabled, it is a button that says why (`reason`).
 */
export function Pill({
  tone,
  href,
  onClick,
  icon,
  disabled = false,
  reason,
  children,
}: {
  tone: PosterPillTone;
  href?: string;
  onClick?: () => void;
  icon?: 'withdraw' | 'share' | 'qr' | 'plus';
  disabled?: boolean;
  /** Why it is disabled: read with the label, and shown on hover. */
  reason?: string;
  children: ReactNode;
}) {
  const className = `dp-pill dp-pill-${tone}`;
  const content = (
    <>
      {icon && <NavIcon name={icon} />}
      {children}
      {disabled && reason && <span className="dp-sr">. {reason}</span>}
    </>
  );
  if (href !== undefined && !disabled)
    return (
      <Link href={href} className={className} onClick={onClick}>
        {content}
      </Link>
    );
  return (
    <button
      type="button"
      className={className}
      onClick={onClick}
      disabled={disabled}
      title={disabled ? reason : undefined}
    >
      {content}
    </button>
  );
}
