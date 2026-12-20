'use client';
import Link from 'next/link';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type {
  AuthorizeAppView,
  AuthorizeCheck,
  AuthorizeScope,
} from '@tipme/contracts';
import { Wordmark } from '@/components/brand';
import { apiFetch } from '@/lib/session-client';
import {
  APP_NEVER,
  SCOPE_WORDS,
  appLetter,
  siteLabel,
} from '@/lib/oauth/scope-words';

// The consent screen (public API step 8, board A6, approved 20 Dec 2026). The page asks the API which
// state to show (GET /v1/oauth/authorize/check with the link's own query) and draws it; Allow and
// Cancel go back through POST …/decide, which checks the link again and answers where to send the
// person. Nothing about the app or the link is trusted from the page: a bad link draws a plain page
// and never sends anyone on (decision 8).

const PATHS = {
  check: 'M5 12.5l4.5 4.5L19 7.5',
  lock: 'M6 11h12v10H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  ext: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
  info: 'M12 8h.01M11 12h1v5h1M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
} as const;

function Icon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg
      className="apc-i"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

function Dots() {
  return (
    <span className="apc-dots" aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}

type Shown =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'check'; check: AuthorizeCheck };

/** The page around every state: the logo only, the state, the footer at the bottom. */
function Frame({ state, children }: { state: string; children: ReactNode }) {
  return (
    <div className="apc" data-consent={state}>
      <div className="apc-w">
        <header className="apc-top">
          <Link href="/" className="apc-logo" aria-label="TipMe home">
            <Wordmark className="apc-mark" label={null} />
          </Link>
        </header>
      </div>
      <main id="main" tabIndex={-1} className="apc-main">
        <div className="apc-w">{children}</div>
      </main>
      <div className="apc-w">
        <footer className="apc-foot">
          <nav aria-label="Footer">
            <Link href="/legal/privacy">Privacy</Link>
            <Link href="/legal/terms">Terms</Link>
            <Link href="/dashboard/help">Get help</Link>
          </nav>
        </footer>
      </div>
    </div>
  );
}

function Tile({ name, tone }: { name: string; tone?: 'k' | 'w' }) {
  return (
    <span className={`apc-tile${tone ? ` ${tone}` : ''}`} aria-hidden="true">
      {appLetter(name)}
    </span>
  );
}

function Who({
  app,
  title,
  chip = 'Connect with TipMe',
}: {
  app: AuthorizeAppView;
  title: string;
  chip?: string;
}) {
  return (
    <div className="apc-who">
      <Tile name={app.name} />
      <span className="apc-chip">{chip}</span>
      <h1 className="apc-h1">{title}</h1>
      <p className="apc-web">
        <Icon name="ext" />
        <span>
          {siteLabel(app.website)}
          {app.reviewed ? '' : ' (not checked yet)'}
        </span>
      </p>
      {app.reviewed ? (
        <span className="apc-rev ok">
          <Icon name="check" />
          Reviewed by TipMe
        </span>
      ) : (
        <span className="apc-rev">
          <Icon name="info" />
          Not yet reviewed by TipMe
        </span>
      )}
    </div>
  );
}

