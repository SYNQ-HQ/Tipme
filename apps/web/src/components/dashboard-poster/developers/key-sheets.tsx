'use client';
import { useEffect, useRef, type FormEvent } from 'react';
import {
  PUBLIC_API_SCOPES,
  PUBLISHABLE_SCOPES,
  type ApiKeyRollOld,
  type ApiKeyView,
  type ApiKeyWithSecret,
} from '@tipme/contracts';
import {
  keyFieldErrors,
  maskEmail,
  modeName,
  planName,
  whenAt,
} from '@/lib/developers/developer-words';
import { withKind, type KeyForm } from '@/lib/developers/key-form';
import {
  Choice,
  Field,
  Icon,
  Pill,
  Reveal,
  Slip,
  type useRevealHold,
} from './parts';

// Board D2's sheets: Make a key (D2.4–D2.6), the emailed code (D2.7), the new key shown once (D2.8),
// Roll (D2.10) and the live secret key limit (D2.12). Bodies only: the screen holds the state and
// the calls, and wraps each in the poster sheet.

const SCOPE_WORDS: Record<string, string> = {
  'pages:read': 'Read public tip pages.',
  'checkouts:write': 'Start a checkout for one of your pages.',
  'tips:read': 'Read your tips.',
  'tips.messages:read': 'Read the messages supporters left with your tips.',
  'balance:read': 'Read your balance.',
  'payouts:read': 'Read your withdrawals.',
  'events:read': 'Read your recent events.',
};

export type FieldErrors = ReturnType<typeof keyFieldErrors>;

export type LimitInfo = {
  held: number;
  cap: number;
  full: boolean;
  plan: 'free' | 'pro' | 'business_pro';
  proCap: number;
};

/** Board D2.12, in the Make a key sheet: the stamp counts, and the way round it. */
export function LimitSlip({
  kind,
  limit,
  onOtherKind,
}: {
  kind: 'secret' | 'publishable';
  limit: LimitInfo;
  onOtherKind: () => void;
}) {
  const plural = `live ${kind} key${limit.held === 1 ? '' : 's'}`;
  const other = kind === 'secret' ? 'publishable' : 'secret';
  const own = useRef<HTMLDivElement | null>(null);
  // It can appear in place of the refusal that held focus, once the lists are read again (another
  // tab made a key): focus would fall to the page, so the slip takes it, and as an alert it is
  // read out (review of #545). Never from a control the person is on, such as the Kind choice.
  useEffect(() => {
    const slip = own.current;
    const active = document.activeElement;
    if (
      slip &&
      (!active ||
        active === document.body ||
        !slip.closest('dialog')?.contains(active))
    )
      slip.focus();
  }, []);
  return (
    <Slip
      ref={own}
      tone="error"
      alert
      // Focusable (tabIndex -1), and the sheet's step focus when it steps back to the form.
      stepFocus
      title={`You have ${limit.held} ${plural}, the most on ${planName(limit.plan)}.`}
      actions={
        <>
          {limit.plan === 'free' && (
            <Pill tone="k" sm href="/dashboard/pro">
              See Pro
            </Pill>
          )}
          <Pill tone="ghost" sm onClick={onOtherKind}>
            Make a {other} key
          </Pill>
        </>
      }
    >
      Revoke one you no longer use
      {limit.plan === 'free'
        ? `, or move to Pro for up to ${limit.proCap}`
        : ''}
      . Revoked keys, test keys and {other} keys don’t count.
    </Slip>
  );
}

