import { MenuView } from '@expo/ui/community/menu';
import { useState, type ComponentProps, type ReactNode } from 'react';
import { View } from 'react-native';
import { symbol } from './icon';
import type { MenuItem } from './menu';

type Choice = ComponentProps<typeof MenuView>['actions'][number];

/** What it is around opens the phone's own menu at a touch; a line stands between its groups. */
export function Pull({
  groups,
  children,
}: {
  groups: readonly (readonly MenuItem[])[];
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
