'use client';
import Link from 'next/link';
import { useContext, useEffect, useId, useRef } from 'react';
import { flushSync } from 'react-dom';
import type { BusinessDetail, BusinessUsage } from '@tipme/contracts';
import { Button } from '@tipme/ui';
import { PosterOnContext } from '@/components/dashboard-poster/device-prefs';
import { PLAN_HASH } from '@/lib/business/pro-api';
import { limitCopy } from '@/lib/business/pro-plan';
import { useBusinessProRead } from './use-business-pro-read';

/**
 * What stands where the form was when the plan is full (board BP2, 22 Dec 2026): in place, never over
 * the person's work. An owner sees what Business Pro allows and the way to it; a location manager sees
 * whom to ask. The Plan screen is part of the new dashboard, so today's page leaves its button out.
 */
export function LimitMoment({
  kind,
  business,
  usage: known,
  keptEmail,
  onDismiss,
  returnTo,
}: {
  kind: 'staff' | 'place';
  business: BusinessDetail;
  usage: BusinessUsage;
  /** The typed address, only when this tab did keep it. */
  keptEmail?: string;
  onDismiss: () => void;
  /** The id of what takes the keyboard back once the form is there again. */
  returnTo: string;
}) {
  const id = useId();
  const owner = business.you.role === 'owner';
  const pro = useBusinessProRead(business.id);
  const poster = useContext(PosterOnContext);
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
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  return (
    <div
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
          We’ve kept {keptEmail}. You can send the invitation after you upgrade.
        </p>
      )}
      {copy.act && (
        <div className="business-limit__keys">
          {copy.act === 'plan' && poster && (
            <a className="tm-button tm-button--primary" href={PLAN_HASH}>
              See Business Pro
            </a>
          )}
          {copy.act === 'talk' && (
            <Link
              className="tm-button tm-button--primary"
              href="/dashboard/help"
            >
              Talk to us
            </Link>
          )}
          {copy.act === 'plan' && (
            <Button
              variant="secondary"
              onClick={() => {
                flushSync(onDismiss);
                document.getElementById(returnTo)?.focus();
              }}
            >
              Not now
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
