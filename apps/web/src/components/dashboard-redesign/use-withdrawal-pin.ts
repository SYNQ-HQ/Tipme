'use client';
import { useState } from 'react';
import type { WithdrawalPinState } from '@tipme/contracts';
import { usePanel } from '@/components/dashboard/use-panel';
import { apiFetch } from '@/lib/session-client';
import {
  pinGate,
  pinHeldWords,
  pinSaveLanded,
  type PinGate,
} from '@/lib/redesign-withdraw';

/** Where someone setting a PIN has got to; null while they are not. */
export type PinStep = 'forgot' | 'code' | 'choose' | 'again' | null;

/**
 * The withdrawal PIN (ADR-0017): whether it is needed, and what stands before the amount. The server
 * decides: a read that failed asks for nothing here, and a refused withdrawal reads it again.
 */
export function useWithdrawalPin() {
  const read = usePanel<WithdrawalPinState>('/v1/me/withdrawal-pin', {
    resync: false,
  });
  // What the last PUT answered, until the next read.
  const [answered, setAnswered] = useState<{
    state: WithdrawalPinState;
    over: WithdrawalPinState | null;
  } | null>(null);
  const state =
    answered && answered.over === read.data ? answered.state : read.data;
  const [step, setStep] = useState<PinStep>(null);
  const now = new Date();
  const gate: PinGate = pinGate(state, now);
  return {
    state,
    known: read.data !== null || read.error !== null,
    gate,
    /** A set PIN can't be replaced yet, in words; null when it can. */
    held: pinHeldWords(state, now),
    step,
    setStep,
    reload: read.reload,
    requestCode: () =>
      apiFetch<{ sent: true }>('/v1/me/withdrawal-pin/code', {
        method: 'POST',
      }),
    save: async (emailCode: string, pin: string) => {
      let result = await apiFetch<WithdrawalPinState>('/v1/me/withdrawal-pin', {
        method: 'PUT',
        body: { emailCode, pin },
      });
      // No answer, or a used code: the first try may have been saved, so look before saying it wasn't.
      if (
        !result.ok &&
        (result.status === 0 ||
          result.status >= 500 ||
          result.code === 'CODE_INVALID')
      ) {
        const now = await apiFetch<WithdrawalPinState>('/v1/me/withdrawal-pin');
        if (now.ok && pinSaveLanded(state, now.data)) result = now;
      }
      if (result.ok) {
        setAnswered({ state: result.data, over: read.data });
        setStep(null);
      }
      return result;
    },
  };
}
export type WithdrawalPin = ReturnType<typeof useWithdrawalPin>;
