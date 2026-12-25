'use client';
import {
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
  type TextareaHTMLAttributes,
} from 'react';
import { AccountContext } from '@/components/account/account-context';
import { useRevealHold } from '@/components/dashboard-poster/developers/parts';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { PosterSheet } from '@/components/dashboard-poster/poster-sheet';
import { developerApi } from '@/lib/developers/developer-api';
import { maskEmail, refusal } from '@/lib/developers/developer-words';
import type { SessionResult } from '@/lib/session-client';
import { Bone, Tag } from './parts';
import { Main, Problem, Quiet, SetSheet } from './settings-parts';
import { DigitsField } from './withdraw-pin';

// The small pieces the redesigned Developers is made of (batch 4, approved 24 Dec 2026).

export type Read<T> =
  | { kind: 'loading' }
  | { kind: 'failed'; status: number }
  | { kind: 'ok'; data: T };
const LOADING = { kind: 'loading' } as const;

/**
 * One read of the developer routes, done again whenever `read` changes (wrap it in useCallback).
 * Read again, what is on screen stays until the answer, and stays if there is none.
 */
export function useRead<T>(read: () => Promise<SessionResult<T>>) {
  const [held, setHeld] = useState<{ of: unknown; value: Read<T> }>({
    of: null,
    value: LOADING,
  });
  const turn = useRef(0);
  const reload = useCallback(async () => {
    turn.current += 1;
    const mine = turn.current;
    const result = await read();
    if (mine !== turn.current) return;
    setHeld((was) =>
      result.ok
        ? { of: read, value: { kind: 'ok', data: result.data } }
        : was.of === read && was.value.kind === 'ok'
          ? was
          : { of: read, value: { kind: 'failed', status: result.status } },
    );
  }, [read]);
  useEffect(() => {
    void reload();
    return () => {
      turn.current += 1;
    };
  }, [reload]);
  const set = (data: T) => setHeld({ of: read, value: { kind: 'ok', data } });
  const value: Read<T> = held.of === read ? held.value : LOADING;
  return { value, reload, set };
}

/** Grey rows while a tab's own read runs; the heading and tabs above are already there. */
export const Wait = ({ words }: { words: string }) => (
  <div role="status" className="dr-card dr-bones">
    <span className="sr-only">{words}</span>
    <Bone height={24} width="40%" />
    <Bone height={52} />
    <Bone height={52} />
  </div>
);

export function Failed({
  what,
  onRetry,
}: {
  /** "Your keys" */
  what: string;
  onRetry: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <section className="dr-card" role="alert">
      <p className="dr-lead">{what} didn’t load.</p>
      <p className="dr-quiet">Check your connection and try again.</p>
      <div className="dr-acts">
        <button
          type="button"
          className="dr-btn dr-btn--white dr-btn--small"
          aria-busy={busy}
          onClick={() => {
            if (busy) return;
            setBusy(true);
            void onRetry().finally(() => setBusy(false));
          }}
        >
          Try again
        </button>
      </div>
    </section>
  );
}

export const None = ({
  title,
  words,
  children,
}: {
  title: string;
  words?: ReactNode;
  children?: ReactNode;
}) => (
  <section className="dr-card">
    <p className="dr-lead">{title}</p>
    {words && <p className="dr-quiet">{words}</p>}
    {children && <div className="dr-acts">{children}</div>}
  </section>
);

