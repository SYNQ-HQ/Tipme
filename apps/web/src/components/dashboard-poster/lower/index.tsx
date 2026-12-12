'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import type {
  ActivityRow,
  CollectStatusView,
  DashboardSummary,
  WeeklyReportData,
} from '@tipme/contracts';
import { useRecipient } from '@/components/account/recipient-context';
import { AddBusinessLink } from '@/components/business/add-business-link';
import { Moments } from '@/components/dashboard/moments';
import { RecapTeaser } from '@/components/dashboard/recap-teaser';
import { formatNaira } from '@/lib/demo-amount';
import { showNumbers } from '@/lib/poster-home-lower';
import { track } from '@/lib/analytics';
import { apiFetch } from '@/lib/session-client';
import { homeSetup } from '@/lib/reset-setup';
import { LatestNotePaper } from './latest-note';
import { Numbers } from './numbers';
import { ProfileCard } from './profile-card';
import { SectionHead } from './section-head';
import { SetupSteps } from './setup-steps';
import { TipList } from './tip-list';

/** A note Home read: the tip, its words, who left it and what they gave. */
export interface LowerNote {
  tipId: string;
  note: string;
  who: string;
  grossMinor: string;
}

/**
 * Whether Page Studio is open to this person: `GET /v1/me/studio` answers 404 while the
 * `page_studio` switch is off (as Settings' Studio entry reads it). Off until it answers.
 */
function useStudioOn(plan: string | undefined): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let current = true;
    void apiFetch<{ access?: string }>('/v1/me/studio').then((result) => {
      if (current) setOn(result.ok && result.data.access === 'edit');
    });
    return () => {
      current = false;
    };
  }, [plan]);
  return on;
}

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
  notes,
}: {
  summary: DashboardSummary;
  activity: ActivityRow[];
  arriving: ReadonlySet<string>;
  highlighted: ReadonlySet<string>;
  collect: CollectStatusView | null;
  collectKnown: boolean;
  latestWeek: { week: string; data: WeeklyReportData } | null;
  weekLabel: string | null;
  /** The latest notes Home read (newest first), for the rows and the paper. */
  notes: readonly LowerNote[];
}) {
  const { profile } = useRecipient();
  const studioOn = useStudioOn(profile.plan);
  const [shared, setShared] = useState('');
  const notesById = new Map(notes.map((note) => [note.tipId, note.note]));
  const latestNote = notes[0] ?? null;
  const share = async () => {
    const url = `${location.origin}/@${profile.handle}`;
    track('recipient_shared_link', { surface: 'dashboard' });
    try {
      if (navigator.share)
        await navigator.share({
          title: `Tip ${profile.displayName} on TipMe`,
          url,
        });
      else {
        await navigator.clipboard.writeText(url);
        setShared('Link copied');
      }
    } catch {
      // The supporter closed the share sheet.
    }
  };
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
          <section aria-labelledby="dp-tips">
            <SectionHead id="dp-tips" before="Your" hl="tips." />
            <div className="dp-grid">
              <div className="dp-c7 dp-rl">
                <TipList
                  rows={activity}
                  notesById={notesById}
                  arriving={arriving}
                  highlighted={highlighted}
                  onShare={() => void share()}
                />
              </div>
              <div className="dp-c5 dp-rr dp-side">
                {latestNote && <LatestNotePaper note={latestNote} />}
                <ProfileCard profile={profile} studioOn={studioOn} />
              </div>
            </div>
            <p role="status" className="dp-sr">
              {shared}
            </p>
          </section>
        </>
      )}
      <div className="dp-later">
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
        <AddBusinessLink />
      </div>
    </div>
  );
}
