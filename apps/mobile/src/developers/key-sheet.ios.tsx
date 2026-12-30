import { useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import type { ApiKeyMode, ApiKeyView } from '@tipme/contracts';
import { useOnline } from '@/components/use-online';
import { developerApi } from '@/lib/developers/developer-api';
import { developerHref } from '@/lib/developers/developer-paths';
import { ListField, ListPick, Section, type InputHandle } from '~/ui/list';
import { Alone, Notice } from '~/ui/parts';
import { buzz } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { keepMode } from './frame';
import type { Once } from './once';
import { ADDRESS, useRead } from './parts';
import { devPlace } from './places';
import {
  DevFlow,
  DevKnown,
  DevSaid,
  DevWaits,
  emailCode,
  Refused,
  Switches,
} from './sheet-parts';
import {
  findKey,
  keyOnce,
  STOP_OLD,
  useMakeKey,
  useReplaceKey,
} from './use-keys';

const KEYS = developerHref.keys;

/** To the plans, in the place of the sheet that says there is no room. */
export function useSeePro() {
  const router = useRouter();
  return {
    label: 'See Pro',
    onPress: () => router.replace('/dashboard/pro' as never),
  };
}

/** Test or Live isn't open here. */
export const ModeShut = ({
  title,
  under,
  mode,
}: {
  title: string;
  under: string;
  mode: ApiKeyMode;
}) => (
  <DevSaid title={title} under={under}>
    <Alone
      icon="clock"
      title={
        mode === 'live' ? 'Live isn’t open yet' : 'Test isn’t open right now'
      }
      body={mode === 'live' ? 'Test works fully.' : undefined}
    />
  </DevSaid>
);

/** A new key: its name, where it is used and what it can do. */
export const NewKey = ({ mode }: { mode: ApiKeyMode }) => (
  <DevKnown title="New key" under={KEYS}>
    {({ modes }) =>
      modes[mode] ? (
        <MakeKey mode={mode} />
      ) : (
        <ModeShut title="New key" under={KEYS} mode={mode} />
      )
    }
  </DevKnown>
);

function MakeKey({ mode }: { mode: ApiKeyMode }) {
  const online = useOnline();
  const pro = useSeePro();
  const name = useRef<InputHandle>(null);
  const allowedOrigins = useRef<InputHandle>(null);
  const returnUrls = useRef<InputHandle>(null);
  const [once, setOnce] = useState<Once | null>(null);
  // Only for how many there is room for.
  const { value, reload } = useRead(
    useCallback(() => developerApi.keys(mode), [mode]),
  );
  const of = useMakeKey({
    mode,
    keys: value.kind === 'ok' ? value.data : [],
    onMade: (key) => {
      buzz.done();
      keepMode(mode);
      setOnce(keyOnce(key));
    },
    onLimit: reload,
    onWrong: (field) =>
      ({ name, allowedOrigins, returnUrls })[field].current?.focus(),
  });
  const { form, errors, busy, full, site } = of;
  return (
    <DevFlow
      under={KEYS}
      busy={busy}
      once={once}
      onUncode={of.uncode}
      code={
        of.coding &&
        emailCode(of.code, 'Enter the code to make a live key.', busy, of.make)
      }
      form={{
        key: 'form',
        title: 'New key',
        small: true,
        held: busy,
        acts: [
          {
            label: 'Make',
            main: true,
            disabled: busy || !online || full !== null,
            onPress: of.next,
          },
        ],
        body: (
          <Screen testID="developers-new-key">
            <Refused>{of.problem}</Refused>
            {full && (
              <Notice
                title={full.title}
                body={full.body}
                action={full.pro ? pro : undefined}
              />
            )}
            <Section
              foot={
                errors.name
                  ? 'Give it a name.'
                  : mode === 'live'
                    ? 'We’ll email you a code first.'
                    : undefined
              }
              bad={Boolean(errors.name)}
            >
              <ListField
                ref={name}
                label="Name"
                placeholder="Bookings site"
                maxLength={60}
                autoComplete="off"
                editable={!busy}
                value={form.name}
                onChangeText={(text) => of.set({ name: text })}
              />
            </Section>
            <ListPick
              name="Where it’s used"
              options={[
                {
                  id: 'secret',
                  label: 'My own server',
                  small: 'Keep it secret',
                  disabled: busy,
                },
                {
                  id: 'publishable',
                  label: 'A website',
                  small: 'It can only read your page and start payments',
                  disabled: busy,
                },
              ]}
              value={form.kind}
              onChange={of.setKind}
            />
            <Switches
              name="It can"
              options={of.scopes}
              chosen={form.scopes}
              problem={errors.scopes && 'Choose at least one.'}
              disabled={busy}
              onChange={of.setScope}
            />
            {site && (
              <Section
                foot={
                  errors.allowedOrigins ??
                  'One on each line, without anything after the name.'
                }
                bad={Boolean(errors.allowedOrigins)}
              >
                <ListField
                  ref={allowedOrigins}
                  multiline
                  {...ADDRESS}
                  label="Which websites?"
                  placeholder="https://shop.example.com"
                  editable={!busy}
                  value={form.origins}
                  onChangeText={(text) => of.set({ origins: text })}
                />
              </Section>
            )}
            <Section
              foot={
                errors.returnUrls ??
                `One address on each line, up to 10.${mode === 'test' ? ' http://localhost works in Test.' : ''}`
              }
              bad={Boolean(errors.returnUrls)}
            >
              <ListField
                ref={returnUrls}
                multiline
                {...ADDRESS}
                label="Where people go after paying"
                placeholder="Optional"
                editable={!busy}
                value={form.returnUrls}
                onChangeText={(text) => of.set({ returnUrls: text })}
              />
            </Section>
          </Screen>
        ),
      }}
    />
  );
}

/** A new key in the place of an old one. */
export const ReplaceKey = ({ id }: { id: string }) => (
  <DevKnown title="Replace key" under={KEYS}>
    {({ modes }) => <Found id={id} modes={modes} />}
  </DevKnown>
);

function Found({
  id,
  modes: { test, live },
}: {
  id: string;
  modes: Record<ApiKeyMode, boolean>;
}) {
  // Kept from the first answer: once it is replaced, the old one is no longer what it was.
  const { value, reload } = useRead(
    useCallback(() => findKey(id, { test, live }), [id, test, live]),
  );
  const under = devPlace.key(id);
  const gone = value.kind === 'failed' && value.status === 404;
  if (value.kind !== 'ok')
    return gone ? (
      <DevSaid title="Replace key" under={KEYS}>
        <Alone
          icon="search"
          title="We can’t find this key"
          body="It may have been turned off."
        />
      </DevSaid>
    ) : (
      <DevWaits
        title="Replace key"
        under={under}
        failed={value.kind === 'failed'}
        retry={reload}
      />
    );
  return <Replace of={value.data.key} keys={value.data.keys} under={under} />;
}

function Replace({
  of: key,
  keys,
  under,
}: {
  of: ApiKeyView;
  keys: ApiKeyView[];
  under: string;
}) {
  const online = useOnline();
  const [once, setOnce] = useState<Once | null>(null);
  const of = useReplaceKey({
    key,
    keys,
    onMade: (made, old) => {
      buzz.done();
      setOnce(keyOnce(made, old));
    },
  });
  const { busy } = of;
  return (
    <DevFlow
      under={under}
      busy={busy}
      once={once}
      onUncode={of.uncode}
      code={
        of.coding &&
        emailCode(of.code, 'Enter the code to make a live key.', busy, of.roll)
      }
      form={{
        key: 'form',
        title: 'Replace key',
        small: true,
        held: busy,
        acts: [
          {
            label: 'Make',
            main: true,
            disabled: busy || !online || key.status !== 'active',
            onPress: of.next,
          },
        ],
        body: (
          <Screen testID="developers-replace-key">
            <Refused>{of.problem}</Refused>
            <ListPick
              name="Stop the old one"
              options={STOP_OLD.map((one) => ({ ...one, disabled: busy }))}
              value={of.old}
              onChange={of.setOld}
              foot={
                key.mode === 'live'
                  ? 'We’ll email you a code first.'
                  : undefined
              }
            />
          </Screen>
        ),
      }}
    />
  );
}
