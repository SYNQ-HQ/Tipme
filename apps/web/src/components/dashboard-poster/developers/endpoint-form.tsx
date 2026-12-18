'use client';
import type { FormEvent, ReactNode } from 'react';
import {
  PUBLIC_API_EVENT_TYPES,
  type ApiKeyMode,
  type WebhookEndpointView,
} from '@tipme/contracts';
import { endpointUrlError } from '@/lib/developers/developer-words';
import { Choice, Field, Icon, Pill, Slip } from './parts';

// Board D3's endpoint form (D3.4–D3.6, D3.14): add, and the same form to edit (the board's Edit
// button; owner's call: no key editing, but endpoints change by PATCH since step 5).

const EVENT_WORDS: Record<string, string> = {
  'checkout.paid': 'A checkout was paid.',
  'checkout.expired': 'A checkout was not paid in time.',
  'tip.paid': 'A tip was paid.',
  'tip.refunded': 'A tip was refunded.',
  'tip.reversed': 'A tip was reversed by the card holder.',
  'payout.paid': 'A withdrawal reached the bank.',
  'payout.failed': 'A withdrawal failed.',
};
/** The board's order. */
const EVENTS = [
  'checkout.paid',
  'checkout.expired',
  'tip.paid',
  'tip.refunded',
  'tip.reversed',
  'payout.paid',
  'payout.failed',
].filter((e) => (PUBLIC_API_EVENT_TYPES as readonly string[]).includes(e));

export type EndpointForm = {
  url: string;
  description: string;
  every: boolean;
  events: string[];
};

export const blankEndpoint = (): EndpointForm => ({
  url: '',
  description: '',
  every: true,
  // Choosing starts with the two checkout events ticked (board D3.4).
  events: ['checkout.paid', 'checkout.expired'],
});

export const endpointFormOf = (e: WebhookEndpointView): EndpointForm => {
  const every = e.events.length === 1 && e.events[0] === '*';
  return {
    url: e.url,
    description: e.description ?? '',
    every,
    events: every ? ['checkout.paid', 'checkout.expired'] : e.events,
  };
};

export const endpointBody = (form: EndpointForm) => ({
  url: form.url.trim(),
  events: form.every ? ['*'] : form.events,
  ...(form.description.trim() ? { description: form.description.trim() } : {}),
});

export type EndpointErrors = Partial<
  Record<'url' | 'events' | 'description', string>
>;

/** A refused add or edit, as field errors (board D3.5, D3.6). */
export function endpointErrors(r: {
  code: string;
  fields?: string[];
  reason?: string;
}): EndpointErrors | null {
  if (r.code === 'WEBHOOK_URL_REFUSED')
    return { url: endpointUrlError(r.code, r.reason) };
  if (r.code !== 'VALIDATION_FAILED' || !r.fields?.length) return null;
  const out: EndpointErrors = {};
  if (r.fields.includes('url')) out.url = endpointUrlError(r.code);
  if (r.fields.some((f) => f.startsWith('events')))
    out.events = 'Choose at least one event.';
  if (r.fields.includes('description'))
    out.description = 'Up to 100 characters.';
  return out;
}

