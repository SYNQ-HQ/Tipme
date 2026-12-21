'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import type { OAuthAppSaved, OAuthAppView } from '@tipme/contracts';
import { AccountContext } from '@/components/account/account-context';
import { developerApi, developerAppsApi } from '@/lib/developers/developer-api';
import { developerHref } from '@/lib/developers/developer-paths';
import { madeOn, refusal } from '@/lib/developers/developer-words';
import {
  blankAppForm,
  bodyOf,
  formErrorsOf,
  formOf,
  markedLine,
  reviewWords,
  type AppForm,
  type AppFormField,
} from '@/lib/developers/app-words';
import { PosterSheet } from '../../poster-sheet';
import { DevelopersFrame } from '../developers-frame';
import {
  Card,
  Choice,
  CopyPill,
  DocLink,
  docs,
  Failed,
  Field,
  Head,
  Icon,
  LoadingCard,
  Pill,
  Reveal,
  Slip,
  useRevealHold,
  useStepFocus,
  Word,
} from '../parts';
import { CodeStep } from '../key-sheets';
import { AppFormBody, LOGO_REFUSED } from './app-form';
import { feeRaisedLine } from '@/lib/developers/app-fee-words';
import { AppEarnings, AppFeeLines } from './app-earnings';
import { AppTile, ReviewTag, scopeCode } from './app-parts';

// A2–A4 (boards approved 20 Dec 2026): one app's page, its tabs Settings, Credentials, Review and
// App earnings (step 9: "Coming later" only), and Make an app (A2 new). A secret shows once, in a
// sheet held open until it is copied (owner, 19 Dec 2026), as API keys' do.

type Secret = { label: string; value: string };

function secretsOf(saved: OAuthAppSaved): Secret[] {
  const out: Secret[] = [];
  if (saved.clientSecret)
    out.push({ label: 'Client secret', value: saved.clientSecret });
  if (saved.webhookSecrets.test)
    out.push({
      label: 'Webhook signing secret, test',
      value: saved.webhookSecrets.test,
    });
  if (saved.webhookSecrets.live)
    out.push({
      label: 'Webhook signing secret, live',
      value: saved.webhookSecrets.live,
    });
  return out;
}

/** The secrets just made, one after another, each held until copied. */
function SecretsSheet({
  secrets,
  onDone,
}: {
  secrets: Secret[];
  onDone: () => void;
}) {
  const [at, setAt] = useState(0);
  const current = secrets[at] ?? null;
  const hold = useRevealHold(current?.value ?? null);
  useStepFocus(current ? `secret-${at}` : null);
  const next = () => {
    if (at + 1 < secrets.length) setAt(at + 1);
    else onDone();
  };
  return (
    <PosterSheet
      open={current !== null}
      onClose={next}
      {...hold.sheet}
      title={
        current?.label === 'Client secret'
          ? 'Your client secret'
          : (current?.label ?? '')
      }
      testId="dpa-secret-sheet"
    >
      {current && (
        <Reveal
          key={current.value}
          label={current.label}
          value={current.value}
          what="secret"
          onDone={next}
          {...hold.reveal}
          after={
            <p className="dpd-hint">
              {current.label === 'Client secret'
                ? 'Keep it on your server, for example in TIPME_CLIENT_SECRET, never in a web page or an app.'
                : 'Check each delivery’s TipMe-Signature with it.'}
            </p>
          }
        />
      )}
    </PosterSheet>
  );
}

const TABS = [
  ['settings', 'Settings'],
  ['credentials', 'Credentials'],
  ['review', 'Review'],
  ['earnings', 'App earnings'],
] as const;
type AppTab = (typeof TABS)[number][0];

/** A refusal the code step shows under its field (the live key gates, fix round 1, I-1). */
const CODE_CODES = new Set(['CODE_INVALID', 'CODE_EXPIRED', 'SIGN_IN_LOCKED']);
const isCodeRefusal = (r: { code: string; fields?: string[] }) =>
  CODE_CODES.has(r.code) ||
  (r.code === 'VALIDATION_FAILED' && Boolean(r.fields?.includes('emailCode')));

/**
 * The emailed code's state (fix round 1, I-1): asked for before a server app's secret is made or
 * rolled, as a live key's is, since one secret works live.
 */
