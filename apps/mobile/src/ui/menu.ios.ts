import type { ComponentProps } from 'react';
import type { Stack } from 'expo-router';
import { symbol, type IconName } from './icon';

type Options = Exclude<
  NonNullable<ComponentProps<typeof Stack>['screenOptions']>,
  (...args: never[]) => unknown
>;
export type BarItem = ReturnType<
  NonNullable<Options['unstable_headerRightItems']>
>[number];

export interface MenuItem {
  label: string;
  /** Small, under it: how many there are. */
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
/** A button in the phone's bar that opens a menu; a line stands between its groups. */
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

const action = (item: MenuItem) => ({
  type: 'action' as const,
  label: item.label,
  description: item.note,
  icon: item.icon && {
    type: 'sfSymbol' as const,
    name: symbol(item.icon),
  },
  state:
    item.on === undefined
      ? undefined
      : item.on
        ? ('on' as const)
        : ('off' as const),
  destructive: item.bad,
  disabled: item.off,
  onPress: item.onPress,
});
/** The menu as the phone's bar takes it. */
export const barMenuItem = (menu: BarMenu, tint: string): BarItem => ({
  type: 'menu',
  label: menu.words ?? menu.label,
  accessibilityLabel: menu.words ? `${menu.label}: ${menu.words}` : menu.label,
  icon: menu.icon && { type: 'sfSymbol', name: symbol(menu.icon) },
  tintColor: menu.active ? tint : undefined,
  menu: {
    items: menu.groups.map((group) => ({
      type: 'submenu',
      inline: true,
      label: '',
      items: group.map(action),
    })),
  },
});
