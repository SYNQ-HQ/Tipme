import { fireEvent } from '@testing-library/react-native';
import { screen } from 'expo-router/testing-library';

type Item = {
  title: string;
  subtitle?: string;
  menuId?: string;
  state?: string;
  destructive?: boolean;
  items?: Item[];
};
type Bar = {
  type?: unknown;
  props: {
    headerRightBarButtonItems?: {
      accessibilityLabel?: string;
      menu?: { items: Item[] };
    }[];
  };
};
const flat = (items: readonly Item[]): Item[] =>
  items.flatMap((item) => (item.items ? flat(item.items) : [item]));

/** The menu behind a button of the phone's own bar: what it offers, and choosing one. */
export function barMenu(name: string | RegExp) {
  const bars = screen.container.queryAll(
    (one) => (one as Bar).type === 'RNSScreenStackHeaderConfig',
  );
  for (const bar of bars) {
    const button = (
      bar as unknown as Bar
    ).props.headerRightBarButtonItems?.find(
      (item) => item.menu && item.accessibilityLabel?.match(name),
    );
    if (!button?.menu) continue;
    const items = flat(button.menu.items);
    return {
      name: button.accessibilityLabel,
      items,
      choose: async (label: string) => {
        const item = items.find((one) => one.title === label);
        if (!item) throw new Error(`No “${label}” in this menu`);
        await fireEvent(bar, 'pressHeaderBarButtonMenuItem', {
          nativeEvent: { menuId: item.menuId },
        });
      },
    };
  }
  return null;
}
