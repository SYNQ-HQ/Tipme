import { StyleSheet, View } from 'react-native';
import type { TipsModel } from '@/app/dashboard/tips/use-tips';
import { shownChips } from '@/lib/redesign-tips';
import type { BarAct } from '~/ui/bar';
import type { BarMenu } from '~/ui/menu';
import { TextButton } from '~/ui/press';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { SHOWS } from './shows';

/** Which tips are shown is chosen from a menu in the bar. */
export const chooseMenu = (model: TipsModel): BarMenu | null => ({
  label:
    model.filter === 'all'
      ? 'Filter'
      : `Filter, ${SHOWS[model.filter].toLowerCase()}`,
  icon: 'filter',
  active: model.filter !== 'all',
  groups: [
    shownChips(model.totals.data, model.filter).map((chip) => ({
      label: SHOWS[chip.value],
      note: chip.count === null ? undefined : String(chip.count),
      on: chip.value === model.filter,
      onPress: () => model.setFilter(chip.value),
    })),
  ],
});

/** Over the rows: what was chosen, and the way back. `none`: the page says that itself. */
export function Chosen({ model, none }: { model: TipsModel; none: boolean }) {
  const t = useTheme();
  if (model.filter === 'all' || none) return null;
  return (
    <View style={styles.chosen}>
      <Txt color={t.cardQuiet} style={styles.grow}>
        {SHOWS[model.filter]}
      </Txt>
      <TextButton
        label="Show all tips"
        onPress={() => model.setFilter('all')}
      />
    </View>
  );
}

/** The file of them is with the account's other files. */
export const useTipsFile = (): BarAct | null => null;

const styles = StyleSheet.create({
  chosen: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
  },
  grow: { flex: 1 },
});
