'use client';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import type {
  ApiKeyMode,
  DeveloperUsage,
  WebhookDeliveryView,
  WebhookEndpointView,
} from '@tipme/contracts';
import { docs } from '@/components/dashboard-poster/developers/parts';
import {
  endpointErrors,
  type EndpointErrors,
} from '@/components/dashboard-poster/developers/endpoint-form';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { useOnline } from '@/components/use-online';
import { developerApi } from '@/lib/developers/developer-api';
import { developerHref } from '@/lib/developers/developer-paths';
import {
  hostPath,
  offSince,
  planName,
  refusal,
  triesOf,
  whenAt,
} from '@/lib/developers/developer-words';
import {
  blankEndpoint,
  endpointBody,
  endpointFormOf,
  type EndpointForm,
} from '@/lib/developers/endpoint-data';
import {
  answerWords,
  EVENTS,
  lowerWhen,
  toldAbout,
} from '@/lib/redesign-developers';
import type { SessionResult } from '@/lib/session-client';
import { Ask } from './business-parts';
import {
  Choices,
  Copyable,
  EmailCodeSheet,
  Failed,
  focusFirstMistake,
  Mark,
  None,
  OnceSheet,
  OpenRow,
  useEmailCode,
  useRead,
  Wait,
  type Once,
} from './dev-parts';
import { RedesignDevelopers, type Dev } from './developers';
import { Pair, Tag } from './parts';
import { Field, Main, Problem, SetSheet, Switch } from './settings-parts';

export function DevHooks() {
  const id = useSearchParams().get('id');
  const router = useRouter();
  return (
    <RedesignDevelopers
      tab="hooks"
      // One webhook is on: choosing a mode goes to that mode's list.
      onMode={id ? () => router.push(developerHref.webhooks) : undefined}
    >
      {(dev) =>
        id ? (
          <OneHook key={id} dev={dev} id={id} />
        ) : (
          <Hooks key={dev.mode} dev={dev} />
        )
      }
    </RedesignDevelopers>
  );
}

const State = ({ of }: { of: WebhookEndpointView }) =>
  of.disabledReason ? (
    <Tag tone="bad">Turned off by TipMe</Tag>
  ) : of.enabled ? (
    <Tag tone="good">On</Tag>
  ) : (
    <Mark tone="plain">Off</Mark>
  );

const newSecret = (value: string, until?: string | null): Once => ({
  title: 'Copy your signing secret',
  what: 'secret',
  value,
  after: (
    <>
      Use it to check a message came from TipMe.{' '}
      {until && `The old one works until ${lowerWhen(whenAt(until))}. `}
      <a href={docs.webhooks} target="_blank" rel="noreferrer">
        How to check
        <span className="sr-only"> (opens in a new tab)</span>
      </a>
    </>
  ),
});

