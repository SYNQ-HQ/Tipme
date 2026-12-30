import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import type {
  ApiKeyMode,
  DeveloperUsage,
  WebhookDeliveryView,
  WebhookEndpointView,
} from '@tipme/contracts';
import { useEmailCode } from '@/components/dashboard-redesign/dev-parts';
import { useOnline } from '@/components/use-online';
import { developerApi } from '@/lib/developers/developer-api';
import { developerHref } from '@/lib/developers/developer-paths';
import {
  hostPath,
  offSince,
  refusal,
  triesOf,
  whenAt,
} from '@/lib/developers/developer-words';
import {
  endpointBody,
  type EndpointForm,
} from '@/lib/developers/endpoint-data';
import {
  answerWords,
  EVENTS,
  lowerWhen,
  toldAbout,
} from '@/lib/redesign-developers';
import type { SessionResult } from '@/lib/session-client';
import { SheetActs, useRun } from '~/business/sheets';
import { Field, type InputHandle } from '~/ui/field';
import {
  Card,
  Choices,
  Columns,
  Empty,
  Panel,
  Problem,
  Row,
  SwitchRow,
} from '~/ui/parts';
import { Button } from '~/ui/press';
import { useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { LeaveSheet, Pairs } from '~/withdraw/parts';
import type { Go } from './developers';
import { DevPage, type Dev } from './frame';
import {
  ADDRESS,
  Checks,
  Copyable,
  Failed,
  Legend,
  Mark,
  Mono,
  SeePro,
  Soft,
  Told,
  useRead,
  Wait,
} from './parts';
import type { Once } from './once';
import { Ask, EmailCodeStep, Flow, OnceStep, Step } from './sheets';
import { findHook, rollSigning, signingOnce, useHookForm } from './use-hook';

const State = ({ of }: { of: WebhookEndpointView }) =>
  of.disabledReason ? (
    <Mark tone="bad">Turned off by TipMe</Mark>
  ) : of.enabled ? (
    <Mark tone="good">On</Mark>
  ) : (
    <Mark tone="plain">Off</Mark>
  );

/** The webhooks of one mode. */
export function Hooks({
  dev,
  go,
  makes,
}: {
  dev: Dev;
  go: Go;
  /** Open the form at once. */
  makes: boolean;
}) {
  const { mode, overview } = dev;
  const online = useOnline();
  const { value, reload } = useRead(
    useCallback(() => developerApi.endpoints(mode), [mode]),
  );
  const usage = useRead(useCallback(() => developerApi.usage(mode), [mode]));
  const [open, setOpen] = useState<'add' | Once | null>(makes ? 'add' : null);

  if (value.kind === 'loading') return <Wait words="Loading your webhooks" />;
  if (value.kind === 'failed')
    return <Failed what="Your webhooks" onRetry={reload} />;
  const list = value.data;
  const close = () => setOpen(null);
  return (
    <>
      {mode === 'live' && !overview.steps.liveKey && (
        <Told
          title="Make a live key first."
          acts={
            <Button
              small
              kind="black"
              label="Make a live key"
              onPress={() => go('keys', 'live')}
            />
          }
        >
          Live webhooks are only sent while you have one.
        </Told>
      )}
      <Button
        kind="white"
        icon="plus"
        label="Add a webhook"
        disabled={!online}
        onPress={() => setOpen('add')}
      />
      {list.length === 0 ? (
        <Empty
          title={`No ${mode} webhooks yet`}
          body="TipMe tells your server when a tip arrives."
        />
      ) : (
        <Panel>
          {list.map((hook, i) => (
            <Row
              key={hook.id}
              on="sheet"
              first={i === 0}
              chev
              title={hook.description || hostPath(hook.url)}
              small={hook.description ? hostPath(hook.url) : undefined}
              end={<State of={hook} />}
              href={developerHref.endpoint(hook.id)}
            />
          ))}
        </Panel>
      )}
      <LeaveSheet value={close}>
        <Flow
          onClose={close}
          step={
            open === 'add' ? (
              <HookForm
                mode={mode}
                held={list.length}
                usage={usage.value.kind === 'ok' ? usage.value.data : null}
                send={async (form, emailCode) => {
                  const result = await developerApi.addEndpoint({
                    mode,
                    ...endpointBody(form),
                    ...(emailCode ? { emailCode } : {}),
                  });
                  if (result.ok) {
                    setOpen(signingOnce(result.data.secret));
                    void reload();
                  } else if (result.code === 'WEBHOOK_ENDPOINT_LIMIT')
                    void reload();
                  return result;
                }}
              />
            ) : (
              open && <OnceStep once={open} onDone={close} />
            )
          }
        />
      </LeaveSheet>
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
}) {
  const address = useRef<InputHandle>(null);
  const model = useHookForm({
    mode,
    of,
    held,
    usage,
    send,
    onWrong: () => address.current?.focus(),
  });
  const { form, errors, busy, full } = model;
  if (model.coding)
    return (
      <EmailCodeStep
        code={model.code}
        yes={of ? 'Save' : 'Add it'}
        busy={busy}
        onSubmit={model.finish}
      />
    );
  return (
    <Step
      title={of ? 'Change this webhook' : `Add a ${mode} webhook`}
      busy={busy}
    >
      {full && (
        <Told inside title={full.title} acts={full.pro && <SeePro />}>
          {full.body}
        </Told>
      )}
      <Field
        ref={address}
        {...ADDRESS}
        label="Address"
        placeholder="https://"
        hint="An https address anyone can reach. To try it on your computer, use a tunnel."
        problem={errors.url}
        value={form.url}
        onChangeText={(url) => model.set({ url })}
      />
      <Field
        label="What it’s for, if you like"
        maxLength={100}
        autoComplete="off"
        problem={errors.description}
        value={form.description}
        onChangeText={(description) => model.set({ description })}
      />
      <Legend>Tell it about</Legend>
      <Choices
        label="Tell it about"
        options={[
          {
            id: 'every',
            label: 'Everything',
            small: 'And anything TipMe adds later',
          },
          { id: 'some', label: 'Only what I choose' },
        ]}
        value={form.every ? 'every' : 'some'}
        onChange={(id) => model.set({ every: id === 'every' })}
      />
      {!form.every && (
        <Checks
          legend="Choose"
          options={EVENTS}
          chosen={form.events}
          problem={errors.events}
          onChange={model.setEvent}
        />
      )}
      <Problem>{model.problem}</Problem>
      <SheetActs
        main={of ? 'Save' : 'Add it'}
        busy={busy}
        disabled={full !== null}
        onMain={model.submit}
      />
    </Step>
  );
}

/** One webhook, on a page of its own. */
export function HookPage({ id }: { id: string }) {
  return (
    <DevPage
      title="Webhook"
      marked
      up={{ label: 'Webhooks', href: developerHref.webhooks }}
    >
      {(dev) => <OneHook key={id} dev={dev} id={id} />}
    </DevPage>
  );
}

type Open =
  // `code`: a live one's new secret takes the emailed code first.
  | { at: 'edit' | 'secret' | 'code' | 'delete' }
  | { at: 'once'; once: Once }
  | { at: 'sent'; id: string };

function OneHook({ dev, id }: { dev: Dev; id: string }) {
  const { mode, setMode } = dev;
  const { test: testOpen, live: liveOpen } = dev.overview.modes;
  const t = useTheme();
  const router = useRouter();
  const online = useOnline();
  const found = useRead(
    useCallback(
      () => findHook(id, { test: testOpen, live: liveOpen }),
      [id, testOpen, liveOpen],
    ),
  );
  const sent = useRead(useCallback(() => developerApi.deliveries(id), [id]));
  const [open, setOpen] = useState<Open | null>(null);
  const code = useEmailCode();
  const { busy, problem, go } = useRun();
  // The mark above says which this one is, and going back leads to that list.
  const own = found.value.kind === 'ok' ? found.value.data.mode : mode;
  useEffect(() => {
    if (own !== mode) setMode(own);
  }, [own, mode, setMode]);
  if (found.value.kind === 'loading')
    return <Wait words="Loading this webhook" />;
  if (found.value.kind === 'failed')
    return found.value.status === 404 ? (
      <Empty
        title="We can’t find this webhook"
        body="It may have been deleted."
      />
    ) : (
      <Failed what="This webhook" onRetry={found.reload} />
    );
  const hook = found.value.data;
  const close = () => setOpen(null);
  const turn = async (enabled: boolean) => {
    const result = await developerApi.updateEndpoint(id, { enabled });
    if (!result.ok) return refusal(result);
    found.set(result.data);
    say(enabled ? 'It’s on' : 'It’s off');
  };
  const test = async () => {
    const result = await developerApi.testEvent(id);
    if (!result.ok)
      return result.code === 'WEBHOOK_ENDPOINT_DISABLED'
        ? 'Turn it on first.'
        : refusal(result);
    say('Test event sent');
    void sent.reload();
  };
  /** Null once the new secret shows; else what refused it. */
  const roll = async (emailCode?: string) => {
    const result = await rollSigning(id, emailCode);
    if (!('once' in result)) return result;
    found.set(result.now);
    setOpen({ at: 'once', once: result.once });
    return null;
  };
  const off = offSince(hook);
  const deliveries = sent.value.kind === 'ok' ? sent.value.data : [];
  const step = () => {
    switch (open?.at) {
      case undefined:
        return null;
      case 'edit':
        return (
          <HookForm
            mode={hook.mode}
            of={hook}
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
        );
      case 'secret':
        return (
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
                return setOpen({ at: 'code' });
              }
              const failed = await roll();
              if (failed) return refusal(failed);
            }}
          />
        );
      case 'code':
        return (
          <EmailCodeStep
            code={code}
            yes="Make a new one"
            busy={busy}
            onSubmit={() =>
              void go(async () => {
                const failed = await roll(code.code);
                if (!failed || code.refused(failed)) return;
                close();
                return refusal(failed);
              })
            }
          />
        );
      case 'delete':
        return (
          <Ask
            title="Delete this webhook?"
            words="Your server stops hearing from TipMe, and anything still waiting isn’t sent."
            yes="Delete"
            no="Keep it"
            onClose={close}
            run={async () => {
              const result = await developerApi.deleteEndpoint(id);
              if (!result.ok) return refusal(result);
              close();
              // To the list, whatever this was opened from.
              router.dismissTo(developerHref.webhooks as never);
            }}
          />
        );
      case 'once':
        return <OnceStep once={open.once} onDone={close} />;
      case 'sent': {
        const shown = deliveries.find((delivery) => delivery.id === open.id);
        return (
          shown && (
            <SentStep
              of={shown}
              off={!hook.enabled}
              resend={async () => {
                const result = await developerApi.resend(id, shown.id);
                if (!result.ok) return refusal(result);
                close();
                say('Sent again');
                void sent.reload();
              }}
            />
          )
        );
      }
    }
  };
  return (
    <>
      <Txt
        kind="lead"
        color={t.ink}
        accessibilityRole="header"
        style={styles.name}
      >
        {hook.description || hostPath(hook.url)}
      </Txt>
      <Txt
        kind="small"
        weight={600}
        color={t.ink}
        selectable
        style={styles.name}
      >
        {hook.url}
      </Txt>
      {hook.disabledReason === 'failing' && (
        <Told title="TipMe turned this off after 3 days of failures.">
          Fix your server, then turn it on. What happened while it was off won’t
          be sent later.
        </Told>
      )}
      {hook.disabledReason === 'recovered' && (
        <Told title="TipMe turned this off when your account was recovered.">
          Check the address is yours before you turn it on again.
        </Told>
      )}
      <Columns>
        <Panel>
          <Problem>{problem}</Problem>
          <SwitchRow
            first
            on="sheet"
            label="On"
            small={
              !hook.enabled && off ? `Off since ${lowerWhen(off)}` : undefined
            }
            value={hook.enabled}
            busy={busy}
            disabled={!online}
            onChange={(on) => void go(() => turn(on))}
          />
          <Row
            on="sheet"
            title="What it’s told about"
            small={toldAbout(hook.events)}
            disabled={!online}
            onPress={() => setOpen({ at: 'edit' })}
          />
          <Row
            on="sheet"
            lines={4}
            title="Signing secret"
            small={`${hook.secretLast4 ? `Ends in ${hook.secretLast4}` : 'Made'}${
              hook.previousSecretUntil
                ? `. The old one works until ${lowerWhen(whenAt(hook.previousSecretUntil))}`
                : ''
            }`}
            disabled={!online}
            onPress={() => setOpen({ at: 'secret' })}
          />
          {hook.mode === 'test' && (
            <Row
              on="sheet"
              title="Send a test event"
              disabled={busy || !online}
              onPress={() => void go(test)}
            />
          )}
          <Row
            on="sheet"
            title="Delete"
            disabled={!online}
            onPress={() => setOpen({ at: 'delete' })}
          />
        </Panel>
        {sent.value.kind === 'loading' ? (
          <Wait words="Loading what was sent" />
        ) : sent.value.kind === 'failed' ? (
          <Failed what="What was sent" onRetry={sent.reload} />
        ) : (
          <Card title="Sent in the last 30 days">
            {deliveries.length === 0 && <Soft on="card">Nothing yet.</Soft>}
            {deliveries.map((delivery, i) => (
              <Row
                key={delivery.id}
                first={i === 0}
                chev
                title={<Mono>{delivery.eventType}</Mono>}
                small={
                  delivery.lastAttemptAt
                    ? whenAt(delivery.lastAttemptAt)
                    : 'Not sent yet'
                }
                end={<Sent of={delivery} off={!hook.enabled} />}
                onPress={() => setOpen({ at: 'sent', id: delivery.id })}
              />
            ))}
          </Card>
        )}
      </Columns>
      <Flow step={step()} onClose={close} />
    </>
  );
}

