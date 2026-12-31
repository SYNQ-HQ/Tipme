import { useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { PulledContext } from './held';
import { Icon } from './icon';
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

/** One of a few words, in a menu. */
export function PullRow({
  title,
  value,
  options,
}: {
  title: string;
  /** What it says; the words of the one that is on, unless said. */
  value?: string;
  options: readonly { label: string; on: boolean; onPress: () => void }[];
}) {
  const t = useTheme();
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
        title={title}
        value={value ?? options.find((one) => one.on)?.label}
        end={
          <View style={styles.down}>
            <Icon name="updown" color={t.cardQuiet} size={24} />
          </View>
        }
      />
    </Pull>
  );
}

const styles = StyleSheet.create({ down: { marginLeft: -8 } });
