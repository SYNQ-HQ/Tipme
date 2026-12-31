import { useSyncExternalStore } from 'react';
import { isOnline, subscribeOnline } from '~/native/online';

/** Whether the phone has a way out to the internet; true until it says otherwise. */
export const useOnline = (): boolean =>
  useSyncExternalStore(subscribeOnline, isOnline, () => true);
