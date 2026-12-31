import { useEffect, useState, type ComponentProps } from 'react';
import type {
  ReferralField,
  ReferralFieldState,
} from '@/components/account/referral-field';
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

export interface InviteState {
  state: ReferralFieldState;
  onState: ComponentProps<typeof ReferralField>['onState'];
}
/** The website's rules for an invite code (referral-field.tsx), for each phone to draw. */
export function useInvite({ state, onState }: InviteState) {
  const { config, ready } = useReferralConfigState();
  const [open, setOpen] = useState(false);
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
  }, [config, asked, onState]);
  return {
    /** False while invite codes are off: there is nothing to draw. */
    asks: ready && config !== null,
    open,
    setOpen,
    change: (code: string) =>
      onState((now) => ({ ...now, code, error: undefined })),
    /** The field was left: the code typed is looked up. */
    leave: () => {
      const typed = state.code;
      void checkReferralCode(referralApi, typed).then((result) =>
        onState((now) => settleCheck(now, typed, result)),
      );
    },
  };
}
