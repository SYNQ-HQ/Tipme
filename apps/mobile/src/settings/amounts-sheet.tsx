import { StyleSheet, View } from 'react-native';
import { CURRENT_FEE_POLICY } from '@tipme/domain';
import { useTipAmounts } from '@/app/dashboard/settings/sections/use-my-page';
import { PRO } from '@/lib/dashboard-nav';
import { formatNaira } from '@/lib/demo-amount';
import { PRESSED } from '~/account/form';
import { Field } from '~/ui/field';
import { Problem } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Sheet } from '~/ui/sheet';
import { RADIUS, useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import type { Job } from './about-sheet';
import { Acts, Elsewhere, Pick, Price, Soft, Words } from './parts';

/** Where an automatic start lands: the closest to this (lib/tip-amounts.ts says the same in words). */
const AROUND = formatNaira('200000');

export function Amounts({ open, onClose }: Job) {
  const t = useTheme();
  const model = useTipAmounts();
  const { amounts, error, busy } = model;
  const wrong = (field: 'presets' | 'minimum' | 'start') =>
    error?.field === field ? error.text : null;
  const submit = async () => {
    if (busy || !(await model.save(PRESSED))) return;
    say('Your page now shows these amounts');
    onClose();
  };
  if (!model.pro)
    return (
      <Sheet
        open={open}
        title="Tip amounts"
        onClose={onClose}
        testID="amounts-sheet"
      >
        <Soft>
          Your page offers these. People can still type their own, from{' '}
          <Price minor={amounts.minMinor} />.
        </Soft>
        <View style={styles.amounts}>
          {amounts.presetsMinor.map((minor) => (
            <View
              key={minor}
              style={[styles.amount, { backgroundColor: t.sheetTile }]}
            >
              <Txt weight={700} color={t.sheetInk}>
                <Price minor={minor} />
              </Txt>
            </View>
          ))}
        </View>
        <Soft>
          Choosing your own amounts, your smallest tip and where your page
          starts comes with Pro.
        </Soft>
        <Acts>
          <Button label="See Pro" full href={PRO} onPress={onClose} />
        </Acts>
      </Sheet>
    );
  const start =
    model.start !== null && model.offered.includes(model.start)
      ? model.start
      : '';
  return (
    <Sheet
      open={open}
      title="Tip amounts"
      busy={busy}
      onClose={onClose}
      testID="amounts-sheet"
      footer={
        <Button
          label="Save tip amounts"
          full
          busy={busy}
          onPress={() => void submit()}
        />
      }
    >
      <Soft>Up to four. People can still type their own.</Soft>
      <Elsewhere live={model.live} />
      <View style={styles.pairs}>
        {model.presets.map((value, index) => (
          <View key={index} style={styles.pair}>
            <Field
              label={`Amount ${index + 1}`}
              keyboardType="number-pad"
              autoComplete="off"
              value={value}
              onChangeText={(typed) => model.typePreset(index, typed)}
            />
          </View>
        ))}
      </View>
      <Problem>{wrong('presets')}</Problem>
      <Field
        label="Smallest tip you accept"
        keyboardType="number-pad"
        autoComplete="off"
        value={model.minimum}
        onChangeText={model.typeMinimum}
        problem={wrong('minimum')}
      />
      <Soft>
        <Words
          of={`Whole naira. The lowest you can set is ${formatNaira(CURRENT_FEE_POLICY.minTipMinor)}.`}
        />
      </Soft>
      <Pick
        label="Your page starts on"
        value={start}
        onChange={(minor) => model.chooseStart(minor || null)}
        options={[
          {
            id: '',
            name: `Closest to ${AROUND}`,
            label: <Words of={`Closest to ${AROUND}`} />,
          },
          ...model.offered.map((minor) => ({
            id: minor,
            name: formatNaira(minor),
            label: <Price minor={minor} />,
          })),
        ]}
      />
      <Problem>{wrong('start')}</Problem>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  pairs: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 10 },
  pair: { flexGrow: 1, flexBasis: '45%', minWidth: 120 },
  amounts: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  amount: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: RADIUS.full,
  },
});
