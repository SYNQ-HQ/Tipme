import { useFocusEffect, useNavigation } from 'expo-router';
import { useCallback, useContext } from 'react';
import { OnSheet } from './theme';

type Navigation = {
  getParent: () => Navigation | undefined;
  getState: () => { routeNames?: string[] } | undefined;
  setOptions: (options: { statusBarStyle?: 'light' }) => void;
};

/**
 * The phone looks for the clock's colour down to the tabs and no further, so the screen that holds them
 * (`(tabs)`) says it for a page inside them.
 */
function holder(own: Navigation): Navigation {
  for (let up: Navigation | undefined = own; up; up = up.getParent())
    if (up.getState()?.routeNames?.includes('(tabs)')) return up;
  return own;
}

/** Whether purple is behind the clock on the page any sheet stands over. Home is under one opened by a link. */
let under = true;

/**
 * While purple is behind the clock, it is white. The phone takes that from the page, not from expo-status-bar.
 * Every page says which it is as it comes into sight, and none takes it back as it goes. While a sheet is
 * open the phone asks neither the sheet nor the tabs, only the screen that holds them all (`dashboard`), so
 * that one says it as well, and a sheet opened by a link has it say so for Home. `brief`: this page is no place of its own, and gives it back.
 */
export function useWhiteClock(white = true, brief = false): void {
  const own = useNavigation() as unknown as Navigation;
  const sheet = useContext(OnSheet);
  useFocusEffect(
    useCallback(() => {
      const page = holder(own);
      const around = (is: boolean) => {
        // A business's tabs are two screens down, a person's one.
        for (let up = page.getParent(); up; up = up.getParent())
          up.setOptions(clock(is));
      };
      if (sheet) return around(under);
      if (!brief) under = white;
      page.setOptions(clock(white));
      around(white);
      if (brief) return () => page.setOptions(clock(false));
    }, [own, white, brief, sheet]),
  );
}
const clock = (white: boolean) =>
  ({ statusBarStyle: white ? 'light' : undefined }) as const;
