import type { ComponentProps, ReactNode } from 'react';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';

type Kind = 'go' | 'plain' | 'danger';
/** The class of a big round button, for a link that looks like one. */
export const pubButton = (kind: Kind = 'plain') => `pub-b pub-b--${kind}`;

/** A big round button: purple for the way on, grey beside it, red for what can't be undone. */
export function PubButton({
  kind = 'plain',
  busy = false,
  disabled = false,
  type = 'button',
  children,
  ...props
}: Omit<ComponentProps<'button'>, 'className'> & {
  kind?: Kind;
  busy?: boolean;
}) {
  return (
    <button
      {...props}
      type={type}
      className={pubButton(kind)}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
    >
      {busy && (
        <span className="pub-dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      )}
      {children}
    </button>
  );
}

/** What went wrong (`bad`), what to be careful of (`warn`) or what to know (`info`). */
export function PubNote({
  tone,
  title,
  children,
}: {
  tone: 'bad' | 'warn' | 'info';
  title?: string;
  children?: ReactNode;
}) {
  return (
    <div
      className="pub-note"
      data-tone={tone}
      role={tone === 'bad' ? 'alert' : 'status'}
    >
      <NavIcon name={tone === 'info' ? 'info' : 'warn'} />
      <div>
        {title && <b>{title}</b>}
        {children}
      </div>
    </div>
  );
}

/** Where someone is in a short flow: the steps' names are read out, the bars are drawn. */
export function PubSteps({
  label,
  steps,
  current,
}: {
  label: string;
  steps: readonly string[];
  current: number;
}) {
  return (
    <ol className="pub-steps" aria-label={label}>
      {steps.map((step, index) => (
        <li
          key={step}
          data-done={index <= current || undefined}
          aria-current={index === current ? 'step' : undefined}
        >
          <span className="sr-only">{step}</span>
        </li>
      ))}
    </ol>
  );
}

/** A page still being read: its shape, and what is being waited for. */
export function PubSkeleton({ label }: { label: string }) {
  return (
    <div className="pub-skel" role="status">
      <span className="sr-only">{label}</span>
      <i />
      <i />
      <i />
    </div>
  );
}
