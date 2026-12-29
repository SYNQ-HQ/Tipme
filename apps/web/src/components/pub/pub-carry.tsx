'use client';
import type { ReactNode } from 'react';
import { HeartButton } from '@/components/dashboard-redesign/heart-button';
import { TipAmount } from '@/components/charged';
import type { DollarCharge } from '@tipme/contracts';
import { PubFace } from './pub-face';

/** The board's icons that the dashboard's set doesn't have, drawn as it draws them. Decoration. */
export function PubIcon({ d }: { d: string }) {
  return (
    <svg
      className="dps-i"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path d={d} />
    </svg>
  );
}

/**
 * The heart carrying a tip from the bank to the person (approved on the review board, 25 Dec 2026).
 * `still` is when nothing new is known: it has stopped to look around, so it never fakes progress.
 * Never on a payment that failed, expired or was refunded.
 */
export function PubCarry({
  from,
  still = false,
  amountMinor,
  charge,
  name,
  src,
  face,
}: {
  /** The icon of what the tip is paid with. */
  from: string;
  still?: boolean;
  amountMinor: string;
  /** A tip from abroad: its dollars are shown. */
  charge?: DollarCharge | undefined;
  name: string;
  src?: string | null | undefined;
  /** Drawn in place of the person's picture: an organisation's logo. */
  face?: ReactNode;
}) {
  const amount = (
    <TipAmount tip={{ amountMinor, ...(charge ? { charge } : {}) }} />
  );
  return (
    <div className="pub-carry" data-still={still || undefined}>
      <span className="pub-carry__from" aria-hidden="true">
        <PubIcon d={from} />
      </span>
      <div className="pub-carry__heart">
        <b aria-hidden="true">{amount}</b>
        <HeartButton mood={still ? 'wonder' : 'busy'} />
      </div>
      {face ?? <PubFace src={src} name={name} size={52} />}
      <p className="sr-only">
        {amount} to {name}
      </p>
    </div>
  );
}
