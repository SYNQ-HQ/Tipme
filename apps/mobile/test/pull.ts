import { act, screen } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { shownMenus } from './menus-shown';

interface Choice {
  id?: string;
  title: string;
  state?: 'on' | 'off';
  attributes?: { destructive?: boolean };
  subactions?: Choice[];
}
interface Offered {
  title: string;
  on: boolean;
  bad: boolean;
  choose: () => void;
}
const flat = (all: readonly Choice[]): Choice[] =>
  all.flatMap((one) => (one.subactions ? flat(one.subactions) : [one]));
const menus = (): Offered[][] =>
  Platform.OS === 'android'
    ? shownMenus()
        .filter(({ kind }) => kind === 'row')
        .map(({ items }) =>
          items.map((one) => ({
            title: one.label,
            on: one.on ?? false,
            bad: one.bad ?? false,
            choose: one.onPress,
          })),
        )
    : screen.container
        .queryAll((one) => one.type === 'PullMenu')
        .map((menu) =>
          flat(menu.props.actions as Choice[]).map((one) => ({
            title: one.title,
            on: one.state === 'on',
            bad: one.attributes?.destructive ?? false,
            choose: () =>
              (menu.props.onPressAction as (event: object) => void)({
                nativeEvent: { event: one.id ?? one.title },
              }),
          })),
        );

/** The menu that has this choice, as the phone would open it: every choice's words, and pressing this one.
 * `on: 'top'` is for a choice that a page under a sheet has too. */
export function pullChoice(title: string, { on }: { on?: 'top' } = {}) {
  const all = menus().filter((choices) =>
    choices.some((one) => one.title === title),
  );
  const menu = on === 'top' ? all.at(-1) : all[0];
  const own = menu?.find((one) => one.title === title);
  if (!menu || !own) return null;
  return {
    all: menu.map((one) => one.title),
    on: own.on,
    bad: own.bad,
    press: () => act(async () => own.choose()),
  };
}

/** The choice with this name on every row that offers it when it is held down. */
export const heldChoices = (title: string) =>
  (Platform.OS === 'android'
    ? shownMenus()
        .filter(({ kind }) => kind === 'held')
        .flatMap(({ items }) => items)
        .filter((one) => one.label === title)
        .map((one) => one.onPress)
    : screen.container
        .queryAll(
          (one) =>
            (one.type as unknown) === 'HeldChoice' && one.props.title === title,
        )
        .map((one) => one.props.onSelected as () => void)
  ).map((choose) => ({ press: () => act(async () => choose()) }));
