import { useCallback, useEffect, useRef, useState } from 'react';
import {
  PUBLISHABLE_SCOPES,
  PUBLIC_API_SCOPES,
  type ApiKeyMode,
  type ApiKeyRollOld,
  type ApiKeyView,
  type ApiKeyWithSecret,
  type DeveloperUsage,
} from '@tipme/contracts';
import { useEmailCode } from '@/components/dashboard-redesign/dev-parts';
import { useOnline } from '@/components/use-online';
import { developerApi } from '@/lib/developers/developer-api';
import {
  keyFieldErrors,
  madeOn,
  maskKey,
  planName,
  refusal,
  whenAt,
  whenUsed,
} from '@/lib/developers/developer-words';
import {
  checkKeyForm,
  defaultKeyForm,
  keyBody,
  keyLimit,
  livePause,
  rollEndsAt,
  splitKeys,
  withKind,
  type KeyForm,
} from '@/lib/developers/key-form';
import { longDateOf } from '@/lib/lagos-time';
import { lowerWhen, scopeNames, SCOPES } from '@/lib/redesign-developers';
import { SheetActs, useRun } from '~/business/sheets';
import { Field, type InputHandle } from '~/ui/field';
import { Card, Choices, Empty, Panel, Problem, Row, Tag } from '~/ui/parts';
import { Button } from '~/ui/press';
import { say } from '~/ui/toast';
import { LeaveSheet, Pairs } from '~/withdraw/parts';
import type { Go } from './developers';
import type { Dev } from './frame';
import {
  ADDRESS,
  Checks,
  Failed,
  Legend,
  Mono,
  More,
  SeePro,
  Soft,
  Told,
  useRead,
  Wait,
} from './parts';
import { Ask, EmailCodeStep, Flow, OnceStep, Step, type Once } from './sheets';

type Open =
  | { at: 'make' }
  | { at: 'key' | 'off' | 'roll'; key: ApiKeyView }
  | { at: 'once'; once: Once };

