import type { ComponentProps } from 'react';

/** A field that ends a link: the link's start is drawn inside the box, before what is typed. */
export function PrefixField({
  id,
  label,
  prefix,
  error,
  good,
  hint,
  ...props
}: Omit<ComponentProps<'input'>, 'className' | 'prefix' | 'id'> & {
  id: string;
  label: string;
  prefix: string;
  error?: string | undefined;
  /** What is right about it: read out when it appears. */
  good?: string | undefined;
  hint?: string | undefined;
}) {
  return (
    <div className="tm-field">
      <label htmlFor={id}>{label}</label>
      <div className="pub-pre" data-bad={error ? true : undefined}>
        <span id={`${id}-prefix`}>{prefix}</span>
        <input
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          {...props}
          id={id}
          className="tm-input"
          aria-invalid={Boolean(error)}
          aria-describedby={`${id}-prefix ${id}-says`}
        />
      </div>
      <div id={`${id}-says`} className="pub-says" aria-live="polite">
        {error ? (
          <p className="pub-bad">{error}</p>
        ) : good ? (
          <p className="pub-good">{good}</p>
        ) : (
          hint && <p className="pub-hint">{hint}</p>
        )}
      </div>
    </div>
  );
}