function useAppCode() {
  const email = useContext(AccountContext)?.account?.email ?? null;
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const ask = async (): Promise<string | null> => {
    const r = await developerApi.keyCode();
    if (!r.ok) return refusal(r);
    setCode('');
    setError('');
    setNote('');
    setOpen(true);
    return null;
  };
  const resend = async () => {
    setNote('');
    const r = await developerApi.keyCode();
    setNote(r.ok ? 'We sent a new code.' : refusal(r));
  };
  return {
    email,
    open,
    close: () => setOpen(false),
    code,
    setCode: (next: string) => {
      setCode(next);
      setError('');
    },
    error,
    setError,
    note,
    ask,
    resend,
    /** The code typed, or null with the field marked. */
    ready: (): string | null => {
      if (/^\d{6}$/.test(code)) return code;
      setError('Enter the 6-digit code we emailed you.');
      return null;
    },
  };
}

/**
 * Fix round 2 (N-1 ruling): a picked logo goes up only now, right before the app is made or saved, so an
 * abandoned form leaves nothing behind. The 1-day purge (purgeOAuthLeftovers) only clears uploads
 * whose save then failed. Returns the form with the logo's id, or the field's refusal.
 */
async function uploadPicked(
  form: AppForm,
): Promise<{ form: AppForm } | { error: string }> {
  if (!form.logoFile) return { form };
  const r = await developerAppsApi.uploadLogo(form.logoFile);
  if (!r.ok)
    return {
      error:
        r.code === 'INVALID_IMAGE' || r.code === 'IMAGE_TOO_LARGE'
          ? LOGO_REFUSED
          : refusal(r),
    };
  return { form: { ...form, logoUploadId: r.data.id, logoFile: null } };
}

/** Fix round 2: a live webhook address set or changed takes the emailed code; removing it doesn't. */
const newLiveHook = (form: AppForm, was: string | null) => {
  const next = form.webhookUrlLive.trim();
  return next !== '' && next !== (was ?? '');
};

function tabOf(raw: string | null): AppTab {
  return TABS.some(([id]) => id === raw) ? (raw as AppTab) : 'settings';
}

export function NewAppScreen() {
  return (
    <DevelopersFrame tab="a1" testId="developers-app-new">
      {() => <NewApp />}
    </DevelopersFrame>
  );
}

function NewApp() {
  const router = useRouter();
  const [form, setForm] = useState<AppForm>(blankAppForm());
  const [errors, setErrors] = useState<Partial<Record<AppFormField, string>>>(
    {},
  );
  const [refused, setRefused] = useState('');
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<OAuthAppSaved | null>(null);
  const emailed = useAppCode();
  // The sheet opens on the code field (as the live key sheet does).
  useStepFocus(emailed.open ? 'code' : null);
  const make = async (emailCode?: string) => {
    setBusy(true);
    setRefused('');
    const logo = await uploadPicked(form);
    if ('error' in logo) {
      setBusy(false);
      emailed.close();
      setErrors({ logoUploadId: logo.error });
      return;
    }
    setForm(logo.form);
    const r = await developerAppsApi.make({
      ...bodyOf(logo.form),
      ...(emailCode ? { emailCode } : {}),
    });
    setBusy(false);
    if (r.ok) {
      setErrors({});
      emailed.close();
      const secrets = secretsOf(r.data);
      if (secrets.length) setMade(r.data);
      else router.push(developerHref.app(r.data.app.clientId, 'credentials'));
      return;
    }
    if (emailCode && isCodeRefusal(r)) {
      emailed.setError(
        refusal(r.code === 'VALIDATION_FAILED' ? { code: 'CODE_INVALID' } : r),
      );
      return;
    }
    emailed.close();
    const fields = formErrorsOf(r);
    setErrors(fields);
    if (!Object.keys(fields).length) setRefused(refusal(r));
  };
  // A server app's secret works live, so it is made only with the emailed code (fix round 1, I-1); so is
  // a live webhook address (fix round 2), as it gets connected accounts' live events.
  const gated = form.kind === 'server' || newLiveHook(form, null);
  const submit = async () => {
    if (!gated) return make();
    setBusy(true);
    setRefused('');
    const refused = await emailed.ask();
    setBusy(false);
    if (refused) setRefused(refused);
  };
  const count = Object.keys(errors).length;
  return (
    <>
      <Head
        pre={
          <a className="dpd-back" href={developerHref.apps}>
            <Icon name="back" />
            Apps
          </a>
        }
        chip="Developers"
        hi="Make an app"
        say={
          <>
            You can change all of this later. Only you see it{' '}
            <em>until people connect</em>.
          </>
        }
      />
      <Card label="Make an app">
        <AppFormBody
          form={form}
          setForm={setForm}
          errors={errors}
          making
          top={
            <>
              {count > 0 && (
                <span className="dpd-status bad" role="alert">
                  <Icon name="warn" />
                  {markedLine(count)}
                </span>
              )}
              {refused && (
                <Slip tone="error" alert>
                  {refused}
                </Slip>
              )}
            </>
          }
          submit="Make app"
          busy={busy && !emailed.open}
          onSubmit={() => void submit()}
          onCancel={() => router.push(developerHref.apps)}
        />
      </Card>
      <PosterSheet
        open={emailed.open}
        onClose={emailed.close}
        busy={busy}
        title="Check your email"
        testId="dpa-code-sheet"
      >
        {emailed.open && (
          <CodeStep
            email={emailed.email}
            purpose={form.kind === 'server' ? 'app_make' : 'app_webhook'}
            submit="Make app"
            code={emailed.code}
            setCode={emailed.setCode}
            error={emailed.error}
            note={emailed.note}
            busy={busy}
            onSubmit={() => {
              const code = emailed.ready();
              if (code) void make(code);
            }}
            onResend={() => void emailed.resend()}
          />
        )}
      </PosterSheet>
      {made && (
        <SecretsSheet
          secrets={secretsOf(made)}
          onDone={() =>
            router.push(developerHref.app(made.app.clientId, 'credentials'))
          }
        />
      )}
    </>
  );
}

