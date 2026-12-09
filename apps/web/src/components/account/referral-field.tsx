'use client';
import { useEffect } from 'react';
import {
  getDeviceSignals,
  referralApi,
  useReferralConfigState,
} from '@/lib/referral-client';
import {
  checkReferralCode,
  loadPendingCode,
  settleCheck,
  settlePending,
} from '@/lib/referral-flow';
import { ReferralFieldView } from './referral-field-view';

/** What the sign-up form keeps of the field, so it survives the email and code steps. */
export interface ReferralFieldState {
  code: string;
  /** True when the code came from a link: read-only, and never sent back as typed. */
  locked: boolean;
  /** The pending-code answer is in (a code, or none). */
  loaded: boolean;
  error?: string | undefined;
}

export const NO_REFERRAL_FIELD: ReferralFieldState = {
  code: '',
  locked: false,
  loaded: false,
};

/**
 * The referral code on sign-up's email step. Referrals off: nothing. While the answers load: the same frame, read-only and empty. A code waiting from a link
 * (or this device): read-only. Otherwise optional and editable, checked when they leave it; a code
 * we can't find is said so and sign-up goes on regardless.
 */
export function ReferralField({
  id,
  state,
  onState,
}: {
  id: string;
  state: ReferralFieldState;
  /** Takes the next state, or a step from the state as it is when the step runs. */
  onState: (
    next:
      ReferralFieldState | ((now: ReferralFieldState) => ReferralFieldState),
  ) => void;
}) {
  const { config, ready } = useReferralConfigState();
  const asked = state.loaded;
  useEffect(() => {
    if (!config || asked) return;
    let live = true;
    void loadPendingCode({
      api: referralApi,
      config,
      collect: getDeviceSignals,
    }).then((code) => {
      if (live) onState((now) => settlePending(now, code));
    });
    return () => {
      live = false;
    };
    // The answer is applied to the state as it is then, so nothing typed meanwhile is lost.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config, asked]);

  // Off (or failed) once the read settled: nothing, and no space. While it is unknown, or the
  // code is still on its way, the frame is there at its final size.
  if (ready && !config) return null;
  return (
    <ReferralFieldView
      id={id}
      loading={!config || !state.loaded}
      locked={state.locked}
      value={state.code}
      error={state.error}
      onChange={(code) =>
        onState((now) => ({ ...now, code, error: undefined }))
      }
      onBlur={() => {
        if (state.locked || !config) return;
        const typed = state.code;
        void checkReferralCode(referralApi, typed).then((result) =>
          onState((now) => settleCheck(now, typed, result)),
        );
      }}
    />
  );
}