/** The keys of one mode: made, looked at, replaced, turned off. */
export function Keys({
  dev,
  go,
  makes,
}: {
  dev: Dev;
  go: Go;
  /** Open the form at once. */
  makes: boolean;
}) {
  const { mode } = dev;
  const online = useOnline();
  const { value, reload } = useRead(
    useCallback(() => developerApi.keys(mode), [mode]),
  );
  const [open, setOpen] = useState<Open | null>(makes ? { at: 'make' } : null);

  if (value.kind === 'loading') return <Wait words="Loading your keys" />;
  if (value.kind === 'failed')
    return <Failed what="Your keys" onRetry={reload} />;
  const { working, ended } = splitKeys(value.data);
  const paused = livePause(value.data);
  const close = () => setOpen(null);
  const made = (key: ApiKeyWithSecret, old?: ApiKeyView) => {
    setOpen({
      at: 'once',
      once: {
        title: 'Copy your key now',
        what: 'key',
        value: key.key,
        after:
          old?.status === 'expiring' && old.expiresAt
            ? `Your old key works until ${lowerWhen(whenAt(old.expiresAt))}.`
            : key.kind === 'secret'
              ? 'Keep it on your server, never in a web page or an app.'
              : undefined,
      },
    });
    void reload();
  };
  const step = () => {
    switch (open?.at) {
      case undefined:
        return null;
      case 'make':
        return (
          <MakeKey
            mode={mode}
            keys={value.data}
            onMade={made}
            onLimit={reload}
          />
        );
      case 'key':
        return (
          <KeyStep
            of={open.key}
            onReplace={() => setOpen({ at: 'roll', key: open.key })}
            onOff={() => setOpen({ at: 'off', key: open.key })}
          />
        );
      case 'off':
        return (
          <Ask
            title="Turn this key off?"
            words={`Anything using it stops at once. You can’t turn it back on.${
              open.key.mode === 'live'
                ? ' Live webhooks are only sent while you have a live key.'
                : ''
            }`}
            yes="Turn it off"
            no="Keep it"
            onClose={close}
            run={async () => {
              const result = await developerApi.revokeKey(open.key.id);
              if (!result.ok) return refusal(result);
              close();
              say('Turned off');
              void reload();
            }}
          />
        );
      case 'roll':
        return <ReplaceKey of={open.key} keys={value.data} onMade={made} />;
      case 'once':
        return <OnceStep once={open.once} onDone={close} />;
    }
  };
  return (
    <>
      {paused && (
        <Told
          title={`Your live keys are paused until ${lowerWhen(whenAt(paused))}.`}
          acts={
            <>
              <Button
                small
                label="See the log"
                kind="black"
                onPress={() => go('log')}
              />
              <Button
                small
                label="Get help"
                kind="quiet"
                href="/dashboard/help"
              />
            </>
          }
        >
          Too many payments failed in an hour, which can mean someone is testing
          stolen cards. They can’t start payments until then, nor can a new key.
        </Told>
      )}
      <Button
        kind="white"
        icon="plus"
        label={`Make a ${mode} key`}
        disabled={!online}
        onPress={() => setOpen({ at: 'make' })}
      />
      {working.length === 0 ? (
        <Empty
          title={`No ${mode} keys yet`}
          body={
            mode === 'live'
              ? 'Live keys take real money.'
              : 'Test keys never move real money.'
          }
        />
      ) : (
        <Panel>
          {working.map((key, i) => (
            <Row
              key={key.id}
              on="sheet"
              first={i === 0}
              title={key.name}
              lines={6}
              chev
              end={
                key.status === 'expiring' ? (
                  <Tag tone="wait" on="sheet">
                    Stopping
                  </Tag>
                ) : key.pausedUntil ? (
                  <Tag tone="bad" on="sheet">
                    Paused
                  </Tag>
                ) : undefined
              }
              small={
                <>
                  <Mono>{maskKey(key.prefix, key.last4)}</Mono>
                  {`\n${key.kind === 'secret' ? 'Secret' : 'For websites'}. ${
                    key.expiresAt
                      ? `Stops ${lowerWhen(whenAt(key.expiresAt))}`
                      : key.lastUsedAt
                        ? `Used ${lowerWhen(whenAt(key.lastUsedAt))}`
                        : 'Never used'
                  }`}
                </>
              }
              onPress={() => setOpen({ at: 'key', key })}
            />
          ))}
        </Panel>
      )}
      {ended.length > 0 && (
        <Card>
          <More
            name={
              ended.length === 1
                ? '1 key turned off'
                : `${ended.length} keys turned off`
            }
          >
            {ended.map((key) => (
              <Row
                key={key.id}
                title={key.name}
                lines={6}
                small={
                  <>
                    <Mono>{maskKey(key.prefix, key.last4)}</Mono>
                    {`\nTurned off on ${longDateOf(key.revokedAt ?? key.createdAt)}`}
                  </>
                }
              />
            ))}
          </More>
        </Card>
      )}
      <LeaveSheet value={close}>
        <Flow step={step()} onClose={close} />
      </LeaveSheet>
    </>
  );
}

function KeyStep({
  of: key,
  onReplace,
  onOff,
}: {
  of: ApiKeyView;
  onReplace: () => void;
  onOff: () => void;
}) {
  const active = key.status === 'active';
  return (
    <Step title={key.name}>
      <Pairs
        rows={[
          ['Key', <Mono key="key">{maskKey(key.prefix, key.last4)}</Mono>],
          ['Made', madeOn(key.createdAt)],
          ['Last used', whenUsed(key.lastUsedAt)],
          key.pausedUntil ? ['Paused until', whenAt(key.pausedUntil)] : null,
          key.expiresAt ? ['Stops', whenAt(key.expiresAt)] : null,
          ['Can', scopeNames(key.scopes)],
          key.kind === 'publishable'
            ? ['Works on', key.allowedOrigins.join(', ') || 'No website yet']
            : null,
          key.returnUrls.length > 0
            ? ['Sends people back to', key.returnUrls.join(', ')]
            : null,
        ]}
      />
      {active ? (
        <SheetActs
          main="Replace it"
          other="Turn it off"
          onMain={onReplace}
          onOther={onOff}
        />
      ) : (
        <Button full kind="quiet" label="Turn it off" onPress={onOff} />
      )}
      <Soft kind="small">
        A key can’t be changed. To change what it can do, make a new one.
      </Soft>
    </Step>
  );
}

