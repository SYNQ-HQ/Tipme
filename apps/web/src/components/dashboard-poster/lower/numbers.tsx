'use client';
import Link from 'next/link';
import { useState } from 'react';
import type { DashboardSummary } from '@tipme/contracts';
import { change } from '@/lib/money';
import { dayBars } from '@/lib/poster-home-lower';
import { Bars } from './bars';
import { LowerIcon } from './icons';
import { SectionHead } from './section-head';
import { Amount } from '../hidden-amount';

/** A change against the period before, in today's Home's words ("▲ 12% vs yesterday"). */
function Delta({
  current,
  previous,
  versus,
}: {
  current: string;
  previous: string;
  versus: string;
}) {
  const delta = change(current, previous);
  return (
    <span className={`dp-delta dp-${delta.tone}`}>
      {delta.text} {versus}
    </span>
  );
}

/**
 * "Your numbers." (reference SCREENS.home): Today and This week as stat cards, and the last seven
 * days as bars of what was kept after the fee, with a way into Earnings.
 */
export function Numbers({ summary }: { summary: DashboardSummary }) {
  const [now] = useState(() => new Date());
  return (
    <section aria-labelledby="dp-numbers">
      <SectionHead id="dp-numbers" before="Your" hl="numbers." />
      <div className="dp-grid">
        <div className="dp-c3 dp-rv">
          <div className="dp-card dp-stat">
            <span className="dp-mute">Today</span>
            <span className="dp-v dp-num">
              <Amount minor={summary.today} />
            </span>
            <Delta
              current={summary.today}
              previous={summary.yesterday}
              versus="vs yesterday"
            />
          </div>
        </div>
        <div className="dp-c3 dp-rv">
          <div className="dp-card dp-stat">
            <span className="dp-mute">This week</span>
            <span className="dp-v dp-num">
              <Amount minor={summary.thisWeek} />
            </span>
            <Delta
              current={summary.thisWeek}
              previous={summary.lastWeek}
              versus="vs last week"
            />
          </div>
        </div>
        <div className="dp-c6 dp-rv">
          <div className="dp-card">
            <div className="dp-cardhead">
              <div>
                <h3 className="dp-h2">Last 7 days</h3>
                <div className="dp-mute">
                  What you kept each day, after the fee
                </div>
              </div>
              <Link href="/dashboard/earnings">
                Earnings
                <LowerIcon name="chev" />
              </Link>
            </div>
            <Bars
              bars={dayBars(summary.last7Days, now)}
              label="What you received each day for the last 7 days"
            />
          </div>
        </div>
      </div>
    </section>
  );
}
