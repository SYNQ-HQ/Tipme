'use client';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { Button, Slip, TextareaField } from '@tipme/ui';

/**
 * A button that opens a short form asking for the written reason every admin change needs
 * (10–500 characters; it goes into the audit log).
 */
export function ReasonAction({
  open: openLabel,
  field,
  submit,
  onSubmit,
  variant = 'secondary',
  hint = 'Recorded in the audit log with your name and the time.',
  errorTitle = 'Not done',
  startOpen = false,
  onCancel,
  holdMidSend = false,
  children,
}: {
  open: string;
  field: string;
  submit: string;
  /** The reason, and the form's own data for any field in `children`. */
  onSubmit: (reason: string, form: FormData) => Promise<string | null>;
  variant?: 'primary' | 'secondary' | 'quiet';
  /** Who reads the text; say so plainly when it is not only staff. */
  hint?: string;
  /** Where a failure can't say that nothing happened. */
  errorTitle?: string;
  /** Opened from elsewhere (a row's own button): the form shows at once. */
  startOpen?: boolean;
  /** Told when the form closes without sending, so whoever opened it can close it too. */
  onCancel?: () => void;
  /**
   * A poster sheet's form: Cancel waits for the answer, so it is always said. Off by default, so
   * every page that doesn't ask keeps today's live Cancel.
   */
  holdMidSend?: boolean;
  /** Fields asked for above the reason. */
  children?: ReactNode;
}) {
  const id = useId();
  const [open, setOpen] = useState(startOpen);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const reason = String(form.get('reason') ?? '').trim();
    if (reason.length < 10) {
      setError('Please write at least 10 characters.');
      return;
    }
    setBusy(true);
    setError('');
    const problem = await onSubmit(reason, form);
    setBusy(false);
    if (problem) setError(problem);
    else setOpen(false);
  };
  // The OpsShell board's Pattern 3: the button that leads (`primary`) and the one that names the
  // action are black. Purple stays the signature, not the colour of every admin change.
  if (!open)
    return (
      <Button
        variant={variant === 'primary' ? 'continue' : variant}
        onClick={() => setOpen(true)}
      >
        {openLabel}
      </Button>
    );
  return (
    <form className="ops-reason" onSubmit={(e) => void send(e)}>
      {children}
      <TextareaField
        id={`${id}-reason`}
        name="reason"
        label={field}
        hint={hint}
        minLength={10}
        maxLength={500}
        required
        autoFocus={!children}
      />
      {error && (
        <Slip dense tone="error" title={errorTitle}>
          {error}
        </Slip>
      )}
      <div className="ops-actions">
        <Button
          type="submit"
          variant="continue"
          disabled={busy}
          aria-busy={busy}
        >
          {submit}
        </Button>
        <Button
          variant="quiet"
          disabled={holdMidSend ? busy : undefined}
          onClick={() => {
            setOpen(false);
            onCancel?.();
          }}
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}
