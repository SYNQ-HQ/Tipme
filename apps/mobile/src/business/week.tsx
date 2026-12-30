import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  BUSINESS_NOTE_TAGS,
  type BusinessNoteView,
  type BusinessWeek,
  type LocationInsights,
  type MemberWeek,
} from '@tipme/contracts';
import {
  useBusinessWeek,
  useWeekAcross,
} from '@/components/dashboard-poster/business/use-business-poster';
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
import { Icon } from '~/ui/icon';
import { Money } from '~/ui/money';
import { Bones, Card, Dot } from '~/ui/parts';
import { buzz, Press } from '~/ui/press';
import { TAP, useBigWords, useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { Note, ReportNote } from '~/work/notes';
import { noteDay } from '~/work/words';
import { usePull } from './again';
import type { PartProps } from './page';
import { Lead, Retry } from './parts';
import { Flow } from './sheets';

type Read = {
  insights: LocationInsights;
  week: BusinessWeek | null;
  notes: BusinessNoteView[] | null;
};

/** One place's week: its people, its naira and what customers wrote, read together (business-week.tsx). */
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
  }, [businessId, locationId, week, key, revision]);
  return {
    read: loaded?.key === key ? loaded.read : undefined,
    retry: () => setAttempt((n) => n + 1),
  };
}

/** This week across the places, then one place's week with its people, and what customers wrote. */
export function BusinessWeekPart({ business }: PartProps) {
  const t = useTheme();
  const across = useWeekAcross(business);
  const totals = useBusinessWeek(business, across.attempt);
  const now = currentWeek();
  const places = business.locations;
  const first = places.find((place) => !place.closed) ?? places[0];
  const [placeId, setPlaceId] = useState(first?.id ?? '');
  const [week, setWeek] = useState(now);
  const place = places.find((entry) => entry.id === placeId) ?? first;
  const { read, retry } = usePlaceWeek(business.id, place?.id ?? '', week);
  const [reporting, setReporting] = useState<BusinessNoteView | null>(null);
  usePull(() => {
    across.retry();
    retry();
  });

  if (!place)
    return (
      <Lead
        title="No places yet"
        body="Add a place, and its week shows here."
      />
    );
  const many = places.length > 1;
  const latest = week >= now;
  const all = across.week;
  const naira =
    totals && 'totalMinor' in totals.total ? totals.total.totalMinor : null;
  return (
    <>
      {many && (
        <Card title="All places">
          {all.state === 'loading' || totals === undefined ? (
            <Bones label="Loading this week" heights={[36, 48, 48]} />
          ) : all.state === 'failed' ? (
            <Retry words="This week didn’t load." onRetry={across.retry} />
          ) : (
            <>
              <Total>
                {naira ? (
                  <Money minor={naira} />
                ) : all.total === 0 && all.fewer > 0 ? (
                  'Fewer than 3 tips'
                ) : (
                  `${all.total} ${tipCountWord(all.total)}`
                )}
              </Total>
              <Txt color={t.cardQuiet} style={{ marginBottom: 12 }}>
                {naira
                  ? `${all.total} ${tipCountWord(all.total)} this week`
                  : 'This week'}
                {all.total > 0 &&
                  all.fewer > 0 &&
                  `. ${weekFewerLine(all.fewer)}`}
              </Txt>
              <Counted week={totals} />
              {all.places.map((entry) => {
                const amount = totals?.places.find(
                  (row) => row.locationId === entry.id,
                )?.amount;
                return (
                  <PlaceRow
                    key={entry.id}
                    name={entry.name}
                    small={
                      'n' in entry.tips
                        ? stampValue(entry.tips)
                        : 'Fewer than 3 tips'
                    }
                    minor={
                      amount && 'totalMinor' in amount
                        ? amount.totalMinor
                        : null
                    }
                    on={place.id === entry.id}
                    onPress={() => setPlaceId(entry.id)}
                  />
                );
              })}
            </>
          )}
        </Card>
      )}
      <Card>
        <View style={styles.stepper}>
          <Arrow
            label="Week before"
            onPress={() => setWeek(stepWeek(week, -1))}
          />
          <Txt
            kind="card"
            color={t.cardInk}
            center
            accessibilityRole="header"
            accessibilityLiveRegion="polite"
            style={{ flex: 1 }}
          >
            {`${place.name}, ${latest ? 'this week' : weekText(week)}`}
          </Txt>
          <Arrow
            forward
            label="Week after"
            disabled={latest}
            onPress={() => setWeek(stepWeek(week, 1))}
          />
        </View>
        {read === undefined ? (
          <Bones label="Loading the week" heights={[36, 48, 48]} />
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
          />
        )}
      </Card>
      {read && (read.notes === null || read.notes.length > 0) && (
        <Card title="From customers">
          {read.notes === null ? (
            <Retry words="The notes didn’t load." onRetry={retry} />
          ) : (
            read.notes.map((note, i) => (
              <Note
                key={note.tipId}
                first={i === 0}
                top={`${note.shownName}, ${noteDay(note.date)}`}
                body={note.body}
                tags={note.tags}
                under={
                  note.reported
                    ? 'Reported. TipMe is looking at it.'
                    : undefined
                }
                report={
                  note.reported
                    ? undefined
                    : {
                        hint: `The note about ${note.shownName}`,
                        onPress: () => setReporting(note),
                      }
                }
              />
            ))
          )}
        </Card>
      )}
      <Flow
        onClose={() => setReporting(null)}
        step={
          reporting && (
            <ReportNote
              reader={business.name}
              send={(reason) =>
                reportBusinessNote(business.id, reporting.tipId, reason)
              }
              onReported={() => {
                setReporting(null);
                say('Report sent. Thank you.');
                retry();
              }}
            />
          )
        }
      />
    </>
  );
}

