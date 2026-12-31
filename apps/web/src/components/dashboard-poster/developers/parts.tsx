'use client';
import Link from 'next/link';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
  type Ref,
} from 'react';
import type { ApiKeyMode } from '@tipme/contracts';
import { DOCS_URL } from '@/lib/docs-url';
import { developerHref } from '@/lib/developers/developer-paths';
import type { TagTone } from '@/lib/developers/developer-words';
import { Chip } from '../chip';

// The developer dashboard's shared pieces (public API step 6b): the board's GV kit and .dvf parts
// (artifact WuaZC9HXBo6ezBisVDKGG3, #/developers) as React, styled by developers.css under .dpd.

const PATHS = {
  lock: 'M6 11h12v10H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  bank: 'M3 10l9-6 9 6M5 10v8M19 10v8M9 10v8M15 10v8M3 20h18',
  ext: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  plus: 'M12 5v14M5 12h14',
  chev: 'M9 6l6 6-6 6',
  back: 'M15 6l-6 6 6 6',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
  info: 'M12 8h.01M11 12h1v5h1M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
  warn: 'M12 9v4M12 17h.01M10.3 3.9L2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  hook: 'M18 16.98h-5.99c-1.1 0-1.95.94-2.48 1.9A4 4 0 0 1 2 17c.01-.7.2-1.4.57-2M6 17l3.13-5.78c.53-.97.1-2.18-.5-3.1a4 4 0 1 1 6.89-4.06M12 6l3.13 5.73C15.66 12.7 16.9 13 18 13a4 4 0 0 1 0 8',
} as const;
export type IconName = keyof typeof PATHS;

/**
 * A sheet's step changed (or it opened on that step): focus the step's first control, the one
 * marked data-step-focus (fix round 1, I2). Run from the screen, after the sheet's own showModal,
 * which would otherwise move focus to its Close button.
 */
export function useStepFocus(step: string | null) {
  useEffect(() => {
    if (!step) return;
    document
      .querySelector<HTMLElement>('dialog[open] [data-step-focus]')
      ?.focus();
  }, [step]);
}

