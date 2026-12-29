import { useNavigation } from 'expo-router';
import { useLayoutEffect } from 'react';

/** While purple is behind the clock, it is white. The phone takes that from the page, not from expo-status-bar. */
export function useWhiteClock(white = true): void {
  const navigation = useNavigation();
  useLayoutEffect(() => {
    if (!white) return;
    navigation.setOptions({ statusBarStyle: 'light' });
    return () => navigation.setOptions({ statusBarStyle: undefined });
  }, [navigation, white]);
}
