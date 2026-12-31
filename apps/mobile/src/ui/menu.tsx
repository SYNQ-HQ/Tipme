import { useRef, useState, type ComponentRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { Icon, type IconName } from './icon';
import { MenuBox, spotOf, type Spot } from './menu-box';
import { IconButton, Press } from './press';
import { TAP, useTheme } from './theme';
import { Txt } from './type';

export interface MenuItem {
  label: string;
  /** Small, at its end: how many there are. */
  note?: string;
  icon?: IconName;
  /** One of several: whether it is the one chosen. */
  on?: boolean;
  /** Something that can't be undone: red, and last. */
  bad?: boolean;
  /** Can't be chosen now. */
  off?: boolean;
  onPress: () => void;
}
/** A button in the bar that opens a menu; a line stands between its groups. */
export interface BarMenu {
  /** What it is for. */
  label: string;
  icon?: IconName;
  /** In the place of an icon: the one that is chosen. */
  words?: string;
  /** What it changed is in force. */
  active?: boolean;
  groups: readonly (readonly MenuItem[])[];
}

/** The bar's button that opens one: an icon, three dots, or the words of what is chosen. */
export function MenuButton({ menu }: { menu: BarMenu }) {
  const t = useTheme();
  const own = useRef<ComponentRef<typeof View>>(null);
  const [from, setFrom] = useState<Spot | null>(null);
  const open = () => spotOf(own.current, setFrom);
  const ink = menu.active ? t.link : t.ink;
  return (
    <View ref={own} collapsable={false}>
      {menu.words ? (
        <Press
          accessibilityLabel={`${menu.label}: ${menu.words}`}
          onPress={open}
          style={styles.button}
        >
          <Txt kind="label" color={t.link} maxFontSizeMultiplier={1.3}>
            {menu.words}
          </Txt>
          <Icon name="updown" color={t.link} size={18} />
        </Press>
      ) : (
        <IconButton
          icon={menu.icon ?? 'more'}
          label={menu.label}
          color={ink}
          onPress={open}
        />
      )}
      <MenuBox
        kind="bar"
        from={from}
        groups={menu.groups}
        onClose={() => setFrom(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: TAP,
    paddingHorizontal: 12,
    borderRadius: 99,
  },
});