function Hooks({ dev }: { dev: Dev }) {
  const { mode, setMode, overview } = dev;
  const router = useRouter();
  const pathname = usePathname();
  const online = useOnline();
  const asked = useSearchParams().get('add');
  const { value, reload } = useRead(
    useCallback(() => developerApi.endpoints(mode), [mode]),
  );
  const usage = useRead(useCallback(() => developerApi.usage(mode), [mode]));
  const [sheet, setSheet] = useState<'add' | Once | null>(null);
  // Start's button leads here with ?add=: that mode, and its sheet, once.
  useEffect(() => {
    if (asked !== 'test' && asked !== 'live') return;
    if (asked !== mode && overview.modes[asked]) return setMode(asked);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a link's one-time request, then dropped from the address
    if (asked === mode) setSheet('add');
    router.replace(pathname);
  }, [asked, mode, overview.modes, pathname, router, setMode]);

  if (value.kind === 'loading') return <Wait words="Loading your webhooks" />;
  if (value.kind === 'failed')
    return <Failed what="Your webhooks" onRetry={reload} />;
  const list = value.data;
  return (
    <>
      {mode === 'live' && !overview.steps.liveKey && (
        <div className="dr-slip dr-dev__slip" role="status">
          <b>Make a live key first.</b>
          Live webhooks are only sent while you have one.
          <div className="dr-acts">
            <Link
              className="dr-btn dr-btn--black dr-btn--small"
              href={`${developerHref.keys}?make=live`}
            >
              Make a live key
            </Link>
          </div>
        </div>
      )}
      <div className="dr-dev__top">
        <button
          type="button"
          className="dr-btn dr-btn--white"
          disabled={!online}
          onClick={() => setSheet('add')}
        >
          <NavIcon name="plus" />
          Add a webhook
        </button>
      </div>
      {list.length === 0 ? (
        <None
          title={`No ${mode} webhooks yet`}
          words="TipMe tells your server when a tip arrives."
        />
      ) : (
        <section
          className="dr-panel dr-setlist"
          aria-label={mode === 'live' ? 'Live webhooks' : 'Test webhooks'}
        >
          {list.map((hook) => (
            <Link
              key={hook.id}
              className="dr-row dr-row--go"
              href={developerHref.endpoint(hook.id)}
            >
              <span className="dr-row__words">
                <b>{hook.description || hostPath(hook.url)}</b>
                {hook.description && <small>{hostPath(hook.url)}</small>}
              </span>
              <State of={hook} />
              <NavIcon name="chev" />
            </Link>
          ))}
        </section>
      )}
      {sheet === 'add' && (
        <HookForm
          mode={mode}
          held={list.length}
          usage={usage.value.kind === 'ok' ? usage.value.data : null}
          onClose={() => setSheet(null)}
          send={async (form, emailCode) => {
            const result = await developerApi.addEndpoint({
              mode,
              ...endpointBody(form),
              ...(emailCode ? { emailCode } : {}),
            });
            if (result.ok) {
              setSheet(newSecret(result.data.secret));
              void reload();
            } else if (result.code === 'WEBHOOK_ENDPOINT_LIMIT') void reload();
            return result;
          }}
        />
      )}
      {sheet && sheet !== 'add' && (
        <OnceSheet once={sheet} onDone={() => setSheet(null)} />
      )}
    </>
  );
}

/** Add a webhook, or change one: the address, what it's for, and what it's told about. */
function HookForm({
  mode,
  of,
  held = 0,
  usage = null,
  send,
  onClose,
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
  onClose: () => void;
}) {
  const [form, setForm] = useState<EndpointForm>(() =>
    of ? endpointFormOf(of) : blankEndpoint(),
  );
  const [errors, setErrors] = useState<EndpointErrors>({});
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const code = useEmailCode();
  const [coding, setCoding] = useState(false);
  const box = useRef<HTMLFormElement>(null);
  const cap =
    usage &&
    (mode === 'live'
      ? usage.plans[usage.plan].webhook_endpoints
      : usage.testWebhookEndpoints);
  const full = !of && cap !== null && held >= cap;
  const upsell = full && mode === 'live' && usage?.plan === 'free';
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || full) return;
    setProblem('');
    if (form.url.trim() === '') {
      setErrors({ url: 'Type the address on your server.' });
      return focusFirstMistake(box.current);
    }
    if (!form.every && form.events.length === 0) {
      setErrors({ events: 'Choose at least one.' });
      return focusFirstMistake(box.current);
    }
    if (mode === 'live' && form.url.trim() !== of?.url) {
      setBusy(true);
      const failed = await code.ask();
      setBusy(false);
      setErrors({});
      if (failed) setProblem(failed);
      else setCoding(true);
      return;
    }
    await finish();
  };
  const finish = async (emailCode?: string) => {
    setBusy(true);
    const result = await send(form, emailCode);
    setBusy(false);
    if (result.ok) return;
    if (emailCode && code.refused(result)) return;
    setCoding(false);
    const found = endpointErrors(result);
    setErrors(found ?? {});
    if (found && Object.keys(found).length) focusFirstMistake(box.current);
    else setProblem(refusal(result));
  };
  if (coding)
    return (
      <EmailCodeSheet
        code={code}
        yes={of ? 'Save' : 'Add it'}
        busy={busy}
        onSubmit={() => void finish(code.code)}
        onClose={onClose}
      />
    );
  return (
    <SetSheet
      title={of ? 'Change this webhook' : `Add a ${mode} webhook`}
      busy={busy}
      onClose={onClose}
    >
      <form ref={box} noValidate onSubmit={(event) => void submit(event)}>
        {full && (
          <div className="dr-slip" role="status">
            <b>
              You’re using {cap === 1 ? 'your' : 'all'} {cap} {mode}{' '}
              {cap === 1 ? 'webhook' : 'webhooks'}
              {mode === 'live' && usage && ` on ${planName(usage.plan)}`}.
            </b>
            Delete one to add another
            {upsell &&
              `, or get up to ${usage.plans.pro.webhook_endpoints} on Pro`}
            .
            {upsell && (
              <div className="dr-acts">
                <Link
                  className="dr-btn dr-btn--white dr-btn--small"
                  href="/dashboard/pro"
                >
                  See Pro
                </Link>
              </div>
            )}
          </div>
        )}
        <Field
          label="Address"
          type="url"
          inputMode="url"
          autoCapitalize="none"
          autoComplete="off"
          placeholder="https://"
          hint="An https address anyone can reach. To try it on your computer, use a tunnel."
          error={errors.url}
          value={form.url}
          onChange={(event) => setForm({ ...form, url: event.target.value })}
        />
        <Field
          label="What it’s for, if you like"
          maxLength={100}
          autoComplete="off"
          error={errors.description}
          value={form.description}
          onChange={(event) =>
            setForm({ ...form, description: event.target.value })
          }
        />
        <Choices
          legend="Tell it about"
          options={[
            {
              id: 'every',
              name: 'Everything',
              small: 'And anything TipMe adds later',
            },
            { id: 'some', name: 'Only what I choose' },
          ]}
          chosen={[form.every ? 'every' : 'some']}
          onChange={(id) => setForm({ ...form, every: id === 'every' })}
        />
        {!form.every && (
          <Choices
            legend="Choose"
            type="checkbox"
            options={EVENTS.map((event) => ({ ...event, code: event.id }))}
            chosen={form.events}
            error={errors.events}
            onChange={(id, on) =>
              setForm({
                ...form,
                events: EVENTS.map((event) => event.id).filter((event) =>
                  event === id ? on : form.events.includes(event),
                ),
              })
            }
          />
        )}
        <Problem text={problem} />
        <Main busy={busy} disabled={full}>
          {of ? 'Save' : 'Add it'}
        </Main>
      </form>
    </SetSheet>
  );
}

