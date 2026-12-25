'use client';
import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  PUBLIC_API_SCOPES,
  type OAuthAppSaved,
  type OAuthAppView,
} from '@tipme/contracts';
import { LOGO_REFUSED } from '@/components/dashboard-poster/developers/apps/app-form';
import { useOnline } from '@/components/use-online';
import { formatNaira } from '@/lib/demo-amount';
import {
  feeExample,
  feeRaisedLine,
  feeSettingOfForm,
  type FeeForm,
} from '@/lib/developers/app-fee-words';
import {
  blankAppForm,
  bodyOf,
  formErrorsOf,
  formOf,
  type AppForm,
  type AppFormField,
} from '@/lib/developers/app-words';
import { developerAppsApi } from '@/lib/developers/developer-api';
import { refusal } from '@/lib/developers/developer-words';
import { appLetter, appLogoSrc } from '@/lib/oauth/scope-words';
import { SCOPES } from '@/lib/redesign-developers';
import {
  Choices,
  EmailCodeSheet,
  focusFirstMistake,
  LinesField,
  OnceSheet,
  useEmailCode,
  type Once,
} from './dev-parts';
import { Field, Problem, Words } from './settings-parts';

const LOGO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const LOGO_MAX_BYTES = 5 * 1024 * 1024;

type Errors = Partial<Record<AppFormField, string>>;

/** The app's logo, or its first letter: also when the logo is no longer served. */
export function AppTile({
  name,
  logo,
  picked,
  large,
}: {
  name: string;
  logo: string | null;
  /** A picture chosen but not saved yet. */
  picked?: string | null;
  large?: boolean;
}) {
  const [broken, setBroken] = useState<string | null>(null);
  const served = appLogoSrc(logo);
  const src = picked ?? (served === broken ? null : served);
  return (
    <span className="dr-apptile" data-large={large || undefined} aria-hidden>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- a small API-served logo, already 256 px
        <img
          src={src}
          alt=""
          onError={() => {
            if (!picked) setBroken(src);
          }}
        />
      ) : (
        appLetter(name || '?')
      )}
    </span>
  );
}

/** Every secret an answer made, each shown once, one after the other. */
function secretsOf(saved: OAuthAppSaved): Once[] {
  const { clientSecret, webhookSecrets } = saved;
  const out: Once[] = [];
  if (clientSecret) out.push(clientSecretOnce(clientSecret));
  for (const mode of ['test', 'live'] as const) {
    const value = webhookSecrets[mode];
    if (value)
      out.push({
        title: `Copy your ${mode} signing secret`,
        what: 'secret',
        value,
        after: 'Use it to check a webhook came from TipMe.',
      });
  }
  return out;
}
export const clientSecretOnce = (value: string): Once => ({
  title: 'Copy your client secret',
  what: 'secret',
  value,
  after: 'Keep it on your server, never in a web page or an app.',
});

/**
 * Make an app, or change one: one form, saved with one button. A server app's secret, and a new live
 * webhook address, work with real accounts, so each waits for the code we email.
 */
