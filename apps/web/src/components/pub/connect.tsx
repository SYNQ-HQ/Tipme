'use client';
import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import type { AuthorizeScope } from '@tipme/contracts';
import { useConsent } from '@/app/oauth/authorize/use-consent';
import { CodeField } from '@/components/account/code-field';
import { HeartButton } from '@/components/dashboard-redesign/heart-button';
import { NavIcon } from '@/components/dashboard-poster/nav-icon';
import { consentFeeLine } from '@/lib/developers/app-fee-words';
import {
  APP_NEVER,
  SCOPE_WORDS,
  appLetter,
  appLogoSrc,
  possessive,
  siteLabel,
} from '@/lib/oauth/scope-words';
import { JoinCard } from './join-card';
import { PubConnectStyles } from './pub-connect-styles';
import { PubFace } from './pub-face';
import { PubFrame } from './pub-frame';
import { PubButton, PubNote, pubButton } from './pub-parts';
import { PubQuiet } from './pub-quiet';

// Letting another app into a TipMe account, redesigned (approved on the review board, 25 Dec 2026),
// behind the dashboard_redesign switch. Only the drawing is new: the API's check of the link, what is
// asked for, Allow, Cancel and the emailed code are today's (useConsent). The buttons come after the
// whole list, so nobody allows before reading; the heart keeps away from the decision.

const help = <Link href="/dashboard/help">Get help</Link>;

function Page({ state, children }: { state: string; children: ReactNode }) {
  return (
    <PubFrame tone="lilac" label="connect" foot={help}>
      <PubConnectStyles />
      <div className="pub-flow" data-consent={state}>
        {children}
      </div>
    </PubFrame>
  );
}

/** The app's logo when it has one, else its letter. Its name is always beside it. */
function AppTile({
  name,
  logo,
  alone = false,
}: {
  name: string;
  logo?: string | null;
  alone?: boolean;
}) {
  const src = appLogoSrc(logo);
  return (
    <div
      className={alone ? 'pub-app pub-app--alone' : 'pub-app'}
      aria-hidden="true"
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- a small API-served logo, already 256 px
        <img src={src} alt="" width={64} height={64} />
      ) : (
        appLetter(name)
      )}
    </div>
  );
}

const Home = (
  <Link className={pubButton('go')} href="/">
    Go to TipMe
  </Link>
);

export function ConnectLoading() {
  return (
    <Page state="loading">
      <div
        className="pub-two pub-two--mid"
        role="status"
        aria-label="Loading"
        style={{ width: '100%' }}
      >
        <div className="pub-skel">
          <i />
          <i />
        </div>
        <div className="pub-card pub-skel">
          <i />
          <i />
          <i />
          <i />
        </div>
      </div>
    </Page>
  );
}