export function MakeKeyForm({
  form,
  setForm,
  liveOpen,
  errors,
  status,
  limit,
  busy,
  refusal,
  onSubmit,
  onCancel,
}: {
  form: KeyForm;
  setForm: (form: KeyForm) => void;
  liveOpen: boolean;
  errors: FieldErrors;
  /** "Check the 3 fields marked below." */
  status: string;
  limit: LimitInfo | null;
  busy: boolean;
  /** A refusal that isn't a field's (held, too many codes). */
  refusal: string;
  onSubmit: () => void;
  onCancel: () => void;
}) {
  const pk = form.kind === 'publishable';
  const full = form.mode === 'live' && limit?.full === true;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!full) onSubmit();
  };
  return (
    <form className="dpd-form" onSubmit={submit} noValidate>
      {/* Whatever stopped the key takes focus when the sheet steps back from the code (re-review
          N2); with nothing to say, the name does. */}
      {full && limit && (
        <LimitSlip
          kind={form.kind}
          limit={limit}
          onOtherKind={() =>
            setForm(withKind(form, pk ? 'secret' : 'publishable'))
          }
        />
      )}
      {refusal && (
        <Slip tone="error" alert stepFocus={!full}>
          {refusal}
        </Slip>
      )}
      {status && (
        <p className="dpd-status bad" role="alert">
          <Icon name="warn" />
          {status}
        </p>
      )}
      <Field
        id="dpd-key-name"
        label="Name"
        hint="Up to 60 characters. Only you see it."
        error={errors.name}
      >
        {(c) => (
          <input
            {...c}
            data-step-focus={(!full && !refusal) || undefined}
            value={form.name}
            maxLength={60}
            autoComplete="off"
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
        )}
      </Field>
      <fieldset className="dpd-fs">
        <legend>Mode</legend>
        <Choice
          type="radio"
          name="dpd-key-mode"
          label="Test"
          small="Never touches real money. Calls go to test checkouts and the pretend pay page."
          checked={form.mode === 'test'}
          onChange={() => setForm({ ...form, mode: 'test' })}
        />
        <Choice
          type="radio"
          name="dpd-key-mode"
          label="Live"
          small={
            liveOpen
              ? 'Takes real tips on your own pages. We email you a code first.'
              : 'Not open yet.'
          }
          checked={form.mode === 'live'}
          disabled={!liveOpen}
          onChange={() => setForm({ ...form, mode: 'live' })}
        />
      </fieldset>
      <fieldset className="dpd-fs">
        <legend>Kind</legend>
        <Choice
          type="radio"
          name="dpd-key-kind"
          label="Secret key"
          small="For your server. Never put it in a web page or an app."
          checked={!pk}
          onChange={() => setForm(withKind(form, 'secret'))}
        />
        <Choice
          type="radio"
          name="dpd-key-kind"
          label="Publishable key"
          small="For a browser. It can only read a tip page and start a checkout, from the websites you list."
          checked={pk}
          onChange={() => setForm(withKind(form, 'publishable'))}
        />
      </fieldset>
      <fieldset
        className="dpd-fs"
        aria-describedby={errors.scopes ? 'dpd-key-scopes-err' : undefined}
      >
        <legend>What it may do (scopes)</legend>
        <div className="dpd-scopes">
          {PUBLIC_API_SCOPES.map((scope) => {
            const off =
              pk && !(PUBLISHABLE_SCOPES as readonly string[]).includes(scope);
            return (
              <Choice
                key={scope}
                type="checkbox"
                name="dpd-key-scope"
                label={<code>{scope}</code>}
                small={`${SCOPE_WORDS[scope]}${off ? ' Secret keys only.' : ''}`}
                checked={!off && form.scopes.includes(scope)}
                disabled={off}
                onChange={(on) =>
                  setForm({
                    ...form,
                    scopes: on
                      ? PUBLIC_API_SCOPES.filter(
                          (s) => s === scope || form.scopes.includes(s),
                        )
                      : form.scopes.filter((s) => s !== scope),
                  })
                }
              />
            );
          })}
        </div>
        {errors.scopes && (
          <span id="dpd-key-scopes-err" className="dpd-field">
            <span className="dpd-err">
              <Icon name="warn" />
              {errors.scopes}
            </span>
          </span>
        )}
      </fieldset>
      {pk && (
        <Field
          id="dpd-key-origins"
          label="Allowed websites"
          hint="One per line: the start of the address only, like https://shop.example.com (a port is fine, a path isn’t)."
          error={errors.allowedOrigins}
        >
          {(c) => (
            <textarea
              {...c}
              rows={2}
              value={form.origins}
              onChange={(e) => setForm({ ...form, origins: e.target.value })}
            />
          )}
        </Field>
      )}
      <Field
        id="dpd-key-return"
        label="Return URLs (optional)"
        hint="Where a checkout made with this key may send the supporter back to. Up to 10, one per line, matched exactly. https only; http://localhost works on test keys."
        error={errors.returnUrls}
      >
        {(c) => (
          <textarea
            {...c}
            rows={2}
            value={form.returnUrls}
            onChange={(e) => setForm({ ...form, returnUrls: e.target.value })}
          />
        )}
      </Field>
      <div className="dpd-btns">
        <Pill tone="p" type="submit" disabled={full} busy={busy}>
          Make key
        </Pill>
        <Pill tone="ghost" onClick={onCancel}>
          Cancel
        </Pill>
      </div>
    </form>
  );
}

/**
 * Board D2.7: the code emailed before a live key is made or rolled; also before a server app's client
 * secret is made or rolled (step 8, fix round 1, I-1), as one secret works live; and before an app's
 * live webhook address is set or changed (fix round 2), as it gets connected accounts' live events; and
 * before the account's own live webhook is added, moved or given a new secret.
 */