export function AppSettings({
  app,
  onSaved,
}: {
  /** The app being changed; none when making one. */
  app?: OAuthAppView;
  /** Saved, and every new secret copied. */
  onSaved: (app: OAuthAppView, words: string) => void;
}) {
  const online = useOnline();
  const [form, setForm] = useState<AppForm>(() =>
    app ? formOf(app) : blankAppForm(),
  );
  const [errors, setErrors] = useState<Errors>({});
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [coding, setCoding] = useState(false);
  const [saved, setSaved] = useState<{
    app: OAuthAppView;
    words: string;
    secrets: Once[];
  } | null>(null);
  const [picture, setPicture] = useState<string | null>(null);
  const box = useRef<HTMLFormElement>(null);
  const code = useEmailCode();
  useEffect(
    () => () => {
      if (picture) URL.revokeObjectURL(picture);
    },
    [picture],
  );
  const set = <K extends keyof AppForm>(name: K, value: AppForm[K]) =>
    setForm((was) => ({ ...was, [name]: value }));
  const mark = (found: Errors) => {
    setErrors(found);
    focusFirstMistake(box.current);
  };
  const liveHook = form.webhookUrlLive.trim();
  const needsCode =
    (!app && form.kind === 'server') ||
    (liveHook !== '' && liveHook !== (app?.webhooks.live?.url ?? ''));

  const save = async () => {
    setBusy(true);
    setProblem('');
    // The logo goes up only now, so a form left half done leaves nothing behind.
    let ready = form;
    if (form.logoFile) {
      const logo = await developerAppsApi.uploadLogo(form.logoFile);
      if (!logo.ok) {
        setBusy(false);
        setCoding(false);
        return mark({
          logoUploadId: ['INVALID_IMAGE', 'IMAGE_TOO_LARGE'].includes(logo.code)
            ? LOGO_REFUSED
            : refusal(logo),
        });
      }
      ready = { ...form, logoUploadId: logo.data.id, logoFile: null };
      setForm(ready);
    }
    const emailCode = needsCode ? { emailCode: code.code } : {};
    let result;
    if (app) {
      // The kind is chosen once, when the app is made.
      const { kind: _kind, ...body } = bodyOf(ready, app.description);
      void _kind;
      result = await developerAppsApi.update(app.clientId, {
        ...body,
        ...emailCode,
      });
    } else
      result = await developerAppsApi.make({ ...bodyOf(ready), ...emailCode });
    setBusy(false);
    if (!result.ok) {
      if (coding && code.refused(result)) return;
      setCoding(false);
      const found = formErrorsOf(result);
      if (Object.keys(found).length) return mark(found);
      return setProblem(refusal(result));
    }
    setErrors({});
    setCoding(false);
    const now = result.data.app;
    const raised = app && now.fee ? feeRaisedLine(app.fee, now.fee) : null;
    const secrets = secretsOf(result.data);
    const words =
      raised ??
      (now.pendingRevision
        ? 'Saved. People see the old version until TipMe reviews it.'
        : 'Saved');
    if (secrets.length) setSaved({ app: now, words, secrets });
    else onSaved(now, words);
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (!needsCode) return save();
    setBusy(true);
    setProblem('');
    const failed = await code.ask();
    setBusy(false);
    if (failed) setProblem(failed);
    else setCoding(true);
  };
  const text = (
    name:
      'name' | 'website' | 'privacyUrl' | 'webhookUrlTest' | 'webhookUrlLive',
  ) => ({
    value: form[name],
    error: errors[name],
    autoComplete: 'off',
    onChange: (event: { target: { value: string } }) =>
      set(name, event.target.value),
  });
  const address = {
    type: 'url',
    inputMode: 'url',
    autoCapitalize: 'none',
    placeholder: 'https://',
  } as const;
  const has = form.logoUploadId !== null || Boolean(form.logoFile);
  const extra =
    errors.returnUrls ?? errors.webhookUrlTest ?? errors.webhookUrlLive;
  return (
    <>
      <form
        ref={box}
        className="dr-panel dr-appform"
        noValidate
        onSubmit={(event) => void submit(event)}
      >
        <div className="dr-appform__logo">
          <AppTile
            name={form.name}
            logo={form.logoUploadId}
            picked={form.logoFile ? picture : null}
            large
          />
          <div>
            <label className="dr-btn dr-btn--small">
              <input
                type="file"
                className="sr-only"
                accept={LOGO_TYPES.join()}
                aria-describedby="dr-app-logo"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (!file) return;
                  if (
                    !LOGO_TYPES.includes(file.type) ||
                    file.size > LOGO_MAX_BYTES
                  )
                    return setErrors({ ...errors, logoUploadId: LOGO_REFUSED });
                  setErrors({ ...errors, logoUploadId: undefined });
                  setPicture(URL.createObjectURL(file));
                  set('logoFile', file);
                }}
              />
              {has ? 'Change logo' : 'Add a logo'}
            </label>
            {has && (
              <button
                type="button"
                className="dr-btn dr-btn--quiet dr-btn--small"
                onClick={() =>
                  setForm({ ...form, logoUploadId: null, logoFile: null })
                }
              >
                Remove
              </button>
            )}
          </div>
        </div>
        <Problem id="dr-app-logo" text={errors.logoUploadId} />
        <Field
          label="Name"
          maxLength={40}
          hint="People see it when they connect."
          {...text('name')}
        />
        {!app && (
          <Choices
            legend="What kind?"
            options={[
              {
                id: 'server',
                name: 'It runs on a server',
                small: 'It can keep a secret',
              },
              {
                id: 'public',
                name: 'A phone or browser app',
                small: 'It can’t keep a secret',
              },
            ]}
            chosen={[form.kind]}
            onChange={(kind) => set('kind', kind)}
          />
        )}
        <Field label="Website" {...address} {...text('website')} />
        <Field label="Privacy policy" {...address} {...text('privacyUrl')} />
        <LinesField
          label="Where people go after connecting"
          hint="One address on each line, up to 10. http://localhost works in Test."
          error={errors.redirectUris}
          value={form.redirectUris}
          onChange={(event) => set('redirectUris', event.target.value)}
        />
        <Choices
          legend="It can ask for"
          type="checkbox"
          options={SCOPES.map((scope) => ({ ...scope, code: scope.id }))}
          chosen={form.scopes}
          error={errors.scopes}
          onChange={(id, on) =>
            set(
              'scopes',
              PUBLIC_API_SCOPES.filter((scope) =>
                scope === id ? on : form.scopes.includes(scope),
              ),
            )
          }
        />
        <Fee
          form={form}
          error={errors.fee}
          onChange={(fee) => set('fee', fee)}
        />
        <details className="dr-appform__more" open={extra ? true : undefined}>
          <summary>Payments and webhooks</summary>
          <LinesField
            label="Where people go after paying, if you like"
            hint="One address on each line, up to 10."
            error={errors.returnUrls}
            value={form.returnUrls}
            onChange={(event) => set('returnUrls', event.target.value)}
          />
          <Field
            label="Test webhook, if you like"
            {...address}
            {...text('webhookUrlTest')}
          />
          <Field
            label="Live webhook, if you like"
            hint="It’s told what happens for everyone connected."
            {...address}
            {...text('webhookUrlLive')}
          />
        </details>
        <Problem text={problem} />
        {needsCode && <p className="dr-hint">We’ll email you a code first.</p>}
        <button
          type="submit"
          className="dr-btn dr-btn--purple"
          aria-busy={busy && !coding}
          disabled={!online}
        >
          {app ? 'Save' : 'Make it'}
        </button>
      </form>
      {coding && (
        <EmailCodeSheet
          code={code}
          yes={app ? 'Save' : 'Make it'}
          busy={busy}
          onSubmit={() => void save()}
          onClose={() => setCoding(false)}
        />
      )}
      {saved?.secrets[0] && (
        <OnceSheet
          key={saved.secrets[0].value}
          once={saved.secrets[0]}
          onDone={() => {
            const secrets = saved.secrets.slice(1);
            if (secrets.length) return setSaved({ ...saved, secrets });
            setSaved(null);
            onSaved(saved.app, saved.words);
          }}
        />
      )}
    </>
  );
}

