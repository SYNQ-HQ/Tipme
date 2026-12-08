'use client';
import { useEffect } from 'react';
import {
  getDeviceSignals,
  referralApi,
  useReferralConfig,
} from '@/lib/referral-client';
import { checkReferralCode, loadPendingCode } from '@/lib/referral-flow';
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

const NOT_FOUND = 'We couldn’t find that code';

/**
 * The referral code on sign-up's email step. Referrals off: nothing. A code waiting from a link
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
  onState: (next: ReferralFieldState) => void;
}) {
  const config = useReferralConfig();
  const asked = state.loaded;
  useEffect(() => {
    if (!config || asked) return;
    let live = true;
    void loadPendingCode({
      api: referralApi,
      config,
      collect: getDeviceSignals,
    }).then((code) => {
      if (live)
        onState(
          code
            ? { code, locked: true, loaded: true }
            : { ...state, loaded: true },
        );
    });
    return () => {
      live = false;
    };
    // `state` and `onState` are read once, when the answer arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config, asked]);

  if (!config) return null;
  return (
    <ReferralFieldView
      id={id}
      locked={state.locked}
      value={state.code}
      error={state.error}
      onChange={(code) => onState({ ...state, code, error: undefined })}
      onBlur={() => {
        if (state.locked) return;
        const typed = state.code;
        void checkReferralCode(referralApi, typed).then((result) =>
          onState({
            ...state,
            code: typed,
            error: result === 'invalid' ? NOT_FOUND : undefined,
          }),
        );
      }}
    />
  );
}
