import * as Network from 'expo-network';
import { useSyncExternalStore } from 'react';

let online = true;
const listeners = new Set<() => void>();
const hear = (state: Network.NetworkState) => {
  // Unknown is not offline: only a phone that says it has no way out is.
  const next = !(
    state.isConnected === false || state.isInternetReachable === false
  );
  if (next === online) return;
  online = next;
  listeners.forEach((listener) => listener());
  window.dispatchEvent(new Event(next ? 'online' : 'offline'));
};
let started = false;
function subscribe(listener: () => void) {
  if (!started) {
    started = true;
    void Network.getNetworkStateAsync()
      .then(hear)
      .catch(() => undefined);
    Network.addNetworkStateListener(hear);
  }
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Whether the phone has a way out to the internet; true until it says otherwise. */
export const useOnline = (): boolean =>
  useSyncExternalStore(
    subscribe,
    () => online,
    () => true,
  );
