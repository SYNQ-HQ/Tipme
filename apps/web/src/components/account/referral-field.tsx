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
 * The referral code on sign-up's email step. Nothing until the config says referrals are on (so
 * off never shows or shifts anything). Then, while the remembered code is on its way, the same
 * frame, read-only and empty. A code waiting from a link (or this device): read-only. Otherwise
 * optional and editable, checked when they leave it; a code we can't find is said so and sign-up
 * goes on regardless.
 */
export function ReferralField({
  id,
  state,
  onState,
  label,
}: {
  id: string;
  /** The redesigned sign up's own name for it; today's when left out. */
  label?: string;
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

  // Unknown, off or failed: nothing and no space, so a switched-off site never shifts. Once on,
  // the frame stays at its final size until the remembered code settles.
  if (!ready || !config) return null;
  return (
    <ReferralFieldView
      id={id}
      label={label}
      loading={!state.loaded}
      locked={state.locked}
      value={state.code}
      error={state.error}
      onChange={(code) =>
        onState((now) => ({ ...now, code, error: undefined }))
      }
      onBlur={() => {
        if (state.locked) return;
        const typed = state.code;
        void checkReferralCode(referralApi, typed).then((result) =>
          onState((now) => settleCheck(now, typed, result)),
        );
      }}
    />
  );
}
