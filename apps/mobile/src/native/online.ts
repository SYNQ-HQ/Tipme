import * as Network from 'expo-network';

let online = true;
const listeners = new Set<() => void>();
const hear = (state?: Network.NetworkState) => {
  // Only a phone with no network at all is offline. Android's "no internet" means an address of Google's didn't
  // answer it, and TipMe may still: a call that fails says so itself.
  const next = state?.isConnected !== false;
  if (next === online) return;
  online = next;
  listeners.forEach((listener) => listener());
  window.dispatchEvent(new Event(next ? 'online' : 'offline'));
};

export const isOnline = (): boolean => online;
export function subscribeOnline(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
export function watchNetwork(): void {
  // The one answer asked for can come late, and iOS says "none" when it couldn't find out in five seconds: it
  // counts only until the phone has said something by itself.
  let told = false;
  Network.addNetworkStateListener((state) => {
    told = true;
    hear(state);
  });
  void Network.getNetworkStateAsync().then(
    (state) => {
      if (!told) hear(state);
    },
    () => undefined,
  );
}
