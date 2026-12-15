'use client';
import type { ReactNode } from 'react';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { NavIcon } from '../nav-icons';

// The pieces the poster "Set up." sections share (the Giving board's G11–G14, 15 Dec 2026): the
// board's slip, its warning mark and a failed read drawn as the board's. Styles: the poster Giving
// sheet for "Set up.", under .dpg .dpgu.

/** The board's warning mark (giving.js GI.warn), beside an error. */
export function WarnIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M12 9v4M12 17h.01M10.3 3.9L2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
    </svg>
  );
}

/** A small arrow out of the box: the link opens in a new tab. */
export function OutIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** The board's upload mark (GI.upload), on Choose a file. */
export function UploadIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M8 11V3M4.5 6.5 8 3l3.5 3.5M3 13h10" />
    </svg>
  );
}

export type SlipTone = '' | 'waiting' | 'unsure' | 'error' | 'done';

const MARK = {
  '': 'info',
  waiting: 'clock',
  unsure: 'info',
  done: 'check',
} as const;

/** A slip (board .gslip): a mark by tone, its title, today's words, and its actions under them. */
export function Slip({
  tone,
  title,
  children,
  actions,
  testId,
  state,
  role,
}: {
  tone: SlipTone;
  title?: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  testId?: string;
  /** Today's state word for the card, where today's markup carries one (data-state). */
  state?: string;
  /** 'alert' for an outcome said as it appears, 'status' for news. */
  role?: 'alert' | 'status';
}) {
  return (
    <div
      className={`dpgu-slip${tone ? ` dpgu-${tone}` : ''}`}
      data-testid={testId}
      data-state={state}
      role={role}
    >
      <span className="dpgu-slip-ic" aria-hidden="true">
        {tone === 'error' ? <WarnIcon /> : <NavIcon name={MARK[tone]} />}
      </span>
      <div className="dpgu-sliptxt">
        {title && <b>{title}</b>}
        {children}
        {actions && <div className="dpgu-btns">{actions}</div>}
      </div>
    </div>
  );
}

/** A read that failed: today's LoadFailed (its words and Try again), drawn as the board's slip. */
export function Failed({
  title,
  onRetry,
}: {
  title: string;
  onRetry: () => Promise<unknown>;
}) {
  return (
    <div className="dpgu-failed">
      <LoadFailed title={title} onRetry={onRetry} />
    </div>
  );
}
