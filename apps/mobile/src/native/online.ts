import * as Network from 'expo-network';

let online = true;
const listeners = new Set<() => void>();
const hear = (state?: Network.NetworkState) => {
  // Unknown is not offline: only a phone that says it has no way out is.
  const next = !(
    state?.isConnected === false || state?.isInternetReachable === false
  );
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
  void Network.getNetworkStateAsync().then(hear, () => undefined);
  Network.addNetworkStateListener(hear);
}
