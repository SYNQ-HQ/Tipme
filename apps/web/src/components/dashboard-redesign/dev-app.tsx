'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useState, type FormEvent } from 'react';
import type { OAuthAppView } from '@tipme/contracts';
import { docs } from '@/components/dashboard-poster/developers/parts';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { useOnline } from '@/components/use-online';
import { developerAppsApi } from '@/lib/developers/developer-api';
import { developerHref } from '@/lib/developers/developer-paths';
import { refusal, whenAt } from '@/lib/developers/developer-words';
import { dateOf } from '@/lib/lagos-time';
import { lowerWhen, reviewStep } from '@/lib/redesign-developers';
import { AppEarnings } from './dev-app-earnings';
import { AppSettings, AppTile, clientSecretOnce } from './dev-app-form';
import { ReviewMark } from './dev-apps';
import {
  Choices,
  Copyable,
  EmailCodeSheet,
  Failed,
  LinesField,
  Mark,
  None,
  OnceSheet,
  OpenRow,
  useEmailCode,
  useRead,
  Wait,
  type Once,
} from './dev-parts';
import { DevTabs, RedesignDevelopers, type Dev } from './developers';
import { Field, Main, Problem, Quiet, SetSheet } from './settings-parts';

const TABS = [
  ['settings', 'Settings'],
  ['credentials', 'Credentials'],
  ['review', 'Review'],
  ['earnings', 'Earnings'],
] as const;
type Tab = (typeof TABS)[number][0];

export const DevApp = ({ clientId }: { clientId: string }) => (
  <RedesignDevelopers tab="apps">
    {(dev) => <App dev={dev} clientId={clientId} />}
  </RedesignDevelopers>
);

function App({ dev: { say }, clientId }: { dev: Dev; clientId: string }) {
  const asked = useSearchParams().get('tab');
  const { value, reload, set } = useRead(
    useCallback(() => developerAppsApi.read(clientId), [clientId]),
  );
  const back = (
    <Link className="dr-setback dr-dev__back" href={developerHref.apps}>
      <NavIcon name="chev" />
      Apps
    </Link>
  );
  if (value.kind !== 'ok')
    return (
      <>
        {back}
        {value.kind === 'loading' ? (
          <Wait words="Loading the app" />
        ) : value.status === 404 ? (
          <None
            title="We can’t find this app"
            words="It may have been deleted."
          />
        ) : (
          <Failed what="The app" onRetry={reload} />
        )}
      </>
    );
  const app = value.data;
  // A deleted app is kept only for the money still in it.
  const tabs = app.deletedAt ? TABS.filter(([id]) => id === 'earnings') : TABS;
  const tab: Tab = tabs.find(([id]) => id === asked)?.[0] ?? tabs[0]![0];
  return (
    <>
      {back}
      <div className="dr-dev__app">
        <AppTile name={app.name} logo={app.logoUploadId} />
        <h2 className="dr-dev__name">{app.name}</h2>
        {app.deletedAt ? (
          <Mark tone="plain">Deleted</Mark>
        ) : (
          <ReviewMark of={app} />
        )}
      </div>
      {tabs.length > 1 && (
        <DevTabs
          label={app.name}
          tabs={tabs.map(([id, name]) => ({
            id,
            name,
            href: developerHref.app(
              app.clientId,
              id === 'settings' ? undefined : id,
            ),
          }))}
          now={tab}
        />
      )}
      {tab === 'settings' && (
        <>
          <AppSettings
            key={JSON.stringify(app)}
            app={app}
            onSaved={(now, words) => {
              set(now);
              say(words);
            }}
          />
          <Remove app={app} />
        </>
      )}
      {tab === 'credentials' && <Credentials app={app} onChange={set} />}
      {tab === 'review' && <Review app={app} onChange={set} />}
      {tab === 'earnings' && <AppEarnings clientId={app.clientId} />}
    </>
  );
}

