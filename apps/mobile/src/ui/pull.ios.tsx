import { MenuView } from '@expo/ui/community/menu';
import { useState, type ComponentProps, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Icon, symbol, type IconName } from './icon';
import { ListRow } from './list';
import type { MenuItem } from './menu';
import { useTheme } from './theme';

type Choice = ComponentProps<typeof MenuView>['actions'][number];

/** What it is around opens the phone's own menu at a touch; a line stands between its groups. */
export function Pull({
  groups,
  children,
}: {
  groups: readonly (readonly MenuItem[])[];
  /** For Android: here what is in it says it. */
  label?: string;
  children: ReactNode;
}) {
  // The menu's own frame is only as wide as what is in it, so that is told how wide the row is.
  const [width, setWidth] = useState<number>();
  const full = groups.filter((group) => group.length > 0);
  const choice = (item: MenuItem, id: string): Choice => ({
    id,
    title: item.label,
    image: item.icon && (symbol(item.icon) as Choice['image']),
    state: item.on === undefined ? undefined : item.on ? 'on' : 'off',
    attributes:
      item.bad || item.off
        ? { destructive: item.bad, disabled: item.off }
        : undefined,
  });
  return (
    <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      <MenuView
        actions={full.map((group, at) => ({
          id: `group ${at}`,
          title: '',
          displayInline: true,
          subactions: group.map((item, i) => choice(item, `${at} ${i}`)),
        }))}
        onPressAction={({ nativeEvent }) => {
          const [at = 0, i = 0] = nativeEvent.event.split(' ').map(Number);
          full[at]?.[i]?.onPress();
        }}
      >
        <View style={{ width }}>{children}</View>
      </MenuView>
    </View>
  );
}

export function UpDown() {
  const t = useTheme();
  return (
    <View testID="updown" style={styles.updown}>
      <Icon name="updown" color={t.cardQuiet} size={12} width={3} />
    </View>
  );
}

/** One of a few words, in the phone's own menu. */
export function PullRow({
  icon,
  title,
  value,
  options,
}: {
  icon?: IconName;
  title: string;
  /** What it says; the words of the one that is on, unless said. */
  value?: string;
  options: readonly { label: string; on: boolean; onPress: () => void }[];
}) {
  return (
    <Pull
      groups={[
        options.map((one) => ({
          ...one,
          onPress: () => {
            if (!one.on) one.onPress();
          },
        })),
      ]}
    >
      <ListRow
        icon={icon}
        title={title}
        value={value ?? options.find((one) => one.on)?.label}
        role="button"
        end={<UpDown />}
      />
    </Pull>
  );
}

const styles = StyleSheet.create({ updown: { marginLeft: -4 } });
