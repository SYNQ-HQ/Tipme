import type { ReactNode } from 'react';
import { useHandleClaim } from '@/components/account/use-handle-claim';
import { usernameFace } from '@/lib/join-face';
import { Field } from '~/ui/field';
import { Button } from '~/ui/press';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { PRESSED } from './form';
import { JoinActs, JoinCard, JoinLede, JoinTitle } from './join';

/** The username itself, with its live check and claim: sign up, and Settings for a login with no page. */
export function UsernameForm({
  claiming,
  kind,
}: {
  claiming: ReturnType<typeof useHandleClaim>;
  kind: 'purple' | 'black';
}) {
  const t = useTheme();
  const { host, raw, type, available, message, error, unchecked, busy, claim } =
    claiming;
  const looking =
    raw.trim().length >= 3 && !available && !message && !unchecked;
  const send = () => {
    if (available && !busy) void claim(PRESSED);
  };
  return (
    <>
      <Field
        label="Username"
        lead={`${host}/@`}
        hint={looking ? 'Checking…' : available ? undefined : ' '}
        problem={
          message ||
          error ||
          (unchecked
            ? 'We couldn’t check that name. Check your connection, then type it again.'
            : null)
        }
        maxLength={30}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        returnKeyType="done"
        value={raw}
        onChangeText={type}
        onSubmitEditing={send}
      />
      {available && !error && (
        <Txt
          kind="small"
          weight={700}
          color={t.look === 'dark' ? '#7be0a5' : '#177245'}
          accessibilityLiveRegion="polite"
        >
          {`@${available} is yours if you want it.`}
        </Txt>
      )}
      <JoinActs>
        <Button
          label={
            busy
              ? 'Claiming'
              : available
                ? `Claim @${available}`
                : 'Claim username'
          }
          kind={kind}
          full
          busy={busy}
          disabled={!available}
          onPress={send}
        />
      </JoinActs>
    </>
  );
}

/** Sign up's third step. After the claim the welcome opens. */
export function Username({
  initial,
  onClaimed,
  top,
}: {
  initial: string;
  onClaimed: () => void;
  top: ReactNode;
}) {
  const claiming = useHandleClaim({ onClaimed, initial });
  const { raw, available, message, error, unchecked, busy } = claiming;
  return (
    <JoinCard
      peek={usernameFace({
        looking: raw.trim().length >= 3 && !available && !message && !unchecked,
        busy,
        refused: Boolean(message),
        failed: Boolean(error || unchecked),
      })}
    >
      {top}
      <JoinTitle>Choose your username</JoinTitle>
      <JoinLede>
        This is the link you’ll share, so pick one you’ll keep. Changing it
        later is part of Pro.
      </JoinLede>
      <UsernameForm claiming={claiming} kind="purple" />
    </JoinCard>
  );
}
