import { useIsFocused } from 'expo-router/react-navigation';
import { useEffect, useEffectEvent, useState } from 'react';
import { onMenu, showMenus, type MenuEntry } from '~/native/menu-bar';

// The iPad's menu bar, and the card of shortcuts while ⌘ is held (the board, batch 27). The phone draws both; the
// frame that is in sight says what is in them.

export type Offer = MenuEntry & { run: () => void };

/** The frame whose menus they are now, and what they say. */
let whose: object | null = null;
let shown: readonly MenuEntry[] = [];
const show = (entries: readonly MenuEntry[]) => {
  shown = entries;
  showMenus(entries);
};

/** What the bar offers while this frame is the one in sight. Under a sheet it stays, and nothing can be chosen. */
export function useMenuBar(offers: readonly Offer[]): void {
  const focused = useIsFocused();
  const [me] = useState(() => ({}));
  const run = useEffectEvent((id: string) =>
    offers.find((one) => one.id === id)?.run(),
  );
  // Told again only when what it says has changed.
  const said = JSON.stringify(offers);
  useEffect(() => {
    if (!focused) return;
    whose = me;
    show(JSON.parse(said) as MenuEntry[]);
    return onMenu((id) => run(id));
  }, [focused, me, said]);
  useEffect(() => {
    if (!focused) return;
    return () => {
      // The next frame may have come before this one went.
      if (whose !== me) return;
      whose = null;
      show(shown.map((one) => ({ ...one, off: true })));
    };
  }, [focused, me]);
}
