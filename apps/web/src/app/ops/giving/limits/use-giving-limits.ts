'use client';
import { useCallback, useEffect, useState } from 'react';
import type { GivingLimitSettings } from '@tipme/contracts';
import {
  outcomeOf,
  type ActionOutcomeState,
} from '@/components/ops/action-outcome';
import {
  givingLimitsCheck,
  type GivingLimitName,
} from '@/lib/giving/ops-giving-checks';
import { refusalWords } from '@/lib/ops-answers';
import { opsAct, opsFetch } from '@/lib/ops-staff-api';

const PATH = '/v1/ops/giving/limits';

/** The Giving limits read (slice 3a, Task 4), shared by today's page and the poster. */
export function useGivingLimits() {
  const [state, setState] = useState<GivingLimitSettings | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    const result = await opsFetch<GivingLimitSettings>(PATH);
    setFailed(!result.ok);
    if (result.ok) setState(result.data);
  }, []);
  useEffect(() => {
    void opsFetch<GivingLimitSettings>(PATH).then((result) => {
      setFailed(!result.ok);
      if (result.ok) setState(result.data);
    });
  }, []);
  return { state, failed, load };
}

/**
 * A change to the Giving limits, lifted unchanged out of today's page (plan
 * 2026-12-14-ops-poster-giving): today's checks (givingLimitsCheck), the request, its refusal
 * words and its outcome, then a read again. `send` runs the checks again.
 */
export function useGivingLimitChange(load: () => Promise<void>) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<ActionOutcomeState | null>(null);

  const send = async (
    values: Record<GivingLimitName | 'reason', string>,
  ): Promise<ActionOutcomeState | null> => {
    const checked = givingLimitsCheck(values);
    if ('error' in checked) {
      setError(checked.error);
      return null;
    }
    setBusy(true);
    setError('');
    const answer = await opsAct<GivingLimitSettings>(PATH, {
      method: 'POST',
      body: checked.body,
    });
    setBusy(false);
    if (answer.kind === 'refused') {
      setError(
        answer.code === 'VALIDATION_FAILED' || answer.code === 'INVALID_INPUT'
          ? 'Check the values against their limits, and that they differ from the ones in force.'
          : refusalWords(answer),
      );
      return null;
    }
    const next = outcomeOf(
      answer,
      'The new limits are in force now, for gifts that settle from here on.',
      'The limits in force stay the same until then.',
    );
    setOutcome(next);
    await load();
    return next;
  };

  return { error, setError, busy, outcome, send };
}