export function AppScreen({ clientId }: { clientId: string }) {
  return (
    <DevelopersFrame tab="a1" testId="developers-app">
      {() => <AppPage clientId={clientId} />}
    </DevelopersFrame>
  );
}

type Read =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'missing' }
  | { kind: 'ok'; app: OAuthAppView };

function AppPage({ clientId }: { clientId: string }) {
  const tab = tabOf(useSearchParams().get('tab'));
  const [read, setRead] = useState<Read>({ kind: 'loading' });
  const [round, setRound] = useState(0);
  const reload = useCallback(() => setRound((n) => n + 1), []);
  useEffect(() => {
    let live = true;
    void developerAppsApi.read(clientId).then((r) => {
      if (!live) return;
      if (r.ok) setRead({ kind: 'ok', app: r.data });
      else setRead({ kind: r.status === 404 ? 'missing' : 'failed' });
    });
    return () => {
      live = false;
    };
  }, [clientId, round]);
  const back = (
    <a className="dpd-back" href={developerHref.apps}>
      <Icon name="back" />
      Apps
    </a>
  );
  if (read.kind !== 'ok')
    return (
      <>
        <Head pre={back} chip="Developers · App" />
        {read.kind === 'loading' && <LoadingCard label="Loading the app" />}
        {read.kind === 'failed' && (
          <Failed title="The app didn’t load." onRetry={reload} />
        )}
        {read.kind === 'missing' && (
          <Slip tone="unsure" title="There’s no app here.">
            It may have been deleted. Go back to your apps.
          </Slip>
        )}
      </>
    );
  const { app } = read;
  const replace = (next: OAuthAppView) => setRead({ kind: 'ok', app: next });
  return (
    <AppBody
      app={app}
      tab={tab}
      back={back}
      onChange={replace}
      reload={reload}
    />
  );
}

/** Boards F2 and F4: App earnings, or every fee tip by tip (`?view=fees`). */
function EarningsTab({ app, back }: { app: OAuthAppView; back: ReactNode }) {
  const fees = useSearchParams().get('view') === 'fees';
  if (fees)
    return (
      <AppFeeLines
        clientId={app.clientId}
        head={({ say }) => (
          <AppHead
            app={app}
            back={back}
            tab="earnings"
            chip="Developers · App earnings"
            title="Every fee, tip by tip"
            say={say}
          />
        )}
      />
    );
  return (
    <AppEarnings
      clientId={app.clientId}
      appName={app.name}
      head={({ big, say, acts, stamps }) => (
        <AppHead
          app={app}
          back={back}
          tab="earnings"
          chip="Developers · App earnings"
          pre={
            big ? <div className="dpa-rdy dp-rv">Ready to withdraw:</div> : null
          }
          big={big}
          say={say}
          acts={acts}
          stamps={stamps}
        />
      )}
    />
  );
}