/** What came of one: waiting ones aren't sent once the webhook is off. */
function Sent({ of, off }: { of: WebhookDeliveryView; off: boolean }) {
  const answer = answerWords(of);
  const code = /^\d/.test(answer) ? answer : null;
  return of.status === 'succeeded' ? (
    <Mark on="card" tone="good">
      {code ?? 'Answered'}
    </Mark>
  ) : of.status === 'pending' && !off ? (
    <Mark on="card" tone="wait">
      {code ? `${code}, trying again` : 'Sending'}
    </Mark>
  ) : (
    <Mark on="card" tone="bad">
      {code ?? 'Failed'}
    </Mark>
  );
}

function SentStep({
  of,
  off,
  resend,
}: {
  of: WebhookDeliveryView;
  off: boolean;
  resend: () => Promise<string | void>;
}) {
  const { busy, problem, go } = useRun();
  const online = useOnline();
  const waiting = of.status === 'pending' && !off;
  return (
    <Step title={of.eventType} busy={busy}>
      <Pairs
        rows={[
          [
            'Last sent',
            of.lastAttemptAt ? whenAt(of.lastAttemptAt) : 'Not yet',
          ],
          ['Your server answered', answerWords(of)],
          ['Tries', triesOf(of)],
          waiting && of.nextAttemptAt
            ? ['Next try', whenAt(of.nextAttemptAt)]
            : null,
          ['Event', <Mono key="event">{of.eventId}</Mono>],
        ]}
      />
      {of.lastResponse && (
        <Copyable text={of.lastResponse} label="Copy the answer" />
      )}
      <Problem>{problem}</Problem>
      {!waiting && (
        <SheetActs
          main="Send it again"
          busy={busy}
          disabled={!online}
          onMain={() => void go(resend)}
        />
      )}
    </Step>
  );
}

const styles = StyleSheet.create({ name: { marginHorizontal: 4 } });
