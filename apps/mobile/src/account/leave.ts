import type { ImperativeRouter } from 'expo-router';

/** On to a place that has no way back to signing in: the phone's back gesture must not lead there. */
export function leaveTo(router: ImperativeRouter, path: string): void {
  if (router.canDismiss()) router.dismissAll();
  router.replace(path as never);
}