function AppHead({
  app,
  back,
  tab,
  big,
  say,
  acts,
  chip,
  title,
  pre,
  stamps,
}: {
  app: OAuthAppView;
  back: ReactNode;
  tab: AppTab;
  big?: ReactNode;
  say?: ReactNode;
  acts?: ReactNode;
  /** Step 9: App earnings' own chip, a title in place of the app's name, and lines above the big. */
  chip?: string;
  title?: string;
  pre?: ReactNode;
  stamps?: ReactNode;
}) {
  return (
    <>
      <Head
        pre={back}
        chip={chip ?? 'Developers · App'}
        hi={
          title ?? (
            <span className="dpa-hi">
              <AppTile name={app.name} logo={app.logoUploadId} />
              <span>{app.name}</span>
            </span>
          )
        }
        big={
          pre || big ? (
            <>
              {pre}
              {big}
            </>
          ) : undefined
        }
        say={say}
        acts={acts}
        stamps={stamps}
        after={
          app.deletedAt ? (
            <div className="dpa-state">
              <span className="dpd-tag">Deleted app</span>
            </div>
          ) : (
            <div className="dpa-state">
              <ReviewTag
                state={app.reviewState}
                changes={app.pendingRevision !== null}
              />
              <span>
                <b>{app.connections.live}</b> live ·{' '}
                <b>{app.connections.test}</b> test connections
              </span>
            </div>
          )
        }
      />
      <nav className="dpd-nav dpa-tabs" aria-label={app.name}>
        {(app.deletedAt ? TABS.filter(([id]) => id === 'earnings') : TABS).map(
          ([id, label]) => (
            <a
              key={id}
              href={developerHref.app(
                app.clientId,
                id === 'settings' ? undefined : id,
              )}
              aria-current={id === tab ? 'page' : undefined}
            >
              {label}
            </a>
          ),
        )}
      </nav>
    </>
  );
}

function AppBody({
  app,
  tab,
  back,
  onChange,
  reload,
}: {
  app: OAuthAppView;
  tab: AppTab;
  back: ReactNode;
  onChange: (app: OAuthAppView) => void;
  reload: () => void;
}) {
  if (tab === 'credentials')
    return <Credentials app={app} back={back} onChange={onChange} />;
  if (tab === 'review')
    return <Review app={app} back={back} onChange={onChange} />;
  // A deleted app still holding money (round 5, N-3) opens only its App earnings.
  if (tab === 'earnings' || app.deletedAt)
    return <EarningsTab app={app} back={back} />;
  return <Settings app={app} back={back} onChange={onChange} reload={reload} />;
}

