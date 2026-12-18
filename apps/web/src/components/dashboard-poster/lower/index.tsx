'use client';
import { useEffect, useState } from 'react';
import type {
  ActivityRow,
  CollectStatusView,
  DashboardSummary,
  WeeklyReportData,
} from '@tipme/contracts';
import { useRecipient } from '@/components/account/recipient-context';
import { playSound } from '@/components/dashboard-poster/sound-toggle';
import { posterCopyState, shownBalanceMinor } from '@/lib/poster-home';
import { showNumbers } from '@/lib/poster-home-lower';
import { track } from '@/lib/analytics';
import { apiFetch } from '@/lib/session-client';
import { homeSetup } from '@/lib/reset-setup';
import { AllTimeCard } from './all-time-card';
import { BusinessBand } from './business-band';
import { CoinPit } from './coin-pit';
import { LatestNotePaper } from './latest-note';
import { MomentCard } from './moment-card';
import { Numbers } from './numbers';
import { ProfileCard } from './profile-card';
import { SectionHead } from './section-head';
import { SetupSteps } from './setup-steps';
import { TipList } from './tip-list';

/** The coin sound on a landing or a hard knock; the player keeps it off until sound is on and a
 * gesture has unlocked audio. Module-level, so the pit's effect does not restart each render. */
const playCoin = () => playSound('coin');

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
 * "Your balance, in coins." on Home: its own full-width section after the poster head, the tapes and
 * the reminders, as in the reference (SCREENS §1 item 13). The owner, 15 Dec 2026: "Coin can go
 * back to its original full width position" (PR #486 had put it in the head, beside the notes). Its
 * rules: not on a new page (no tips yet; ₦0 with tips is an empty pit), and coins only for what the
 * eye shows, one per ₦5,000 (none under ₦2,500).
 */
export function PosterHomePit({
  summary,
  activityCount,
  hidden,
}: {
  summary: DashboardSummary;
  activityCount: number;
  /** The eye hid the balance: the coin pit does not show it either. */
  hidden: boolean;
}) {
  if (posterCopyState({ summary, activityCount }) === 'new') return null;
  return (
    <CoinPit
      shownMinor={shownBalanceMinor(summary)}
      hidden={hidden}
      onHit={playCoin}
    />
  );
}

/**
 * The poster Home below the tapes and banners (plan 2026-12-12-dashboard-home-fidelity, Tasks
 * 10–13), in the reference's order (SCREENS.home): the setup steps when there are any, "Your
 * numbers." and "Your tips." on every Home but the first day, then moments, all-time tips and the
 * business band. The coin pit is not here: it comes just before, after the reminders (PosterHomePit).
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
  // A new page (no tips yet): the moments card's first-tip line.
  const fresh =
    posterCopyState({ summary, activityCount: activity.length }) === 'new';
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
                  offline={
                    profile.pageState === 'not_live' && !profile.suspended
                  }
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
      {/* As the reference, on a new page too: the first-tip line and a count of 0. */}
      <div className="dp-grid dp-grid-gap">
        <div className="dp-c6 dp-rl">
          <MomentCard fresh={fresh} />
        </div>
        <div className="dp-c6 dp-rr">
          <AllTimeCard
            pro={profile.plan === 'pro'}
            latestWeek={latestWeek}
            weekLabel={weekLabel}
          />
        </div>
      </div>
      <BusinessBand />
    </div>
  );
}
