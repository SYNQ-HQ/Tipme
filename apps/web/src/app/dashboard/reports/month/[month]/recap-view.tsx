'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useRef } from 'react';
import { Button, Card, Skeleton, Slip } from '@tipme/ui';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { naira } from '@/lib/money';
import { monthNameOf, recapShareable } from '@/lib/month-share';
import { Money } from '@/components/money';
import { useMonthRecap } from './use-month-recap';

export default function MonthlyRecapPage() {
  const { month } = useParams<{ month: string }>();
  const preview = useRef<HTMLCanvasElement>(null);
  // The read, the total switch and the share, shared with the poster recap (use-month-recap.ts).
  const {
    profile,
    pro,
    recap,
    error,
    failedStatus,
    reload,
    showTotal,
    setShowTotal,
    share,
  } = useMonthRecap(month, preview);

  if (!pro)
    return (
      <Slip tone="neutral" title="The monthly recap is part of TipMe Pro">
        <p>
          <Link href="/dashboard/earnings">See your earnings</Link>
        </p>
      </Slip>
    );
  // No recap for the month (404) is not a fault: it isn't made yet, so it is said neutrally
  // (DECISION-LOG 2026-10-27). Only a failed read is an error, with Try again (UI audit, 15 Nov 2026).
  if (error === 'load' && !recap)
    return failedStatus === 404 ? (
      <Slip tone="neutral" title="This month’s recap isn’t ready yet">
        Recaps are made on the 1st for the month before.{' '}
        <Link href="/dashboard/earnings">See your earnings</Link>
      </Slip>
    ) : (
      <LoadFailed title="We couldn’t load your recap" onRetry={reload} />
    );
  if (!recap) return <Skeleton label="Loading your recap" />;
  const shareable = recapShareable(recap, profile, { showTotal: true });
  return (
    <div className="dashboard-section report recap">
      <section className="week-hero" aria-label="Your month">
        <h1 className="week-hero__title">
          {profile.displayName}’s {monthNameOf(recap.month)} on TipMe
        </h1>
        <p className="week-hero__headline">
          {recap.tipCount === 1
            ? 'You got 1 tip.'
            : `You got ${recap.tipCount} tips.`}
        </p>
        <div className="week-hero__stats">
          <div>
            <span>You received</span>
            <strong>
              <Money minor={recap.totalNetMinor} />
            </strong>
          </div>
          <div>
            <span>Tips</span>
            <strong>{recap.tipCount}</strong>
          </div>
          {recap.averageMinor && (
            <div>
              <span>Average tip</span>
              <strong>
                <Money minor={recap.averageMinor} />
              </strong>
            </div>
          )}
        </div>
        <p className="tm-hint">
          Only you can see the amounts. They’re on your card only if you switch
          them on.
        </p>
      </section>
      <Card>
        <ul className="report-facts">
          {shareable.bestWeek && <li>Best week: {shareable.bestWeek}</li>}
          {shareable.bestDay && (
            <li>Most of your tips came on {shareable.bestDay}</li>
          )}
          <li>
            {recap.notes} {recap.notes === 1 ? 'note' : 'notes'} from supporters
          </li>
          <li>
            <Money minor={recap.previousNetMinor} /> the month before
          </li>
        </ul>
      </Card>
      <section className="recap-card" aria-labelledby="recap-card-title">
        <h2 id="recap-card-title">Your card</h2>
        <canvas
          ref={preview}
          className="recap-card__preview"
          role="img"
          aria-label={`Card: ${profile.displayName}, ${monthNameOf(recap.month)}, ${recap.tipCount} tips${showTotal ? `, ${naira(recap.totalNetMinor)}` : ''}`}
        />
        <label className="recap-card__switch">
          <input
            type="checkbox"
            checked={showTotal}
            onChange={(event) => setShowTotal(event.target.checked)}
          />
          Show my total on the card
        </label>
        <div className="week-actions">
          <Button variant="continue" onClick={() => void share()}>
            Share my month
          </Button>
          <Link href="/dashboard/earnings">See your earnings</Link>
        </div>
      </section>
    </div>
  );
}