/** Something copied word for word: code, an address, or a secret shown this once. */
export function Copyable({
  text,
  label = 'Copy',
  testId,
  disabled,
  onCopied,
}: {
  text: string;
  label?: string;
  testId?: string;
  disabled?: boolean;
  onCopied?: () => void;
}) {
  const [said, setSaid] = useState<'' | 'done' | 'by-hand'>('');
  const code = useRef<HTMLElement>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  // Selected and copied by hand counts too, when all of it was.
  useEffect(() => {
    if (!onCopied) return;
    const copied = () => {
      if (window.getSelection()?.toString().includes(text)) onCopied();
    };
    document.addEventListener('copy', copied);
    return () => document.removeEventListener('copy', copied);
  }, [onCopied, text]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setSaid('done');
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setSaid(''), 2400);
      onCopied?.();
    } catch {
      // Refused: it is selected, for them to copy.
      if (code.current) window.getSelection()?.selectAllChildren(code.current);
      setSaid('by-hand');
    }
  };
  return (
    <div className="dr-code">
      <pre tabIndex={0}>
        <code ref={code} data-testid={testId}>
          {text}
        </code>
      </pre>
      <button
        type="button"
        className="dr-btn dr-btn--small"
        disabled={disabled}
        onClick={() => void copy()}
      >
        <NavIcon name={said === 'done' ? 'check' : 'copy'} />
        {said === 'done' ? 'Copied' : label}
      </button>
      <span
        role="status"
        className={said === 'by-hand' ? 'dr-code__say' : 'sr-only'}
      >
        {said === 'done'
          ? 'Copied'
          : said === 'by-hand'
            ? 'It’s selected. Copy it from here.'
            : ''}
      </span>
    </div>
  );
}

export type Once = {
  title: string;
  what: 'key' | 'secret';
  value: string;
  after?: ReactNode;
};

/**
 * A key or secret shown this once (owner, 19 Dec 2026): the sheet stays until it is copied, and any
 * other way out asks first.
 */
export function OnceSheet({
  once,
  onDone,
}: {
  once: Once;
  onDone: () => void;
}) {
  const hold = useRevealHold(once.value);
  const { asking, onAsk, onCopied, onKeepOpen, held } = hold.reveal;
  return (
    <PosterSheet
      open
      onClose={onDone}
      title={once.title}
      className="dr-setsheet"
      testId="dr-once"
      {...hold.sheet}
    >
      <p className="dr-soft">You won’t see it again.</p>
      <Copyable
        text={once.value}
        label={`Copy ${once.what}`}
        testId="dr-once-value"
        onCopied={onCopied}
      />
      {once.after && <p className="dr-fine">{once.after}</p>}
      {asking ? (
        <div className="dr-slip" role="alert">
          <b>Close without copying?</b>
          You won’t see this {once.what} again.
          <div className="dr-acts">
            <button
              type="button"
              autoFocus
              className="dr-btn dr-btn--white dr-btn--small"
              onClick={onKeepOpen}
            >
              Keep it open
            </button>
            <button
              type="button"
              className="dr-btn dr-btn--white dr-btn--small"
              onClick={onDone}
            >
              Close anyway
            </button>
          </div>
        </div>
      ) : (
        <Main type="button" onClick={held ? onAsk : onDone}>
          I’ve saved it
        </Main>
      )}
    </PosterSheet>
  );
}

/**
 * The code sent to their email before anything live is made: `ask` sends one (its answer is why it
 * couldn't), `refused` says whether an answer was about the code, and shows it.
 */
export function useEmailCode() {
  const email = useContext(AccountContext)?.account?.email ?? null;
  const [code, setCode] = useState('');
  const [problem, setProblem] = useState('');
  const [said, setSaid] = useState('');
  const send = async (): Promise<string> => {
    const result = await developerApi.keyCode();
    return result.ok ? '' : refusal(result);
  };
  return {
    email,
    code,
    problem,
    said,
    type: (next: string) => {
      setCode(next);
      setProblem('');
    },
    ask: async () => {
      const failed = await send();
      setCode('');
      setProblem('');
      setSaid('');
      return failed;
    },
    again: async () => {
      setSaid('');
      setSaid((await send()) || 'We sent a new code.');
    },
    ready: () => {
      if (code.length === 6) return true;
      setProblem('Enter the 6-digit code we emailed you.');
      return false;
    },
    refused: (result: { code: string; fields?: string[] }): boolean => {
      const typedWrong =
        result.code === 'VALIDATION_FAILED' &&
        result.fields?.includes('emailCode');
      if (
        !typedWrong &&
        !['CODE_INVALID', 'CODE_EXPIRED', 'SIGN_IN_LOCKED'].includes(
          result.code,
        )
      )
        return false;
      setProblem(refusal(typedWrong ? { code: 'CODE_INVALID' } : result));
      return true;
    },
  };
}
export type EmailCode = ReturnType<typeof useEmailCode>;