export function Icon({ name }: { name: IconName }) {
  return (
    <svg
      className="dpd-i"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

export type Said = { before: string; em: string; after: string };

export function Say({ say }: { say: Said }) {
  return (
    <>
      {say.before}
      {say.em && <em>{say.em}</em>}
      {say.after}
    </>
  );
}

/**
 * The giant word (board g.word): its length sets its size, so it always fits. The page's heading
 * when the board gives the head no title (D1), so every screen has one.
 */
export function Word({
  children,
  heading = false,
}: {
  children: string;
  heading?: boolean;
}) {
  const Tag = heading ? 'h1' : 'div';
  return (
    <Tag
      className="dpd-word dp-rl"
      style={{ '--n': children.length } as CSSProperties}
    >
      {children}
    </Tag>
  );
}

/** The poster head (board g.hd). */
export function Head({
  pre,
  chip,
  hi,
  big,
  say,
  acts,
  stamps,
  after,
}: {
  pre?: ReactNode;
  chip?: string;
  hi?: ReactNode;
  big?: ReactNode;
  say?: ReactNode;
  acts?: ReactNode;
  stamps?: ReactNode;
  after?: ReactNode;
}) {
  return (
    <section className="dpd-hd" aria-labelledby={hi ? 'dpd-hi' : undefined}>
      {pre}
      {chip && (
        <span className="dp-rv">
          <Chip>{chip}</Chip>
        </span>
      )}
      {hi && (
        <h1 id="dpd-hi" className="dpd-hi dp-rv">
          {hi}
        </h1>
      )}
      {big}
      {say && <p className="dpd-say dp-rv">{say}</p>}
      {acts && <div className="dpd-acts dp-rv">{acts}</div>}
      {stamps && <div className="dpd-stamps dp-rv">{stamps}</div>}
      {after}
    </section>
  );
}

export function Stamp({
  label,
  value,
  small,
  white = false,
}: {
  label: string;
  value: ReactNode;
  small?: string;
  white?: boolean;
}) {
  return (
    <div className={`dpd-stamp${white ? ' w' : ''}`}>
      <span>{label}</span>
      <b>{value}</b>
      {small && <small>{small}</small>}
    </div>
  );
}

export function Card({
  title,
  children,
  className,
  label,
}: {
  title?: string;
  children: ReactNode;
  className?: string;
  /** A name for the card when it has no title (a region a screen reader can find). */
  label?: string;
}) {
  const id = useId();
  return (
    <section
      className={`dpd-card dp-rv${className ? ` ${className}` : ''}`}
      aria-label={title ? undefined : label}
      aria-labelledby={title ? id : undefined}
    >
      {title && <h3 id={id}>{title}</h3>}
      {children}
    </section>
  );
}

export function Tag({
  tone,
  dot = false,
  children,
}: {
  tone: TagTone;
  dot?: boolean;
  children: ReactNode;
}) {
  return (
    <span className={`dpd-tag ${tone}`}>
      {dot && <i className="d" aria-hidden="true" />}
      {children}
    </span>
  );
}

export function Mono({ children }: { children: ReactNode }) {
  return <code className="dpd-mono">{children}</code>;
}

export type PillTone = 'p' | 'k' | 'ghost' | 'danger';

/** A board pill: a link with `href`, else a button. */
export function Pill({
  tone,
  sm = false,
  icon,
  href,
  onClick,
  disabled = false,
  busy = false,
  autoFocus = false,
  children,
  ...aria
}: {
  tone: PillTone;
  sm?: boolean;
  icon?: IconName;
  href?: string;
  onClick?: (event: MouseEvent<HTMLElement>) => void;
  disabled?: boolean;
  busy?: boolean;
  /** Focus it when it appears (a sheet's next step, fix round 1 I2). */
  autoFocus?: boolean;
  children: ReactNode;
  'aria-expanded'?: boolean;
  'aria-controls'?: string;
  'aria-describedby'?: string;
  type?: 'button' | 'submit';
}) {
  const className = `dpd-pill ${tone}${sm ? ' sm' : ''}`;
  const inner = (
    <>
      {icon && <Icon name={icon} />}
      {children}
    </>
  );
  if (href !== undefined)
    return (
      <Link className={className} href={href} onClick={onClick}>
        {inner}
      </Link>
    );
  return (
    <button
      type={aria.type ?? 'button'}
      className={className}
      onClick={onClick}
      autoFocus={autoFocus}
      data-step-focus={autoFocus || undefined}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      aria-expanded={aria['aria-expanded']}
      aria-controls={aria['aria-controls']}
      aria-describedby={aria['aria-describedby']}
    >
      {inner}
    </button>
  );
}

/** A docs link (board dlink with the ext mark): opens the docs site in a new tab. */
export function DocLink({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  return (
    <a className="dpd-link" href={href} target="_blank" rel="noreferrer">
      {children}
      <Icon name="ext" />
      <span className="dpd-sr"> (opens in a new tab)</span>
    </a>
  );
}

export const DOCS = DOCS_URL;
export const docs = {
  quickStart: `${DOCS}/quick-start`,
  keys: `${DOCS}/guides/api-keys`,
  testMode: `${DOCS}/guides/test-mode`,
  webhooks: `${DOCS}/guides/webhooks`,
  errors: `${DOCS}/errors`,
  reference: `${DOCS}/reference`,
  button: `${DOCS}/guides/button-and-widget`,
  connect: `${DOCS}/guides/connect-with-tipme`,
} as const;
/** The six to start with, on the website and in the apps. */
export const GUIDES: readonly (readonly [name: string, href: string])[] = [
  ['Quick start', docs.quickStart],
  ['Keys and scopes', docs.keys],
  ['Test mode', docs.testMode],
  ['Webhooks', docs.webhooks],
  ['Errors', docs.errors],
  ['API reference', docs.reference],
];

export type SlipTone = 'waiting' | 'unsure' | 'error' | 'done';
const SLIP_ICON: Record<SlipTone, IconName> = {
  waiting: 'clock',
  unsure: 'info',
  error: 'warn',
  done: 'check',
};

/** A paper notice (board g.slip). `alert` for a refusal that has just happened. */
export function Slip({
  tone,
  title,
  children,
  actions,
  alert = false,
  label,
  stepFocus = false,
  ref,
}: {
  tone: SlipTone;
  title?: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  alert?: boolean;
  /** A group name, for a confirm slip (its buttons belong to it). */
  label?: string;
  /** Takes focus when its sheet steps back to it (useStepFocus). */
  stepFocus?: boolean;
  ref?: Ref<HTMLDivElement>;
}) {
  return (
    <div
      ref={ref}
      className={`dpd-slip ${tone} dp-rv`}
      role={alert ? 'alert' : label ? 'group' : undefined}
      aria-label={label}
      tabIndex={stepFocus ? -1 : undefined}
      data-step-focus={stepFocus || undefined}
    >
      <span className="dpd-slip-ic" aria-hidden="true">
        <Icon name={SLIP_ICON[tone]} />
      </span>
      <div className="dpd-slip-t">
        {title && <b>{title}</b>}
        {children && <span>{children}</span>}
        {actions && <div className="dpd-btns">{actions}</div>}
      </div>
    </div>
  );
}

export type FieldControl = {
  id: string;
  className: string;
  'aria-invalid': boolean;
  'aria-describedby': string | undefined;
};

/** A field (board g.field): label, box, hint and the refusal under it. */
export function Field({
  id,
  label,
  hint,
  error,
  className,
  children,
}: {
  id: string;
  label: string;
  hint?: ReactNode;
  error?: string;
  className?: string;
  children: (control: FieldControl) => ReactNode;
}) {
  const describedBy =
    [hint ? `${id}-hint` : '', error ? `${id}-err` : '']
      .filter(Boolean)
      .join(' ') || undefined;
  return (
    <div className={`dpd-field${className ? ` ${className}` : ''}`}>
      <label htmlFor={id}>{label}</label>
      {children({
        id,
        className: `dpd-inp${error ? ' bad' : ''}`,
        'aria-invalid': Boolean(error),
        'aria-describedby': describedBy,
      })}
      {hint && (
        <span id={`${id}-hint`} className="dpd-fhint">
          {hint}
        </span>
      )}
      {error && (
        <span id={`${id}-err`} className="dpd-err">
          <Icon name="warn" />
          {error}
        </span>
      )}
    </div>
  );
}

/** A radio or checkbox with its line under it (board g.radio, g.chk). */
export function Choice({
  type,
  name,
  label,
  small,
  checked,
  disabled = false,
  autoFocus = false,
  onChange,
}: {
  type: 'radio' | 'checkbox';
  name: string;
  label: ReactNode;
  small?: string;
  checked: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="dpd-chk">
      <input
        type={type}
        name={name}
        checked={checked}
        disabled={disabled}
        autoFocus={autoFocus}
        data-step-focus={autoFocus || undefined}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>
        {label}
        {small && <small>{small}</small>}
      </span>
    </label>
  );
}

/**
 * Copy to the clipboard; says so in the button for a moment. A refused copy says so too, so the
 * value can still be selected and copied by hand (fix round 1, M12).
 */
export function CopyPill({
  value,
  tone = 'p',
  label = 'Copy',
  autoFocus = false,
  onCopied,
}: {
  value: string;
  tone?: PillTone;
  label?: string;
  autoFocus?: boolean;
  /** After the clipboard took it (not when copying failed). */
  onCopied?: () => void;
}) {
  const [said, setSaid] = useState<'' | 'done' | 'failed'>('');
  const copy = async () => {
    try {
      if (!navigator.clipboard) throw new Error('no clipboard');
      await navigator.clipboard.writeText(value);
      setSaid('done');
      onCopied?.();
      setTimeout(() => setSaid(''), 2000);
    } catch {
      setSaid('failed');
    }
  };
  return (
    <>
      <Pill
        tone={tone}
        sm
        icon="copy"
        autoFocus={autoFocus}
        onClick={() => void copy()}
      >
        {said === 'done' ? 'Copied' : label}
      </Pill>
      <span
        className={said === 'failed' ? 'dpd-status bad' : 'dpd-sr'}
        role="status"
      >
        {said === 'done'
          ? 'Copied to your clipboard.'
          : said === 'failed'
            ? 'Couldn’t copy: select it and copy.'
            : ''}
      </span>
    </>
  );
}

/**
 * A secret shown once holds its sheet until it is copied (owner, 19 Dec 2026): Escape, the backdrop
 * or the swipe ask first, in the sheet. Keyed by the secret, so each new one is held again.
 * `sheet` goes on the PosterSheet, `reveal` on the Reveal.
 */
export function useRevealHold(secret: string | null) {
  const [copied, setCopied] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const held = secret !== null && copied !== secret;
  return {
    sheet: {
      held,
      onHeldDismiss: () => setAsking(secret),
    },
    reveal: {
      held,
      asking: held && asking === secret,
      onAsk: () => setAsking(secret),
      onCopied: () => setCopied(secret),
      onKeepOpen: () => setAsking(null),
    },
  };
}

/** Shown once (board reveal): the warning, the value, Copy, then "I’ve saved it". */
export function Reveal({
  label,
  value,
  what,
  after,
  onDone,
  held = false,
  asking = false,
  onAsk,
  onCopied,
  onKeepOpen,
}: {
  label: string;
  value: string;
  what: 'key' | 'secret';
  after?: ReactNode;
  onDone: () => void;
  /** Not copied yet: "I’ve saved it" asks first, as Escape and the backdrop do (useRevealHold). */
  held?: boolean;
  /** Escape or the backdrop before a copy: ask whether to close (useRevealHold). */
  asking?: boolean;
  onAsk?: () => void;
  onCopied?: () => void;
  onKeepOpen?: () => void;
}) {
  const box = useRef<HTMLDivElement | null>(null);
  // Copied by hand (selected, then the keyboard or the menu) counts as copied too, when the whole
  // secret was selected (review of #554, M4). On the document: the copy event goes to the focused
  // element, which needn't be the code.
  useEffect(() => {
    if (!onCopied) return;
    const copied = () => {
      if (window.getSelection()?.toString().includes(value)) onCopied();
    };
    document.addEventListener('copy', copied);
    return () => document.removeEventListener('copy', copied);
  }, [onCopied, value]);
  return (
    <div ref={box}>
      <p className="dpd-once" role="note">
        <Icon name="lock" />
        <span>
          Copy it now. You won’t see this {what} again: TipMe keeps only a
          fingerprint of it.
        </span>
      </p>
      <div className="dpd-secret">
        <span className="dpd-lab">{label}</span>
        <code data-testid="dpd-revealed">{value}</code>
        <div className="dpd-btns">
          {/* The sheet's new step: focus goes to Copy (fix round 1, I2). */}
          <CopyPill value={value} autoFocus onCopied={onCopied} />
        </div>
      </div>
      {after}
      {asking ? (
        <CloseAsk
          what={what}
          onKeep={() => {
            onKeepOpen?.();
            // Back to Copy, the thing still to do.
            requestAnimationFrame(() =>
              box.current
                ?.querySelector<HTMLElement>('.dpd-secret button')
                ?.focus(),
            );
          }}
          onClose={onDone}
        />
      ) : (
        <div className="dpd-btns">
          {/* Before a copy it asks, as Escape does: the owner's "open until copied" (review of
              #554, I1). Close anyway is the way out without one. */}
          <Pill tone="k" onClick={held && onAsk ? onAsk : onDone}>
            I’ve saved it
          </Pill>
        </div>
      )}
    </div>
  );
}

/**
 * "Close without copying?" in the sheet (owner, 19 Dec 2026): two equal choices, read out as an
 * alert, focus on Keep it open (the safe one). Escape again keeps it open (the sheet stays held).
 */
function CloseAsk({
  what,
  onKeep,
  onClose,
}: {
  what: 'key' | 'secret';
  onKeep: () => void;
  onClose: () => void;
}) {
  const box = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    box.current?.querySelector('button')?.focus();
  }, []);
  return (
    <div ref={box}>
      <Slip
        tone="waiting"
        alert
        title={`Close without copying? You won’t see this ${what} again.`}
        actions={
          <>
            <Pill tone="ghost" sm onClick={onKeep}>
              Keep it open
            </Pill>
            <Pill tone="ghost" sm onClick={onClose}>
              Close anyway
            </Pill>
          </>
        }
      />
    </div>
  );
}

/** Loading rows (board g.skeleton). */
export function LoadingCard({ label }: { label: string }) {
  return (
    <section className="dpd-card" aria-busy="true">
      <div role="status" aria-label={label}>
        {[0, 1, 2, 3, 4].map((i) => (
          <div className="dpd-row" key={i}>
            <span
              className="dpd-sk"
              style={{ width: `${40 + ((i * 17) % 45)}%` }}
            />
            <span
              className="dpd-sk"
              style={{ width: 70, marginLeft: 'auto' }}
            />
          </div>
        ))}
      </div>
    </section>
  );
}

/** A read that failed (board g.loadFailed). */
export function Failed({
  title,
  onRetry,
}: {
  title: string;
  onRetry: () => void;
}) {
  return (
    <Slip
      tone="error"
      title={title}
      actions={
        <Pill tone="k" sm onClick={onRetry}>
          Try again
        </Pill>
      }
    >
      This is usually brief. Please try again.
    </Slip>
  );
}

/** Live picked while the live API is closed (board liveClosed). */
export function LiveClosed({
  what,
  onTest,
}: {
  what: string;
  onTest: () => void;
}) {
  return (
    <Slip
      tone="unsure"
      title="The live API isn’t open yet."
      actions={
        <Pill tone="k" sm onClick={onTest}>
          Switch to Test
        </Pill>
      }
    >
      Test mode works now: build everything with test keys and test endpoints.{' '}
      {what} can be made here once TipMe opens the live API.
    </Slip>
  );
}

export type DevTab = 'd1' | 'd2' | 'd3' | 'd4' | 'd5' | 'a1' | 'b1';
const TABS: [DevTab, string, string][] = [
  ['d1', 'Overview', developerHref.home],
  ['d2', 'API keys', developerHref.keys],
  ['d3', 'Webhooks', developerHref.webhooks],
  ['d4', 'Request log', developerHref.log],
  ['d5', 'Usage', developerHref.usage],
  // Connect with TipMe (step 8, board A1): only while the oauth_apps switch is on.
  ['a1', 'Apps', developerHref.apps],
  ['b1', 'Button & links', developerHref.button],
];

/**
 * The Developers sub-nav and the Test/Live switch (board sub()). Button & links (step 7, B1) has no
 * switch: the button needs no key and opens the real tip page, so its line says so instead.
 */
export function SubNav({
  tab,
  mode,
  setMode,
  apps = false,
}: {
  tab: DevTab;
  mode: ApiKeyMode;
  setMode: (mode: ApiKeyMode) => void;
  /** The Apps tab shows (oauth_apps on). */
  apps?: boolean;
}) {
  return (
    <>
      <div className="dpd-bar dp-rv">
        <nav className="dpd-nav" aria-label="Developers">
          {TABS.filter(([id]) => id !== 'a1' || apps || tab === 'a1').map(
            ([id, label, href]) => (
              <Link
                key={id}
                href={href}
                aria-current={id === tab ? 'page' : undefined}
              >
                {label}
              </Link>
            ),
          )}
        </nav>
        {tab !== 'b1' && tab !== 'a1' && (
          <div className="dpd-mode">
            <b aria-hidden="true">Mode</b>
            <div className="dpd-seg" role="group" aria-label="Mode">
              {(['test', 'live'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={mode === m}
                  onClick={() => setMode(m)}
                >
                  {m === 'live' ? 'Live' : 'Test'}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      <p
        className={`dpd-line dp-rv${mode === 'live' || tab === 'b1' ? ' live' : ''}`}
      >
        <i aria-hidden="true" />
        {tab === 'b1'
          ? 'No keys and no test mode: the button opens your real tip page, so tips through it are real.'
          : tab === 'a1'
            ? 'One app works in test and live. Test connections never touch real money.'
            : mode === 'live'
              ? 'Live mode: keys here take real tips.'
              : 'Test mode: nothing here touches real money.'}
      </p>
    </>
  );
}