function ScopeList({ scopes }: { scopes: AuthorizeScope[] }) {
  return (
    <ul className="apc-scope">
      {scopes.map(({ id, status }) => {
        const words = SCOPE_WORDS[id];
        return (
          <li
            key={id}
            className={
              [words.private ? 'pv' : '', status === 'had' ? 'had' : '']
                .filter(Boolean)
                .join(' ') || undefined
            }
          >
            <Icon name={words.private ? 'lock' : 'check'} />
            <span>
              <b>
                {words.title}
                {status === 'new' && <span className="apc-new">New</span>}
                {status === 'had' && (
                  <span className="apc-had">Already allowed</span>
                )}
                {words.private && <span className="apc-pv">Private</span>}
              </b>
              {words.detail}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** A stop (bad, blocked, suspended): the poster head alone, and one way on. */
function Stop({
  state,
  tile,
  chip,
  title,
  say,
  fine,
  action,
}: {
  state: string;
  tile?: { name: string; tone?: 'k' | 'w' };
  chip: string;
  title: string;
  say: ReactNode;
  fine?: string;
  action: ReactNode;
}) {
  return (
    <Frame state={state}>
      <section className="apc-stop" aria-labelledby="apc-title">
        {tile && <Tile name={tile.name} tone={tile.tone} />}
        <span className="apc-chip">{chip}</span>
        <h1 id="apc-title" className="apc-h1">
          {title}
        </h1>
        <p className="apc-say">{say}</p>
        {fine && <p className="apc-fine">{fine}</p>}
        <div className="apc-acts">{action}</div>
      </section>
    </Frame>
  );
}

function Loading() {
  return (
    <Frame state="loading">
      <div className="apc-grid" role="status" aria-label="Loading">
        <div className="apc-who" aria-hidden="true">
          <span
            className="apc-sk"
            style={{ height: 64, width: 64, borderRadius: 20 }}
          />
          <span className="apc-sk" style={{ height: 44, width: '80%' }} />
          <span className="apc-sk" style={{ height: 20, width: '40%' }} />
        </div>
        <section className="apc-card" aria-hidden="true">
          <span className="apc-sk" style={{ height: 20, width: '60%' }} />
          <span className="apc-sk" style={{ height: 16, width: '100%' }} />
          <span className="apc-sk" style={{ height: 16, width: '100%' }} />
          <span className="apc-sk" style={{ height: 16, width: '80%' }} />
          <span
            className="apc-sk"
            style={{ height: 58, width: '100%', borderRadius: 999 }}
          />
        </section>
      </div>
    </Frame>
  );
}

/** This exact request, for the sign-in link's `next` (safeNext keeps /oauth/authorize and its query). */
function hereNext(): string {
  return `/oauth/authorize${location.search}`;
}

export function ConsentView() {
  const [shown, setShown] = useState<Shown>({ kind: 'loading' });
  const [busy, setBusy] = useState<'' | 'allow' | 'cancel'>('');
  const [failedDecide, setFailedDecide] = useState(false);
  const [next, setNext] = useState('/oauth/authorize');
  const leaving = useRef(false);

  const go = useCallback((check: AuthorizeCheck) => {
    if (check.view === 'auto' && check.redirect) {
      leaving.current = true;
      location.assign(check.redirect);
      return;
    }
    setShown({ kind: 'check', check });
  }, []);

  const read = useCallback(() => {
    setShown({ kind: 'loading' });
    void apiFetch<AuthorizeCheck>(
      `/v1/oauth/authorize/check${location.search}`,
    ).then((result) => {
      if (result.ok) go(result.data);
      // While Connect with TipMe is off (404) the link can't be used: the plain bad-link page.
      else if (result.status === 404) go({ view: 'bad' });
      else setShown({ kind: 'failed' });
    });
  }, [go]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the request is read after hydration
    setNext(hereNext());
    read();
  }, [read]);

  const decide = async (decision: 'allow' | 'cancel') => {
    setBusy(decision);
    setFailedDecide(false);
    const result = await apiFetch<AuthorizeCheck>(
      '/v1/oauth/authorize/decide',
      {
        method: 'POST',
        body: { query: location.search.replace(/^\?/, ''), decision },
      },
    );
    if (result.ok) {
      go(result.data);
      if (result.data.view !== 'auto' || !result.data.redirect) setBusy('');
      return;
    }
    // Signed out meanwhile: the sign-in state, then back here.
    if (result.status === 401) {
      read();
      setBusy('');
      return;
    }
    setBusy('');
    setFailedDecide(true);
  };

  const signOut = async () => {
    await apiFetch('/v1/auth/sign-out', { method: 'POST', body: {} });
    read();
  };

  if (shown.kind === 'loading') return <Loading />;
  if (shown.kind === 'failed')
    return (
      <Stop
        state="failed"
        chip="Connect with TipMe"
        title="This didn’t load"
        say={
          <>
            TipMe couldn’t check this link just now.{' '}
            <em>Nothing was shared.</em>
          </>
        }
        action={
          <button type="button" className="apc-pill" onClick={read}>
            Try again
          </button>
        }
      />
    );

  const { check } = shown;
  if (check.view === 'auto') return <Loading />;
  if (check.view === 'bad')
    return (
      <Stop
        state="bad"
        chip="Can’t connect"
        title="This link to connect an app isn’t right"
        say={
          <>
            The app sent you here with a link TipMe <em>doesn’t recognise</em>.
            Nothing was shared.
          </>
        }
        fine="If you were connecting an app, go back to it and try again, or tell the app’s makers. (For developers: unknown client_id or a redirect_uri that isn’t registered. TipMe never sends you on from a link like this.)"
        action={
          <Link className="apc-pill" href="/">
            Go to TipMe
          </Link>
        }
      />
    );
  if (check.view === 'suspended')
    return (
      <Stop
        state="suspended"
        tile={{ name: check.app.name, tone: 'w' }}
        chip="Suspended"
        title="TipMe has stopped this app"
        say={
          <>
            {check.app.name} can’t connect to TipMe accounts.{' '}
            <em>Nothing was shared.</em>
          </>
        }
        fine="If it’s already connected to your account, it can’t reach it. You can remove it in Settings → Connected apps."
        action={
          <Link className="apc-pill" href="/">
            Go to TipMe
          </Link>
        }
      />
    );
  if (check.view === 'blocked')
    return (
      <Stop
        state="blocked"
        tile={{ name: check.app.name, tone: 'k' }}
        chip="Not reviewed yet"
        title={`${check.app.name} isn’t open to other accounts yet`}
        say={
          <>
            TipMe hasn’t reviewed it, so only its makers can connect it.{' '}
            <em>Nothing was shared.</em>
          </>
        }
        fine="If you trust this app, ask its makers when it will be reviewed."
        action={
          <a className="apc-pill" href={check.back}>
            Back to {check.app.name}
          </a>
        }
      />
    );

  const app = check.app;
  if (check.view === 'signin')
    return (
      <Frame state="signin">
        <div className="apc-grid">
          <Who
            app={app}
            title={`${app.name} wants to connect to your TipMe account`}
          />
          <section className="apc-card" aria-labelledby="apc-ask">
            <h2 id="apc-ask">Sign in to TipMe first</h2>
            <p className="apc-small">
              Then you’ll see exactly what {app.name} asks for, and choose.
              Nothing is shared until you press Allow.
            </p>
            <div className="apc-btns one">
              <Link
                className="apc-pill"
                href={`/sign-in?next=${encodeURIComponent(next)}`}
              >
                Sign in
              </Link>
            </div>
            <p className="apc-small">
              New to TipMe? <Link href="/sign-up">Make an account</Link>, then
              open the app’s link again.
            </p>
          </section>
        </div>
      </Frame>
    );

  const test = check.mode === 'test';
  const again = check.scopes.some((s) => s.status === 'new');
  const title = again
    ? `${app.name} is asking for one more thing`
    : test
      ? `${app.name} wants to connect to your TipMe account in test mode`
      : `${app.name} wants to connect to your TipMe account`;
  const state =
    busy === 'allow'
      ? 'busy'
      : again
        ? 'again'
        : test
          ? 'test'
          : check.own
            ? 'own'
            : 'ask';
  return (
    <Frame state={state}>
      <div className="apc-grid">
        <Who
          app={app}
          title={title}
          chip={test ? 'Connect with TipMe · Test mode' : 'Connect with TipMe'}
        />
        <section className="apc-card" aria-labelledby="apc-ask">
          <h2 id="apc-ask">
            {test
              ? `In test mode, ${app.name} will be able to:`
              : `${app.name} will be able to:`}
          </h2>
          <ScopeList scopes={check.scopes} />
          <p className="apc-never">
            <Icon name="shield" />
            <span>{APP_NEVER}</span>
          </p>
          {test ? (
            <div className="apc-note">
              <Icon name="info" />
              <span>
                <b>Test mode: no real money.</b>It sees test tips and test
                events only, never your real ones.
              </span>
            </div>
          ) : (
            check.own &&
            !app.reviewed && (
              <div className="apc-note">
                <Icon name="info" />
                <span>
                  <b>This is your own app.</b>Until TipMe reviews it, only you
                  can connect it live.
                </span>
              </div>
            )
          )}
          {failedDecide && (
            <p className="apc-small" role="alert">
              That didn’t go through. Nothing was shared. Try again.
            </p>
          )}
          <div className="apc-btns">
            <button
              type="button"
              className="apc-pill"
              aria-busy={busy === 'allow' || undefined}
              disabled={busy !== ''}
              onClick={() => void decide('allow')}
            >
              {busy === 'allow' && <Dots />}
              {busy === 'allow' ? 'Allowing' : 'Allow'}
            </button>
            <button
              type="button"
              className="apc-pill apc-cancel"
              aria-busy={busy === 'cancel' || undefined}
              disabled={busy !== ''}
              onClick={() => void decide('cancel')}
            >
              Cancel
            </button>
          </div>
          <p className="apc-small">
            {check.handle ? (
              <>
                Signed in as <b>@{check.handle}</b> ·{' '}
              </>
            ) : (
              'Signed in · '
            )}
            <button
              type="button"
              className="apc-link apc-linkbtn"
              onClick={() => void signOut()}
            >
              Not you?
            </button>
            <br />
            You can revoke it any time in Settings → Connected apps. Read{' '}
            {app.name}’s{' '}
            <a href={app.privacyUrl} target="_blank" rel="noreferrer">
              privacy policy
              <span className="apc-sr"> (opens in a new tab)</span>
            </a>
            .
          </p>
        </section>
      </div>
    </Frame>
  );
}