export function EmailCodeSheet({
  code,
  yes,
  busy,
  onSubmit,
  onClose,
}: {
  code: EmailCode;
  /** What the button does: "Make the key". */
  yes: string;
  busy: boolean;
  onSubmit: () => void;
  onClose: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (code.ready()) onSubmit();
    else input.current?.focus();
  };
  return (
    <SetSheet title="Check your email" busy={busy} onClose={onClose}>
      <form noValidate onSubmit={submit}>
        <p className="dr-soft">We sent a code to {maskEmail(code.email)}.</p>
        <DigitsField
          label="The 6-digit code"
          length={6}
          value={code.code}
          onChange={code.type}
          problem={code.problem}
          inputRef={input}
        />
        <Main busy={busy}>{yes}</Main>
      </form>
      <Quiet disabled={busy} onClick={() => void code.again()}>
        Send a new code
      </Quiet>
      <p className="dr-fine" role="status">
        {code.said}
      </p>
    </SetSheet>
  );
}

/** Pick one, or some. `code` is the API's own name for it, for whoever is writing the code. */
export function Choices<T extends string>({
  legend,
  type = 'radio',
  options,
  chosen,
  error,
  disabled,
  onChange,
}: {
  legend: string;
  type?: 'radio' | 'checkbox';
  options: { id: T; name: string; small?: string; code?: string }[];
  chosen: readonly T[];
  error?: string;
  disabled?: boolean;
  onChange: (id: T, on: boolean) => void;
}) {
  const name = useId();
  return (
    <fieldset
      className="dr-choices dr-dev__choices"
      disabled={disabled}
      aria-describedby={`${name}-problem`}
    >
      <legend>{legend}</legend>
      {options.map((option) => (
        <label key={option.id}>
          <input
            type={type}
            name={name}
            checked={chosen.includes(option.id)}
            onChange={(event) => onChange(option.id, event.target.checked)}
          />
          <span>
            {option.name}
            {option.small && <small>{option.small}</small>}
            {option.code && (
              <small>
                <code>{option.code}</code>
              </small>
            )}
          </span>
        </label>
      ))}
      <Problem id={`${name}-problem`} text={error} />
    </fieldset>
  );
}

/** Several lines: addresses, one on each, or a note. */
export function LinesField({
  label,
  hint,
  error,
  ...area
}: {
  label: string;
  hint?: ReactNode;
  error?: string;
} & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const id = useId();
  return (
    <>
      <label className="dr-field" htmlFor={id}>
        {label}
      </label>
      <textarea
        autoCapitalize="none"
        spellCheck={false}
        rows={2}
        {...area}
        id={id}
        className="dr-input dr-input--long"
        aria-invalid={error ? true : undefined}
        aria-describedby={`${id}-hint ${id}-problem`}
      />
      {hint && (
        <p id={`${id}-hint`} className="dr-hint">
          {hint}
        </p>
      )}
      <Problem id={`${id}-problem`} text={error} />
    </>
  );
}

/** A tag, or a plain one for a state that is neither good nor bad. */
export const Mark = ({
  tone,
  children,
}: {
  tone: 'plain' | 'wait' | 'good' | 'bad';
  children: ReactNode;
}) =>
  tone === 'plain' ? (
    <span className="dr-tag dr-dev__plain">{children}</span>
  ) : (
    <Tag tone={tone}>{children}</Tag>
  );

/** A row in a white list that opens something. */
export const OpenRow = ({
  title,
  after,
  children,
  onClick,
  disabled,
}: {
  title: ReactNode;
  children?: ReactNode;
  after?: ReactNode;
  disabled?: boolean;
  onClick: () => void;
}) => (
  <button
    type="button"
    className="dr-row dr-row--go"
    disabled={disabled}
    onClick={onClick}
  >
    <span className="dr-row__words">
      <b>{title}</b>
      {children && <small>{children}</small>}
    </span>
    {after}
    <NavIcon name="chev" />
  </button>
);

/** Where a new form's mistakes are: the first field that has one takes focus. */
export const focusFirstMistake = (form: HTMLElement | null) =>
  requestAnimationFrame(() =>
    form
      ?.querySelector<HTMLElement>(
        '[aria-invalid="true"], fieldset:has(.dr-problem:not(:empty)) input',
      )
      ?.focus(),
  );
