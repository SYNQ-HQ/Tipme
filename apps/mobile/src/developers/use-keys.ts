import { useEffect, useState } from 'react';
import {
  PUBLISHABLE_SCOPES,
  PUBLIC_API_SCOPES,
  type ApiKeyMode,
  type ApiKeyRollOld,
  type ApiKeyView,
  type ApiKeyWithSecret,
  type DeveloperUsage,
  type PublicApiScope,
} from '@tipme/contracts';
import { useEmailCode } from '@/components/dashboard-redesign/dev-parts';
import { developerApi } from '@/lib/developers/developer-api';
import {
  keyFieldErrors,
  planName,
  refusal,
  whenAt,
} from '@/lib/developers/developer-words';
import {
  checkKeyForm,
  defaultKeyForm,
  keyBody,
  keyLimit,
  rollEndsAt,
  withKind,
  type KeyForm,
} from '@/lib/developers/key-form';
import { lowerWhen, SCOPES } from '@/lib/redesign-developers';
import type { SessionResult } from '@/lib/session-client';
import { useRun } from '~/business/sheets';
import type { Once } from './once';

/** A new key, shown this once; `old`: the one it takes the place of. */
export const keyOnce = (key: ApiKeyWithSecret, old?: ApiKeyView): Once => ({
  title: 'Copy your key now',
  what: 'key',
  value: key.key,
  after:
    old?.status === 'expiring' && old.expiresAt
      ? `Your old key works until ${lowerWhen(whenAt(old.expiresAt))}.`
      : key.kind === 'secret'
        ? 'Keep it on your server, never in a web page or an app.'
        : undefined,
});

/** What turning one off does, said before it. */
export const turnOffWords = (key: ApiKeyView): string =>
  `Anything using it stops at once. You can’t turn it back on.${
    key.mode === 'live'
      ? ' Live webhooks are only sent while you have a live key.'
      : ''
  }`;

/** When the old one stops, once a new one takes its place. */
export const STOP_OLD: { id: ApiKeyRollOld; label: string; small: string }[] = [
  {
    id: 'keep_24h',
    label: 'In 24 hours',
    small: 'Time to change it everywhere',
  },
  { id: 'stop_now', label: 'Now', small: 'Anything using it stops at once' },
];

/** There is no read for one key: it is looked for in the lists of the open modes. */
export async function findKey(
  id: string,
  modes: Record<ApiKeyMode, boolean>,
): Promise<SessionResult<{ key: ApiKeyView; keys: ApiKeyView[] }>> {
  const reads = await Promise.all(
    (['test', 'live'] as const)
      .filter((mode) => modes[mode])
      .map((mode) => developerApi.keys(mode)),
  );
  for (const read of reads) {
    const key = read.ok && read.data.find((one) => one.id === id);
    if (key) return { ok: true, status: 200, data: { key, keys: read.data } };
  }
  for (const read of reads) if (!read.ok) return read;
  return { ok: false, status: 404, code: 'GONE' };
}

export type KeyField = 'name' | 'allowedOrigins' | 'returnUrls';

/** Making a key, without its drawing: what is typed, what is wrong with it, and the emailed code a live one takes. */
export function useMakeKey({
  mode,
  keys,
  onMade,
  onLimit,
  onWrong,
}: {
  mode: ApiKeyMode;
  keys: ApiKeyView[];
  onMade: (key: ApiKeyWithSecret) => void;
  /** The server says the plan is full: the list is read again. */
  onLimit: () => Promise<void>;
  /** The first field something is wrong with, to be put in hand. */
  onWrong: (field: KeyField) => void;
}) {
  const [form, setForm] = useState<KeyForm>(() => defaultKeyForm(mode));
  const [errors, setErrors] = useState<ReturnType<typeof keyFieldErrors>>({});
  const [usage, setUsage] = useState<DeveloperUsage | null>(null);
  const [coding, setCoding] = useState(false);
  const { busy, problem, setProblem, go } = useRun();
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
    const first = (['name', 'allowedOrigins', 'returnUrls'] as const).find(
      (field) => found[field],
    );
    if (first && !found.scopes) onWrong(first);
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
  return {
    form,
    errors,
    busy,
    problem,
    code,
    /** The emailed code is being asked for. */
    coding,
    /** Back to the form. */
    uncode: () => setCoding(false),
    site,
    /** The plan has no room for another: said, and why. */
    full: limit?.full
      ? {
          title: `You’re using ${limit.cap === 1 ? 'your' : 'all'} ${limit.cap} live ${
            site ? 'website' : 'secret'
          } ${limit.cap === 1 ? 'key' : 'keys'} on ${planName(limit.plan)}.`,
          body: `Turn one off to make another${
            limit.plan === 'free' ? `, or get up to ${limit.proCap} on Pro` : ''
          }.`,
          pro: limit.plan === 'free',
        }
      : null,
    /** What this kind of key may be allowed. */
    scopes: SCOPES.filter(
      (scope) =>
        !site || (PUBLISHABLE_SCOPES as readonly string[]).includes(scope.id),
    ),
    set: (patch: Partial<Pick<KeyForm, 'name' | 'origins' | 'returnUrls'>>) =>
      setForm({ ...form, ...patch }),
    setKind: (kind: KeyForm['kind']) => {
      if (kind === form.kind) return;
      setForm(withKind(form, kind));
      setErrors({});
      setProblem('');
    },
    setScope: (id: PublicApiScope, on: boolean) =>
      setForm({
        ...form,
        scopes: PUBLIC_API_SCOPES.filter((scope) =>
          scope === id ? on : form.scopes.includes(scope),
        ),
      }),
    /** From the form: to the code, or made. */
    next: () => void go(next),
    /** With the code typed. */
    make: () => void go(make),
  };
}

/** A new key in the place of an old one, without its drawing. */
export function useReplaceKey({
  key,
  keys,
  onMade,
}: {
  key: ApiKeyView;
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
  return {
    old,
    setOld,
    busy,
    problem,
    code,
    coding,
    uncode: () => setCoding(false),
    next: () =>
      void go(async () => {
        if (key.mode === 'test') return roll();
        const failed = await code.ask();
        if (failed) return failed;
        setCoding(true);
      }),
    roll: () => void go(roll),
  };
}
