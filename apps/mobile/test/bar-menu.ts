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

type Button = {
  accessibilityLabel?: string;
  buttonId?: string;
  disabled?: boolean;
};
/** The bar of a page that another is over. */
function covered(one: ReturnType<typeof screen.container.queryAll>[number]) {
  for (let up = one.parent; up; up = up.parent)
    if (up.props['aria-hidden']) return true;
  return false;
}
/** A button of the bar that isn't a menu: the cross or the tick of a sheet. Null when there is none. */
export function barButton(name: string) {
  // The one on top is the last.
  for (const bar of screen.container
    .queryAll((one) => (one as Bar).type === 'RNSScreenStackHeaderConfig')
    .filter((one) => !covered(one))
    .reverse()) {
    const { headerLeftBarButtonItems = [], headerRightBarButtonItems = [] } =
      bar.props as Record<string, Button[] | undefined>;
    const button = [
      ...headerLeftBarButtonItems,
      ...headerRightBarButtonItems,
    ].find((one) => one.accessibilityLabel === name);
    if (button)
      return {
        off: button.disabled ?? false,
        press: () =>
          fireEvent(bar, 'pressHeaderBarButtonItem', {
            nativeEvent: { buttonId: button.buttonId },
          }),
      };
  }
  return null;
}