function Remove({ app }: { app: OAuthAppView }) {
  const router = useRouter();
  const online = useOnline();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const { live, test } = app.connections;
  const people = live + test;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (typed !== app.name)
      return setProblem('Type the app’s name exactly as it is.');
    setBusy(true);
    const result = await developerAppsApi.remove(app.clientId, typed);
    setBusy(false);
    if (result.ok) return router.push(developerHref.apps);
    setProblem(refusal(result));
  };
  return (
    <>
      <div className="dr-acts">
        <button
          type="button"
          className="dr-btn dr-btn--ground"
          disabled={!online}
          onClick={() => {
            setTyped('');
            setProblem('');
            setOpen(true);
          }}
        >
          Delete this app
        </button>
      </div>
      {open && (
        <SetSheet
          title={`Delete ${app.name}?`}
          busy={busy}
          onClose={() => setOpen(false)}
        >
          <form noValidate onSubmit={(event) => void submit(event)}>
            <p className="dr-soft">
              {people > 0 &&
                `${people.toLocaleString('en-NG')} ${people === 1 ? 'connection ends' : 'connections end'} at once. `}
              This can’t be undone.
            </p>
            <Field
              label={`Type ${app.name} to delete it`}
              autoComplete="off"
              error={problem}
              value={typed}
              onChange={(event) => {
                setTyped(event.target.value);
                setProblem('');
              }}
            />
            <Main busy={busy}>Delete</Main>
          </form>
          <Quiet disabled={busy} onClick={() => setOpen(false)}>
            Keep it
          </Quiet>
        </SetSheet>
      )}
    </>
  );
}

const ADDRESSES = [
  ['Ask to connect', 'https://usetipme.xyz/oauth/authorize'],
  ['Get a token', 'https://open.usetipme.xyz/oauth/token'],
  ['Stop a token', 'https://open.usetipme.xyz/oauth/revoke'],
] as const;

function Credentials({
  app,
  onChange,
}: {
  app: OAuthAppView;
  onChange: (app: OAuthAppView) => void;
}) {
  const online = useOnline();
  const [step, setStep] = useState<'ask' | 'code' | Once | null>(null);
  const [old, setOld] = useState<'keep' | 'stop'>('keep');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const code = useEmailCode();
  const ask = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setProblem('');
    const failed = await code.ask();
    setBusy(false);
    if (failed) setProblem(failed);
    else setStep('code');
  };
  const roll = async () => {
    setBusy(true);
    const result = await developerAppsApi.rollSecret(app.clientId, {
      keepOld: old === 'keep',
      emailCode: code.code,
    });
    setBusy(false);
    if (!result.ok) {
      if (code.refused(result)) return;
      setProblem(refusal(result));
      return setStep('ask');
    }
    onChange(result.data.app);
    setStep(
      result.data.clientSecret
        ? clientSecretOnce(result.data.clientSecret)
        : null,
    );
  };
  return (
    <>
      <section className="dr-panel">
        <h2>Credentials</h2>
        <p className="dr-soft">The same in Test and Live.</p>
        <p className="dr-field">Client id</p>
        <Copyable text={app.clientId} />
        {app.kind === 'public' ? (
          <p className="dr-soft">
            There’s no client secret: a phone or browser app can’t keep one.
          </p>
        ) : (
          <OpenRow
            title="Client secret"
            disabled={!online}
            onClick={() => {
              setProblem('');
              setStep('ask');
            }}
          >
            {app.secretLast4 ? `••••${app.secretLast4}` : 'None. Make one.'}
            {app.secretMadeAt && `, made on ${dateOf(app.secretMadeAt)}`}
            {app.previousSecretUntil &&
              `. The old one works until ${lowerWhen(whenAt(app.previousSecretUntil))}`}
          </OpenRow>
        )}
      </section>
      <section className="dr-card">
        <h2>Addresses</h2>
        {ADDRESSES.map(([name, address]) => (
          <div key={address} className="dr-dev__copyrow">
            <p>{name}</p>
            <Copyable text={address} />
          </div>
        ))}
        <p className="dr-quiet">
          Every app must use PKCE.{' '}
          <a href={docs.connect} target="_blank" rel="noreferrer">
            How connecting works
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        </p>
      </section>
      {step === 'ask' && (
        <SetSheet
          title="Make a new client secret"
          busy={busy}
          onClose={() => setStep(null)}
        >
          <form noValidate onSubmit={(event) => void ask(event)}>
            <Choices
              legend="Stop the old one"
              options={[
                {
                  id: 'keep',
                  name: 'In 24 hours',
                  small: 'Time to change it on your server',
                },
                {
                  id: 'stop',
                  name: 'Now',
                  small: 'Your app can’t connect anyone until you change it',
                },
              ]}
              chosen={[old]}
              onChange={setOld}
            />
            <Problem text={problem} />
            <p className="dr-hint">We’ll email you a code first.</p>
            <Main busy={busy}>Make a new one</Main>
          </form>
        </SetSheet>
      )}
      {step === 'code' && (
        <EmailCodeSheet
          code={code}
          yes="Make a new one"
          busy={busy}
          onSubmit={() => void roll()}
          onClose={() => setStep(null)}
        />
      )}
      {step !== null && typeof step === 'object' && (
        <OnceSheet once={step} onDone={() => setStep(null)} />
      )}
    </>
  );
}

