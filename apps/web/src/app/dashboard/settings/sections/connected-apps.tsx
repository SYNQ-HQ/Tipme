'use client';
import { useCallback, useEffect, useState } from 'react';
import type { ConnectedAppView } from '@tipme/contracts';
import { Button, Card, Slip } from '@tipme/ui';
import { connectedAppsApi } from '@/lib/developers/developer-api';
import { whenUsed } from '@/lib/developers/developer-words';
import {
  APP_NEVER,
  SCOPE_WORDS,
  appLetter,
  siteLabel,
} from '@/lib/oauth/scope-words';

// Settings → Connected apps (public API step 8, board A5, approved 20 Dec 2026): every account, not
// only developers. The apps a person allowed, what each can do in the consent screen's words, and
// Revoke (Remove for an app TipMe suspended). Shown while the oauth_apps switch is on, and while it
// is off to anyone with a connection, so they can still revoke (fix round 1, I-2); otherwise its read
// answers 404 and nothing is drawn. The last part of Sign-in and security.

type Read =
  | { kind: 'loading' }
  | { kind: 'off' }
  | { kind: 'failed' }
  | { kind: 'ok'; apps: ConnectedAppView[] };

const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

const TONES = ['', 'k', 'w'] as const;

function Perms({ app }: { app: ConnectedAppView }) {
  return (
    <ul className="cna-perm" aria-label={`What ${app.appName} can do`}>
      {app.scopes.map((scope) => {
        const words = SCOPE_WORDS[scope];
        return (
          <li key={scope} className={words.private ? 'pv' : undefined}>
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path
                d={
                  words.private
                    ? 'M6 11h12v10H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3'
                    : 'M5 12.5l4.5 4.5L19 7.5'
                }
              />
            </svg>
            {words.title}
            {words.private && <span className="sr-only"> (private)</span>}
          </li>
        );
      })}
    </ul>
  );
}

export function ConnectedApps() {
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

  if (read.kind === 'off') return null;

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
  };

  return (
    <Card className="settings-section cna" id="connected-apps">
      <h3>Connected apps</h3>
      <p className="tm-hint">
        Apps you let into your TipMe account. Revoke one and it loses access at
        once.
      </p>
      {done && (
        <Slip tone="done" title={`${done} can’t reach your account any more.`}>
          We told the app. Tips it already sent you stay yours.
        </Slip>
      )}
      {read.kind === 'loading' && (
        <p className="tm-hint" role="status">
          Loading connected apps…
        </p>
      )}
      {read.kind === 'failed' && (
        <Slip tone="error" title="Connected apps didn’t load.">
          This is usually brief.{' '}
          <Button variant="quiet" onClick={reload}>
            Try again
          </Button>
        </Slip>
      )}
      {read.kind === 'ok' && read.apps.length === 0 && (
        <div className="cna-empty">
          <b>No apps connected.</b>
          <p>
            When an app asks to connect to your TipMe account, you’ll see what
            it wants first. Apps you allow show here, and you can revoke them
            any time.
          </p>
        </div>
      )}
      {read.kind === 'ok' && read.apps.length > 0 && (
        <ul className="cna-list">
          {read.apps.map((app, i) => (
            <li key={app.grant} className="cna-app">
              <div className="cna-row">
                <span
                  className={`cna-tile${TONES[i % 3] ? ` ${TONES[i % 3]}` : ''}`}
                  aria-hidden="true"
                >
                  {appLetter(app.appName)}
                </span>
                <span className="cna-txt">
                  <b>
                    {app.appName}{' '}
                    {app.mode === 'test' && (
                      <span className="cna-tag">Test</span>
                    )}
                    {app.suspended ? (
                      <span className="cna-tag bad">Suspended by TipMe</span>
                    ) : (
                      !app.reviewed && (
                        <span className="cna-tag">Not reviewed</span>
                      )
                    )}
                  </b>
                  <small>{siteLabel(app.website)}</small>
                  <small>
                    Allowed {day(app.allowedAt)} · Last used{' '}
                    {app.lastUsedAt ? whenUsed(app.lastUsedAt) : 'never'}
                  </small>
                </span>
                <Button
                  variant="secondary"
                  className="cna-danger"
                  onClick={() => {
                    setError('');
                    setDone(null);
                    if (app.suspended) void revoke(app);
                    else setAsking(app.grant);
                  }}
                  disabled={busy}
                >
                  {app.suspended ? 'Remove' : 'Revoke'}
                  <span className="sr-only"> {app.appName}</span>
                </Button>
              </div>
              <Perms app={app} />
              {app.suspended && (
                <p className="tm-hint">
                  TipMe stopped this app. It can’t reach your account. Remove it
                  to clear it from this list.
                </p>
              )}
              {asking === app.grant && (
                <Slip tone="error" title={`Revoke ${app.appName}?`}>
                  It loses access to your account at once, and we tell the app.
                  Tips it already sent you stay yours. To use it again, connect
                  it again from the app.
                  {error && (
                    <span role="alert" className="cna-error">
                      {' '}
                      {error}
                    </span>
                  )}
                  <span className="cna-btns">
                    <Button
                      variant="continue"
                      onClick={() => void revoke(app)}
                      disabled={busy}
                      aria-busy={busy || undefined}
                    >
                      Yes, revoke
                    </Button>
                    <Button
                      variant="quiet"
                      onClick={() => setAsking(null)}
                      disabled={busy}
                    >
                      Cancel
                    </Button>
                  </span>
                </Slip>
              )}
            </li>
          ))}
        </ul>
      )}
      {read.kind === 'ok' && (
        <div className="cna-never">
          <b>What apps can never do</b>
          <p>{APP_NEVER}</p>
        </div>
      )}
    </Card>
  );
}
