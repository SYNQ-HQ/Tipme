'use client';
import { useCallback, useEffect, useState } from 'react';
import type { OpsPlanFees, OpsPlanFeesRow } from '@tipme/contracts';
import {
  outcomeOf,
  type ActionOutcomeState,
} from '@/components/ops/action-outcome';
import { bpsToPercent } from '@/lib/fee-percent';
import { refusalWords } from '@/lib/ops-answers';
import { staffWord } from '@/lib/ops-client';
import { opsAct, opsFetch } from '@/lib/ops-staff-api';
import { planFeesCheck, type PlanFeesValues } from '@/lib/plan-fees-check';

// TipMe's fee per plan: the read and the change, lifted out of the Fees page unchanged (plan
// 2026-12-14-ops-poster-money) so today's page and the poster Fees use one path.

export const PLAN_FEES_PATH = '/v1/ops/plan-fees';

export function planFeesWho(row: OpsPlanFeesRow): string {
  if (!row.setBy) return 'Starting rates (owner’s decision)';
  const asked = `Asked by ${staffWord(row.setBy)}`;
  return row.approvedBy
    ? `${asked}, approved by ${staffWord(row.approvedBy)}`
    : `${asked}, alone (no second person)`;
}

/** The fees in use, their limits, a change waiting and the history; read again after a change. */
export function usePlanFees() {
  const [state, setState] = useState<OpsPlanFees | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    const result = await opsFetch<OpsPlanFees>(PLAN_FEES_PATH);
    if (!result.ok) return setFailed(true);
    setFailed(false);
    setState(result.data);
  }, []);

  useEffect(() => {
    void opsFetch<OpsPlanFees>(PLAN_FEES_PATH).then((result) => {
      if (!result.ok) return setFailed(true);
      setState(result.data);
    });
  }, []);

  return { state, failed, load };
}

/**
 * A change of the plan fees: today's checks (planFeesCheck), the big-move box that shows once a
 * move of more than 2 points is asked for, the request and its outcome. `send` runs the checks
 * again, so nothing reaches the server unchecked.
 */
export function usePlanFeeChange({
  state,
  load,
}: {
  state: OpsPlanFees;
  load: () => Promise<void>;
}) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // A move of more than 2 percentage points on either plan shows a box the person must tick.
  const [bigMove, setBigMove] = useState(false);
  const [outcome, setOutcome] = useState<ActionOutcomeState | null>(null);

  /** Runs the checks; shows what stops the change (and the box when it is big). */
  const validate = (values: PlanFeesValues) => {
    const checked = planFeesCheck(values, state.current, state.limits);
    if (checked.big !== null) setBigMove(checked.big);
    if (checked.error !== null) {
      setError(checked.error);
      return null;
    }
    return checked.body;
  };

  /** Asks for the change; `onSent` runs once the server has it (the form clears). */
  const send = async (
    values: PlanFeesValues,
    onSent?: () => void,
  ): Promise<ActionOutcomeState | null> => {
    const body = validate(values);
    if (!body) return null;
    const { minBps, maxBps } = state.limits;
    setBusy(true);
    setError('');
    const answer = await opsAct<OpsPlanFees>(PLAN_FEES_PATH, {
      method: 'POST',
      body,
    });
    setBusy(false);
    if (answer.kind === 'refused') {
      setError(
        answer.code === 'VALIDATION_FAILED'
          ? `Check the fees: ${bpsToPercent(minBps)} to ${bpsToPercent(maxBps)}, and Pro no higher than Free.`
          : answer.code === 'PLAN_FEES_CONFIRM_REQUIRED'
            ? 'That moves a fee by more than 2 percentage points. Tick the box to confirm the big change.'
            : refusalWords(answer),
      );
      return null;
    }
    onSent?.();
    setBigMove(false);
    const next = outcomeOf(
      answer,
      `TipMe now keeps ${bpsToPercent(Number(body.freeBps))} on Free and ${bpsToPercent(Number(body.proBps))} on Pro, for new tips.`,
      'The fees in use stay the same until then.',
    );
    setOutcome(next);
    await load();
    return next;
  };

  return { error, setError, busy, bigMove, outcome, validate, send };
}
