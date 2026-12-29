import { useFocusEffect, useNavigation } from 'expo-router';
import { useCallback } from 'react';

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

/** While purple is behind the clock, it is white. The phone takes that from the page, not from expo-status-bar. */
export function useWhiteClock(white = true): void {
  const own = useNavigation() as unknown as Navigation;
  useFocusEffect(
    useCallback(() => {
      if (!white) return;
      const screen = holder(own);
      screen.setOptions({ statusBarStyle: 'light' });
      return () => screen.setOptions({ statusBarStyle: undefined });
    }, [own, white]),
  );
}
