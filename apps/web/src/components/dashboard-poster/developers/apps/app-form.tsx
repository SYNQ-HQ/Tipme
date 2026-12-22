'use client';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { PUBLIC_API_SCOPES } from '@tipme/contracts';
import type { AppForm, AppFormField } from '@/lib/developers/app-words';
import { SCOPE_WORDS } from '@/lib/oauth/scope-words';
import { Choice, Field, Icon, Pill } from '../parts';
import { AppTile } from './app-parts';
import { AppFeeFields } from './app-fee-fields';

// A2's form (board settingsForm): make or edit an app. The kind is chosen once, when the app is made
// (an edit can't take a server app's secret away). The logo (fix round 1) goes up through the image
// upload path and is re-encoded there; without one, people see the first letter. Since fix round 2 it
// goes up only when the app is saved (uploadPicked), never on pick.

const LOGO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const LOGO_MAX_BYTES = 5 * 1024 * 1024;
export const LOGO_REFUSED = 'Use a JPEG, PNG or WebP picture under 5 MB.';

export function AppFormBody({
  form,
  setForm,
  errors,
  making,
  top,
  submit,
  busy,
  onSubmit,
  onCancel,
  after,
}: {
  form: AppForm;
  setForm: (form: AppForm) => void;
  errors: Partial<Record<AppFormField, string>>;
  /** Making a new app: the kind can be chosen. */
  making: boolean;
  top?: ReactNode;
  submit: string;
  busy: boolean;
  onSubmit: () => void;
  onCancel: () => void;
  after?: ReactNode;
}) {
  const set = <K extends keyof AppForm>(key: K, value: AppForm[K]) =>
    setForm({ ...form, [key]: value });
  const [logoError, setLogoError] = useState('');
  // The picked file is shown from the browser and uploaded on save (fix round 2, N-1 ruling).
  const [picked, setPicked] = useState<{ file: File; url: string } | null>(
    null,
  );
  const file = form.logoFile ?? null;
  const preview = file && picked?.file === file ? picked.url : null;
  // The local address is let go when another file is picked or the form closes.
  useEffect(
    () => () => {
      if (picked) URL.revokeObjectURL(picked.url);
    },
    [picked],
  );
  const pick = (chosen: File | undefined) => {
    if (!chosen) return;
    if (!LOGO_TYPES.includes(chosen.type) || chosen.size > LOGO_MAX_BYTES) {
      setLogoError(LOGO_REFUSED);
      return;
    }
    setLogoError('');
    setPicked({ file: chosen, url: URL.createObjectURL(chosen) });
    set('logoFile', chosen);
  };
  const send = (event: FormEvent) => {
    event.preventDefault();
    onSubmit();
  };
  return (
    <form className="dpd-form dpa-form" onSubmit={send} noValidate>
      {top}
      <Field
        id="dpa-name"
        label="App name"
        hint="Up to 40 characters. People see it on the consent screen. It can’t be TipMe or look like another brand."
        error={errors.name}
      >
        {(c) => (
          <input
            {...c}
            value={form.name}
            maxLength={40}
            autoComplete="off"
            onChange={(e) => set('name', e.target.value)}
          />
        )}
      </Field>
      <div className="dpd-field">
        <span className="dpa-lab" id="dpa-logo">
          Logo
        </span>
        <div className="dpa-logo" aria-labelledby="dpa-logo" role="group">
          <AppTile
            name={form.name || '?'}
            logo={form.logoUploadId}
            preview={preview}
          />
          <span className="dpa-logo-acts">
            <label className="dpd-pill ghost sm dpa-upload">
              <input
                type="file"
                className="dpa-file"
                accept="image/jpeg,image/png,image/webp"
                aria-describedby="dpa-logo-hint"
                onChange={(e) => {
                  pick(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              {form.logoUploadId || file ? 'Change logo' : 'Choose logo'}
            </label>
            {(form.logoUploadId || file) && (
              <Pill
                tone="ghost"
                sm
                onClick={() =>
                  setForm({ ...form, logoUploadId: null, logoFile: null })
                }
              >
                Remove
              </Pill>
            )}
          </span>
          <span className="dpd-fhint" id="dpa-logo-hint">
            Square works best: TipMe makes it 256 × 256. It uploads when you
            save. Without one, people see your app’s first letter.
          </span>
          {(logoError || errors.logoUploadId) && (
            <span className="dpd-err" role="alert">
              <Icon name="warn" />
              {logoError || errors.logoUploadId}
            </span>
          )}
        </div>
      </div>
      {making && (
        <fieldset className="dpd-fs">
          <legend>Kind of app</legend>
          <Choice
            type="radio"
            name="dpa-kind"
            label="Runs on a server"
            small="Gets a client secret to use with the code. Pick this if your code runs where people can’t read it."
            checked={form.kind === 'server'}
            onChange={(on) => on && set('kind', 'server')}
          />
          <Choice
            type="radio"
            name="dpa-kind"
            label="Runs in a browser or on a phone"
            small="No secret: anyone could read it there. The code exchange is protected by PKCE alone."
            checked={form.kind === 'public'}
            onChange={(on) => on && set('kind', 'public')}
          />
        </fieldset>
      )}
      <Field
        id="dpa-web"
        label="Website"
        hint="https only. TipMe checks that your sign-in addresses belong to it during review."
        error={errors.website}
      >
        {(c) => (
          <input
            {...c}
            type="url"
            inputMode="url"
            placeholder="https://"
            value={form.website}
            onChange={(e) => set('website', e.target.value)}
          />
        )}
      </Field>
      <Field
        id="dpa-priv"
        label="Privacy policy"
        hint="People can open it from the consent screen before they allow anything."
        error={errors.privacyUrl}
      >
        {(c) => (
          <input
            {...c}
            type="url"
            inputMode="url"
            placeholder="https://"
            value={form.privacyUrl}
            onChange={(e) => set('privacyUrl', e.target.value)}
          />
        )}
      </Field>
      <Field
        id="dpa-redir"
        label="Where TipMe sends people back (redirect URIs)"
        hint="One per line, up to 10, matched exactly. https only; http://localhost works for test connections only. No # part."
        error={errors.redirectUris}
      >
        {(c) => (
          <textarea
            {...c}
            rows={3}
            value={form.redirectUris}
            onChange={(e) => set('redirectUris', e.target.value)}
          />
        )}
      </Field>
      <Field
        id="dpa-ret"
        label="Checkout return URLs (optional)"
        hint="Where a checkout your app starts may send the supporter after paying. Same rules as above."
        error={errors.returnUrls}
      >
        {(c) => (
          <textarea
            {...c}
            rows={2}
            value={form.returnUrls}
            onChange={(e) => set('returnUrls', e.target.value)}
          />
        )}
      </Field>
      <fieldset className="dpd-fs">
        <legend>What it may ask for (scopes)</legend>
        <div className="dpd-scopes">
          {PUBLIC_API_SCOPES.map((scope) => (
            <Choice
              key={scope}
              type="checkbox"
              name="dpa-scopes"
              label={<code>{scope}</code>}
              small={`${SCOPE_WORDS[scope].title}.${SCOPE_WORDS[scope].private ? ' Private: say why in your review note.' : ''}`}
              checked={form.scopes.includes(scope)}
              onChange={(on) =>
                set(
                  'scopes',
                  on
                    ? PUBLIC_API_SCOPES.filter(
                        (s) => s === scope || form.scopes.includes(s),
                      )
                    : form.scopes.filter((s) => s !== scope),
                )
              }
            />
          ))}
        </div>
        {errors.scopes ? (
          <span className="dpd-err" role="alert">
            <Icon name="warn" />
            {errors.scopes}
          </span>
        ) : (
          <span className="dpd-fhint">
            Ask only for what the app uses. Each one is shown to people, in
            plain words, before they allow it.
          </span>
        )}
      </fieldset>
      <Field
        id="dpa-wt"
        label="Webhook URL, test (optional)"
        hint="Test events for every account connected in test mode. https only."
        error={errors.webhookUrlTest}
      >
        {(c) => (
          <input
            {...c}
            type="url"
            inputMode="url"
            value={form.webhookUrlTest}
            onChange={(e) => set('webhookUrlTest', e.target.value)}
          />
        )}
      </Field>
      <Field
        id="dpa-wl"
        label="Webhook URL, live (optional)"
        hint="Live events for every connected account, with the account’s id in each. Each body holds only what that account allowed. The signing secret shows once after you save."
        error={errors.webhookUrlLive}
      >
        {(c) => (
          <input
            {...c}
            type="url"
            inputMode="url"
            value={form.webhookUrlLive}
            onChange={(e) => set('webhookUrlLive', e.target.value)}
          />
        )}
      </Field>
      <AppFeeFields
        fee={form.fee}
        open={form.feesOpen}
        ownerOnCollect={form.ownerOnCollect}
        error={errors.fee}
        onChange={(fee) => set('fee', fee)}
      />
      <div className="dpd-btns">
        <Pill tone="p" type="submit" busy={busy}>
          {submit}
        </Pill>
        <Pill tone="ghost" onClick={onCancel} disabled={busy}>
          Cancel
        </Pill>
      </div>
      {after}
    </form>
  );
}