export function EndpointFormBody({
  mode,
  form,
  setForm,
  errors,
  top,
  submit,
  disabled = false,
  busy,
  onSubmit,
  onCancel,
}: {
  mode: ApiKeyMode;
  form: EndpointForm;
  setForm: (form: EndpointForm) => void;
  errors: EndpointErrors;
  /** The limit slip or a refusal, above the fields. */
  top?: ReactNode;
  submit: string;
  disabled?: boolean;
  busy: boolean;
  onSubmit: () => void;
  onCancel: () => void;
}) {
  const send = (event: FormEvent) => {
    event.preventDefault();
    if (!disabled) onSubmit();
  };
  const n = Object.keys(errors).length;
  return (
    <form className="dpd-form" noValidate onSubmit={send}>
      {top}
      {n > 0 && (
        <p className="dpd-status bad" role="alert">
          <Icon name="warn" />
          {n === 1
            ? 'Check the field marked below.'
            : `Check the ${n} fields marked below.`}
        </p>
      )}
      {mode === 'test' && (
        <p className="dpd-line">
          <i aria-hidden="true" />
          Test endpoint: it gets test events only.
        </p>
      )}
      <Field
        id="dpd-ep-url"
        label="Address"
        hint="https on the standard port (443), reachable on the public internet. To try it on your computer, use a tunnel that gives you a public https address."
        error={errors.url}
      >
        {(c) => (
          <input
            {...c}
            type="url"
            inputMode="url"
            autoComplete="off"
            value={form.url}
            onChange={(e) => setForm({ ...form, url: e.target.value })}
          />
        )}
      </Field>
      <Field
        id="dpd-ep-desc"
        label="Description (optional)"
        hint="Up to 100 characters."
        error={errors.description}
      >
        {(c) => (
          <input
            {...c}
            value={form.description}
            maxLength={120}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
          />
        )}
      </Field>
      <fieldset className="dpd-fs">
        <legend>Events</legend>
        <Choice
          type="radio"
          name="dpd-ep-every"
          label="Every event"
          small="Includes events TipMe adds later, with no change on your side."
          checked={form.every}
          onChange={() => setForm({ ...form, every: true })}
        />
        <Choice
          type="radio"
          name="dpd-ep-every"
          label="Choose events"
          checked={!form.every}
          onChange={() => setForm({ ...form, every: false })}
        />
        {!form.every && (
          <div className="dpd-scopes dpd-indent">
            {EVENTS.map((event) => (
              <Choice
                key={event}
                type="checkbox"
                name="dpd-ep-event"
                label={<code>{event}</code>}
                small={EVENT_WORDS[event]}
                checked={form.events.includes(event)}
                onChange={(on) =>
                  setForm({
                    ...form,
                    events: on
                      ? EVENTS.filter(
                          (x) => x === event || form.events.includes(x),
                        )
                      : form.events.filter((x) => x !== event),
                  })
                }
              />
            ))}
          </div>
        )}
        {errors.events && (
          <span className="dpd-field">
            <span className="dpd-err">
              <Icon name="warn" />
              {errors.events}
            </span>
          </span>
        )}
      </fieldset>
      <p className="dpd-hint">
        An endpoint gets the events that happen after you add it. We sign each
        one with TipMe-Signature and try again for about 3 days if your server
        doesn’t answer 2xx.
      </p>
      <div className="dpd-btns">
        <Pill tone="p" type="submit" disabled={disabled} busy={busy}>
          {submit}
        </Pill>
        <Pill tone="ghost" onClick={onCancel} disabled={busy}>
          Cancel
        </Pill>
      </div>
    </form>
  );
}

/** Board D3.14 (and the test endpoints' own limit). */
export function EndpointLimitSlip({
  mode,
  held,
  cap,
  plan,
  proCap,
}: {
  mode: ApiKeyMode;
  held: number;
  cap: number;
  plan: string;
  proCap: number;
}) {
  if (mode === 'test')
    return (
      <Slip
        tone="error"
        alert
        title={`You have ${held} test endpoints, the most on any plan.`}
      >
        Delete one to add another. Test endpoints are the same for every plan.
      </Slip>
    );
  const free = plan === 'Free';
  return (
    <Slip
      tone="error"
      alert
      title={
        cap === 1
          ? `${plan} has 1 live endpoint, and you’re using it.`
          : `${plan} has ${cap} live endpoints, and you’re using them all.`
      }
      actions={
        free ? (
          <Pill tone="k" sm href="/dashboard/pro">
            See Pro
          </Pill>
        ) : undefined
      }
    >
      Delete {cap === 1 ? 'it' : 'one'} to add another
      {free ? `, or move to Pro for up to ${proCap}` : ''}. Test endpoints don’t
      count: you can have 5 on any plan.
    </Slip>
  );
}
