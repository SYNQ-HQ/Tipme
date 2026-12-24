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
import {
  PUBLISHABLE_SCOPES,
  PUBLIC_API_SCOPES,
  type ApiKeyMode,
  type ApiKeyRollOld,
  type ApiKeyView,
  type ApiKeyWithSecret,
  type DeveloperUsage,
} from '@tipme/contracts';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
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
import { developerHref } from '@/lib/developers/developer-paths';
import { longDateOf } from '@/lib/lagos-time';
import { lowerWhen, scopeNames, SCOPES } from '@/lib/redesign-developers';
import { Ask } from './business-parts';
import {
  Choices,
  EmailCodeSheet,
  Failed,
  focusFirstMistake,
  LinesField,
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
import { Field, Main, Problem, Quiet, SetSheet } from './settings-parts';

export const DevKeys = () => (
  <RedesignDevelopers tab="keys">
    {(dev) => <Keys key={dev.mode} dev={dev} />}
  </RedesignDevelopers>
);

type Sheet =
  | { at: 'make' }
  | { at: 'make-code' }
  | { at: 'key'; key: ApiKeyView }
  | { at: 'off'; key: ApiKeyView }
  | { at: 'roll'; key: ApiKeyView }
  | { at: 'roll-code'; key: ApiKeyView }
  | { at: 'once'; once: Once };

function Keys({ dev }: { dev: Dev }) {
  const { mode, setMode, overview, say } = dev;
  const router = useRouter();
  const pathname = usePathname();
  const online = useOnline();
  const asked = useSearchParams().get('make');
  const { value, reload } = useRead(
    useCallback(() => developerApi.keys(mode), [mode]),
  );
  const [sheet, setSheet] = useState<Sheet | null>(null);
  // Start's buttons lead here with ?make=: that mode, and its sheet, once.
  useEffect(() => {
    if (asked !== 'test' && asked !== 'live') return;
    // Keyed by mode: the other mode's screen opens the sheet.
    if (asked !== mode && overview.modes[asked]) return setMode(asked);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a link's one-time request, then dropped from the address
    if (asked === mode) setSheet({ at: 'make' });
    router.replace(pathname);
  }, [asked, mode, overview.modes, pathname, router, setMode]);

  if (value.kind === 'loading') return <Wait words="Loading your keys" />;
  if (value.kind === 'failed')
    return <Failed what="Your keys" onRetry={reload} />;
  const { working, ended } = splitKeys(value.data);
  const paused = livePause(value.data);
  const close = () => setSheet(null);
  const made = (key: ApiKeyWithSecret, old?: ApiKeyView) => {
    setSheet({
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
  return (
    <>
      {paused && (
        <div className="dr-slip dr-dev__slip" role="status">
          <b>Your live keys are paused until {lowerWhen(whenAt(paused))}.</b>
          Too many payments failed in an hour, which can mean someone is testing
          stolen cards. They can’t start payments until then, nor can a new key.
          <div className="dr-acts">
            <Link
              className="dr-btn dr-btn--black dr-btn--small"
              href={developerHref.log}
            >
              See the log
            </Link>
            <Link
              className="dr-btn dr-btn--quiet dr-btn--small"
              href="/dashboard/help"
            >
              Get help
            </Link>
          </div>
        </div>
      )}
      <div className="dr-dev__top">
        <button
          type="button"
          className="dr-btn dr-btn--white"
          disabled={!online}
          onClick={() => setSheet({ at: 'make' })}
        >
          <NavIcon name="plus" />
          Make a {mode} key
        </button>
      </div>
      {working.length === 0 ? (
        <None
          title={`No ${mode} keys yet`}
          words={
            mode === 'live'
              ? 'Live keys take real money.'
              : 'Test keys never move real money.'
          }
        />
      ) : (
        <section
          className="dr-panel dr-setlist"
          aria-label={mode === 'live' ? 'Live keys' : 'Test keys'}
        >
          {working.map((key) => (
            <OpenRow
              key={key.id}
              title={key.name}
              after={
                key.status === 'expiring' ? (
                  <Tag tone="wait">Stopping</Tag>
                ) : (
                  key.pausedUntil && <Tag tone="bad">Paused</Tag>
                )
              }
              onClick={() => setSheet({ at: 'key', key })}
            >
              <code>{maskKey(key.prefix, key.last4)}</code>
              <br />
              {key.kind === 'secret' ? 'Secret' : 'For websites'}.{' '}
              {key.expiresAt
                ? `Stops ${lowerWhen(whenAt(key.expiresAt))}`
                : key.lastUsedAt
                  ? `Used ${lowerWhen(whenAt(key.lastUsedAt))}`
                  : 'Never used'}
            </OpenRow>
          ))}
        </section>
      )}
      {ended.length > 0 && (
        <details className="dr-card dr-why">
          <summary>
            {ended.length === 1
              ? '1 key turned off'
              : `${ended.length} keys turned off`}
          </summary>
          {ended.map((key) => (
            <div className="dr-row dr-dev__ended" key={key.id}>
              <span className="dr-row__words">
                <b>{key.name}</b>
                <small>
                  <code>{maskKey(key.prefix, key.last4)}</code>
                  <br />
                  Turned off on {longDateOf(key.revokedAt ?? key.createdAt)}
                </small>
              </span>
            </div>
          ))}
        </details>
      )}
      {sheet?.at === 'key' && (
        <KeySheet
          of={sheet.key}
          onClose={close}
          onReplace={() => setSheet({ at: 'roll', key: sheet.key })}
          onOff={() => setSheet({ at: 'off', key: sheet.key })}
        />
      )}
      {sheet?.at === 'off' && (
        <Ask
          title="Turn this key off?"
          words={`Anything using it stops at once. You can’t turn it back on.${
            sheet.key.mode === 'live'
              ? ' Live webhooks are only sent while you have a live key.'
              : ''
          }`}
          yes="Turn it off"
          no="Keep it"
          onClose={close}
          run={async () => {
            const result = await developerApi.revokeKey(sheet.key.id);
            if (!result.ok) return refusal(result);
            close();
            say('Turned off');
            void reload();
          }}
        />
      )}
      {(sheet?.at === 'roll' || sheet?.at === 'roll-code') && (
        <ReplaceKey
          of={sheet.key}
          keys={value.data}
          coding={sheet.at === 'roll-code'}
          onCode={(on) =>
            setSheet({ at: on ? 'roll-code' : 'roll', key: sheet.key })
          }
          onClose={close}
          onMade={made}
        />
      )}
      {(sheet?.at === 'make' || sheet?.at === 'make-code') && (
        <MakeKey
          mode={mode}
          keys={value.data}
          coding={sheet.at === 'make-code'}
          onCode={(on) => setSheet({ at: on ? 'make-code' : 'make' })}
          onClose={close}
          onMade={made}
          onLimit={reload}
        />
      )}
      {sheet?.at === 'once' && <OnceSheet once={sheet.once} onDone={close} />}
    </>
  );
}

function KeySheet({
  of: key,
  onClose,
  onReplace,
  onOff,
}: {
  of: ApiKeyView;
  onClose: () => void;
  onReplace: () => void;
  onOff: () => void;
}) {
  return (
    <SetSheet title={key.name} onClose={onClose}>
      <dl className="dr-pairs">
        <Pair label="Key">
          <code>{maskKey(key.prefix, key.last4)}</code>
        </Pair>
        <Pair label="Made">{madeOn(key.createdAt)}</Pair>
        <Pair label="Last used">{whenUsed(key.lastUsedAt)}</Pair>
        {key.pausedUntil && (
          <Pair label="Paused until">{whenAt(key.pausedUntil)}</Pair>
        )}
        {key.expiresAt && <Pair label="Stops">{whenAt(key.expiresAt)}</Pair>}
        <Pair label="Can">{scopeNames(key.scopes)}</Pair>
        {key.kind === 'publishable' && (
          <Pair label="Works on">
            {key.allowedOrigins.join(', ') || 'No website yet'}
          </Pair>
        )}
        {key.returnUrls.length > 0 && (
          <Pair label="Sends people back to">{key.returnUrls.join(', ')}</Pair>
        )}
      </dl>
      {key.status === 'active' && (
        <Main type="button" onClick={onReplace}>
          Replace it
        </Main>
      )}
      <Quiet onClick={onOff}>Turn it off</Quiet>
      <p className="dr-fine">
        A key can’t be changed. To change what it can do, make a new one.
      </p>
    </SetSheet>
  );
}

function ReplaceKey({
  of: key,
  keys,
  coding,
  onCode,
  onClose,
  onMade,
}: {
  of: ApiKeyView;
  keys: ApiKeyView[];
  /** A live key: the emailed code is being asked for. */
  coding: boolean;
  onCode: (on: boolean) => void;
  onClose: () => void;
  onMade: (key: ApiKeyWithSecret, old: ApiKeyView) => void;
}) {
  const [old, setOld] = useState<ApiKeyRollOld>('keep_24h');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const code = useEmailCode();
  const roll = async () => {
    setBusy(true);
    const result = await developerApi.rollKey(key.id, {
      old,
      ...(key.mode === 'live' ? { emailCode: code.code } : {}),
    });
    setBusy(false);
    if (result.ok) {
      const { previous, ...made } = result.data;
      return onMade(made, previous);
    }
    if (coding && code.refused(result)) return;
    setProblem(refusal(result, { endsAt: rollEndsAt(keys, key) }));
    onCode(false);
  };
  const next = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setProblem('');
    if (key.mode === 'test') return roll();
    setBusy(true);
    const failed = await code.ask();
    setBusy(false);
    if (failed) setProblem(failed);
    else onCode(true);
  };
  if (coding)
    return (
      <EmailCodeSheet
        code={code}
        yes="Make a new key"
        busy={busy}
        onSubmit={() => void roll()}
        onClose={onClose}
      />
    );
  return (
    <SetSheet title="Replace this key" busy={busy} onClose={onClose}>
      <form noValidate onSubmit={(event) => void next(event)}>
        <Choices
          legend="Stop the old one"
          options={[
            {
              id: 'keep_24h',
              name: 'In 24 hours',
              small: 'Time to change it everywhere',
            },
            {
              id: 'stop_now',
              name: 'Now',
              small: 'Anything using it stops at once',
            },
          ]}
          chosen={[old]}
          onChange={setOld}
        />
        <Problem text={problem} />
        <Main busy={busy}>Make a new key</Main>
      </form>
    </SetSheet>
  );
}

function MakeKey({
  mode,
  keys,
  coding,
  onCode,
  onClose,
  onMade,
  onLimit,
}: {
  mode: ApiKeyMode;
  keys: ApiKeyView[];
  coding: boolean;
  onCode: (on: boolean) => void;
  onClose: () => void;
  onMade: (key: ApiKeyWithSecret) => void;
  /** The server says the plan is full: the list is read again. */
  onLimit: () => Promise<void>;
}) {
  const [form, setForm] = useState<KeyForm>(() => defaultKeyForm(mode));
  const [errors, setErrors] = useState<ReturnType<typeof keyFieldErrors>>({});
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [usage, setUsage] = useState<DeveloperUsage | null>(null);
  const box = useRef<HTMLFormElement>(null);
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
  const mistakes = (fields: string[]) => {
    const found = keyFieldErrors(fields, mode, form.origins);
    setErrors(found);
    focusFirstMistake(box.current);
    return Object.keys(found).length > 0;
  };
  const make = async () => {
    setBusy(true);
    const result = await developerApi.makeKey(
      keyBody(form, mode === 'live' ? code.code : undefined),
    );
    setBusy(false);
    if (result.ok) return onMade(result.data);
    if (coding && code.refused(result)) return;
    onCode(false);
    if (result.code === 'API_KEY_LIMIT') void onLimit();
    if (
      result.code === 'VALIDATION_FAILED' &&
      result.fields?.length &&
      mistakes(result.fields)
    )
      return;
    setProblem(refusal(result));
  };
  const next = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || limit?.full) return;
    setProblem('');
    const fields = checkKeyForm(form);
    if (fields.length) return void mistakes(fields);
    setErrors({});
    if (mode === 'test') return make();
    setBusy(true);
    const failed = await code.ask();
    setBusy(false);
    if (failed) setProblem(failed);
    else onCode(true);
  };
  if (coding)
    return (
      <EmailCodeSheet
        code={code}
        yes="Make the key"
        busy={busy}
        onSubmit={() => void make()}
        onClose={onClose}
      />
    );
  return (
    <SetSheet title={`Make a ${mode} key`} busy={busy} onClose={onClose}>
      <form ref={box} noValidate onSubmit={(event) => void next(event)}>
        <Field
          label="Name"
          placeholder="Website"
          maxLength={60}
          autoComplete="off"
          value={form.name}
          error={errors.name && 'Give it a name.'}
          onChange={(event) => setForm({ ...form, name: event.target.value })}
        />
        <Choices
          legend="Where will you use it?"
          options={[
            {
              id: 'secret',
              name: 'My own server',
              small: 'Keep it secret',
            },
            {
              id: 'publishable',
              name: 'A website, where people can see it',
              small: 'It can only read your page and start payments',
            },
          ]}
          chosen={[form.kind]}
          onChange={(kind) => {
            setForm(withKind(form, kind));
            setErrors({});
            setProblem('');
          }}
        />
        {limit?.full && (
          <div className="dr-slip" role="status">
            <b>
              You’re using {limit.cap === 1 ? 'your' : 'all'} {limit.cap} live{' '}
              {site ? 'website' : 'secret'} {limit.cap === 1 ? 'key' : 'keys'}{' '}
              on {planName(limit.plan)}.
            </b>
            Turn one off to make another
            {limit.plan === 'free' && `, or get up to ${limit.proCap} on Pro`}.
            {limit.plan === 'free' && (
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
        <Choices
          legend="It can"
          type="checkbox"
          options={SCOPES.filter(
            (scope) =>
              !site ||
              (PUBLISHABLE_SCOPES as readonly string[]).includes(scope.id),
          ).map((scope) => ({ ...scope, code: scope.id }))}
          chosen={form.scopes as (typeof SCOPES)[number]['id'][]}
          error={errors.scopes && 'Choose at least one.'}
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
          <LinesField
            label="Which websites?"
            placeholder="https://shop.example.com"
            hint="One on each line, without anything after the name."
            error={errors.allowedOrigins}
            value={form.origins}
            onChange={(event) =>
              setForm({ ...form, origins: event.target.value })
            }
          />
        )}
        <LinesField
          label="Where people go after paying, if you like"
          hint={`One address on each line, up to 10.${mode === 'test' ? ' http://localhost works in Test.' : ''}`}
          error={errors.returnUrls}
          value={form.returnUrls}
          onChange={(event) =>
            setForm({ ...form, returnUrls: event.target.value })
          }
        />
        <Problem text={problem} />
        {mode === 'live' && (
          <p className="dr-hint">We’ll email you a code first.</p>
        )}
        <Main busy={busy} disabled={limit?.full}>
          Make the key
        </Main>
      </form>
    </SetSheet>
  );
}
