import { useState } from 'react';
import type {
  ApiKeyMode,
  DeveloperUsage,
  WebhookEndpointView,
} from '@tipme/contracts';
import {
  endpointErrors,
  type EndpointErrors,
} from '@/components/dashboard-poster/developers/endpoint-form';
import { docs } from '@/components/dashboard-poster/developers/parts';
import { useEmailCode } from '@/components/dashboard-redesign/dev-parts';
import { developerApi } from '@/lib/developers/developer-api';
import { planName, refusal, whenAt } from '@/lib/developers/developer-words';
import {
  blankEndpoint,
  endpointFormOf,
  type EndpointForm,
} from '@/lib/developers/endpoint-data';
import { EVENTS, lowerWhen } from '@/lib/redesign-developers';
import type { SessionResult } from '@/lib/session-client';
import { useRun } from '~/business/sheets';
import type { Once } from './once';

/** A webhook's new signing secret, shown this once. */
export const signingOnce = (value: string, until?: string | null): Once => ({
  title: 'Copy your signing secret',
  what: 'secret',
  value,
  after: `Use it to check a message came from TipMe.${
    until ? ` The old one works until ${lowerWhen(whenAt(until))}.` : ''
  }`,
  guide: { label: 'How to check', href: docs.webhooks },
});

/** There is no read for one webhook: it is looked for in the lists of the open modes. */
export async function findHook(
  id: string,
  modes: Record<ApiKeyMode, boolean>,
): Promise<SessionResult<WebhookEndpointView>> {
  const reads = await Promise.all(
    (['test', 'live'] as const)
      .filter((mode) => modes[mode])
      .map((mode) => developerApi.endpoints(mode)),
  );
  for (const read of reads) {
    const hook = read.ok && read.data.find((one) => one.id === id);
    if (hook) return { ok: true, status: 200, data: hook };
  }
  for (const read of reads) if (!read.ok) return read;
  return { ok: false, status: 404, code: 'GONE' };
}

/** A new signing secret; a live one takes the emailed code. `onMade`: with the webhook as it now is. */
export async function rollSigning(
  id: string,
  emailCode?: string,
): Promise<
  | { once: Once; now: WebhookEndpointView }
  | Extract<SessionResult<never>, { ok: false }>
> {
  const result = await developerApi.rollSecret(id, emailCode);
  if (!result.ok) return result;
  const { secret, ...now } = result.data;
  return { once: signingOnce(secret, now.previousSecretUntil), now };
}

/** Adding a webhook, or changing one, without its drawing; a live one's address takes the emailed code. */
export function useHookForm({
  mode,
  of,
  held = 0,
  usage = null,
  send,
  onWrong,
}: {
  mode: ApiKeyMode;
  /** The one being changed. */
  of?: WebhookEndpointView;
  held?: number;
  usage?: DeveloperUsage | null;
  /** `emailCode`: what a live one's address needs. */
  send: (
    form: EndpointForm,
    emailCode?: string,
  ) => Promise<SessionResult<unknown>>;
  /** Something is wrong with the address: it is put in hand. */
  onWrong: () => void;
}) {
  const [form, setForm] = useState<EndpointForm>(() =>
    of ? endpointFormOf(of) : blankEndpoint(),
  );
  const [errors, setErrors] = useState<EndpointErrors>({});
  const { busy, problem, go } = useRun();
  const code = useEmailCode();
  const [coding, setCoding] = useState(false);
  const cap =
    usage &&
    (mode === 'live'
      ? usage.plans[usage.plan].webhook_endpoints
      : usage.testWebhookEndpoints);
  const full = !of && cap !== null && held >= cap;
  const pro = full && mode === 'live' && usage?.plan === 'free';
  const submit = async () => {
    if (form.url.trim() === '') {
      setErrors({ url: 'Type the address on your server.' });
      return onWrong();
    }
    if (!form.every && form.events.length === 0)
      return setErrors({ events: 'Choose at least one.' });
    if (mode === 'live' && form.url.trim() !== of?.url) {
      const failed = await code.ask();
      setErrors({});
      if (!failed) setCoding(true);
      return failed;
    }
    return finish();
  };
  const finish = async (emailCode?: string) => {
    const result = await send(form, emailCode);
    if (result.ok) return;
    if (emailCode && code.refused(result)) return;
    setCoding(false);
    const found = endpointErrors(result);
    setErrors(found ?? {});
    if (!found || Object.keys(found).length === 0) return refusal(result);
    if (found.url) onWrong();
  };
  return {
    form,
    errors,
    busy,
    problem,
    code,
    coding,
    uncode: () => setCoding(false),
    set: (patch: Partial<EndpointForm>) => setForm({ ...form, ...patch }),
    setEvent: (id: (typeof EVENTS)[number]['id'], on: boolean) =>
      setForm({
        ...form,
        events: EVENTS.map((event) => event.id).filter((event) =>
          event === id ? on : form.events.includes(event),
        ),
      }),
    /** No room for another: said, and why. */
    full: full
      ? {
          title: `You’re using ${cap === 1 ? 'your' : 'all'} ${cap} ${mode} ${
            cap === 1 ? 'webhook' : 'webhooks'
          }${mode === 'live' && usage ? ` on ${planName(usage.plan)}` : ''}.`,
          body: `Delete one to add another${
            pro
              ? `, or get up to ${usage.plans.pro.webhook_endpoints} on Pro`
              : ''
          }.`,
          pro,
        }
      : null,
    submit: () => void go(submit),
    finish: () => void go(() => finish(code.code)),
  };
}