function Settings({
  app,
  back,
  onChange,
}: {
  app: OAuthAppView;
  back: ReactNode;
  onChange: (app: OAuthAppView) => void;
  reload: () => void;
}) {
  const router = useRouter();
  const [form, setForm] = useState<AppForm>(() => formOf(app));
  const [errors, setErrors] = useState<Partial<Record<AppFormField, string>>>(
    {},
  );
  const [refused, setRefused] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  // F1 "raised": the words for a higher fee, said once after it saves.
  const [raised, setRaised] = useState<string | null>(null);
  const [secrets, setSecrets] = useState<Secret[] | null>(null);
  const emailed = useAppCode();
  useStepFocus(emailed.open ? 'code' : null);
  const save = async (emailCode?: string) => {
    setBusy(true);
    setRefused('');
    setSaved(false);
    const logo = await uploadPicked(form);
    if ('error' in logo) {
      setBusy(false);
      emailed.close();
      setErrors({ logoUploadId: logo.error });
      return;
    }
    setForm(logo.form);
    // An edit never sends the kind (oauthAppUpdateSchema omits it).
    const body: Partial<ReturnType<typeof bodyOf>> & { emailCode?: string } =
      bodyOf(logo.form, app.description);
    delete body.kind;
    if (emailCode) body.emailCode = emailCode;
    const r = await developerAppsApi.update(app.clientId, body);
    setBusy(false);
    if (r.ok) {
      setErrors({});
      emailed.close();
      setRaised(r.data.app.fee ? feeRaisedLine(app.fee, r.data.app.fee) : null);
      onChange(r.data.app);
      setSaved(true);
      const made = secretsOf(r.data);
      if (made.length) setSecrets(made);
      return;
    }
    if (emailCode && isCodeRefusal(r)) {
      emailed.setError(
        refusal(r.code === 'VALIDATION_FAILED' ? { code: 'CODE_INVALID' } : r),
      );
      return;
    }
    emailed.close();
    const fields = formErrorsOf(r);
    setErrors(fields);
    if (!Object.keys(fields).length) setRefused(refusal(r));
  };
  // A new live webhook address gets connected accounts' live events: the emailed code first (fix round 2).
  const submit = async () => {
    if (!newLiveHook(form, app.webhooks.live?.url ?? null)) return save();
    setBusy(true);
    setRefused('');
    setSaved(false);
    const refused = await emailed.ask();
    setBusy(false);
    if (refused) setRefused(refused);
  };
  const count = Object.keys(errors).length;
  const reviewed = app.reviewState === 'reviewed';

  const [deleting, setDeleting] = useState(false);
  const [typed, setTyped] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  useStepFocus(deleting ? 'delete' : null);
  const remove = async () => {
    setDeleteBusy(true);
    setDeleteError('');
    const r = await developerAppsApi.remove(app.clientId, typed);
    setDeleteBusy(false);
    if (r.ok) return router.push(developerHref.apps);
    setDeleteError(
      r.code === 'VALIDATION_FAILED'
        ? 'Type the app’s name exactly as it is.'
        : refusal(r),
    );
  };
  return (
    <>
      <AppHead app={app} back={back} tab="settings" />
      <Card label="Settings">
        <AppFormBody
          form={form}
          setForm={(next) => {
            setForm(next);
            setSaved(false);
          }}
          errors={errors}
          making={false}
          top={
            <>
              {count > 0 && (
                <span className="dpd-status bad" role="alert">
                  <Icon name="warn" />
                  {markedLine(count)}
                </span>
              )}
              {refused && (
                <Slip tone="error" alert>
                  {refused}
                </Slip>
              )}
            </>
          }
          submit="Save changes"
          busy={busy && !emailed.open}
          onSubmit={() => void submit()}
          onCancel={() => {
            setForm(formOf(app));
            setErrors({});
            setSaved(false);
          }}
          after={
            <span className={saved ? 'dpd-status ok' : 'dpd-sr'} role="status">
              {saved && <Icon name="check" />}
              {saved
                ? raised
                  ? raised
                  : reviewed
                    ? 'Saved. Changes to the name, logo, website, sign-in addresses or scopes go to TipMe for review; the reviewed ones keep working until then.'
                    : 'Saved.'
                : ''}
            </span>
          }
        />
      </Card>
      <PosterSheet
        open={emailed.open}
        onClose={emailed.close}
        busy={busy}
        title="Check your email"
        testId="dpa-code-sheet"
      >
        {emailed.open && (
          <CodeStep
            email={emailed.email}
            purpose="app_webhook"
            submit="Save changes"
            code={emailed.code}
            setCode={emailed.setCode}
            error={emailed.error}
            note={emailed.note}
            busy={busy}
            onSubmit={() => {
              const code = emailed.ready();
              if (code) void save(code);
            }}
            onResend={() => void emailed.resend()}
          />
        )}
      </PosterSheet>
      <Card title="Delete this app">
        <p className="dpd-p">
          Every connection ends at once and the app gets
          app.authorization.revoked for each. Its client id never works again.
        </p>
        <div className="dpd-btns">
          <Pill
            tone="danger"
            sm
            onClick={() => {
              setTyped('');
              setDeleteError('');
              setDeleting(true);
            }}
          >
            Delete app…
          </Pill>
        </div>
      </Card>
      <PosterSheet
        open={deleting}
        onClose={() => setDeleting(false)}
        busy={deleteBusy}
        title={`Delete ${app.name}?`}
        testId="dpa-delete-sheet"
      >
        {deleting && (
          <div className="dpd-form">
            <p className="dpd-p">
              {app.connections.live} live and {app.connections.test} test
              connections end at once. People see it gone from Settings →
              Connected apps. This can’t be undone.
            </p>
            <Field
              id="dpa-del"
              label="Type the app’s name to confirm"
              error={deleteError || undefined}
            >
              {(c) => (
                <input
                  {...c}
                  value={typed}
                  autoComplete="off"
                  autoFocus
                  data-step-focus
                  onChange={(e) => setTyped(e.target.value)}
                />
              )}
            </Field>
            <div className="dpd-btns">
              <Pill
                tone="danger"
                busy={deleteBusy}
                disabled={typed !== app.name}
                onClick={() => void remove()}
              >
                Delete app
              </Pill>
              <Pill tone="ghost" onClick={() => setDeleting(false)}>
                Keep it
              </Pill>
            </div>
          </div>
        )}
      </PosterSheet>
      {secrets && (
        <SecretsSheet secrets={secrets} onDone={() => setSecrets(null)} />
      )}
    </>
  );
}

const ADDRESSES = [
  ['Authorize', 'https://usetipme.xyz/oauth/authorize'],
  ['Token', 'https://open.usetipme.xyz/oauth/token'],
  ['Revoke', 'https://open.usetipme.xyz/oauth/revoke'],
] as const;