function ReplaceKey({
  of: key,
  keys,
  onMade,
}: {
  of: ApiKeyView;
  keys: ApiKeyView[];
  onMade: (key: ApiKeyWithSecret, old: ApiKeyView) => void;
}) {
  const [old, setOld] = useState<ApiKeyRollOld>('keep_24h');
  /** A live key: the emailed code is being asked for. */
  const [coding, setCoding] = useState(false);
  const { busy, problem, go } = useRun();
  const code = useEmailCode();
  const roll = async () => {
    const result = await developerApi.rollKey(key.id, {
      old,
      ...(key.mode === 'live' ? { emailCode: code.code } : {}),
    });
    if (result.ok) {
      const { previous, ...made } = result.data;
      return onMade(made, previous);
    }
    if (coding && code.refused(result)) return;
    setCoding(false);
    return refusal(result, { endsAt: rollEndsAt(keys, key) });
  };
  if (coding)
    return (
      <EmailCodeStep
        code={code}
        yes="Make a new key"
        busy={busy}
        onSubmit={() => void go(roll)}
      />
    );
  return (
    <Step title="Replace this key" busy={busy}>
      <Legend>Stop the old one</Legend>
      <Choices
        label="Stop the old one"
        options={[
          {
            id: 'keep_24h',
            label: 'In 24 hours',
            small: 'Time to change it everywhere',
          },
          {
            id: 'stop_now',
            label: 'Now',
            small: 'Anything using it stops at once',
          },
        ]}
        value={old}
        onChange={setOld}
      />
      <Problem>{problem}</Problem>
      <SheetActs
        main="Make a new key"
        busy={busy}
        onMain={() =>
          void go(async () => {
            if (key.mode === 'test') return roll();
            const failed = await code.ask();
            if (failed) return failed;
            setCoding(true);
          })
        }
      />
    </Step>
  );
}

