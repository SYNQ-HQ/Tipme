import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { MemberWeek } from '@tipme/contracts';
import {
  currentWeek,
  stepWeek,
  tagLabel,
  weekText,
} from '@/lib/business/insights-api';
import { stampValue, weekCountedLine } from '@/lib/poster-business';
import { busiestLine } from '@/lib/redesign-business';
import { Columns } from '~/pad/columns';
import { ListRow, Section } from '~/ui/list';
import { Money } from '~/ui/money';
import { Bone, Face, LoadFailed } from '~/ui/parts';
import { buzz, IconButton } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { RADIUS, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { inBusiness, type InBusiness } from './place';
import {
  nairaOf,
  placesOf,
  useWeek,
  useWeekMoney,
  type WeekRead,
} from './use-week';
import { Given } from './week-card';

const FACE = 40;

/** One week of the business: each place, each person, and what stood out. */
export const BusinessWeek = inBusiness('Given', Drawn);

function Drawn(here: InBusiness) {
  const t = useTheme();
  const { business } = here;
  const now = currentWeek();
  const [week, setWeek] = useState(now);
  const latest = week >= now;
  // This week is what Home has; another is read here.
  const past = useWeek(business, latest ? null : week);
  const { read, reload } = latest ? here.week : past;
  const before = useWeekMoney(business.id, stepWeek(week, -1));
  const step = (by: 1 | -1) => {
    buzz.step();
    setWeek(stepWeek(week, by));
  };
  const counted = read && weekCountedLine(read.money);
  return (
    <Screen
      title="Given"
      small
      testID="business-week"
      reads={read ? [{ reload }] : undefined}
      columns
    >
      <Columns gap={0} aside={read && <Team here={here} read={read} />}>
        <Section foot={counted} bare>
          <View style={[styles.card, { backgroundColor: t.card }]}>
            <View style={styles.stepper}>
              <IconButton
                plain
                icon="back"
                label="Earlier"
                color={t.link}
                onPress={() => step(-1)}
              />
              <Txt
                weight={600}
                color={t.cardInk}
                center
                accessibilityRole="header"
                accessibilityLiveRegion="polite"
                style={styles.when}
              >
                {latest ? 'This week' : weekText(week)}
              </Txt>
              <IconButton
                plain
                icon="chev"
                label="Later"
                color={latest ? t.cardQuiet : t.link}
                disabled={latest}
                onPress={() => step(1)}
              />
            </View>
            {read ? (
              <Given
                key={read.week}
                business={business}
                read={read}
                before={before}
              />
            ) : (
              read === undefined && <Bone height={54} />
            )}
          </View>
        </Section>
        {read === null && <LoadFailed onRetry={reload} />}
        {read && <Places here={here} read={read} />}
      </Columns>
    </Screen>
  );
}

function Places({ here, read }: { here: InBusiness; read: WeekRead }) {
  const { places } = placesOf(here.business, read);
  if (places.length < 2) return null;
  return (
    <Section name="Places">
      {places.map((place) => {
        const minor = nairaOf(
          read.money?.places.find((row) => row.locationId === place.id)?.amount,
        );
        return (
          <ListRow
            key={place.id}
            title={place.name}
            small={tipsOf(place.tips)}
            value={minor !== null ? <Money minor={minor} /> : undefined}
            strong
          />
        );
      })}
    </Section>
  );
}

/** Each person's part of it, and what stood out. */
function Team({ here, read }: { here: InBusiness; read: WeekRead }) {
  const { business, staff } = here;
  const many = placesOf(business, read).places.length > 1;
  const people = business.locations.flatMap(
    ({ id, name }) =>
      read.tips[id]?.people.map((person) => ({ ...person, place: name })) ?? [],
  );
  const hidden = business.locations.some(
    ({ id }) => read.tips[id]?.peopleHidden,
  );
  const stood = business.locations.flatMap(({ id, name }) => {
    const at = read.tips[id];
    const where = many ? name : undefined;
    return [
      at?.busiest && (
        <ListRow
          key={`busiest ${id}`}
          title="Busiest"
          small={where}
          value={busiestLine(at.busiest)}
        />
      ),
      at?.topTag && (
        <ListRow
          key={`said ${id}`}
          title="Said most"
          small={where}
          value={`${tagLabel(at.topTag.tag)}, ${at.topTag.percent}%`}
        />
      ),
    ].filter(Boolean);
  });
  return (
    <>
      {(people.length > 0 || hidden) && (
        <Section
          name="Team"
          inset="face"
          bare={people.length === 0}
          foot={
            hidden
              ? 'So few people were tipped that we show only the total, to keep amounts private.'
              : 'People choose whether you see their amounts.'
          }
        >
          {people.map((person, i) => (
            <Person
              key={person.memberId ?? i}
              person={person}
              here={
                staff.members?.some(
                  (one) => one.memberId === person.memberId,
                ) ?? false
              }
            />
          ))}
        </Section>
      )}
      {stood.length > 0 && <Section>{stood}</Section>}
    </>
  );
}

const tipsOf = (tips: Parameters<typeof stampValue>[0]) =>
  'n' in tips ? stampValue(tips) : 'Fewer than 3 tips';

function Person({ person, here }: { person: MemberWeek; here: boolean }) {
  const shared = person.amountMinor !== undefined;
  return (
    <ListRow
      before={<Face name={person.shownName} size={FACE} />}
      title={person.shownName ?? 'Someone who left'}
      small={'hidden' in person.tips ? undefined : tipsOf(person.tips)}
      value={shared ? <Money minor={person.amountMinor!} /> : 'Not shared'}
      strong={shared}
      href={here ? `/dashboard/business/team/${person.memberId}` : undefined}
    />
  );
}

const styles = StyleSheet.create({
  card: { padding: 16, borderRadius: RADIUS.card, borderCurve: 'continuous' },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: -10,
    marginHorizontal: -12,
  },
  when: { flex: 1 },
});
