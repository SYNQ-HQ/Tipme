import { StyleSheet, View } from 'react-native';
import { useLook } from '@/components/dashboard-redesign/use-look';
import { LOOK_LABEL, LOOKS } from '@/lib/dashboard-redesign';
import { Panel } from '~/ui/parts';
import { Press } from '~/ui/press';
import { BRAND, LOOKS as COLOURS, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { Soft } from './parts';

/** How TipMe looks on this phone. */
export function SettingsDevice() {
  const t = useTheme();
  const [look, choose] = useLook();
  return (
    <Panel title="Dashboard colour">
      <Soft>How TipMe looks to you. Your page doesn’t change.</Soft>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel="Dashboard colour"
        style={styles.tiles}
      >
        {LOOKS.map((each) => {
          const on = look === each;
          return (
            <Press
              key={each}
              accessibilityRole="radio"
              accessibilityLabel={LOOK_LABEL[each]}
              accessibilityState={{ checked: on }}
              onPress={() => choose(each)}
              style={[
                styles.tile,
                {
                  backgroundColor: t.sheetTile,
                  borderColor: on ? BRAND.purple : 'transparent',
                },
              ]}
            >
              <View
                style={[
                  styles.sample,
                  { backgroundColor: COLOURS[each].ground },
                ]}
              >
                <View
                  style={[styles.bar, { backgroundColor: COLOURS[each].card }]}
                />
                <View
                  style={[styles.bar, { backgroundColor: COLOURS[each].sheet }]}
                />
              </View>
              <Txt kind="small" weight={700} color={t.sheetInk} center>
                {LOOK_LABEL[each]}
              </Txt>
            </Press>
          );
        })}
      </View>
      <Soft>
        This stays on this phone. Your phone and your computer can differ.
      </Soft>
    </Panel>
  );
}

const styles = StyleSheet.create({
  tiles: { flexDirection: 'row', gap: 8, marginTop: 14, marginBottom: 6 },
  tile: {
    flex: 1,
    gap: 8,
    padding: 8,
    paddingBottom: 10,
    borderWidth: 2.5,
    borderRadius: 20,
    borderCurve: 'continuous',
  },
  sample: {
    gap: 6,
    padding: 10,
    borderRadius: 12,
    borderCurve: 'continuous',
    borderWidth: 1,
    borderColor: '#00000014',
  },
  bar: { height: 18, borderRadius: 6 },
});