const Said = ({ by }: { by: string | null }) =>
  by && <blockquote className="dr-dev__said">“{by}”</blockquote>;

function Review({
  app,
  onChange,
}: {
  app: OAuthAppView;
  onChange: (app: OAuthAppView) => void;
}) {
  const step = reviewStep(app);
  if (step === 'draft' || step === 'rejected')
    return (
      <Send
        key={step}
        app={app}
        again={step === 'rejected'}
        onChange={onChange}
      />
    );
  if (step === 'under')
    return (
      <None
        title={`We’re reviewing ${app.name}`}
        words={`${app.reviewSentAt ? `Sent on ${dateOf(app.reviewSentAt)}. ` : ''}We’ll email you. Test works while you wait.`}
      />
    );
  if (step === 'suspended')
    return (
      <section className="dr-panel">
        <h2>TipMe suspended this app</h2>
        <Said by={app.reviewReason} />
        <p className="dr-soft">
          It can’t reach any account, and nobody can pay through it.
        </p>
        <div className="dr-acts">
          <Link className="dr-btn dr-btn--black" href="/dashboard/help">
            Get help
          </Link>
        </div>
      </section>
    );
  if (step === 'changed')
    return (
      <None
        title="We’re reviewing your changes"
        words="People see the old version until then."
      />
    );
  return (
    <>
      {app.rejectedRevision && (
        <section className="dr-panel">
          <h2>Your last changes weren’t approved</h2>
          <Said by={app.rejectedRevision.reason} />
          <p className="dr-soft">People still see the version before them.</p>
        </section>
      )}
      <None
        title="Anyone can connect it"
        words="If you change its name, logo, addresses or what it asks for, we review it again. People see the old version until then."
      />
    </>
  );
}

const NEEDED = [
  ['A privacy policy that opens', 'It says what you do with people’s details.'],
  ['Only what you need', 'If you ask for messages, say why.'],
  ['Your own name and logo', 'Not TipMe’s, or another brand’s.'],
  ['Addresses on your own website', 'http://localhost is only for Test.'],
] as const;

function Send({
  app,
  again,
  onChange,
}: {
  app: OAuthAppView;
  again: boolean;
  onChange: (app: OAuthAppView) => void;
}) {
  const online = useOnline();
  const [note, setNote] = useState(app.reviewNote ?? '');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (note.trim() === '') return setProblem('Tell us what it does.');
    setBusy(true);
    setProblem('');
    const result = await developerAppsApi.sendForReview(app.clientId, {
      note: note.trim(),
    });
    setBusy(false);
    if (result.ok) onChange(result.data);
    else setProblem(refusal(result));
  };
  return (
    <form
      className="dr-panel"
      noValidate
      onSubmit={(event) => void submit(event)}
    >
      <h2>{again ? 'Not approved yet' : 'Ready to send?'}</h2>
      {again && <Said by={app.reviewReason} />}
      <p className="dr-soft">
        Until it’s approved, anyone can connect in Test, and only you in Live.
      </p>
      <p className="dr-field">What we look for</p>
      <ul className="dr-dev__needed">
        {NEEDED.map(([title, small]) => (
          <li key={title}>
            <NavIcon name="check" />
            <span>
              {title}
              <small>{small}</small>
            </span>
          </li>
        ))}
      </ul>
      <LinesField
        label="Tell us what it does"
        hint="With a link we can try."
        rows={4}
        maxLength={1000}
        autoCapitalize="sentences"
        spellCheck
        error={problem}
        value={note}
        onChange={(event) => {
          setNote(event.target.value);
          setProblem('');
        }}
      />
      <button
        type="submit"
        className="dr-btn dr-btn--purple"
        aria-busy={busy}
        disabled={!online}
      >
        {again ? 'Send it again' : 'Send for review'}
      </button>
    </form>
  );
}
