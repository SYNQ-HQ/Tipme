import { useEffect, useRef } from 'react';
import { View } from 'react-native';
import { Field, type InputHandle } from '~/ui/field';
import { TextButton } from '~/ui/press';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { useInvite, type InviteState } from './invite';

/**
 * The invite code on sign up: one line that opens the field, or the code itself when it came with a
 * link. Its rules are the website's (referral-field.tsx); while invite codes are off there is nothing.
 */
export function InviteCode(given: InviteState) {
  const t = useTheme();
  const { state } = given;
  const { asks, open, setOpen, change, leave } = useInvite(given);
  const field = useRef<InputHandle>(null);
  useEffect(() => {
    if (open) field.current?.focus();
  }, [open]);

  if (!asks) return null;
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
      onChangeText={change}
      onBlur={leave}
    />
  );
}
