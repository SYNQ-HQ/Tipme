'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import type {
  EarningsSummary,
  MonthlyRecapData,
  MonthlyRecapListItem,
  WeeklyReportData,
} from '@tipme/contracts';
import { usePanel } from '@/components/dashboard/use-panel';
import { monthNameOf } from '@/lib/month-share';
import { apiFetch } from '@/lib/session-client';
import { LowerIcon } from './icons';
import { useCountUp } from './use-count-up';
import { Amount } from '../hidden-amount';

/** A recap is "ready" on Home for 14 days after it is made (as today's RecapTeaser). */
const RECAP_FRESH_MS = 14 * 86_400_000;
const tips = (n: number) => `${n} ${n === 1 ? 'tip' : 'tips'}`;

/** The newest monthly recap while fresh, with its total; null otherwise. Pro only reads it. */
function useFreshRecap(): {
  month: string;
  tipCount: number;
  totalNetMinor: string;
} | null {
  const list = usePanel<MonthlyRecapListItem[]>('/v1/me/recaps');
  const [openedAt] = useState(() => Date.now());
  const latest = list.data?.[0];
  const fresh =
    latest && openedAt - Date.parse(latest.createdAt) <= RECAP_FRESH_MS
      ? latest.month
      : null;
  const [total, setTotal] = useState<{ month: string; minor: string } | null>(
    null,
  );
  useEffect(() => {
    if (!fresh) return;
    let current = true;
    void apiFetch<MonthlyRecapData>(
      `/v1/me/recaps/${encodeURIComponent(fresh)}`,
    ).then((result) => {
      if (current && result.ok)
        setTotal({ month: fresh, minor: result.data.totalNetMinor });
    });
    return () => {
      current = false;
    };
  }, [fresh]);
  if (!latest || !fresh || total?.month !== fresh) return null;
  return {
    month: fresh,
    tipCount: latest.tipCount,
    totalNetMinor: total.minor,
  };
}

/** Pro's fresh monthly recap as a report row (nothing while there is none, or still reading). */
function RecapRow() {
  const recap = useFreshRecap();
  if (!recap) return null;
  return (
    <Link
      className="dp-report"
      href={`/dashboard/reports/month/${recap.month}`}
    >
      <span className="dp-ic dp-w">
        <LowerIcon name="star" />
      </span>
      <span className="dp-txt">
        <small>
          Your {monthNameOf(recap.month).split(' ')[0]} recap is ready ·{' '}
          {tips(recap.tipCount)}
        </small>
        <b className="dp-num">
          <Amount minor={recap.totalNetMinor} />
        </b>
      </span>
      <LowerIcon name="chev" />
    </Link>
  );
}

/**
 * All-time tips (reference `.allt`): the count of every tip, counting up, over the heart pattern;
 * then the latest week's report and, on Pro, the fresh monthly recap. On Free the recap row is
 * locked: pressing it shakes and says what Pro adds. No count is shown while the read fails.
 */
export function AllTimeCard({
  pro,
  latestWeek,
  weekLabel,
}: {
  pro: boolean;
  latestWeek: { week: string; data: WeeklyReportData } | null;
  weekLabel: string | null;
}) {
  const earnings = usePanel<EarningsSummary>('/v1/me/earnings', {
    live: ['tips.changed'],
  });
  const count = earnings.data ? earnings.data.allTime.tips : null;
  const shown = useCountUp(count);
  const [shake, setShake] = useState(false);
  const [said, setSaid] = useState('');
  const fresh = count === 0;
  return (
    <div className="dp-block dp-allt dp-pat">
      <span className="dp-allt-label">
        {fresh ? 'All-time tips' : 'All-time tips, and counting'}
      </span>
      {count !== null && (
        <>
          {/* The count-up is hidden from screen readers; they read the final number once
              (a name on a plain span is not allowed: review M-4). */}
          <span className="dp-n dp-num" aria-hidden="true">
            {(shown ?? 0).toLocaleString('en-NG')}
          </span>
          <span className="dp-sr">{count.toLocaleString('en-NG')}</span>
        </>
      )}
      {!fresh && (
        <div className="dp-reports">
          {latestWeek && weekLabel && (
            <Link
              className="dp-report"
              href={`/dashboard/reports/${latestWeek.week}`}
            >
              <span className="dp-ic">
                <LowerIcon name="cal" />
              </span>
              <span className="dp-txt">
                <small>
                  {weekLabel} · {tips(latestWeek.data.tipCount)}
                </small>
                <b className="dp-num">
                  <Amount minor={latestWeek.data.totalNetMinor} />
                </b>
              </span>
              <LowerIcon name="chev" />
            </Link>
          )}
          {pro && <RecapRow />}
          {!pro && (
            <button
              type="button"
              className={`dp-report dp-locked${shake ? ' dp-shake' : ''}`}
              aria-disabled="true"
              onClick={() => {
                setShake(true);
                setSaid('Pro adds a monthly recap of your tips.');
              }}
              onAnimationEnd={() => setShake(false)}
            >
              <span className="dp-ic dp-w">
                <LowerIcon name="lock" />
              </span>
              <span className="dp-txt">
                <small>Monthly recap · Pro</small>
              </span>
            </button>
          )}
          <p role="status" className="dp-mute dp-said">
            {said}
          </p>
        </div>
      )}
    </div>
  );
}