function MakeKey({
  mode,
  keys,
  onMade,
  onLimit,
}: {
  mode: ApiKeyMode;
  keys: ApiKeyView[];
  onMade: (key: ApiKeyWithSecret) => void;
  /** The server says the plan is full: the list is read again. */
  onLimit: () => Promise<void>;
}) {
  const [form, setForm] = useState<KeyForm>(() => defaultKeyForm(mode));
  const [errors, setErrors] = useState<ReturnType<typeof keyFieldErrors>>({});
  const [usage, setUsage] = useState<DeveloperUsage | null>(null);
  const [coding, setCoding] = useState(false);
  const { busy, problem, setProblem, go } = useRun();
  const name = useRef<InputHandle>(null);
  const origins = useRef<InputHandle>(null);
  const returns = useRef<InputHandle>(null);
  const code = useEmailCode();
  useEffect(() => {
    if (mode !== 'live') return;
    let here = true;
    void developerApi.usage('live').then((result) => {
      if (here && result.ok) setUsage(result.data);
    });
    return () => {
      here = false;
    };
  }, [mode]);
  const limit = mode === 'live' ? keyLimit(keys, usage, form.kind) : null;
  const site = form.kind === 'publishable';
  /** Marks what is wrong and puts the first of it in hand; whether there was any. */
  const mistakes = (fields: string[]) => {
    const found = keyFieldErrors(fields, mode, form.origins);
    setErrors(found);
    const first = found.name
      ? name
      : found.allowedOrigins
        ? origins
        : found.returnUrls
          ? returns
          : null;
    if (first && !found.scopes) first.current?.focus();
    return Object.keys(found).length > 0;
  };
  const make = async () => {
    const result = await developerApi.makeKey(
      keyBody(form, mode === 'live' ? code.code : undefined),
    );
    if (result.ok) return onMade(result.data);
    if (coding && code.refused(result)) return;
    setCoding(false);
    if (result.code === 'API_KEY_LIMIT') void onLimit();
    if (
      result.code === 'VALIDATION_FAILED' &&
      result.fields?.length &&
      mistakes(result.fields)
    )
      return;
    return refusal(result);
  };
  const next = async () => {
    const fields = checkKeyForm(form);
    if (fields.length) return void mistakes(fields);
    setErrors({});
    if (mode === 'test') return make();
    const failed = await code.ask();
    if (failed) return failed;
    setCoding(true);
  };
  if (coding)
    return (
      <EmailCodeStep
        code={code}
        yes="Make the key"
        busy={busy}
        onSubmit={() => void go(make)}
      />
    );
  return (
    <Step title={`Make a ${mode} key`} busy={busy}>
      <Field
        ref={name}
        label="Name"
        placeholder="Website"
        maxLength={60}
        autoComplete="off"
        value={form.name}
        problem={errors.name && 'Give it a name.'}
        onChangeText={(text) => setForm({ ...form, name: text })}
      />
      <Legend>Where will you use it?</Legend>
      <Choices
        label="Where will you use it?"
        options={[
          { id: 'secret', label: 'My own server', small: 'Keep it secret' },
          {
            id: 'publishable',
            label: 'A website, where people can see it',
            small: 'It can only read your page and start payments',
          },
        ]}
        value={form.kind}
        onChange={(kind) => {
          if (kind === form.kind) return;
          setForm(withKind(form, kind));
          setErrors({});
          setProblem('');
        }}
      />
      {limit?.full && (
        <Told
          inside
          title={`You’re using ${limit.cap === 1 ? 'your' : 'all'} ${limit.cap} live ${
            site ? 'website' : 'secret'
          } ${limit.cap === 1 ? 'key' : 'keys'} on ${planName(limit.plan)}.`}
          acts={limit.plan === 'free' && <SeePro />}
        >
          {`Turn one off to make another${
            limit.plan === 'free' ? `, or get up to ${limit.proCap} on Pro` : ''
          }.`}
        </Told>
      )}
      <Checks
        legend="It can"
        options={SCOPES.filter(
          (scope) =>
            !site ||
            (PUBLISHABLE_SCOPES as readonly string[]).includes(scope.id),
        )}
        chosen={form.scopes}
        problem={errors.scopes && 'Choose at least one.'}
        onChange={(id, on) =>
          setForm({
            ...form,
            scopes: PUBLIC_API_SCOPES.filter((scope) =>
              scope === id ? on : form.scopes.includes(scope),
            ),
          })
        }
      />
      {site && (
        <Field
          ref={origins}
          multiline
          {...ADDRESS}
          label="Which websites?"
          placeholder="https://shop.example.com"
          hint="One on each line, without anything after the name."
          problem={errors.allowedOrigins}
          value={form.origins}
          onChangeText={(text) => setForm({ ...form, origins: text })}
        />
      )}
      <Field
        ref={returns}
        multiline
        {...ADDRESS}
        label="Where people go after paying, if you like"
        hint={`One address on each line, up to 10.${mode === 'test' ? ' http://localhost works in Test.' : ''}`}
        problem={errors.returnUrls}
        value={form.returnUrls}
        onChangeText={(text) => setForm({ ...form, returnUrls: text })}
      />
      <Problem>{problem}</Problem>
      {mode === 'live' && (
        <Soft kind="small">We’ll email you a code first.</Soft>
      )}
      <SheetActs
        main="Make the key"
        busy={busy}
        disabled={limit?.full}
        onMain={() => void go(next)}
      />
    </Step>
  );
}
