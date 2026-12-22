import type { ReactNode } from 'react';
import { NavIcon } from '../nav-icons';

const ICON = { waiting: 'clock', error: 'info', unsure: 'info' } as const;

/**
 * A notice as the board's slip (Business Pro, 22 Dec 2026): an icon tile in its tone's colours, a bold
 * line, one sentence, and its button under them. Read out when it appears.
 */
export function BusinessSlip({
  tone,
  title,
  children,
  action,
  testId,
}: {
  tone: keyof typeof ICON;
  title: string;
  children: ReactNode;
  action?:
    { label: string; href: string } | { label: string; onClick: () => void };
  testId?: string;
}) {
  return (
    <div
      className={`dpbz-slip dpbz-slip-${tone}`}
      role={tone === 'error' ? 'alert' : 'status'}
      data-testid={testId}
    >
      <span className="dpbz-slip-ic">
        <NavIcon name={ICON[tone]} />
      </span>
      <div className="dpbz-slip-txt">
        <b>{title}</b>
        <span>{children}</span>
        {action &&
          ('href' in action ? (
            <a className="dpbz-slip-pill" href={action.href}>
              {action.label}
            </a>
          ) : (
            <button
              type="button"
              className="dpbz-slip-pill"
              onClick={action.onClick}
            >
              {action.label}
            </button>
          ))}
      </div>
    </div>
  );
}
