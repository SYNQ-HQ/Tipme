import { screen } from '@testing-library/react-native';
import type { MenuItem } from '~/ui/menu';

// Android's menus (src/ui/menu-box.tsx), as test/setup.ts stands in for them: what each offers is on it.

export type Drawn = ReturnType<typeof screen.container.queryAll>[number];

/** On a page that another is over, or in a tab that isn't the one open. */
export function covered(one: Drawn): boolean {
  for (let up = one.parent; up; up = up.parent)
    if (up.props['aria-hidden']) return true;
  return false;
}
/** Every menu there is, with what opens it. */
export const shownMenus = () =>
  screen.container
    .queryAll((one) => (one.type as unknown) === 'MenuShown')
    .map((menu) => ({
      menu,
      opener: menu.parent,
      covered: covered(menu),
      kind: menu.props.kind as 'bar' | 'row' | 'held',
      items: (menu.props.groups as MenuItem[][]).flat(),
    }));
