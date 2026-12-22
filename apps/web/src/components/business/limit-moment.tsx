'use client';
import Link from 'next/link';
import { useEffect, useId, useRef } from 'react';
import { flushSync } from 'react-dom';
import type { BusinessDetail, BusinessUsage } from '@tipme/contracts';
import { Button } from '@tipme/ui';
import { PLAN_HASH } from '@/lib/business/pro-api';
import { limitCopy } from '@/lib/business/pro-plan';
import { useBusinessProRead } from './use-business-pro-read';

/**
 * What stands where the form was when the plan is full (board BP2, 22 Dec 2026): in place, never over
 * the person's work. An owner sees what Business Pro allows and the way to it; a location manager sees
 * whom to ask. Nobody is kept here: there is always a way back, and the form returns by itself once a
 * fresh read of the plan shows room.
 */
export function LimitMoment({
  kind,
  business,
  usage: known,
  keptEmail,
  changes,
  onDismiss,
  returnTo,
  onRoom = onDismiss,
  roomTo = returnTo,
}: {
  kind: 'staff' | 'place';
  business: BusinessDetail;
  usage: BusinessUsage;
  /** The typed address, only when this tab did keep it. */
  keptEmail?: string;
  /** Goes up when this page itself removes someone: the count is read again. */
  changes?: number;
  onDismiss: () => void;
  /** The id of what takes the keyboard back once the form is there again. */
  returnTo: string;
  /** There is room again: the form comes back, and `roomTo` takes the keyboard if it was in here. */
  onRoom?: () => void;
  roomTo?: string;
}) {
  const id = useId();
  const owner = business.you.role === 'owner';
  const pro = useBusinessProRead(business.id, changes);
  const copy = limitCopy({
    kind,
    owner,
    usage: pro?.usage ?? known,
    pro: pro ?? null,
    places: business.locations
      .filter((location) => !location.closed)
      .map((location) => location.name),
  });
  // The form the person was in is gone: carry on reading from here.
  const box = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  const count = kind === 'staff' ? pro?.usage.staff : pro?.usage.locations;
  const room = count !== undefined && count.used < count.limit;
  const comeBack = useRef(() => {});
  useEffect(() => {
    comeBack.current = () => {
      const reading = box.current?.contains(document.activeElement);
      onRoom();
      if (reading)
        requestAnimationFrame(() => document.getElementById(roomTo)?.focus());
    };
  });
  useEffect(() => {
    if (room) comeBack.current();
  }, [room]);
  return (
    <div
      ref={box}
      className="business-limit"
      role="group"
      aria-labelledby={id}
      data-testid={`business-limit-${kind}`}
    >
      <h3 id={id} ref={title} tabIndex={-1}>
        {copy.title}
      </h3>
      {/* Held back until the plan's read answers, so the sentence never changes under a reader. */}
      <p aria-busy={pro === undefined || undefined}>
        {pro === undefined ? ' ' : copy.body}
      </p>
      {keptEmail && owner && (
        <p className="tm-hint">
          We’ve kept {keptEmail}. You can send the invitation{' '}
          {copy.act === 'plan' ? 'after you upgrade' : 'once there’s room'}.
        </p>
      )}
      <div className="business-limit__keys">
        {copy.act === 'plan' && (
          <Link className="tm-button tm-button--primary" href={PLAN_HASH}>
            See Business Pro
          </Link>
        )}
        {copy.act === 'talk' && (
          <Link className="tm-button tm-button--primary" href="/dashboard/help">
            Talk to us
          </Link>
        )}
        <Button
          variant="secondary"
          onClick={() => {
            flushSync(onDismiss);
            document.getElementById(returnTo)?.focus();
          }}
        >
          {copy.act === 'plan' || kind === 'place'
            ? 'Not now'
            : 'Back to the form'}
        </Button>
      </div>
    </div>
  );
}