export function Connect() {
  const consent = useConsent();
  const { shown, next, read } = consent;
  if (shown.kind === 'loading') return <ConnectLoading />;
  if (shown.kind === 'failed')
    return (
      <Page state="failed">
        <PubQuiet
          title="This didn’t load"
          actions={
            <PubButton kind="go" onClick={read}>
              Try again
            </PubButton>
          }
        >
          TipMe couldn’t check this link just now. Nothing was shared.
        </PubQuiet>
      </Page>
    );
  const { check } = shown;
  switch (check.view) {
    case 'auto':
    case 'again':
      return <ConnectLoading />;
    case 'bad':
      return (
        <Page state="bad">
          <PubQuiet
            title="This link to connect an app isn’t right"
            heart={
              <div className="pub-one__heart">
                <HeartButton mood="wonder" />
              </div>
            }
            after={
              <details className="pub-makers">
                <summary>For the app’s makers</summary>
                <p className="pub-hint">
                  Unknown client_id, or a redirect_uri that isn’t registered.
                  TipMe never sends anyone on from a link like this.
                </p>
              </details>
            }
            actions={Home}
          >
            The app sent you here with a link TipMe doesn’t recognise. Nothing
            was shared. Go back to the app and try again, or tell its makers.
          </PubQuiet>
        </Page>
      );
    case 'suspended':
      return (
        <Page state="suspended">
          <PubQuiet
            title="TipMe has stopped this app"
            heart={<AppTile name={check.app.name} alone />}
            after={
              <p className="pub-lede">
                If it’s already connected to your account, it can’t reach it.
                You can remove it in Settings → Connected apps.
              </p>
            }
            actions={Home}
          >
            {check.app.name} can’t connect to TipMe accounts. Nothing was
            shared.
          </PubQuiet>
        </Page>
      );
    case 'blocked':
      return (
        <Page state="blocked">
          <PubQuiet
            title={`${check.app.name} isn’t open to other accounts yet`}
            heart={
              <AppTile
                name={check.app.name}
                logo={check.app.logoUploadId}
                alone
              />
            }
            after={
              <p className="pub-lede">
                If you trust this app, ask its makers when it will be reviewed.
              </p>
            }
            actions={
              <a className={pubButton('go')} href={check.back}>
                Back to {check.app.name}
              </a>
            }
          >
            TipMe hasn’t reviewed it, so only its makers can connect it. Nothing
            was shared.
          </PubQuiet>
        </Page>
      );
    case 'signin':
      return (
        <PubFrame tone="join" label="connect-sign-in" foot={help}>
          <JoinCard peek="glad">
            <h1>Sign in to TipMe first</h1>
            <p className="pub-lede">
              Then you’ll see exactly what {check.app.name} asks for, and
              choose. Nothing is shared until you press Allow.
            </p>
            <div className="pub-acts">
              <Link
                className={pubButton('go')}
                href={`/sign-in?next=${encodeURIComponent(next)}`}
              >
                Sign in
              </Link>
            </div>
            <p className="pub-switch">
              New to TipMe?{' '}
              <Link className="pub-link" href="/sign-up">
                Make an account
              </Link>
              <br />
              Then open the app’s link again.
            </p>
          </JoinCard>
        </PubFrame>
      );
    default:
      return <Ask consent={consent} check={check} />;
  }
}

type Consent = ReturnType<typeof useConsent>;
type Check = Extract<Consent['shown'], { kind: 'check' }>['check'];