/** When the week's naira was last added up. */
function Counted({ week }: { week: BusinessWeek | null | undefined }) {
  const t = useTheme();
  const words = weekCountedLine(week);
  return words && <Txt color={t.cardQuiet}>{words}</Txt>;
}

const Total = ({ children }: { children: ReactNode }) => {
  const t = useTheme();
  return (
    <Txt
      kind="figure"
      color={t.cardInk}
      style={{ fontSize: 30, lineHeight: 35, marginBottom: 4 }}
    >
      {children}
    </Txt>
  );
};

function Arrow({
  label,
  forward = false,
  disabled = false,
  onPress,
}: {
  label: string;
  forward?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <Press
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={() => {
        buzz.step();
        onPress();
      }}
      style={[styles.arrow, disabled ? { opacity: 0.35 } : null]}
    >
      <View style={forward ? undefined : styles.back}>
        <Icon name="chev" color={t.cardInk} />
      </View>
    </Press>
  );
}

function PlaceRow({
  name,
  small,
  minor,
  on,
  onPress,
}: {
  name: string;
  small: string;
  /** Null: private, so the count alone stands. */
  minor: string | null;
  on: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <Press
      give={0.99}
      accessibilityState={{ selected: on }}
      onPress={() => {
        if (!on) buzz.step();
        onPress();
      }}
      style={[styles.place, { borderTopColor: t.cardLine }]}
    >
      <View style={styles.words}>
        <View style={styles.name}>
          <Txt kind="strong" color={t.cardInk} style={{ flexShrink: 1 }}>
            {name}
          </Txt>
          {on && <Dot label="shown below" color={t.link} />}
        </View>
        <Txt kind="tiny" color={t.cardQuiet}>
          {small}
        </Txt>
      </View>
      {minor && (
        <Txt weight={700} color={t.cardInk}>
          <Money minor={minor} />
        </Txt>
      )}
    </Press>
  );
}