/** The app's own fee on top of each tip. TipMe sets the most it can be, and says so, not how much. */
function Fee({
  form,
  error,
  onChange,
}: {
  form: AppForm;
  error?: string;
  onChange: (fee: FeeForm) => void;
}) {
  const { fee, feesOpen, ownerOnCollect } = form;
  const off = !feesOpen || !ownerOnCollect;
  const setting = feeSettingOfForm(fee);
  const example = off || !setting ? null : feeExample(setting);
  const small = feesOpen ? undefined : 'Not open yet';
  return (
    <>
      <Choices
        legend="Your fee on each tip"
        options={[
          { id: 'none', name: 'None' },
          { id: 'percent', name: 'A percentage', small },
          { id: 'fixed', name: 'A fixed amount', small },
        ]}
        chosen={[fee.kind]}
        disabled={off}
        onChange={(kind) => onChange({ ...fee, kind })}
      />
      {feesOpen && !ownerOnCollect && (
        <p className="dr-hint">
          TipMe has to collect your own tips before you can add a fee.{' '}
          <Link href="/dashboard/help">Ask us to move you</Link>.
        </p>
      )}
      {!off && fee.kind === 'percent' && (
        <Field
          label="Percentage"
          inputMode="decimal"
          autoComplete="off"
          placeholder="2.5"
          hint="TipMe sets the most it can be."
          error={error}
          value={fee.percent}
          onChange={(event) =>
            onChange({ ...fee, percent: event.target.value })
          }
        />
      )}
      {!off && fee.kind === 'fixed' && (
        <Field
          label="Amount in naira"
          inputMode="numeric"
          autoComplete="off"
          hint="On a small tip it’s cut to the most TipMe allows."
          error={error}
          value={fee.naira}
          onChange={(event) => onChange({ ...fee, naira: event.target.value })}
        />
      )}
      {example && (
        <p className="dr-hint">
          <Words
            of={`On a ₦5,000 tip, the supporter pays ${formatNaira(example.paysMinor)}. ${formatNaira(example.feeMinor)} of it is yours, less the cost of the payment.`}
          />
        </p>
      )}
    </>
  );
}
