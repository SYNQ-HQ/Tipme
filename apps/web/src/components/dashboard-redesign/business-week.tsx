'use client';
import { useEffect, useState } from 'react';
import {
  BUSINESS_NOTE_TAGS,
  type BusinessDetail,
  type BusinessNoteView,
  type BusinessWeek,
  type LocationInsights,
  type MemberWeek,
} from '@tipme/contracts';
import type { useWeekAcross } from '@/components/dashboard-poster/business/use-business-poster';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import {
  currentWeek,
  loadBusinessNotes,
  loadBusinessWeek,
  loadInsights,
  reportBusinessNote,
  stepWeek,
  tagLabel,
  weekText,
} from '@/lib/business/insights-api';
import { useBusinessRevision } from '@/lib/business/use-business-live';
import {
  stampValue,
  weekCountedLine,
  weekFewerLine,
} from '@/lib/poster-business';
import { tipCountWord } from '@/lib/poster-tips';
import { busiestLine } from '@/lib/redesign-business';
import { stageDay } from '@/lib/referral-dates';
import { WeekByDay } from './day-bars';
import { Bone, Money } from './parts';
import { ReportNote } from './work-notes';

type Read = {
  insights: LocationInsights;
  week: BusinessWeek | null;
  notes: BusinessNoteView[] | null;
};

/** One place's week: its people, its naira and what customers wrote, read together. */
function usePlaceWeek(businessId: string, locationId: string, week: string) {
  const [attempt, setAttempt] = useState(0);
  const key = `${businessId}|${locationId}|${week}|${attempt}`;
  const [loaded, setLoaded] = useState<{
    key: string;
    read: Read | null;
  } | null>(null);
  const revision = useBusinessRevision();
  useEffect(() => {
    if (!locationId) return;
    let live = true;
    void Promise.all([
      loadInsights(businessId, locationId, week),
      loadBusinessWeek(businessId, week),
      loadBusinessNotes(businessId, locationId, week),
    ]).then(([insights, money, notes]) => {
      if (!live) return;
      setLoaded((shown) => {
        // A failed live re-read keeps what is shown.
        if (!insights.ok)
          return shown?.key === key && shown.read ? shown : { key, read: null };
        return {
          key,
          read: {
            insights: insights.data,
            week: money.ok ? money.data : null,
            notes: notes.ok ? notes.data : null,
          },
        };
      });
    });
    return () => {
      live = false;
    };
    // `key` carries the business, the place, the week and the attempt.
  }, [businessId, locationId, week, key, revision]);
  return {
    read: loaded?.key === key ? loaded.read : undefined,
    retry: () => setAttempt((n) => n + 1),
  };
}

