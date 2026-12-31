import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { SOCIAL_PLATFORM_KEYS } from '@tipme/contracts';
import { bareLink } from '@/lib/redesign-settings';
import { siteOf, useLinks } from '@/components/dashboard-redesign/use-links';
import { ListField, ListRow, ListSwitch, Section } from '~/ui/list';
import { buzz } from '~/ui/press';
import { Screen } from '~/ui/screen';

/** Where a link is pasted or typed. */
function Address({
  typed,
  onType,
  onDone,
  focus = false,
  wrong,
}: {
  typed: string;
  onType: (typed: string) => void;
  onDone: () => void;
  focus?: boolean;
  wrong: boolean;
}) {
  return (
    <ListField
      label="Link"
      hideLabel
      wrong={wrong}
      autoFocus={focus}
      placeholder="instagram.com/yourname"
      keyboardType="url"
      textContentType="URL"
      autoCapitalize="none"
      autoComplete="off"
      autoCorrect={false}
      spellCheck={false}
      maxLength={200}
      returnKeyType="done"
      submitBehavior="submit"
      value={typed}
      onChangeText={onType}
      onSubmitEditing={onDone}
    />
  );
}

export function AddLink() {
  const router = useRouter();
  const links = useLinks();
  const { pro, busy, problem } = links;
  const [typed, setTyped] = useState('');
  const add = async () => {
    if (!typed.trim() || busy) return;
    if (await links.add(typed)) router.back();
    else buzz.refused();
  };
  return (
    <Screen
      title="Add link"
      small
      held={busy}
      testID="add-link"
      act={{
        label: 'Add',
        main: true,
        disabled: !typed.trim() || busy || Boolean(problem),
        onPress: () => void add(),
      }}
    >
      <Section
        foot={
          problem ||
          (pro
            ? `Paste it from the app or site. Any of ${SOCIAL_PLATFORM_KEYS.length - 1} sites, or your own website.`
            : 'Paste it from the app or site.')
        }
        bad={Boolean(problem)}
      >
        <Address
          focus
          wrong={Boolean(problem)}
          typed={typed}
          onType={(next) => {
            setTyped(next);
            links.clear();
          }}
          onDone={() => void add()}
        />
      </Section>
    </Screen>
  );
}

/** One of the page's links: its address, whether it is the big one, and taking it away. */
export function OneLink() {
  const router = useRouter();
  const { url } = useLocalSearchParams<{ url: string }>();
  const links = useLinks();
  const { pro, over, busy, problem } = links;
  const row = links.rows.find((one) => one.url === url);
  const [typed, setTyped] = useState(() => bareLink(url));
  const gone = async (done: Promise<boolean>) => {
    if (await done) router.back();
    else buzz.refused();
  };
  // Taken away meanwhile, here or on another device.
  if (!row) return <Screen title="Link" small testID="one-link" />;
  const same = typed.trim() === bareLink(url) || !typed.trim();
  const save = () => {
    if (!same && !busy) void gone(links.change(row, typed));
  };
  return (
    <Screen
      title={siteOf(row)}
      small
      held={busy}
      testID="one-link"
      act={
        over
          ? null
          : {
              label: 'Save',
              main: true,
              disabled: same || busy || Boolean(problem),
              onPress: save,
            }
      }
    >
      <Section foot={problem} bad>
        {over ? (
          <ListRow title={bareLink(url)} />
        ) : (
          <Address
            wrong={Boolean(problem)}
            typed={typed}
            onType={(next) => {
              setTyped(next);
              links.clear();
            }}
            onDone={save}
          />
        )}
      </Section>
      {pro && !over && (
        <Section foot="One link can stand out from the others.">
          <ListSwitch
            label="Show it large"
            value={row.featured}
            busy={busy}
            onChange={() => void links.feature(row)}
          />
        </Section>
      )}
      <Section>
        <ListRow
          title="Remove link"
          ink="bad"
          disabled={busy}
          onPress={() => void gone(links.remove(row))}
        />
      </Section>
    </Screen>
  );
}