/** There is no read for one webhook: it is looked for in the lists of the open modes. */
async function findHook(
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
  return (reads.find((read) => !read.ok) ?? {
    ok: false,
    status: 404,
    code: 'GONE',
  }) as SessionResult<WebhookEndpointView>;
}

type HookSheet =
  | { at: 'edit' }
  | { at: 'secret' }
  // A live one's new secret: the emailed code first.
  | { at: 'code' }
  | { at: 'delete' }
  | { at: 'once'; once: Once }
  | { at: 'sent'; id: string };

function OneHook({ dev, id }: { dev: Dev; id: string }) {
  const { say, overview, mode, setMode } = dev;
  const { modes } = overview;
  const router = useRouter();
  const online = useOnline();
  const found = useRead(useCallback(() => findHook(id, modes), [id, modes]));
  const sent = useRead(useCallback(() => developerApi.deliveries(id), [id]));
  const [sheet, setSheet] = useState<HookSheet | null>(null);
  const code = useEmailCode();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  // Test or Live above says which this one is.
  const own = found.value.kind === 'ok' ? found.value.data.mode : mode;
  useEffect(() => {
    if (own !== mode) setMode(own);
  }, [own, mode, setMode]);
  const back = (
    <Link className="dr-setback dr-dev__back" href={developerHref.webhooks}>
      <NavIcon name="chev" />
      Webhooks
    </Link>
  );
  if (found.value.kind === 'loading')
    return (
      <>
        {back}
        <Wait words="Loading this webhook" />
      </>
    );
  if (found.value.kind === 'failed')
    return (
      <>
        {back}
        {found.value.status === 404 ? (
          <None
            title="We can’t find this webhook"
            words="It may have been deleted."
          />
        ) : (
          <Failed what="This webhook" onRetry={found.reload} />
        )}
      </>
    );
  const hook = found.value.data;
  const close = () => setSheet(null);
  const turn = async (enabled: boolean) => {
    if (busy) return;
    setBusy(true);
    setProblem('');
    const result = await developerApi.updateEndpoint(id, { enabled });
    setBusy(false);
    if (!result.ok) return setProblem(refusal(result));
    found.set(result.data);
    say(enabled ? 'It’s on' : 'It’s off');
  };
  const test = async () => {
    if (busy) return;
    setBusy(true);
    setProblem('');
    const result = await developerApi.testEvent(id);
    setBusy(false);
    if (!result.ok)
      return setProblem(
        result.code === 'WEBHOOK_ENDPOINT_DISABLED'
          ? 'Turn it on first.'
          : refusal(result),
      );
    say('Test event sent');
    void sent.reload();
  };
  /** Null once the new secret shows; else what refused it. */
  const roll = async (emailCode?: string) => {
    const result = await developerApi.rollSecret(id, emailCode);
    if (!result.ok) return result;
    const { secret, ...now } = result.data;
    found.set(now);
    setSheet({ at: 'once', once: newSecret(secret, now.previousSecretUntil) });
    return null;
  };
  const off = offSince(hook);
  const deliveries = sent.value.kind === 'ok' ? sent.value.data : [];
  const shown =
    sheet?.at === 'sent'
      ? deliveries.find((delivery) => delivery.id === sheet.id)
      : undefined;
  return (
    <>
      {back}
      <h2 className="dr-dev__name">{hook.description || hostPath(hook.url)}</h2>
      <p className="dr-dev__address">{hook.url}</p>
      {hook.disabledReason === 'failing' && (
        <div className="dr-slip dr-dev__slip" role="alert">
          <b>TipMe turned this off after 3 days of failures.</b>
          Fix your server, then turn it on. What happened while it was off won’t
          be sent later.
        </div>
      )}
      {hook.disabledReason === 'recovered' && (
        <div className="dr-slip dr-dev__slip" role="alert">
          <b>TipMe turned this off when your account was recovered.</b>
          Check the address is yours before you turn it on again.
        </div>
      )}
      <Problem text={problem} />
      <div className="dr-two">
        <section
          className="dr-panel dr-setlist"
          aria-label="About this webhook"
        >
          <Switch
            title="On"
            small={
              !hook.enabled && off ? `Off since ${lowerWhen(off)}` : undefined
            }
            on={hook.enabled}
            disabled={busy || !online}
            onChange={(on) => void turn(on)}
          />
          <OpenRow
            title="What it’s told about"
            disabled={!online}
            onClick={() => setSheet({ at: 'edit' })}
          >
            {toldAbout(hook.events)}
          </OpenRow>
          <OpenRow
            title="Signing secret"
            disabled={!online}
            onClick={() => setSheet({ at: 'secret' })}
          >
            {hook.secretLast4 ? `Ends in ${hook.secretLast4}` : 'Made'}
            {hook.previousSecretUntil &&
              `. The old one works until ${lowerWhen(whenAt(hook.previousSecretUntil))}`}
          </OpenRow>
          {hook.mode === 'test' && (
            <OpenRow
              title="Send a test event"
              disabled={busy || !online}
              onClick={() => void test()}
            />
          )}
          <OpenRow
            title="Delete"
            disabled={!online}
            onClick={() => setSheet({ at: 'delete' })}
          />
        </section>
        {sent.value.kind === 'loading' ? (
          <Wait words="Loading what was sent" />
        ) : sent.value.kind === 'failed' ? (
          <Failed what="What was sent" onRetry={sent.reload} />
        ) : (
          <section className="dr-card">
            <h2>Sent in the last 30 days</h2>
            {deliveries.length === 0 && (
              <p className="dr-quiet">Nothing yet.</p>
            )}
            {deliveries.map((delivery) => (
              <OpenRow
                key={delivery.id}
                title={<code>{delivery.eventType}</code>}
                after={<Sent of={delivery} off={!hook.enabled} />}
                onClick={() => setSheet({ at: 'sent', id: delivery.id })}
              >
                {delivery.lastAttemptAt
                  ? whenAt(delivery.lastAttemptAt)
                  : 'Not sent yet'}
              </OpenRow>
            ))}
          </section>
        )}
      </div>
      {sheet?.at === 'edit' && (
        <HookForm
          mode={hook.mode}
          of={hook}
          onClose={close}
          send={async (form, emailCode) => {
            const result = await developerApi.updateEndpoint(id, {
              ...endpointBody(form, { edit: true }),
              ...(emailCode ? { emailCode } : {}),
            });
            if (result.ok) {
              found.set(result.data);
              close();
              say('Saved');
            }
            return result;
          }}
        />
      )}
      {sheet?.at === 'secret' && (
        <Ask
          title="Make a new signing secret?"
          words="The old one keeps working for 24 hours."
          yes="Make a new one"
          no="Keep this one"
          onClose={close}
          run={async () => {
            if (hook.mode === 'live') {
              const failed = await code.ask();
              if (failed) return failed;
              return setSheet({ at: 'code' });
            }
            const failed = await roll();
            if (failed) return refusal(failed);
          }}
        />
      )}
      {sheet?.at === 'code' && (
        <EmailCodeSheet
          code={code}
          yes="Make a new one"
          busy={busy}
          onClose={close}
          onSubmit={() => {
            setBusy(true);
            setProblem('');
            void roll(code.code).then((failed) => {
              setBusy(false);
              if (!failed || code.refused(failed)) return;
              setProblem(refusal(failed));
              close();
            });
          }}
        />
      )}
      {sheet?.at === 'delete' && (
        <Ask
          title="Delete this webhook?"
          words="Your server stops hearing from TipMe, and anything still waiting isn’t sent."
          yes="Delete"
          no="Keep it"
          onClose={close}
          run={async () => {
            const result = await developerApi.deleteEndpoint(id);
            if (!result.ok) return refusal(result);
            router.push(developerHref.webhooks);
          }}
        />
      )}
      {sheet?.at === 'once' && <OnceSheet once={sheet.once} onDone={close} />}
      {shown && (
        <SentSheet
          of={shown}
          off={!hook.enabled}
          onClose={close}
          resend={async () => {
            const result = await developerApi.resend(id, shown.id);
            if (!result.ok) return refusal(result);
            close();
            say('Sent again');
            void sent.reload();
          }}
        />
      )}
    </>
  );
}

