import { useCallback, useRef, useState } from 'react';
import type {
  ApiKeyMode,
  ApiKeyView,
  ApiKeyWithSecret,
} from '@tipme/contracts';
import { useOnline } from '@/components/use-online';
import { developerApi } from '@/lib/developers/developer-api';
import {
  madeOn,
  maskKey,
  refusal,
  whenAt,
  whenUsed,
} from '@/lib/developers/developer-words';
import { livePause, splitKeys } from '@/lib/developers/key-form';
import { longDateOf } from '@/lib/lagos-time';
import { lowerWhen, scopeNames } from '@/lib/redesign-developers';
import { SheetActs } from '~/business/sheets';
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
import type { Once } from './once';
import { Ask, EmailCodeStep, Flow, OnceStep, Step } from './sheets';
import {
  keyOnce,
  STOP_OLD,
  turnOffWords,
  useMakeKey,
  useReplaceKey,
} from './use-keys';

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
    setOpen({ at: 'once', once: keyOnce(key, old) });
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
            words={turnOffWords(open.key)}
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
  const of = useReplaceKey({ key, keys, onMade });
  const { busy } = of;
  if (of.coding)
    return (
      <EmailCodeStep
        code={of.code}
        yes="Make a new key"
        busy={busy}
        onSubmit={of.roll}
      />
    );
  return (
    <Step title="Replace this key" busy={busy}>
      <Legend>Stop the old one</Legend>
      <Choices
        label="Stop the old one"
        options={STOP_OLD}
        value={of.old}
        onChange={of.setOld}
      />
      <Problem>{of.problem}</Problem>
      <SheetActs main="Make a new key" busy={busy} onMain={of.next} />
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
  const name = useRef<InputHandle>(null);
  const allowedOrigins = useRef<InputHandle>(null);
  const returnUrls = useRef<InputHandle>(null);
  const of = useMakeKey({
    mode,
    keys,
    onMade,
    onLimit,
    onWrong: (field) =>
      ({ name, allowedOrigins, returnUrls })[field].current?.focus(),
  });
  const { form, errors, busy, site, full } = of;
  if (of.coding)
    return (
      <EmailCodeStep
        code={of.code}
        yes="Make the key"
        busy={busy}
        onSubmit={of.make}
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
        onChangeText={(text) => of.set({ name: text })}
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
        onChange={of.setKind}
      />
      {full && (
        <Told inside title={full.title} acts={full.pro && <SeePro />}>
          {full.body}
        </Told>
      )}
      <Checks
        legend="It can"
        options={of.scopes}
        chosen={form.scopes}
        problem={errors.scopes && 'Choose at least one.'}
        onChange={of.setScope}
      />
      {site && (
        <Field
          ref={allowedOrigins}
          multiline
          {...ADDRESS}
          label="Which websites?"
          placeholder="https://shop.example.com"
          hint="One on each line, without anything after the name."
          problem={errors.allowedOrigins}
          value={form.origins}
          onChangeText={(text) => of.set({ origins: text })}
        />
      )}
      <Field
        ref={returnUrls}
        multiline
        {...ADDRESS}
        label="Where people go after paying, if you like"
        hint={`One address on each line, up to 10.${mode === 'test' ? ' http://localhost works in Test.' : ''}`}
        problem={errors.returnUrls}
        value={form.returnUrls}
        onChangeText={(text) => of.set({ returnUrls: text })}
      />
      <Problem>{of.problem}</Problem>
      {mode === 'live' && (
        <Soft kind="small">We’ll email you a code first.</Soft>
      )}
      <SheetActs
        main="Make the key"
        busy={busy}
        disabled={full !== null}
        onMain={of.next}
      />
    </Step>
  );
}