function Ask({
  consent,
  check,
}: {
  consent: Consent;
  check: Extract<Check, { view: 'ask' }>;
}) {
  const { busy, failedDecide, code, decide, signOut } = consent;
  const { app, handle } = check;
  const test = check.mode === 'test';
  const more = check.scopes.some((scope) => scope.status === 'new');
  // The app's fee, first in the card; a raised fee asks again.
  const fee = consentFeeLine(app.name, check.fee, { test });
  const title = more
    ? `${app.name} is asking for one more thing`
    : fee?.isNew
      ? `${app.name} is asking again`
      : `${app.name} wants to connect to your TipMe account${test ? ' in test mode' : ''}`;
  return (
    <Page state="ask">
      <div className="pub-two pub-two--mid">
        <div className="pub-asks">
          <div className="pub-joined" aria-hidden="true">
            <AppTile name={app.name} logo={app.logoUploadId} />
            <i />
            <PubFace name={handle ?? 'You'} size={64} />
          </div>
          <h1>{title}</h1>
          <p>
            <span>
              {siteLabel(app.website)}
              {app.reviewed ? '' : ' (not checked yet)'}
            </span>
            <span className="pub-asks__seen">
              <NavIcon name={app.reviewed ? 'check' : 'info'} />
              {app.reviewed ? 'Reviewed by TipMe' : 'Not yet reviewed by TipMe'}
            </span>
          </p>
          <p>
            <span>
              Signed in
              {handle && (
                <>
                  {' '}
                  as <b>@{handle}</b>
                </>
              )}
            </span>
            <button
              type="button"
              className="pub-link"
              onClick={() => void signOut()}
            >
              Not you?
            </button>
          </p>
        </div>
        <section className="pub-card pub-allow" aria-labelledby="pub-can">
          {test ? (
            <PubNote tone="info" title="Test mode: no real money">
              It sees test tips and test events only, never your real ones.
            </PubNote>
          ) : (
            check.own &&
            !app.reviewed && (
              <PubNote tone="info" title="This is your own app">
                Until TipMe reviews it, only you can connect it live.
              </PubNote>
            )
          )}
          {fee && (
            <div className="pub-fee">
              <b>
                {fee.title}{' '}
                {fee.isNew && (
                  <span className="pub-tag" data-kind="new">
                    New
                  </span>
                )}
              </b>
              <p>{fee.say}</p>
            </div>
          )}
          <h2 id="pub-can">
            {test ? 'In test mode, it will be able to' : 'It will be able to'}
          </h2>
          <Permissions scopes={check.scopes} />
          <p className="pub-never">
            <NavIcon name="x" />
            <span>{APP_NEVER}</span>
          </p>
          {check.liveCode && <LiveCode consent={consent} />}
          {failedDecide && (
            <PubNote tone="bad" title="That didn’t go through">
              Nothing was shared. Try again.
            </PubNote>
          )}
          <div className="pub-choose">
            <PubButton
              kind="go"
              busy={busy === 'allow'}
              disabled={busy !== '' || (check.liveCode && code.length !== 6)}
              onClick={() =>
                void decide('allow', check.liveCode ? code : undefined)
              }
            >
              {busy === 'allow' ? 'Allowing' : 'Allow'}
            </PubButton>
            <PubButton
              busy={busy === 'cancel'}
              disabled={busy !== ''}
              onClick={() => void decide('cancel')}
            >
              Cancel
            </PubButton>
          </div>
          <p className="pub-hint pub-hint--middle">
            You can disconnect it any time in Settings → Connected apps.
          </p>
          <p>
            <a
              className="pub-link"
              href={app.privacyUrl}
              target="_blank"
              rel="noreferrer"
            >
              <span>
                Read {possessive(app.name)} privacy policy
                <span className="sr-only"> (opens in a new tab)</span>
              </span>
            </a>
          </p>
        </section>
      </div>
    </Page>
  );
}

function Permissions({ scopes }: { scopes: AuthorizeScope[] }) {
  return (
    <ul className="pub-can">
      {scopes.map(({ id, status }) => {
        const words = SCOPE_WORDS[id];
        return (
          <li key={id}>
            <NavIcon name={words.private ? 'lock' : 'check'} />
            <span>
              <b>{words.title}</b>{' '}
              {words.private && (
                <span className="pub-tag" data-kind="private">
                  Private
                </span>
              )}{' '}
              {status === 'new' && (
                <span className="pub-tag" data-kind="new">
                  New
                </span>
              )}
              {status === 'had' && (
                <span className="pub-tag">Already allowed</span>
              )}
              <small>{words.detail}</small>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** Their own app into their own live account: the code TipMe emails, as for a live key. */
function LiveCode({ consent }: { consent: Consent }) {
  const { code, setCode, codeSent, codeError, sendCode } = consent;
  // Once a code has gone out its field stays, whatever a second send answers.
  const [sent, setSent] = useState(false);
  if (codeSent === 'sent' && !sent) setSent(true);
  const send = (words: string, className?: string) => (
    <button
      type="button"
      className={className}
      disabled={codeSent === 'sending'}
      onClick={() => void sendCode()}
    >
      {codeSent === 'sending' ? 'Sending' : words}
    </button>
  );
  return (
    <div className="pub-code">
      {sent ? (
        <>
          <CodeField
            id="pub-live-code"
            label="Code from your email"
            value={code}
            onChange={setCode}
            {...(codeError ? { error: codeError } : {})}
          />
          {codeSent === 'sent' && !codeError && (
            <p className="pub-good" role="status">
              Code sent. Check your email.
            </p>
          )}
          {send('Send again', 'pub-link')}
        </>
      ) : (
        <>
          <p className="pub-hint">
            To give an app live access to your own account, enter a code we
            email you.
          </p>
          {send('Email me a code', pubButton())}
          {codeError && (
            <p className="pub-bad" role="alert">
              {codeError}
            </p>
          )}
        </>
      )}
    </div>
  );
}
