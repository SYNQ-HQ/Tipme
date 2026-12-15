'use client';
import { useCallback, useEffect, useState } from 'react';
import {
  OPS_GIVING_QUEUE_PAGE,
  type GivingOrganisationStatus,
  type GivingVerificationState,
  type OpsGivingOrganisationDetail,
  type OpsGivingQueueRow,
} from '@tipme/contracts';
import {
  outcomeOf,
  type ActionOutcomeState,
} from '@/components/ops/action-outcome';
import { givingRefusal } from '@/lib/giving/ops-refusal';
import { changeOrganisation, loadQueue } from '@/lib/giving/ops-api';
import { outcomeIsUnknown, refusalWords } from '@/lib/ops-answers';

export type QueueFilter = 'submitted' | 'more_needed';
/** A queue row, and what staff changed on it here (kept in view so they see what they did). */
export type QueueRow = OpsGivingQueueRow & {
  changed?: {
    status: GivingOrganisationStatus;
    state: GivingVerificationState;
  };
};

/**
 * The verifications queue (Task 16, ruling G-R41, on Task 5's queue), lifted unchanged out of
 * today's page so it and the poster (plan 2026-12-14-ops-poster-giving) share one path: the read a
 * page at a time, Show more, Verify (Task 5's serious action) and what asking for more changed.
 */
export function useGivingQueue() {
  const [filter, setFilterState] = useState<QueueFilter>('submitted');
  const [rows, setRows] = useState<QueueRow[] | null>(null);
  const [more, setMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreFailed, setMoreFailed] = useState('');
  const [outcome, setOutcome] = useState<ActionOutcomeState | null>(null);

  const first = useCallback(async (state: QueueFilter) => {
    const result = await loadQueue(state);
    setFailed(!result.ok);
    if (result.ok) {
      setRows(result.data);
      setMore(result.data.length === OPS_GIVING_QUEUE_PAGE);
    }
    return result.ok;
  }, []);
  useEffect(() => {
    let current = true;
    void loadQueue(filter).then((result) => {
      if (!current) return;
      setFailed(!result.ok);
      if (result.ok) {
        setRows(result.data);
        setMore(result.data.length === OPS_GIVING_QUEUE_PAGE);
      }
    });
    return () => {
      current = false;
    };
  }, [filter]);

  /** The other list loads afresh: no rows from this one meanwhile. */
  const setFilter = (next: QueueFilter) => {
    setRows(null);
    setOutcome(null);
    setFilterState(next);
  };

  const showMore = async () => {
    const last = rows?.at(-1);
    if (!last) return;
    setLoadingMore(true);
    setMoreFailed('');
    const result = await loadQueue(filter, last.verificationId);
    setLoadingMore(false);
    if (!result.ok) return setMoreFailed(refusalWords(result));
    setRows((list) => [...(list ?? []), ...result.data]);
    setMore(result.data.length === OPS_GIVING_QUEUE_PAGE);
  };

  const mark = (organisationId: string, changed: QueueRow['changed']) =>
    setRows((list) =>
      (list ?? []).map((r) =>
        r.organisationId === organisationId ? { ...r, changed } : r,
      ),
    );

  /** Verify: a refusal's words (nothing changed), or null with the outcome now shown. */
  const verify = async (
    row: QueueRow,
    reason: string,
  ): Promise<{
    problem: string | null;
    outcome: ActionOutcomeState | null;
  }> => {
    const answer = await changeOrganisation(
      row.organisationId,
      'verify',
      reason,
    );
    if (answer.kind === 'refused') {
      if (outcomeIsUnknown(answer)) await first(filter);
      return { problem: givingRefusal(answer, 'verify it'), outcome: null };
    }
    if (answer.kind === 'done')
      mark(row.organisationId, {
        status: answer.data.status,
        state: answer.data.verification?.state ?? 'approved',
      });
    const next = outcomeOf(
      answer,
      `${row.name} is verified. Its owner was emailed.`,
      'Its giving page stays closed to gifts until then.',
    );
    setOutcome(next);
    return { problem: null, outcome: next };
  };

  /** Asking for more went through: the row shows it, and the outcome says so. */
  const askedMore = (row: QueueRow, detail: OpsGivingOrganisationDetail) => {
    mark(row.organisationId, {
      status: detail.status,
      state: detail.verification?.state ?? 'more_needed',
    });
    const next: ActionOutcomeState = {
      kind: 'done',
      actedAlone: false,
      text: `${row.name} was asked for more information. Its owner was emailed your note.`,
    };
    setOutcome(next);
    return next;
  };

  return {
    filter,
    setFilter,
    rows,
    more,
    failed,
    loadingMore,
    moreFailed,
    outcome,
    showMore,
    verify,
    askedMore,
  };
}
