import { act, screen } from '@testing-library/react-native';

interface Choice {
  id?: string;
  title: string;
  state?: 'on' | 'off';
  attributes?: { destructive?: boolean };
  subactions?: Choice[];
}
const flat = (all: readonly Choice[]): Choice[] =>
  all.flatMap((one) => (one.subactions ? flat(one.subactions) : [one]));
const menus = () =>
  screen.container
    .queryAll((one) => one.type === 'PullMenu')
    .map((menu) => ({
      choices: flat(menu.props.actions as Choice[]),
      press: menu.props.onPressAction as (event: object) => void,
    }));

/** The menu that has this choice, as the phone would open it: every choice's words, and pressing this one.
 * `on: 'top'` is for a choice that a page under a sheet has too. */
export function pullChoice(title: string, { on }: { on?: 'top' } = {}) {
  const all = menus().filter(({ choices }) =>
    choices.some((one) => one.title === title),
  );
  const menu = on === 'top' ? all.at(-1) : all[0];
  const own = menu?.choices.find((one) => one.title === title);
  if (!menu || !own) return null;
  return {
    all: menu.choices.map((one) => one.title),
    on: own.state === 'on',
    bad: own.attributes?.destructive ?? false,
    press: () =>
      act(async () =>
        menu.press({ nativeEvent: { event: own.id ?? own.title } }),
      ),
  };
}
