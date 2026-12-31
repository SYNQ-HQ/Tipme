import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import type { TipsModel } from '@/app/dashboard/tips/use-tips';
import { shownChips } from '@/lib/redesign-tips';
import { useDownload } from '~/settings/downloads';
import type { BarAct } from '~/ui/bar';
import type { BarMenu } from '~/ui/menu';
import { Chips } from '~/ui/parts';
import { say } from '~/ui/toast';
import { SHOWS } from './shows';

/** An iPhone's. */
export const chooseMenu = (_: TipsModel): BarMenu | null => null;

/** Which tips are shown: in sight over them, each with how many it has. */
export function Chosen({ model }: { model: TipsModel; none: boolean }) {
  return (
    <View style={styles.chips}>
      <Chips
        label="Which tips"
        options={shownChips(model.totals.data, model.filter).map((chip) => ({
          id: chip.value,
          label: chip.value === 'all' ? 'All' : SHOWS[chip.value],
          note: chip.count === null ? undefined : String(chip.count),
        }))}
        value={model.filter}
        onChange={model.setFilter}
      />
    </View>
  );
}

/** In the bar of the list it is a file of. */
export function useTipsFile(): BarAct | null {
  const { busy, problem, get } = useDownload(
    '/v1/me/exports/tips.csv',
    'tipme-tips',
  );
  useEffect(() => {
    if (problem) say(problem);
  }, [problem]);
  return {
    label: 'Download your tips',
    icon: 'down',
    disabled: busy,
    onPress: () => void get(),
  };
}

const styles = StyleSheet.create({ chips: { marginBottom: 4 } });
