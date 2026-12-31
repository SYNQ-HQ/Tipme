import { useRouter } from 'expo-router';
import { useEffect, useEffectEvent } from 'react';
import { Platform } from 'react-native';
import { Ask } from '~/ui/ask';
import {
  changesLeft,
  useHandleChange,
} from '@/app/dashboard/settings/sections/use-my-page';
import { PRO } from '@/lib/dashboard-nav';
import { useSiteHost } from '@/lib/site-host';
import { PRESSED } from '~/account/form';
import { ListField, ListRow, Section } from '~/ui/list';
import { buzz } from '~/ui/press';
import { Screen } from '~/ui/screen';

/** Another username: whether it can be, then what changing it means before it is done. */
export function Username() {
  const router = useRouter();
  const host = useSiteHost().replace(/^www\./, '');
  const model = useHandleChange('');
  const { profile, left, takeBack, special, busy, error, confirming } = model;
  const free = !special && profile.plan !== 'pro';
  const spent = !special && !free && left === 0;
  const same = model.wanted === profile.handle || !model.wanted;
  const review = () => {
    if (!busy && !same) void model.review(PRESSED);
  };
  const ask = useEffectEvent((next: string) =>
    Ask.alert(
      `Change to @${next}?`,
      takeBack
        ? `Links and QR codes with @${takeBack.handle} will stop working now.`
        : special || left === null
          ? 'Your old link keeps working.'
          : `You’ll have ${changesLeft(left - 1)}. Your old link keeps working.`,
      [
        { text: 'Cancel', style: 'cancel', onPress: model.closeConfirm },
        {
          text: 'Change',
          isPreferred: true,
          onPress: async () => {
            if (!(await model.save(next))) return buzz.refused();
            buzz.done();
            router.back();
          },
        },
      ],
    ),
  );
  useEffect(() => {
    if (confirming) ask(confirming);
  }, [confirming]);
  const older =
    model.previous.length > 0
      ? `These lead to your page too: ${model.previous.map((name) => `@${name}`).join(', ')}`
      : null;
  if (free || spent)
    return (
      <Screen title="Username" small testID="edit-username">
        <Section
          foot={
            error ||
            (spent
              ? 'You’ve used all your changes. The TipMe team can change it for you.'
              : older)
          }
          bad={Boolean(error)}
        >
          <ListRow title={`${host}/@${profile.handle}`} />
        </Section>
        <Section
          foot={
            free
              ? 'Your old link and printed codes would keep leading to your page.'
              : older
          }
        >
          {free ? (
            <ListRow title="Change it with Pro" href={PRO} />
          ) : (
            <ListRow
              title="Ask TipMe"
              href="mailto:support@usetipme.xyz"
              ink="link"
              chev={false}
            />
          )}
        </Section>
      </Screen>
    );
  return (
    <Screen
      title="Username"
      small
      held={busy}
      testID="edit-username"
      act={{
        // Android asks "Change to …?" next, with that as its button.
        label: Platform.OS === 'android' ? 'Save' : 'Change',
        main: true,
        disabled: same || busy,
        onPress: review,
      }}
    >
      <Section
        foot={
          error ||
          (special
            ? 'This change is free. It won’t use up any of your changes.'
            : left === null
              ? 'Going back to an old one counts as a change too.'
              : `${changesLeft(left)}. Going back to an old one counts too.`)
        }
        bad={Boolean(error)}
      >
        <ListField
          label="Username"
          hideLabel
          wrong={Boolean(error)}
          lead={`${host}/@`}
          autoFocus
          maxLength={31}
          autoCapitalize="none"
          autoComplete="off"
          autoCorrect={false}
          spellCheck={false}
          returnKeyType="done"
          submitBehavior="submit"
          value={model.handle}
          onChangeText={model.type}
          onSubmitEditing={review}
        />
      </Section>
      {!takeBack && (
        <Section
          foot={
            older ??
            'Your old link and printed codes keep leading to your page.'
          }
          bare
        />
      )}
    </Screen>
  );
}
