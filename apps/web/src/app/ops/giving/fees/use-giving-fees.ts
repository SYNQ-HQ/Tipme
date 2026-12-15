'use client';
import { useCallback, useEffect, useState } from 'react';
import type { GivingFeeSettings } from '@tipme/contracts';
import {
  outcomeOf,
  type ActionOutcomeState,
} from '@/components/ops/action-outcome';
import { givingFeesCheck } from '@/lib/giving/ops-giving-checks';
import { bpsAsPercent } from '@/lib/giving/settlement-ops';
import { refusalWords } from '@/lib/ops-answers';
import { opsAct, opsFetch } from '@/lib/ops-staff-api';

const PATH = '/v1/ops/giving/fees';

/** The Giving fees read (slice 3a, Task 4), shared by today's page and the poster. */
export function useGivingFees() {
  const [state, setState] = useState<GivingFeeSettings | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    const result = await opsFetch<GivingFeeSettings>(PATH);
    setFailed(!result.ok);
    if (result.ok) setState(result.data);
  }, []);
  useEffect(() => {
    void opsFetch<GivingFeeSettings>(PATH).then((result) => {
      setFailed(!result.ok);
      if (result.ok) setState(result.data);
    });
  }, []);
  return { state, failed, load };
}

/**
 * A change to the Giving fees, lifted unchanged out of today's page (plan
 * 2026-12-14-ops-poster-giving): today's checks (givingFeesCheck), the request, its refusal words
 * and its outcome, then a read again. `send` runs the checks again, so nothing reaches the server
 * unchecked; `onSent` runs once the server has it (the form clears).
 */
export function useGivingFeeChange(load: () => Promise<void>) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<ActionOutcomeState | null>(null);

  const send = async (
    values: { free: string; pro: string; reason: string },
    state: GivingFeeSettings,
    onSent?: () => void,
  ): Promise<ActionOutcomeState | null> => {
    const { limits } = state;
    const range = `${bpsAsPercent(limits.minBps)} to ${bpsAsPercent(limits.maxBps)}`;
    const checked = givingFeesCheck(values, state);
    if ('error' in checked) {
      setError(checked.error);
      return null;
    }
    setBusy(true);
    setError('');
    const answer = await opsAct<GivingFeeSettings>(PATH, {
      method: 'POST',
      body: checked.body,
    });
    setBusy(false);
    if (answer.kind === 'refused') {
      setError(
        answer.code === 'VALIDATION_FAILED'
          ? `Check the fees: ${range}.`
          : refusalWords(answer),
      );
      return null;
    }
    onSent?.();
    const next = outcomeOf(
      answer,
      `TipMe now keeps ${bpsAsPercent(checked.body.freeBps)} on Free and ${bpsAsPercent(checked.body.proBps)} on Pro, for new gifts.`,
      'The fees in use stay the same until then.',
    );
    setOutcome(next);
    await load();
    return next;
  };

  return { error, setError, busy, outcome, send };
}
