import { useHandleClaim } from '@/components/account/use-handle-claim';
import { ListField, Section } from '~/ui/list';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { PRESSED } from './form';

/** Choosing a username, looked up as it is typed (the website's useHandleClaim). */
export function UsernamePage({
  initial = '',
  title,
  lead = 'This is the link you’ll share, so pick one you’ll keep.',
  onClaimed,
}: {
  initial?: string;
  /** For a page of the dashboard, whose name isn’t given by a flow. */
  title?: string;
  lead?: string;
  onClaimed: () => void;
}) {
  const { host, raw, type, available, message, error, unchecked, busy, claim } =
    useHandleClaim({ onClaimed, initial });
  const wrong =
    message ||
    error ||
    (unchecked
      ? 'We couldn’t check that name. Check your connection, then type it again.'
      : '');
  const send = () => {
    if (available && !busy) void claim(PRESSED);
  };
  return (
    <Screen
      title={title}
      small
      lead={lead}
      testID="username"
      foot={
        <Button
          label="Claim username"
          kind="purple"
          full
          busy={busy}
          disabled={!available}
          onPress={send}
        />
      }
    >
      <Section
        foot={
          wrong ||
          (available
            ? `@${available} is yours if you want it.`
            : raw.trim().length >= 3
              ? 'Checking…'
              : '')
        }
        bad={wrong !== ''}
        good={available !== null}
      >
        <ListField
          label="Username"
          hideLabel
          lead={`${host}/@`}
          autoFocus
          maxLength={30}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="off"
          textContentType="none"
          returnKeyType="done"
          submitBehavior="submit"
          value={raw}
          onChangeText={type}
          onSubmitEditing={send}
        />
      </Section>
    </Screen>
  );
}