function Credentials({
  app,
  back,
  onChange,
}: {
  app: OAuthAppView;
  back: ReactNode;
  onChange: (app: OAuthAppView) => void;
}) {
  const [rolling, setRolling] = useState(false);
  const [keepOld, setKeepOld] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [secret, setSecret] = useState<string | null>(null);
  const emailed = useAppCode();
  const hold = useRevealHold(secret);
  useStepFocus(
    secret ? 'secret' : emailed.open ? 'code' : rolling ? 'roll' : null,
  );
  // Every roll needs the emailed code (fix round 1, I-1): the secret works live.
  const ask = async () => {
    setBusy(true);
    setError('');
    const refused = await emailed.ask();
    setBusy(false);
    if (refused) setError(refused);
  };
  const roll = async () => {
    const emailCode = emailed.ready();
    if (!emailCode) return;
    setBusy(true);
    const r = await developerAppsApi.rollSecret(app.clientId, {
      keepOld,
      emailCode,
    });
    setBusy(false);
    if (!r.ok) {
      if (isCodeRefusal(r))
        return emailed.setError(
          refusal(
            r.code === 'VALIDATION_FAILED' ? { code: 'CODE_INVALID' } : r,
          ),
        );
      emailed.close();
      return setError(refusal(r));
    }
    emailed.close();
    onChange(r.data.app);
    setSecret(r.data.clientSecret);
  };
  const close = () => {
    setRolling(false);
    emailed.close();
    setSecret(null);
  };
  return (
    <>
      <AppHead app={app} back={back} tab="credentials" />
      <div className="dpd-grid">
        <div className="dpd-g7">
          <Card title="Client id">
            <div className="dpd-secret dpa-cid">
              <span className="dpd-lab">Client id. Not secret.</span>
              <code>{app.clientId}</code>
              <div className="dpd-btns">
                <CopyPill value={app.clientId} tone="ghost" />
              </div>
            </div>
          </Card>
          <Card title="Client secret">
            {app.kind === 'public' ? (
              <div className="dpa-nosec">
                <Icon name="info" />
                <span>
                  <b>No client secret.</b> This app runs in a browser or on a
                  phone, so a secret couldn’t be kept there. PKCE protects the
                  code instead.
                </span>
              </div>
            ) : (
              <>
                <div className="dpd-row">
                  <span className="dpd-ki" aria-hidden="true">
                    <Icon name="lock" />
                  </span>
                  <span className="dpd-txt">
                    <b>Client secret</b>
                    <small>
                      <code>tm_cs_••••{app.secretLast4 ?? ''}</code>
                      {app.secretMadeAt
                        ? ` · Made ${madeOn(app.secretMadeAt)}`
                        : ''}
                    </small>
                    {app.previousSecretUntil && (
                      <small>
                        The old secret works until{' '}
                        {new Date(app.previousSecretUntil).toLocaleString(
                          'en-GB',
                          {
                            day: 'numeric',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          },
                        )}
                        .
                      </small>
                    )}
                  </span>
                  <div className="dpd-btns">
                    <Pill
                      tone="ghost"
                      sm
                      onClick={() => {
                        setKeepOld(true);
                        setError('');
                        setRolling(true);
                      }}
                    >
                      Roll secret
                    </Pill>
                  </div>
                </div>
                <p className="dpd-hint">
                  TipMe keeps only a fingerprint of it, so it can’t be shown
                  again. Lost it? Roll it.
                </p>
              </>
            )}
          </Card>
        </div>
        <div className="dpd-g5">
          <Card title="Addresses">
            <dl className="dpd-kv">
              {ADDRESSES.map(([label, url]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd className="dpd-url">{url}</dd>
                </div>
              ))}
            </dl>
            <p className="dpd-hint">
              Every app uses PKCE with S256: send code_challenge when you ask,
              code_verifier when you swap the code. Access tokens (tm_oat_…)
              last 1 hour; refresh tokens (tm_ort_…) last 90 days and change
              each time you use one.
            </p>
            <DocLink href={docs.connect}>Read: Connect with TipMe</DocLink>
          </Card>
        </div>
      </div>
      <PosterSheet
        open={rolling}
        onClose={close}
        busy={busy}
        {...hold.sheet}
        title={secret ? 'Your client secret' : 'Roll the client secret'}
        testId="dpa-roll-sheet"
      >
        {rolling && !secret && emailed.open && (
          <CodeStep
            email={emailed.email}
            purpose="app_roll"
            code={emailed.code}
            setCode={emailed.setCode}
            error={emailed.error}
            note={emailed.note}
            busy={busy}
            onSubmit={() => void roll()}
            onResend={() => void emailed.resend()}
          />
        )}
        {rolling && !secret && !emailed.open && (
          <div className="dpd-form">
            <p className="dpd-p">
              You get a new secret, shown once. Then choose what happens to the
              old one.
            </p>
            <fieldset className="dpd-fs">
              <legend>The old secret</legend>
              <Choice
                type="radio"
                name="dpa-roll"
                label="Keep it working for 24 hours"
                small="Time to put the new one on your server. It stops on its own after that."
                checked={keepOld}
                autoFocus
                onChange={(on) => on && setKeepOld(true)}
              />
              <Choice
                type="radio"
                name="dpa-roll"
                label="Stop it now"
                small="Pick this if it may have leaked. Tokens already given out keep working until they run out; refreshing them needs the new secret."
                checked={!keepOld}
                onChange={(on) => on && setKeepOld(false)}
              />
            </fieldset>
            {error && (
              <Slip tone="error" alert>
                {error}
              </Slip>
            )}
            <div className="dpd-btns">
              <Pill tone="p" busy={busy} onClick={() => void ask()}>
                Continue
              </Pill>
              <Pill tone="ghost" onClick={close}>
                Cancel
              </Pill>
            </div>
          </div>
        )}
        {secret && (
          <Reveal
            label="Client secret"
            value={secret}
            what="secret"
            onDone={close}
            {...hold.reveal}
            after={
              <p className="dpd-hint">
                Keep it on your server, for example in TIPME_CLIENT_SECRET,
                never in a web page or an app.
              </p>
            }
          />
        )}
      </PosterSheet>
    </>
  );
}