export function CodeStep({
  email,
  purpose,
  code,
  setCode,
  error,
  note,
  busy,
  onSubmit,
  onResend,
  submit,
}: {
  email: string | null;
  purpose:
    'make' | 'roll' | 'app_make' | 'app_roll' | 'app_webhook' | 'webhook';
  /** The button's words when the purpose's own don't fit (an app's Settings: "Save changes"). */
  submit?: string;
  code: string;
  setCode: (code: string) => void;
  error: string;
  /** "We sent a new code." or a refusal of the resend. */
  note: string;
  busy: boolean;
  onSubmit: () => void;
  onResend: () => void;
}) {
  return (
    <form
      className="dpd-form"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <p className="dpd-p">
        {purpose === 'app_make' || purpose === 'app_roll'
          ? 'A client secret works with real tips on live accounts, so we emailed a code to '
          : purpose === 'app_webhook'
            ? 'A live webhook address gets your connected accounts’ live events, so we emailed a code to '
            : purpose === 'webhook'
              ? 'A live webhook gets news of your real tips, so we emailed a code to '
              : 'Live keys can take real tips, so we emailed a code to '}
        <b>{maskEmail(email)}</b>. It’s the same check as changing where your
        money goes.
      </p>
      <Field
        id="dpd-key-code"
        label="Code"
        hint="Didn’t get it? Check spam, or send a new code."
        error={error}
      >
        {(c) => (
          <input
            {...c}
            value={code}
            inputMode="numeric"
            // The sheet's new step: focus goes to the code (fix round 1, I2).
            autoFocus
            data-step-focus
            autoComplete="one-time-code"
            maxLength={6}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
          />
        )}
      </Field>
      <p className="dpd-status" role="status">
        {note}
      </p>
      <div className="dpd-btns">
        <Pill tone="p" type="submit" busy={busy}>
          {submit ??
            (purpose === 'make'
              ? 'Make live key'
              : purpose === 'app_make'
                ? 'Make app'
                : 'Continue')}
        </Pill>
        <Pill tone="ghost" onClick={onResend} disabled={busy}>
          Send a new code
        </Pill>
      </div>
    </form>
  );
}

/** Board D2.8 (and after a roll): the whole key, this once. */
export function KeyReveal({
  made,
  previous,
  onDone,
  hold,
}: {
  made: ApiKeyWithSecret;
  previous?: ApiKeyView;
  onDone: () => void;
  /** useRevealHold's `reveal`: held until copied, asking on Escape or the backdrop. */
  hold?: ReturnType<typeof useRevealHold>['reveal'];
}) {
  const kind = made.kind === 'secret' ? 'Secret' : 'Publishable';
  return (
    <>
      <p className="dpd-p">
        <b>{made.name}</b> · {modeName(made.mode)} · {kind}
      </p>
      <Reveal
        label={`${modeName(made.mode)} ${made.kind} key`}
        value={made.key}
        what="key"
        onDone={onDone}
        {...hold}
        after={
          <>
            {made.kind === 'secret' && (
              <p className="dpd-hint">
                Keep it in an environment variable on your server, such as
                TIPME_SECRET_KEY, never in your code.
              </p>
            )}
            {previous?.status === 'expiring' && previous.expiresAt && (
              <p className="dpd-hint">
                Your old key keeps working until {whenAt(previous.expiresAt)}.
              </p>
            )}
          </>
        }
      />
    </>
  );
}

/** Board D2.10. */
export function RollForm({
  old,
  setOld,
  refusal,
  busy,
  onSubmit,
  onCancel,
}: {
  old: ApiKeyRollOld;
  setOld: (old: ApiKeyRollOld) => void;
  refusal: string;
  busy: boolean;
  onSubmit: () => void;
  onCancel: () => void;
}) {
  return (
    <form
      className="dpd-form"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <p className="dpd-p">
        You get a new key with the same name and scopes, shown once. Then choose
        what happens to the old one.
      </p>
      {refusal && (
        <Slip tone="error" alert>
          {refusal}
        </Slip>
      )}
      <fieldset className="dpd-fs">
        <legend>The old key</legend>
        <Choice
          autoFocus
          type="radio"
          name="dpd-roll"
          label="Keep it working for 24 hours"
          small="Time to put the new key on your server. It stops on its own after that."
          checked={old === 'keep_24h'}
          onChange={() => setOld('keep_24h')}
        />
        <Choice
          type="radio"
          name="dpd-roll"
          label="Stop it now"
          small="Pick this if the key may have leaked."
          checked={old === 'stop_now'}
          onChange={() => setOld('stop_now')}
        />
      </fieldset>
      <div className="dpd-btns">
        <Pill tone="p" type="submit" busy={busy}>
          Roll key
        </Pill>
        <Pill tone="ghost" onClick={onCancel} disabled={busy}>
          Cancel
        </Pill>
      </div>
    </form>
  );
}

/** "Check the 3 fields marked below." */
export const fieldsStatus = (errors: FieldErrors) => {
  const n = Object.keys(errors).length;
  if (n === 0) return '';
  return n === 1
    ? 'Check the field marked below.'
    : `Check the ${n} fields marked below.`;
};
