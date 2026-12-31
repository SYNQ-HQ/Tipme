import { useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { PulledContext } from './held';
import { Icon, type IconName } from './icon';
import { ListRow } from './list';
import type { MenuItem } from './menu';
import { MenuBox, spotOf, type Spot } from './menu-box';
import { Press } from './press';
import { useTheme } from './theme';

/** What it is around opens a menu at a touch; a line stands between its groups. */
export function Pull({
  groups,
  label,
  children,
}: {
  groups: readonly (readonly MenuItem[])[];
  /** What it is, for a screen reader, where that isn't written on it. */
  label?: string;
  children: ReactNode;
}) {
  const own = useRef<ComponentRef<typeof View>>(null);
  const [from, setFrom] = useState<Spot | null>(null);
  return (
    <View ref={own} collapsable={false}>
      <Press
        accessibilityLabel={label}
        accessibilityHint="Opens a menu"
        onPress={() => spotOf(own.current, setFrom)}
      >
        <PulledContext value>{children}</PulledContext>
      </Press>
      <MenuBox
        kind="row"
        // Against its far side, where what it changes is written.
        from={from && { ...from, x: from.x + from.width - 1, width: 1 }}
        groups={groups}
        onClose={() => setFrom(null)}
      />
    </View>
  );
}

/** The arrow at the end of a row that opens a menu. */
export function UpDown() {
  const t = useTheme();
  return (
    <View testID="updown" style={styles.down}>
      <Icon name="updown" color={t.cardQuiet} size={24} />
    </View>
  );
}

/** One of a few words, in a menu. */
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
        end={<UpDown />}
      />
    </Pull>
  );
}

const styles = StyleSheet.create({
  down: { width: 24, height: 24, marginLeft: -8 },
});
