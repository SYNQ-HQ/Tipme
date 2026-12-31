import { useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { useTipAmounts } from '@/app/dashboard/settings/sections/use-my-page';
import { PRO } from '@/lib/dashboard-nav';
import { formatNaira } from '@/lib/demo-amount';
import { PRESSED } from '~/account/form';
import { AROUND, Elsewhere, Price, Words } from '~/settings/parts';
import { Icon } from '~/ui/icon';
import { ListField, ListRow, Section } from '~/ui/list';
import { Pull } from '~/ui/pull';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { EditPage } from './edit';

const PLACE = ['First', 'Second', 'Third', 'Fourth'] as const;
const NAIRA = Platform.OS === 'android' ? '₦' : undefined;
const TYPED = 'People can always type their own.';

const wholeOf = (typed: string) => Number(typed.replace(/[₦,\s]/g, ''));
/** Which of the amounts the sentence under them is about. */
function isWrong(
  value: string,
  at: number,
  all: readonly string[],
  least: string,
): boolean {
  if (!value.trim()) return false;
  const whole = wholeOf(value);
  return (
    !Number.isSafeInteger(whole) ||
    whole < wholeOf(least) ||
    all.some((one, i) => i < at && one.trim() && wholeOf(one) === whole)
  );
}

export function Amounts() {
  const t = useTheme();
  const model = useTipAmounts();
  const { amounts, error, busy, presets, minimum, start, offered } = model;
  // The four fields as they came; and how many of them are in sight.
  const [was] = useState(() => JSON.stringify([presets, minimum, start]));
  const [more, setMore] = useState(0);
  if (!model.pro)
    return (
      <Screen title="Tip amounts" small testID="edit-amounts">
        <Section foot={TYPED}>
          {amounts.presetsMinor.map((minor, i) => (
            <ListRow
              key={minor}
              title={PLACE[i]}
              value={<Price minor={minor} />}
            />
          ))}
        </Section>
        <Section>
          <ListRow title="Set your own with Pro" href={PRO} />
        </Section>
      </Screen>
    );
  const last = presets.findLastIndex((value) => value.trim() !== '');
  const shown = Math.min(
    Math.max(last + 1, amounts.presetsMinor.length) + more,
    4,
  );
  const wrong = (field: 'presets' | 'minimum' | 'start') =>
    error?.field === field ? error.text : null;
  const chosen = start !== null && offered.includes(start) ? start : null;
  const closest = `Closest to ${AROUND}`;
  const below = wrong('minimum') ?? wrong('start');
  return (
    <EditPage
      title="Tip amounts"
      changed={JSON.stringify([presets, minimum, start]) !== was}
      busy={busy}
      save={() => model.save(PRESSED)}
      testID="edit-amounts"
    >
      <Elsewhere live={model.live} />
      <Section foot={wrong('presets') ?? TYPED} bad={Boolean(wrong('presets'))}>
        {presets.slice(0, shown).map((value, i) => (
          <ListField
            key={PLACE[i]}
            label={PLACE[i]!}
            lead={NAIRA}
            wrong={
              Boolean(wrong('presets')) && isWrong(value, i, presets, minimum)
            }
            right
            keyboardType="number-pad"
            autoComplete="off"
            autoFocus={more > 0 && i === shown - 1}
            value={value}
            onChangeText={(typed) => model.typePreset(i, typed)}
          />
        ))}
        {shown < 4 && (
          <ListRow
            key="add"
            title="Add amount"
            ink="link"
            onPress={() => setMore((n) => n + 1)}
          />
        )}
      </Section>
      <Section foot={below ? <Words of={below} /> : null} bad={Boolean(below)}>
        <ListField
          label="Smallest tip"
          lead={NAIRA}
          wrong={Boolean(wrong('minimum'))}
          right
          keyboardType="number-pad"
          autoComplete="off"
          value={minimum}
          onChangeText={model.typeMinimum}
        />
        <Pull
          groups={[
            [
              {
                label: closest,
                on: chosen === null,
                onPress: () => model.chooseStart(null),
              },
            ],
            offered.map((minor) => ({
              label: formatNaira(minor),
              on: chosen === minor,
              onPress: () => model.chooseStart(minor),
            })),
          ]}
        >
          <ListRow
            title="Starts on"
            value={<Words of={chosen ? formatNaira(chosen) : closest} />}
            role="button"
            end={
              <View style={styles.updown}>
                <Icon name="updown" color={t.cardQuiet} size={12} width={3} />
              </View>
            }
          />
        </Pull>
      </Section>
    </EditPage>
  );
}

const styles = StyleSheet.create({ updown: { marginLeft: -4 } });