/** What customers said most about this person; words only, as any count under 3 is never shown. */
function saidMost(person: MemberWeek): string {
  const rank = (id: (typeof BUSINESS_NOTE_TAGS)[number]['id']) => {
    // A tag this app knows and the API doesn't yet counts as never said.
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
}: {
  name: string;
  when: string;
  read: Read;
  locationId: string;
  total: boolean;
}) {
  const t = useTheme();
  const { insights } = read;
  if ('n' in insights.tips && insights.tips.n === 0)
    return <Txt color={t.cardQuiet}>{`No tips at ${name} ${when}.`}</Txt>;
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
          <Total>{naira ? <Money minor={naira} /> : tips}</Total>
          {(naira || 'n' in insights.tips) && (
            <Txt color={t.cardQuiet}>
              {naira ? `${tips} ${when}` : 'The amount is private'}
            </Txt>
          )}
          <Counted week={read.week} />
        </>
      )}
      {insights.peopleHidden && (
        <Txt color={t.cardQuiet}>
          So few people were tipped that we show only the total, to keep amounts
          private.
        </Txt>
      )}
      {insights.people.map((person, i) => (
        <PersonWeek
          key={person.memberId ?? i}
          person={person}
          first={i === 0 && !total}
        />
      ))}
      {(insights.busiest || insights.topTag) && (
        <View style={styles.facts}>
          {insights.busiest && (
            <Fact label="Busiest" value={busiestLine(insights.busiest)} />
          )}
          {insights.topTag && (
            <Fact
              label="Said most"
              value={`${tagLabel(insights.topTag.tag)}, ${insights.topTag.percent}%`}
            />
          )}
        </View>
      )}
    </>
  );
}

/** A person's week on two lines, as the website draws its table on a phone. */
function PersonWeek({ person, first }: { person: MemberWeek; first: boolean }) {
  const t = useTheme();
  const big = useBigWords();
  const cells: [string, ReactNode][] = [
    [
      'Tips',
      'n' in person.tips
        ? person.tips.n
        : 'hidden' in person.tips
          ? 'Hidden'
          : 'Under 3',
    ],
    ['Notes', 'n' in person.notes ? person.notes.n : 'Under 3'],
    ['Said most', saidMost(person)],
    [
      'Amount',
      person.amountMinor !== undefined ? (
        <Money key="amount" minor={person.amountMinor} />
      ) : (
        'Not shared'
      ),
    ],
  ];
  return (
    <View
      style={[
        styles.person,
        first ? null : { borderTopWidth: 1, borderTopColor: t.cardLine },
      ]}
    >
      <Txt kind="strong" color={t.cardInk}>
        {person.shownName}
      </Txt>
      <View style={[styles.cells, big ? { flexWrap: 'wrap' } : null]}>
        {cells.map(([label, value], i) => (
          <View
            key={label}
            accessible
            style={big ? styles.half : { flex: i < 2 ? 0.7 : 1.1 }}
          >
            <Txt kind="label" color={t.cardQuiet}>
              {label}
            </Txt>
            <Txt
              kind="small"
              weight={600}
              color={value === 'Not shared' ? t.cardQuiet : t.cardInk}
            >
              {value}
            </Txt>
          </View>
        ))}
      </View>
    </View>
  );
}

const Fact = ({ label, value }: { label: string; value: string }) => {
  const t = useTheme();
  return (
    <View accessible style={styles.fact}>
      <Txt kind="tiny" weight={600} color={t.cardQuiet}>
        {label}
      </Txt>
      <Txt kind="card" color={t.cardInk}>
        {value}
      </Txt>
    </View>
  );
};

const styles = StyleSheet.create({
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
    marginHorizontal: -8,
  },
  arrow: {
    width: TAP,
    height: TAP,
    alignItems: 'center',
    justifyContent: 'center',
  },
  back: { transform: [{ rotate: '180deg' }] },
  place: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 56,
    paddingVertical: 9,
    borderTopWidth: 1,
  },
  words: { flex: 1, minWidth: 0 },
  name: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  person: { gap: 4, paddingVertical: 12 },
  cells: { flexDirection: 'row', gap: 8 },
  half: { width: '46%' },
  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 14 },
  fact: {
    flexGrow: 1,
    flexBasis: 140,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 20,
    backgroundColor: '#ffffff14',
  },
});