export function BusinessWeekPart({
  business,
  across,
  totals,
  say,
}: {
  business: BusinessDetail;
  across: ReturnType<typeof useWeekAcross>;
  /** This week in naira; undefined while it loads, null when it didn't. */
  totals: BusinessWeek | null | undefined;
  say: (words: string) => void;
}) {
  const now = currentWeek();
  const places = business.locations;
  const first = places.find((place) => !place.closed) ?? places[0];
  const [placeId, setPlaceId] = useState(first?.id ?? '');
  const [week, setWeek] = useState(now);
  const place = places.find((entry) => entry.id === placeId) ?? first;
  const { read, retry } = usePlaceWeek(business.id, place?.id ?? '', week);
  const [reporting, setReporting] = useState<BusinessNoteView | null>(null);

  if (!place)
    return (
      <section className="dr-card">
        <p className="dr-lead">No places yet</p>
        <p className="dr-quiet">Add a place, and its week shows here.</p>
      </section>
    );
  const many = places.length > 1;
  const latest = week >= now;
  return (
    <div className="dr-setcol">
      {many && (
        <section className="dr-card" aria-label="All places">
          <div className="dr-card__top">
            <h2>All places</h2>
          </div>
          {across.week.state === 'loading' || totals === undefined ? (
            <div role="status" className="dr-bones">
              <span className="sr-only">Loading this week</span>
              <Bone height={36} width="50%" />
              <Bone height={48} />
              <Bone height={48} />
            </div>
          ) : across.week.state === 'failed' ? (
            <Retry words="This week didn’t load." onRetry={across.retry} />
          ) : (
            <>
              <WeekByDay
                week={totals}
                figure={
                  totals && 'totalMinor' in totals.total ? (
                    <Money minor={totals.total.totalMinor} />
                  ) : across.week.total === 0 && across.week.fewer > 0 ? (
                    'Fewer than 3 tips'
                  ) : (
                    `${across.week.total} ${tipCountWord(across.week.total)}`
                  )
                }
                line={
                  <>
                    {totals && 'totalMinor' in totals.total
                      ? `${across.week.total} ${tipCountWord(across.week.total)} this week`
                      : 'This week'}
                    {across.week.total > 0 &&
                      across.week.fewer > 0 &&
                      `. ${weekFewerLine(across.week.fewer)}`}
                  </>
                }
              />
              <Counted week={totals} />
              <div className="dr-biz__places">
                {across.week.places.map((entry) => {
                  const amount = totals?.places.find(
                    (row) => row.locationId === entry.id,
                  )?.amount;
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      className="dr-row"
                      aria-pressed={place.id === entry.id}
                      onClick={() => setPlaceId(entry.id)}
                    >
                      <span className="dr-row__words">
                        <b>{entry.name}</b>
                        <small>
                          {'n' in entry.tips
                            ? stampValue(entry.tips)
                            : 'Fewer than 3 tips'}
                        </small>
                      </span>
                      {amount && 'totalMinor' in amount && (
                        <b>
                          <Money minor={amount.totalMinor} />
                        </b>
                      )}
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </section>
      )}
      <section className="dr-card" aria-label={`${place.name}, one week`}>
        <div className="dr-stepper dr-biz__stepper">
          <button
            type="button"
            className="dps-icon"
            aria-label="Week before"
            onClick={() => setWeek(stepWeek(week, -1))}
          >
            <NavIcon name="chev" />
          </button>
          <h2 aria-live="polite">
            {place.name}, <span>{latest ? 'this week' : weekText(week)}</span>
          </h2>
          <button
            type="button"
            className="dps-icon"
            aria-label="Week after"
            aria-disabled={latest || undefined}
            onClick={() => {
              if (!latest) setWeek(stepWeek(week, 1));
            }}
          >
            <NavIcon name="chev" />
          </button>
        </div>
        {read === undefined ? (
          <div role="status" className="dr-bones">
            <span className="sr-only">Loading the week</span>
            <Bone height={36} width="40%" />
            <Bone height={48} />
            <Bone height={48} />
          </div>
        ) : read === null ? (
          <Retry words="This week didn’t load." onRetry={retry} />
        ) : (
          <PlaceWeek
            name={place.name}
            when={latest ? 'this week' : 'that week'}
            read={read}
            locationId={place.id}
            // All places already says this week's amount and count.
            total={!many || !latest}
            only={!many}
          />
        )}
      </section>
      {read && (read.notes === null || read.notes.length > 0) && (
        <section className="dr-card" aria-label="From customers">
          <div className="dr-card__top">
            <h2>From customers</h2>
          </div>
          {read.notes === null ? (
            <Retry words="The notes didn’t load." onRetry={retry} />
          ) : (
            <ul className="dr-worknotes">
              {read.notes.map((note) => (
                <li key={note.tipId}>
                  <small>
                    {note.shownName}, {stageDay(`${note.date}T12:00:00Z`)}
                  </small>
                  {note.body && <blockquote>{note.body}</blockquote>}
                  {note.tags.length > 0 && (
                    <ul className="dr-tags" aria-label="What stood out">
                      {note.tags.map((tag) => (
                        <li key={tag} className="dr-tag dr-tag--plain">
                          {tagLabel(tag)}
                        </li>
                      ))}
                    </ul>
                  )}
                  {note.reported ? (
                    <small>Reported. TipMe is looking at it.</small>
                  ) : (
                    <button
                      type="button"
                      className="dr-btn dr-btn--small"
                      onClick={() => setReporting(note)}
                    >
                      Report
                      <span className="sr-only">
                        {' '}
                        the note about {note.shownName}
                      </span>
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      {reporting && (
        <ReportNote
          reader={business.name}
          send={(reason) =>
            reportBusinessNote(business.id, reporting.tipId, reason)
          }
          onClose={() => setReporting(null)}
          onReported={() => {
            setReporting(null);
            say('Report sent. Thank you.');
            retry();
          }}
        />
      )}
    </div>
  );
}

/** When the week's naira was last added up. */
function Counted({ week }: { week: BusinessWeek | null }) {
  const words = weekCountedLine(week);
  return words && <p className="dr-quiet">{words}</p>;
}

function Retry({ words, onRetry }: { words: string; onRetry: () => void }) {
  return (
    <div role="alert">
      <p className="dr-quiet">{words}</p>
      <div className="dr-acts">
        <button
          type="button"
          className="dr-btn dr-btn--white dr-btn--small"
          onClick={onRetry}
        >
          Try again
        </button>
      </div>
    </div>
  );
}

/** What customers said most about this person; words only, as any count under 3 is never shown. */
function saidMost(person: MemberWeek): string {
  const rank = (id: (typeof BUSINESS_NOTE_TAGS)[number]['id']) => {
    // A tag this page knows and the API doesn't yet counts as never said.
    const shown: MemberWeek['tags'][typeof id] | undefined = person.tags[id];
    return !shown ? 0 : 'n' in shown ? shown.n : 1;
  };
  const [top] = [...BUSINESS_NOTE_TAGS].sort((a, b) => rank(b.id) - rank(a.id));
  return top && rank(top.id) > 0 ? top.label : '–';
}

function PlaceWeek({
  name,
  when,
  read,
  locationId,
  total,
  only,
}: {
  name: string;
  when: string;
  read: Read;
  locationId: string;
  total: boolean;
  /** The business's one place. */
  only: boolean;
}) {
  const { insights } = read;
  if ('n' in insights.tips && insights.tips.n === 0)
    return (
      <p className="dr-quiet">
        No tips at {name} {when}.
      </p>
    );
  const amount = read.week?.places.find(
    (row) => row.locationId === locationId,
  )?.amount;
  const naira = amount && 'totalMinor' in amount ? amount.totalMinor : null;
  const tips =
    'n' in insights.tips ? stampValue(insights.tips) : 'Fewer than 3 tips';
  return (
    <>
      {total && (
        <>
          <WeekByDay
            // The days are the whole business's: this place's own only where it is the one place.
            week={only && naira ? read.week : null}
            figure={naira ? <Money minor={naira} /> : tips}
            line={
              naira
                ? `${tips} ${when}`
                : 'n' in insights.tips
                  ? 'The amount is private'
                  : ''
            }
          />
          <Counted week={read.week} />
        </>
      )}
      {insights.peopleHidden && (
        <p className="dr-quiet">
          So few people were tipped that we show only the total, to keep amounts
          private.
        </p>
      )}
      {insights.people.length > 0 && (
        <table className="dr-biztable">
          <caption className="sr-only">
            Staff at {name}, {when}
          </caption>
          <thead>
            <tr>
              <th scope="col">Staff</th>
              <th scope="col">Tips</th>
              <th scope="col">Notes</th>
              <th scope="col">Said most</th>
              <th scope="col">Amount</th>
            </tr>
          </thead>
          <tbody>
            {insights.people.map((person) => (
              <tr key={person.memberId}>
                <th scope="row">{person.shownName}</th>
                <td data-label="Tips">
                  {'n' in person.tips
                    ? person.tips.n
                    : 'hidden' in person.tips
                      ? 'Hidden'
                      : 'Under 3'}
                </td>
                <td data-label="Notes">
                  {'n' in person.notes ? person.notes.n : 'Under 3'}
                </td>
                <td data-label="Said most">{saidMost(person)}</td>
                <td data-label="Amount">
                  {person.amountMinor !== undefined ? (
                    <Money minor={person.amountMinor} />
                  ) : (
                    <span className="dr-quiet">Not shared</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {(insights.busiest || insights.topTag) && (
        <dl className="dr-bizfacts">
          {insights.busiest && (
            <div>
              <dt>Busiest</dt>
              <dd>{busiestLine(insights.busiest)}</dd>
            </div>
          )}
          {insights.topTag && (
            <div>
              <dt>Said most</dt>
              <dd>
                {tagLabel(insights.topTag.tag)}, {insights.topTag.percent}%
              </dd>
            </div>
          )}
        </dl>
      )}
    </>
  );
}