const CHECKS = (site: string) =>
  [
    [
      'A working privacy policy',
      'It opens and says what you do with TipMe data.',
    ],
    ['Honest scopes', 'Ask only for what the app uses. Say why for messages.'],
    [
      'Your own name and look',
      'Not TipMe, and not another brand you don’t own.',
    ],
    [
      'Sign-in addresses on your website’s domain',
      `${site} and its subdomains. localhost is test-only and isn’t checked.`,
    ],
    [
      'What the app does',
      'A sentence or two in the note, with a link people can try.',
    ],
  ] as const;

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function CheckList({ site }: { site: string }) {
  return (
    <ul className="dpa-check">
      {CHECKS(site).map(([title, line]) => (
        <li key={title}>
          <Icon name="check" />
          <span>
            <b>{title}</b>
            {line}
          </span>
        </li>
      ))}
    </ul>
  );
}

function dayOf(iso: string | null): string {
  return iso ? madeOn(iso) : '';
}

function Review({
  app,
  back,
  onChange,
}: {
  app: OAuthAppView;
  back: ReactNode;
  onChange: (app: OAuthAppView) => void;
}) {
  const [sending, setSending] = useState(false);
  const [note, setNote] = useState(app.reviewNote ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useStepFocus(sending ? 'send' : null);
  const send = async () => {
    setBusy(true);
    setError('');
    const r = await developerAppsApi.sendForReview(app.clientId, {
      note: note.trim(),
    });
    setBusy(false);
    if (!r.ok)
      return setError(
        r.code === 'VALIDATION_FAILED'
          ? 'Write a note of up to 1,000 characters.'
          : refusal(r),
      );
    onChange(r.data);
    setSending(false);
  };
  const words = reviewWords(app);
  const canSend = app.reviewState === 'draft' || app.reviewState === 'rejected';
  const site = hostOf(app.website);
  return (
    <>
      <AppHead
        app={app}
        back={back}
        tab="review"
        big={words.word ? <Word>{words.word}</Word> : undefined}
        say={
          <>
            {words.before}
            <em>{words.em}</em>
            {words.after}
          </>
        }
        acts={
          canSend ? (
            <Pill
              tone="p"
              onClick={() => {
                setError('');
                setSending(true);
              }}
            >
              {app.reviewState === 'rejected'
                ? 'Send again'
                : 'Send for review'}
            </Pill>
          ) : undefined
        }
      />
      {app.reviewState === 'draft' && (
        <div className="dpd-grid">
          <div className="dpd-g7">
            <Card title="What TipMe checks">
              <CheckList site={site} />
            </Card>
          </div>
          <div className="dpd-g5">
            <Card title="Until it’s reviewed">
              <ul className="dpa-check">
                <li>
                  <Icon name="check" />
                  <span>
                    <b>Test mode</b>Any TipMe account can connect it in test
                    mode. Test data only.
                  </span>
                </li>
                <li>
                  <Icon name="check" />
                  <span>
                    <b>Live, your own account</b>You can connect your own
                    account live to try it for real.
                  </span>
                </li>
                <li className="no">
                  <Icon name="warn" />
                  <span>
                    <b>Live, anyone else</b>Others see “This app isn’t open to
                    other accounts yet.”
                  </span>
                </li>
              </ul>
            </Card>
          </div>
        </div>
      )}
      {app.reviewState === 'under' && (
        <Card
          title={app.reviewSentAt ? `Sent ${dayOf(app.reviewSentAt)}` : 'Sent'}
        >
          <dl className="dpd-kv">
            <div>
              <dt>Note to TipMe</dt>
              <dd>{app.reviewNote}</dd>
            </div>
            <div>
              <dt>Scopes</dt>
              <dd>{app.scopes.map(scopeCode)}</dd>
            </div>
            <div>
              <dt>Sign-in addresses</dt>
              <dd>
                {app.redirectUris.map((uri) => (
                  <code key={uri} className="dpd-mono">
                    {uri}
                  </code>
                ))}
              </dd>
            </div>
          </dl>
          <p className="dpd-hint">
            You can keep building in test mode while you wait.
          </p>
        </Card>
      )}
      {app.reviewState === 'rejected' && (
        <>
          <Slip
            tone="error"
            title={`Why TipMe couldn’t approve it${app.reviewedAt ? ` (${dayOf(app.reviewedAt)})` : ''}`}
            actions={
              <a className="dpd-link" href={developerHref.app(app.clientId)}>
                Edit settings
              </a>
            }
          >
            {app.reviewReason
              ? `“${app.reviewReason}”`
              : 'No reason was given.'}
          </Slip>
          <div className="dpd-gap" />
          <Card title="What TipMe checks">
            <CheckList site={site} />
          </Card>
        </>
      )}
      {app.reviewState === 'reviewed' && app.pendingRevision && (
        <>
          <Slip
            tone="waiting"
            title={`Changes waiting for review, sent ${dayOf(app.pendingRevision.sentAt)}`}
          >
            Until TipMe looks at them, people see the reviewed version. If you
            added a scope, people who connected before will be asked again the
            next time your app sends them to TipMe.
          </Slip>
          <div className="dpd-gap" />
        </>
      )}
      {app.reviewState === 'reviewed' &&
        app.rejectedRevision &&
        !app.pendingRevision && (
          <>
            <Slip
              tone="error"
              title={`TipMe didn’t accept your last changes (${dayOf(app.rejectedRevision.decidedAt)})`}
            >
              {app.rejectedRevision.reason
                ? `“${app.rejectedRevision.reason}”`
                : 'No reason was given.'}{' '}
              The reviewed version keeps working.
            </Slip>
            <div className="dpd-gap" />
          </>
        )}
      {app.reviewState === 'reviewed' && (
        <Card
          title={
            app.reviewedAt ? `Reviewed ${dayOf(app.reviewedAt)}` : 'Reviewed'
          }
        >
          <p className="dpd-p">
            {app.pendingRevision
              ? 'The reviewed version keeps working for everyone.'
              : 'Reviewed apps can make 600 calls a minute across all connected accounts. Changes to the name, logo, website, sign-in addresses or scopes go back to review; the reviewed ones keep working meanwhile.'}
          </p>
        </Card>
      )}
      {app.reviewState === 'suspended' && (
        <Slip
          tone="error"
          title={`Suspended${app.suspendedAt ? ` ${dayOf(app.suspendedAt)}` : ''}`}
          actions={
            <Pill tone="k" sm href="/dashboard/help">
              Get help
            </Pill>
          }
        >
          {app.reviewReason ? `“${app.reviewReason}” ` : ''}Every token stopped
          at once and its checkouts can’t be paid. People who connected it see
          it as suspended in Settings.
        </Slip>
      )}
      <PosterSheet
        open={sending}
        onClose={() => setSending(false)}
        busy={busy}
        title={`Send ${app.name} for review`}
        testId="dpa-review-sheet"
      >
        {sending && (
          <div className="dpd-form">
            <p className="dpd-p">
              TipMe staff check it against the list on this page. You can keep
              building in test mode meanwhile.
            </p>
            <Field
              id="dpa-note"
              label="Note to TipMe"
              hint="What the app does, why it needs each scope, and a link to try it. Up to 1,000 characters."
              error={error || undefined}
            >
              {(c) => (
                <textarea
                  {...c}
                  rows={4}
                  maxLength={1000}
                  value={note}
                  autoFocus
                  data-step-focus
                  onChange={(e) => setNote(e.target.value)}
                />
              )}
            </Field>
            <div className="dpd-btns">
              <Pill
                tone="p"
                busy={busy}
                disabled={!note.trim()}
                onClick={() => void send()}
              >
                Send for review
              </Pill>
              <Pill tone="ghost" onClick={() => setSending(false)}>
                Cancel
              </Pill>
            </div>
          </div>
        )}
      </PosterSheet>
    </>
  );
}
