import { act, fireEvent, within } from '@testing-library/react-native';
import { screen } from 'expo-router/testing-library';
import { Platform } from 'react-native';
import { covered, shownMenus } from './menus-shown';

// The buttons and menus of a page's bar, the same for both phones: an iPhone's are the phone's own, Android's are
// drawn by the page (src/ui/bar.tsx).

type Item = {
  title: string;
  subtitle?: string;
  menuId?: string;
  state?: string;
  destructive?: boolean;
  disabled?: boolean;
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

/** The menu behind a button of the bar: what it offers, and choosing one. */
export function barMenu(name: string | RegExp) {
  if (Platform.OS === 'android') return drawnMenu(name);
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
function drawnMenu(name: string | RegExp) {
  for (const { items, opener, covered: under, kind } of shownMenus()) {
    if (kind !== 'bar' || under || !opener) continue;
    const [button] = within(opener).queryAllByRole('button');
    // One that says what is chosen is named so too: "Mode: Test".
    const own = String(button?.props.accessibilityLabel ?? '');
    if (!button || ![own, own.split(':')[0]].some((one) => one?.match(name)))
      continue;
    return {
      name: button.props.accessibilityLabel as string | undefined,
      items: items.map((one): Item => ({
        title: one.label,
        subtitle: one.note,
        state: one.on === undefined ? undefined : one.on ? 'on' : 'off',
        destructive: one.bad,
        disabled: one.off,
      })),
      choose: async (label: string) => {
        const item = items.find((one) => one.label === label);
        if (!item) throw new Error(`No “${label}” in this menu`);
        await act(async () => item.onPress());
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
/** A button of the bar that isn't a menu: the cross or the tick of a sheet. Null when there is none. */
export function barButton(name: string) {
  if (Platform.OS === 'android') return drawnButton(name);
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
function drawnButton(name: string) {
  // What adds one more to a list stands at its end; what ends the last page, at its foot.
  const places = name === 'Done' ? /^(top-bar|page-foot)$/ : /^(top-bar|fab)$/;
  for (const bar of screen.queryAllByTestId(places).reverse()) {
    const [button] = within(bar).queryAllByRole('button', { name });
    if (!button) continue;
    const { disabled } = (button.props.accessibilityState ?? {}) as {
      disabled?: boolean;
    };
    return { off: disabled ?? false, press: () => fireEvent.press(button) };
  }
  return null;
}
