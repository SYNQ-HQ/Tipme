import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { businessCodesQuery, type SheetShape } from '@/lib/redesign-business';
import { SIGN_INKS } from '@/lib/redesign-sign';
import { Section, ValueRow } from '~/ui/list';
import { Alone, Bone, Chips, LoadFailed } from '~/ui/parts';
import { Button } from '~/ui/press';
import { PullRow } from '~/ui/pull';
import { Screen } from '~/ui/screen';
import { STAGE_SPACE, stageGround } from '~/ui/stage-look';
import { RADIUS, useTheme } from '~/ui/theme';
import { inBusiness, type InBusiness } from './place';
import { SignPicture } from './sign-picture';
import { SHAPES, usePrintCodes } from './use-print-codes';

const TITLE = 'Print codes';
/** How tall the sheet may stand, so the choices under it are in sight. */
const TALL = 250;

/**
 * The business's codes on paper, as they come out: a sign for each place, or a badge for each person.
 * `?location=`, `?member=` and `?format=` ask for fewer, as on the website.
 */
export const PrintPage = inBusiness(TITLE, Drawn, { rows: 3 });

function Drawn({ business }: InBusiness) {
  const params = useLocalSearchParams<Record<string, string>>();
  const asked = businessCodesQuery({ get: (name) => params[name] ?? null });
  const [only, setOnly] = useState(asked.onlyPlace ?? null);
  const print = usePrintCodes({
    ...asked,
    businessId: business.id,
    onlyPlace: only,
  });
  const { answer, sheets, shape, logo } = print;
  const t = useTheme();
  if (business.status !== 'verified' || answer?.state === 'not-verified')
    return (
      <Screen title={TITLE} small middle>
        <Alone
          icon="clock"
          title="Not ready to print yet"
          body={
            business.status === 'suspended'
              ? 'Codes don’t work while the business is paused.'
              : 'Codes work once TipMe has checked your business.'
          }
        />
      </Screen>
    );
  if (answer?.state === 'failed')
    return (
      <Screen title={TITLE} small>
        <LoadFailed onRetry={print.read} />
      </Screen>
    );
  const { mm, size } = SHAPES[shape];
  const height = Math.min(TALL, (TALL * mm.height) / mm.width);
  const first = sheets[0];
  const places = business.locations.filter((place) => !place.closed);
  return (
    <Screen title={TITLE} small testID="business-print">
      <View
        testID="stage"
        style={[styles.room, { backgroundColor: stageGround(t) }]}
      >
        {!answer ? (
          <Bone width={177} height={TALL} />
        ) : first ? (
          <View
            style={[
              styles.sheet,
              { height, width: (height * mm.width) / mm.height },
            ]}
          >
            <SignPicture sign={first.sign} logo={logo} label={first.label} />
          </View>
        ) : shape === 'badge' ? (
          <Alone
            icon="person"
            title="Nobody to print for"
            body="Badges are for people who have joined your team."
          />
        ) : (
          <Alone
            icon="shop"
            title="No open place"
            body="Add one to print its code."
          />
        )}
      </View>
      {/* Asked for one person, it is their badge. */}
      {!asked.onlyMember && (
        <Chips
          label="What to print"
          fill
          options={(Object.keys(SHAPES) as SheetShape[]).map((id) => ({
            id,
            label: SHAPES[id].name,
          }))}
          value={shape}
          onChange={print.setShape}
        />
      )}
      <Section>
        {[
          !asked.onlyMember && places.length > 1 && (
            <PullRow
              key="for"
              title="For"
              options={[
                {
                  label: 'Every place',
                  on: !only,
                  onPress: () => setOnly(null),
                },
                ...places.map((place) => ({
                  label: place.name,
                  on: only === place.id,
                  onPress: () => setOnly(place.id),
                })),
              ]}
            />
          ),
          <PullRow
            key="colour"
            title="Colour"
            options={SIGN_INKS.map(({ id, name }) => ({
              label: name,
              on: print.inkId === id,
              onPress: () => print.setInkId(id),
            }))}
          />,
          <ValueRow key="size" label="Size">
            {size}
          </ValueRow>,
          <ValueRow key="pages" label="Pages">
            {String(sheets.length)}
          </ValueRow>,
        ].filter(Boolean)}
      </Section>
      <Button
        full
        kind="purple"
        label="Print"
        busy={print.printing}
        // The logo belongs on it: wait for that to load.
        disabled={!first || logo === undefined}
        onPress={() => void print.print()}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  room: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: TALL + 40,
    marginBottom: STAGE_SPACE.sheet,
    paddingVertical: 20,
    borderRadius: RADIUS.card,
    borderCurve: 'continuous',
  },
  sheet: { boxShadow: '0 4px 18px #0000002e' },
});
