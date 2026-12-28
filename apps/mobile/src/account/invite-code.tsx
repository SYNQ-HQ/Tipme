import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { View } from 'react-native';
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
import { Field, type InputHandle } from '~/ui/field';
import { TextButton } from '~/ui/press';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';

/**
 * The invite code on sign up: one line that opens the field, or the code itself when it came with a
 * link. Its rules are the website's (referral-field.tsx); while invite codes are off there is nothing.
 */
export function InviteCode({
  state,
  onState,
}: {
  state: ReferralFieldState;
  onState: ComponentProps<typeof ReferralField>['onState'];
}) {
  const t = useTheme();
  const { config, ready } = useReferralConfigState();
  const [open, setOpen] = useState(false);
  const field = useRef<InputHandle>(null);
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
  useEffect(() => {
    if (open) field.current?.focus();
  }, [open]);

  if (!ready || !config) return null;
  if (state.locked && state.code !== '')
    return (
      <Txt color={t.sheetInk} style={{ marginTop: 14 }}>
        {'Invite code: '}
        <Txt weight={700} color={t.sheetInk}>
          {state.code}
        </Txt>
      </Txt>
    );
  if (!open)
    return (
      <View style={{ marginTop: 6 }}>
        <TextButton
          label="Have an invite code?"
          color={t.sheetInk}
          onPress={() => setOpen(true)}
        />
      </View>
    );
  return (
    <Field
      ref={field}
      label="Invite code"
      hint={state.loaded ? 'Optional' : 'Checking for a referral link…'}
      autoCapitalize="characters"
      autoCorrect={false}
      autoComplete="off"
      maxLength={64}
      editable={state.loaded}
      value={state.code}
      problem={state.error ?? null}
      onChangeText={(code) =>
        onState((now) => ({ ...now, code, error: undefined }))
      }
      onBlur={() => {
        const typed = state.code;
        void checkReferralCode(referralApi, typed).then((result) =>
          onState((now) => settleCheck(now, typed, result)),
        );
      }}
    />
  );
}
