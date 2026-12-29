'use client';
import { useCallback, useEffect, useId, useState, type FormEvent } from 'react';
import type { OpsApproval } from '@tipme/contracts';
import { Button, InputField, TextareaField } from '@tipme/ui';
import { useLiveEvents } from '@/components/live/live-provider';
import type { LiveRead } from '@/lib/live-refetch';
import { approveRefusal, refusalWords } from '@/lib/ops-answers';
import { opsFetch } from '@/lib/ops-staff-api';

// Approvals' reads and actions, shared by today's page (app/ops/approvals) and the poster one
// (plan 2026-12-14-ops-poster-now): one code path for every read, approval, rejection and cancel.

const APPROVALS_CHANGED = ['ops.approvals.changed'] as const;

export type Said = {
  tone: 'success' | 'error' | 'neutral';
  title: string;
  text: string;
};

/** What waits, and everything (for History), read again whenever another staff member acts. */
export function useApprovals() {
  const [pending, setPending] = useState<OpsApproval[] | null>(null);
  const [all, setAll] = useState<OpsApproval[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [historyFailed, setHistoryFailed] = useState(false);

  // `live`: the stream started this read (not the person), so it is not staff activity.
  const load = useCallback(async (live?: LiveRead) => {
    const [waiting, everything] = await Promise.all([
      opsFetch<OpsApproval[]>('/v1/ops/approvals?status=pending', live),
      opsFetch<OpsApproval[]>('/v1/ops/approvals', live),
    ]);
    setFailed(!waiting.ok);
    if (waiting.ok) setPending(waiting.data);
    setHistoryFailed(!everything.ok);
    if (everything.ok) setAll(everything.data);
  }, []);
  // Another staff member asks, decides or cancels: the queue reads again (any staff hears it).
  useLiveEvents(APPROVALS_CHANGED, (live) => load(live));
  useEffect(() => {
    // Only the first read waits on this: load's state changes come after its answers.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- nothing is set before the await
    void load();
  }, [load]);
  const closed = all?.filter((row) => row.status !== 'pending') ?? [];
  return { pending, all, closed, failed, historyFailed, load };
}

/** Rejects a waiting request with the second person's reason: null when done, else why not. */
export async function rejectApproval(
  id: string,
  reason: string,
): Promise<string | null> {
  const result = await opsFetch(`/v1/ops/approvals/${id}/reject`, {
    method: 'POST',
    body: { reason },
  });
  return result.ok ? null : refusalWords(result);
}

/** The person who asked cancels their own request: null when done, else why not. */
export async function cancelApproval(id: string): Promise<string | null> {
  const result = await opsFetch(`/v1/ops/approvals/${id}/cancel`, {
    method: 'POST',
    body: {},
  });
  return result.ok ? null : refusalWords(result);
}

/** Staging only: the person who asked approves it themselves. What to say, done or not. */
export async function approveOwn(id: string): Promise<Said> {
  const result = await opsFetch(`/v1/ops/approvals/${id}/approve-own`, {
    method: 'POST',
    body: {},
  });
  if (result.ok)
    return {
      tone: 'success',
      title: 'Approved and done',
      text: 'It ran, and the log says you approved it yourself.',
    };
  const { stillWaiting, unknown, text } = approveRefusal(result);
  return {
    tone: 'error',
    title: unknown
      ? 'We can’t say what happened'
      : stillWaiting
        ? 'Not approved yet'
        : 'This request has closed',
    text,
  };
}

/**
 * Which of these waiting requests the reader may approve themselves: on staging, the ones they made.
 * Anywhere else the API never offers it, so this stays empty. Asked only while something waits.
 */
export function useOwnApprovals(
  waiting: readonly (string | null)[],
): ReadonlySet<string> {
  const [offered, setOffered] = useState<ReadonlySet<string>>(new Set());
  const asked = waiting.filter((id) => id !== null).join();
  useEffect(() => {
    if (!asked) return;
    let gone = false;
    void opsFetch<OpsApproval[]>('/v1/ops/approvals?status=pending').then(
      (result) => {
        if (gone || !result.ok) return;
        setOffered(
          new Set(
            result.data.filter((row) => row.canApproveOwn).map((row) => row.id),
          ),
        );
      },
    );
    return () => {
      gone = true;
    };
  }, [asked]);
  return offered;
}

/** Beside that button, so nobody expects it on the live site. */
export const OWN_APPROVAL_NOTE =
  'This is staging, so you can approve it yourself. The live site won’t let you.';

/**
 * The second person's approval: a code of its own every time, and an optional note. `startOpen`:
 * opened from elsewhere (the poster's held pill), so the code field shows at once.
 */
export function ApproveForm({
  id: requestId,
  onSaid,
  onDecided,
  startOpen = false,
  onBack,
  onBusy,
}: {
  id: string;
  onSaid: (said: Said, how?: { keepFocus: boolean }) => void;
  onDecided: () => void;
  startOpen?: boolean;
  /** Told when the form closes without sending, so whoever opened it can close it too. */
  onBack?: () => void;
  /** Told while the approval is being sent (the poster's sheet stays open meanwhile). */
  onBusy?: (busy: boolean) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(startOpen);
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const note = String(data.get('note') ?? '').trim();
    setBusy(true);
    onBusy?.(true);
    const result = await opsFetch(`/v1/ops/approvals/${requestId}/approve`, {
      method: 'POST',
      body: {
        code: String(data.get('code') ?? ''),
        ...(note ? { reason: note } : {}),
      },
    });
    setBusy(false);
    onBusy?.(false);
    if (result.ok) {
      onSaid({
        tone: 'success',
        title: 'Approved and done',
        text: 'It ran, and the log records you both.',
      });
      onDecided();
      return;
    }
    const { stillWaiting, unknown, text } = approveRefusal(result);
    // Stays in the code field, where they'd try again; the notice is announced from there.
    onSaid(
      {
        tone: 'error',
        title: unknown
          ? 'We can’t say what happened'
          : stillWaiting
            ? 'Not approved yet'
            : 'This request has closed',
        text,
      },
      { keepFocus: stillWaiting },
    );
    if (stillWaiting)
      form.querySelector<HTMLInputElement>('input[name=code]')?.select();
    else onDecided();
  };
  if (!open)
    return (
      <Button variant="continue" onClick={() => setOpen(true)}>
        Approve…
      </Button>
    );
  return (
    <form className="ops-reason" onSubmit={(e) => void submit(e)}>
      <InputField
        id={`${id}-code`}
        name="code"
        label="Authenticator code"
        hint="Each approval takes its own code, however recently you entered one. It runs at once, after the facts are checked again."
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]{6}"
        maxLength={6}
        required
        autoFocus
      />
      <TextareaField
        id={`${id}-note`}
        name="note"
        label="Note (optional)"
        hint="Recorded with your approval. At least 10 characters if you write one."
        minLength={10}
        maxLength={500}
      />
      <div className="ops-actions">
        <Button
          variant="continue"
          type="submit"
          disabled={busy}
          aria-busy={busy}
        >
          Approve and run
        </Button>
        <Button
          variant="quiet"
          onClick={() => {
            setOpen(false);
            onBack?.();
          }}
        >
          Back
        </Button>
      </div>
    </form>
  );
}
