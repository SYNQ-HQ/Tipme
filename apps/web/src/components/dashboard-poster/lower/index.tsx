'use client';
import Link from 'next/link';
import type {
  ActivityRow,
  CollectStatusView,
  DashboardSummary,
  WeeklyReportData,
} from '@tipme/contracts';
import { useRecipient } from '@/components/account/recipient-context';
import { AddBusinessLink } from '@/components/business/add-business-link';
import { ActivityList } from '@/components/dashboard/activity-list';
import { Moments } from '@/components/dashboard/moments';
import { PageCard } from '@/components/dashboard/page-card';
import { RecapTeaser } from '@/components/dashboard/recap-teaser';
import { formatNaira } from '@/lib/demo-amount';
import { showNumbers } from '@/lib/poster-home-lower';
import { useReferralConfig } from '@/lib/referral-client';
import { homeSetup } from '@/lib/reset-setup';
import { Numbers } from './numbers';
import { SetupSteps } from './setup-steps';

/**
 * The poster Home below the tapes and banners (plan 2026-12-12-dashboard-home-fidelity, Tasks
 * 10–13), in the reference's order (SCREENS.home): the setup steps when there are any, then "Your
 * numbers." and "Your tips." on every Home but the first day.
 */
export function PosterHomeLower({
  summary,
  activity,
  arriving,
  highlighted,
  collect,
  collectKnown,
  latestWeek,
  weekLabel,
}: {
  summary: DashboardSummary;
  activity: ActivityRow[];
  arriving: ReadonlySet<string>;
  highlighted: ReadonlySet<string>;
  collect: CollectStatusView | null;
  collectKnown: boolean;
  latestWeek: { week: string; data: WeeklyReportData } | null;
  weekLabel: string | null;
}) {
  const { profile } = useRecipient();
  // Referral links: null while the switch is off, and then More has no Referrals link.
  const referrals = useReferralConfig() !== null;
  const firstDay = activity.length === 0 && summary.availableMinor === '0';
  const setup = homeSetup({ afterReset: profile.afterReset, firstDay });
  return (
    <div className="dp dp-lower">
      <SetupSteps
        setup={setup}
        firstDay={firstDay}
        collect={collect}
        collectKnown={collectKnown}
      />
      {showNumbers(setup) && (
        <>
          <Numbers summary={summary} />
          <section aria-labelledby="recent-title" className="dashboard-recent">
            <div className="dashboard-recent__head">
              <h2 id="recent-title">Your tips</h2>
              <Link href="/dashboard/tips">See all tips</Link>
            </div>
            <ActivityList
              rows={activity}
              arriving={arriving}
              highlighted={highlighted}
            />
          </section>
        </>
      )}
      <aside className="dashboard-home__side" aria-label="Your page">
        <PageCard profile={profile} />
        {latestWeek && weekLabel && (
          <Link
            className="week-teaser"
            href={`/dashboard/reports/${latestWeek.week}`}
          >
            <strong>{weekLabel}</strong>
            <span className="week-teaser__figure money">
              {formatNaira(latestWeek.data.totalNetMinor)}
            </span>
            <span>
              from {latestWeek.data.tipCount}{' '}
              {latestWeek.data.tipCount === 1 ? 'tip' : 'tips'}
              <b>See your week</b>
            </span>
          </Link>
        )}
        {profile.plan === 'pro' && <RecapTeaser />}
        <Moments />
        <nav className="dashboard-more" aria-label="More">
          <Link href="/dashboard/campaigns">Campaigns</Link>
          {/* Phones reach Referrals from here: the tab bar keeps four items. */}
          {referrals && <Link href="/dashboard/referrals">Referrals</Link>}
          <Link href="/dashboard/help">Get help</Link>
        </nav>
        <AddBusinessLink />
      </aside>
    </div>
  );
}
