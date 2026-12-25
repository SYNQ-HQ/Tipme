'use client';
import { useCallback, useEffect, useState } from 'react';
import type { ConnectedAppView } from '@tipme/contracts';
import { connectedAppsApi } from '@/lib/developers/developer-api';

type Read =
  | { kind: 'loading' }
  | { kind: 'off' }
  | { kind: 'failed' }
  | { kind: 'ok'; apps: ConnectedAppView[] };

/** The apps a person allowed, and taking that back. */
export function useConnectedApps() {
  const [read, setRead] = useState<Read>({ kind: 'loading' });
  const [round, setRound] = useState(0);
  const reload = useCallback(() => setRound((n) => n + 1), []);
  const [asking, setAsking] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void connectedAppsApi.list().then((r) => {
      if (!live) return;
      if (r.ok) setRead({ kind: 'ok', apps: r.data });
      else setRead({ kind: r.status === 404 ? 'off' : 'failed' });
    });
    return () => {
      live = false;
    };
  }, [round]);

  const revoke = async (app: ConnectedAppView) => {
    setBusy(true);
    setError('');
    const r = app.suspended
      ? await connectedAppsApi.remove(app.grant)
      : await connectedAppsApi.revoke(app.grant);
    setBusy(false);
    if (!r.ok) {
      setError('That didn’t go through. Nothing changed. Please try again.');
      return;
    }
    setAsking(null);
    setDone(app.suspended ? null : app.appName);
    reload();
    return true;
  };

  return {
    read,
    reload,
    asking,
    setAsking,
    busy,
    error,
    setError,
    done,
    setDone,
    revoke,
  };
}
