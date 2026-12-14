'use client';
import { useId, useState, type FormEvent } from 'react';
import type { OpsGivingOrganisationDetail } from '@tipme/contracts';
import { Button, Slip, TextareaField } from '@tipme/ui';
import { askForMore } from '@/lib/giving/ops-api';
import { givingRefusal } from '@/lib/giving/ops-refusal';

/**
 * Task 5's "ask for more" on a sent Giving submission (Task 16 fix round 1, I1): a note the
 * organisation's owner is emailed, and a reason for the audit log. One person on `giving.manage`.
 * Neutral about how verification happens (O1): it asks for information, never names documents.
 */
export function GivingAskMore({
  organisationId,
  open: openLabel = 'Ask for more…',
  startOpen = false,
  onCancel,
  onBusy,
  onDone,
}: {
  organisationId: string;
  open?: string;
  /** Opens on its form (a poster sheet that already asked); default off: today's button first. */
  startOpen?: boolean;
  /** Cancel also tells this (the poster's sheet closes). */
  onCancel?: () => void;
  /**
   * Told when a send starts and ends (a poster sheet stays open meanwhile); given, Cancel waits for
   * the answer too. Today's pages pass none and keep today's live Cancel.
   */
  onBusy?: (busy: boolean) => void;
  onDone: (detail: OpsGivingOrganisationDetail) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(startOpen);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    // One request at a time (a poster sheet's form; today's button is disabled meanwhile too).
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const note = String(data.get('note') ?? '').trim();
    const reason = String(data.get('reason') ?? '').trim();
    if (!note)
      return setError('Write what the organisation should send or change.');
    if (reason.length < 10)
      return setError('Please write a reason of at least 10 characters.');
    setBusy(true);
    onBusy?.(true);
    setError('');
    const result = await askForMore(organisationId, { reason, note });
    setBusy(false);
    onBusy?.(false);
    if (!result.ok) return setError(givingRefusal(result, 'ask it for more'));
    setOpen(false);
    onDone(result.data);
  };

  if (!open)
    return (
      <Button variant="secondary" onClick={() => setOpen(true)}>
        {openLabel}
      </Button>
    );
  return (
    <form className="ops-reason" onSubmit={(e) => void send(e)} noValidate>
      <TextareaField
        id={`${id}-note`}
        name="note"
        label="What should the organisation send or change?"
        hint="Emailed to the organisation’s owner as you write it."
        maxLength={500}
        autoFocus
      />
      <TextareaField
        id={`${id}-reason`}
        name="reason"
        label="Why are you asking?"
        hint="Recorded in the audit log with your name and the time."
        maxLength={500}
      />
      {error && (
        <Slip dense tone="error" title="Not done">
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
          Send the request
        </Button>
        <Button
          variant="quiet"
          disabled={onBusy ? busy : undefined}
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
