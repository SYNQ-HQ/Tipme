import type { ImperativeRouter } from 'expo-router';

/** On to a place that has no way back to signing in: the phone's back gesture must not lead there. */
export function leaveTo(router: ImperativeRouter, path: string): void {
  if (router.canDismiss()) router.dismissAll();
  router.replace(path as never);
}

/** Out of the first step, to where it was opened from: the first screen, when a link opened it. */
export const wayOut = (router: ImperativeRouter) =>
  ({
    label: 'Back',
    icon: 'chevron.left',
    onPress: () =>
      router.canGoBack() ? router.back() : router.replace('/start' as never),
  }) as const;