/** What came of one: waiting ones aren't sent once the webhook is off. */
const Sent = ({ of, off }: { of: WebhookDeliveryView; off: boolean }) => {
  const answer = answerWords(of);
  const words = /^\d/.test(answer) ? answer : null;
  return of.status === 'succeeded' ? (
    <Tag tone="good">{words ?? 'Answered'}</Tag>
  ) : of.status === 'pending' && !off ? (
    <Tag tone="wait">{words ? `${words}, trying again` : 'Sending'}</Tag>
  ) : (
    <Tag tone="bad">{words ?? 'Failed'}</Tag>
  );
};

function SentSheet({
  of,
  off,
  resend,
  onClose,
}: {
  of: WebhookDeliveryView;
  off: boolean;
  resend: () => Promise<string | void>;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const online = useOnline();
  const waiting = of.status === 'pending' && !off;
  return (
    <SetSheet title={of.eventType} busy={busy} onClose={onClose}>
      <dl className="dr-pairs">
        <Pair label="Last sent">
          {of.lastAttemptAt ? whenAt(of.lastAttemptAt) : 'Not yet'}
        </Pair>
        <Pair label="Your server answered">{answerWords(of)}</Pair>
        <Pair label="Tries">{triesOf(of)}</Pair>
        {waiting && of.nextAttemptAt && (
          <Pair label="Next try">{whenAt(of.nextAttemptAt)}</Pair>
        )}
        <Pair label="Event">
          <code>{of.eventId}</code>
        </Pair>
      </dl>
      {of.lastResponse && (
        <Copyable text={of.lastResponse} label="Copy the answer" />
      )}
      <Problem text={problem} />
      {!waiting && (
        <Main
          type="button"
          busy={busy}
          disabled={!online}
          onClick={() => {
            if (busy) return;
            setBusy(true);
            setProblem('');
            void resend().then((failed) => {
              setBusy(false);
              if (failed) setProblem(failed);
            });
          }}
        >
          Send it again
        </Main>
      )}
    </SetSheet>
  );
}
