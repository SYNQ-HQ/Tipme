import { useTheme } from '~/ui/theme';
import { ListField, Section } from '~/ui/list';
import { Button } from '~/ui/press';
import { Txt } from '~/ui/type';
import { useInvite, type InviteState } from './invite';

/** The invite code on sign up: a line that opens the field, or the code itself when it came with a link. */
export function InviteCode(given: InviteState) {
  const t = useTheme();
  const { state } = given;
  const { asks, open, setOpen, change, leave } = useInvite(given);
  if (!asks) return null;
  if (state.locked && state.code !== '')
    return (
      <Txt kind="small" color={t.cardQuiet} center>
        {`Invite code: ${state.code}`}
      </Txt>
    );
  if (!open)
    return (
      <Button
        label="Have an invite code?"
        kind="plain"
        full
        onPress={() => setOpen(true)}
      />
    );
  return (
    <Section foot={state.error} bad>
      <ListField
        label="Invite code"
        placeholder={state.loaded ? 'Optional' : 'Looking for one'}
        autoFocus
        autoCapitalize="characters"
        autoCorrect={false}
        autoComplete="off"
        maxLength={64}
        editable={state.loaded}
        value={state.code}
        onChangeText={change}
        onBlur={leave}
      />
    </Section>
  );
}
