'use client';
import { useCallback, useEffect, useId, useState, type FormEvent } from 'react';
import type {
  OpsCollectDispute,
  OpsCollectHeld,
  OpsCollectTransfer,
  OpsCollectUnclaimed,
} from '@tipme/contracts';
import { Button, Card, InputField, Slip, TextareaField } from '@tipme/ui';
import {
  ActionOutcome,
  outcomeOf,
  type ActionOutcomeState,
} from '@/components/ops/action-outcome';
import { refusalWords } from '@/lib/ops-answers';
import { opsAct, opsFetch } from '@/lib/ops-staff-api';

// You collect's landing: the reads and the verified-name change, moved out of the page unchanged
// (plan 2026-12-14-ops-poster-money) so today's page and the poster You collect use one path.

export type CollectOverview = {
  held: OpsCollectHeld;
  review: OpsCollectTransfer[];
  disputes: OpsCollectDispute[];
  unclaimed: OpsCollectUnclaimed[];
};

async function loadOverview(): Promise<CollectOverview | null> {
  const [held, review, disputes, unclaimed] = await Promise.all([
    opsFetch<OpsCollectHeld>('/v1/ops/collect/held'),
    opsFetch<OpsCollectTransfer[]>('/v1/ops/collect/transfers?status=review'),
    opsFetch<OpsCollectDispute[]>('/v1/ops/collect/disputes'),
    opsFetch<OpsCollectUnclaimed[]>('/v1/ops/collect/unclaimed'),
  ]);
  if (!held.ok || !review.ok || !disputes.ok || !unclaimed.ok) return null;
  return {
    held: held.data,
    review: review.data,
    disputes: disputes.data,
    unclaimed: unclaimed.data,
  };
}

/** You collect at a glance: held, transfers in review, disputes and unclaimed, read on load. */
export function useCollectOverview() {
  const [state, setState] = useState<CollectOverview | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    const next = await loadOverview();
    setFailed(next === null);
    if (next) setState(next);
  }, []);
  useEffect(() => {
    void loadOverview().then((next) => {
      setFailed(next === null);
      if (next) setState(next);
    });
  }, []);
  // Open disputes: open, or answered and waiting for the payment partner.
  const open = state?.disputes.filter(
    (d) => d.status === 'open' || d.status === 'responded',
  );
  const ngn = state?.held.totals.find((t) => t.currency === 'NGN');
  return { state, failed, load, open, ngn };
}

export type NameChangeValues = {
  handle: string;
  first: string;
  last: string;
  reason: string;
};

/**
 * Support's change of a verified name (`collect_name.change`): the checks, the request and its
 * outcome. A second person decides. `send` runs the checks again.
 */
export function useNameChange() {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<ActionOutcomeState | null>(null);

  /** The values as sent, or what stops them. */
  const check = (values: NameChangeValues) => {
    const [handle, first, last, reason] = [
      values.handle.trim().replace(/^@/, ''),
      values.first.trim(),
      values.last.trim(),
      values.reason.trim(),
    ];
    if (!handle || !first || !last)
      return { error: 'Write the page’s username and the full new name.' };
    if (reason.length < 10)
      return { error: 'Please write a reason of at least 10 characters.' };
    return { error: null, body: { handle, first, last, reason } };
  };

  const send = async (
    values: NameChangeValues,
    onSent?: () => void,
  ): Promise<ActionOutcomeState | null> => {
    const checked = check(values);
    if (checked.error !== null) {
      setError(checked.error);
      return null;
    }
    const { handle, first, last, reason } = checked.body;
    setBusy(true);
    setError('');
    const answer = await opsAct('/v1/ops/collect/name', {
      method: 'POST',
      body: { handle, first, last, reason },
    });
    setBusy(false);
    if (answer.kind === 'refused') {
      setError(refusalWords(answer));
      return null;
    }
    onSent?.();
    const next = outcomeOf(
      answer,
      `@${handle}’s verified name is changed. Nothing more is sent to them until the payment partner checks the new name with their bank details.`,
      'The name in use stays the same until then.',
    );
    setOutcome(next);
    return next;
  };

  return { error, setError, busy, outcome, check, send };
}

/** Support's change of a verified name (`collect_name.change`): a second person decides. */
export function NameChange() {
  const id = useId();
  const { error, busy, outcome, send: sendChange } = useNameChange();
  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const value = (name: string) => String(data.get(name) ?? '');
    await sendChange(
      {
        handle: value('handle'),
        first: value('first'),
        last: value('last'),
        reason: value('reason'),
      },
      () => form.reset(),
    );
  };
  return (
    <Card className="settings-section">
      <h2>Change a verified name</h2>
      <p className="tm-hint">
        Only after checking it with the person. The name stays locked, and the
        payment partner checks the new name when they add their bank details
        again; transfers to them wait until then.
      </p>
      {outcome && <ActionOutcome outcome={outcome} />}
      <form className="ops-reason" onSubmit={(e) => void send(e)} noValidate>
        <InputField id={`${id}-handle`} name="handle" label="Page username" />
        <InputField
          id={`${id}-first`}
          name="first"
          label="First name, as on their bank account"
          autoComplete="off"
        />
        <InputField
          id={`${id}-last`}
          name="last"
          label="Last name, as on their bank account"
          autoComplete="off"
        />
        <TextareaField
          id={`${id}-reason`}
          name="reason"
          label="What you checked"
          hint="Recorded in the audit log with your name and the time. The names are not."
          maxLength={500}
        />
        {error && (
          <Slip dense tone="error" title="Not done">
            {error}
          </Slip>
        )}
        <Button
          variant="continue"
          type="submit"
          disabled={busy}
          aria-busy={busy}
        >
          Ask for approval
        </Button>
      </form>
    </Card>
  );
}
