import { useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import type { OAuthAppView } from '@tipme/contracts';
import { useOnline } from '@/components/use-online';
import type { AppFormField } from '@/lib/developers/app-words';
import { developerAppsApi } from '@/lib/developers/developer-api';
import { developerHref } from '@/lib/developers/developer-paths';
import { SCOPES } from '@/lib/redesign-developers';
import { go } from '~/native/go';
import { useSheetLeave } from '~/shell/sheet-leave';
import { NewLogoField } from '~/ui/new-logo';
import { ListField, ListPick, Section, type InputHandle } from '~/ui/list';
import { Alone } from '~/ui/parts';
import { buzz } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { say } from '~/ui/toast';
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
  clientSecretOnce,
  isClientId,
  STOP_SECRET,
  useAppForm,
  useRollSecret,
  type AppErrors,
  type SavedApp,
} from './use-app';

// An app made, or what is typed about it changed, and its new secret, each in a sheet (the board, batch 26).

/** A new app. Once made, and each of its secrets copied, its own page opens. */
export const NewApp = () => (
  <DevKnown title="New app" under={developerHref.apps}>
    {({ oauthApps }) =>
      oauthApps ? (
        <Make />
      ) : (
        <DevSaid title="New app" under={developerHref.apps}>
          <Alone icon="clock" title="Apps aren’t open yet" />
        </DevSaid>
      )
    }
  </DevKnown>
);

function Make() {
  const router = useRouter();
  return (
    <AppForm
      under={developerHref.apps}
      onDone={({ app }) =>
        go(router, developerHref.app(app.clientId), 'replace')
      }
    />
  );
}

/** Its name and its addresses. */
export const AppDetails = ({ id }: { id: string }) => (
  <WithApp id={id} title="Name and addresses">
    {(app) => <Change app={app} />}
  </WithApp>
);

function Change({ app }: { app: OAuthAppView }) {
  const under = developerHref.app(app.clientId);
  const leave = useSheetLeave(false, under);
  return (
    <AppForm
      app={app}
      under={under}
      onDone={({ words }) => {
        say(words);
        leave();
      }}
    />
  );
}

/** One app, read first; a sheet about it is drawn once it is there. */
export function WithApp({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: (app: OAuthAppView) => React.ReactNode;
}) {
  return isClientId(id) ? (
    <Read id={id} title={title}>
      {children}
    </Read>
  ) : (
    <NoApp title={title} />
  );
}
const NoApp = ({ title }: { title: string }) => (
  <DevSaid title={title} under={developerHref.apps}>
    <Alone
      icon="search"
      title="We can’t find this app"
      body="It may have been deleted."
    />
  </DevSaid>
);
function Read({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: (app: OAuthAppView) => React.ReactNode;
}) {
  const { value, reload } = useRead(
    useCallback(() => developerAppsApi.read(id), [id]),
  );
  if (value.kind === 'ok')
    return value.data.deletedAt ? (
      <NoApp title={title} />
    ) : (
      children(value.data)
    );
  return value.kind === 'failed' && value.status === 404 ? (
    <NoApp title={title} />
  ) : (
    <DevWaits
      title={title}
      under={developerHref.app(id)}
      failed={value.kind === 'failed'}
      retry={reload}
    />
  );
}

/** What each field is called here, for what is wrong with it. */
const FIELDS = {
  name: 'Name',
  website: 'Website',
  privacyUrl: 'Privacy',
  redirectUris: 'Go back to',
  returnUrls: 'After paying',
  webhookUrlTest: 'Test webhook',
  webhookUrlLive: 'Live webhook',
} as const;
type Typed = keyof typeof FIELDS;
const TOP: Typed[] = ['name', 'website', 'privacyUrl', 'redirectUris'];
const MORE: Typed[] = ['returnUrls', 'webhookUrlTest', 'webhookUrlLive'];
const wrongIn = (errors: AppErrors, fields: Typed[]) =>
  fields
    .filter((name) => errors[name])
    .map((name) => `${FIELDS[name]}: ${errors[name]}`)
    .join('\n');

function AppForm({
  app,
  under,
  onDone,
}: {
  /** The one being changed; none when making one. */
  app?: OAuthAppView;
  under: string;
  /** Saved, and every new secret copied. */
  onDone: (saved: SavedApp) => void;
}) {
  const online = useOnline();
  const inputs = useRef<Partial<Record<AppFormField, InputHandle | null>>>({});
  const [saved, setSaved] = useState<SavedApp | null>(null);
  const of = useAppForm({
    app,
    onSaved: (now) => {
      buzz.done();
      if (now.secrets.length) setSaved(now);
      else onDone(now);
    },
    // Put in hand once the form is back in front.
    onWrong: (found) => {
      const first = [...TOP, ...MORE].find((name) => found[name]);
      requestAnimationFrame(() => {
        if (first) inputs.current[first]?.focus();
      });
    },
  });
  const { form, set, errors, busy } = of;
  const text = (name: Typed) => ({
    label: FIELDS[name],
    wrong: Boolean(errors[name]),
    editable: !busy,
    value: form[name],
    onChangeText: (value: string) => set(name, value),
  });
  const hold = (name: Typed, input: InputHandle | null) => {
    inputs.current[name] = input;
  };
  const address = { ...ADDRESS, placeholder: 'https://' };
  const wrong = wrongIn(errors, TOP);
  const wrongMore = wrongIn(errors, MORE);
  const title = app ? 'Name and addresses' : 'New app';
  return (
    <DevFlow
      under={under}
      busy={busy}
      once={saved?.secrets[0] ?? null}
      onCopied={() => {
        if (!saved) return;
        const secrets = saved.secrets.slice(1);
        if (secrets.length) setSaved({ ...saved, secrets });
        else onDone(saved);
        // There is another, or it has gone on by itself.
        return true;
      }}
      onUncode={of.uncode}
      code={
        of.coding &&
        emailCode(
          of.code,
          app
            ? 'Enter the code to change a live address.'
            : 'Enter the code to make your app.',
          busy,
          of.save,
        )
      }
      form={{
        key: 'form',
        title,
        small: true,
        held: busy,
        acts: [
          {
            label: app ? 'Save' : 'Make',
            main: true,
            disabled: busy || !online,
            onPress: () => void of.submit(),
          },
        ],
        body: (
          <Screen testID="developers-app-form">
            <Refused>{of.problem}</Refused>
            {!app && (
              <NewLogoField
                name={form.name}
                icon="code"
                logo={of.logo}
                error={errors.logoUploadId}
                disabled={busy}
              />
            )}
            <Section
              bad={Boolean(wrong)}
              foot={
                wrong ||
                'After connecting, people go back to your address. Up to 10, one on each line. http://localhost works in Test.'
              }
            >
              <ListField
                maxLength={40}
                autoComplete="off"
                placeholder="People see it when they connect"
                {...text('name')}
                ref={(input) => hold('name', input)}
              />
              <ListField
                {...address}
                {...text('website')}
                ref={(input) => hold('website', input)}
              />
              <ListField
                {...address}
                {...text('privacyUrl')}
                ref={(input) => hold('privacyUrl', input)}
              />
              <ListField
                multiline
                {...address}
                {...text('redirectUris')}
                ref={(input) => hold('redirectUris', input)}
              />
            </Section>
            {!app && (
              <>
                <ListPick
                  name="Kind"
                  options={[
                    {
                      id: 'server',
                      label: 'It runs on a server',
                      small: 'It can keep a secret',
                      disabled: busy,
                    },
                    {
                      id: 'public',
                      label: 'A phone or browser app',
                      small: 'It can’t keep a secret',
                      disabled: busy,
                    },
                  ]}
                  value={form.kind}
                  onChange={(kind) => set('kind', kind)}
                />
                <Switches
                  name="It can ask for"
                  options={SCOPES}
                  chosen={form.scopes}
                  problem={errors.scopes}
                  disabled={busy}
                  onChange={of.setScope}
                />
              </>
            )}
            <Section
              name="If you like"
              bad={Boolean(wrongMore)}
              foot={
                wrongMore ||
                'Where people go after paying, and what is told when something happens to anyone connected.'
              }
            >
              <ListField
                multiline
                {...address}
                {...text('returnUrls')}
                ref={(input) => hold('returnUrls', input)}
              />
              <ListField
                {...address}
                {...text('webhookUrlTest')}
                ref={(input) => hold('webhookUrlTest', input)}
              />
              <ListField
                {...address}
                {...text('webhookUrlLive')}
                ref={(input) => hold('webhookUrlLive', input)}
              />
            </Section>
          </Screen>
        ),
      }}
    />
  );
}

/** A new client secret in the place of the old one. */
export const NewSecret = ({ id }: { id: string }) => (
  <WithApp id={id} title="New secret">
    {(app) => <Roll app={app} />}
  </WithApp>
);

function Roll({ app }: { app: OAuthAppView }) {
  const online = useOnline();
  const [once, setOnce] = useState<Once | null>(null);
  const of = useRollSecret({
    app,
    onMade: (_, secret) => {
      if (!secret) return;
      buzz.done();
      setOnce(clientSecretOnce(secret));
    },
  });
  const { busy } = of;
  return (
    <DevFlow
      under={devPlace.app(app.clientId, 'credentials')}
      busy={busy}
      once={once}
      onUncode={of.uncode}
      code={
        of.coding &&
        emailCode(
          of.code,
          'Enter the code to make a new secret.',
          busy,
          of.roll,
        )
      }
      form={{
        key: 'form',
        title: 'New secret',
        small: true,
        held: busy,
        acts: [
          {
            label: 'Make',
            main: true,
            disabled: busy || !online,
            onPress: of.next,
          },
        ],
        body: (
          <Screen testID="developers-app-secret">
            <Refused>{of.problem}</Refused>
            <ListPick
              name="Stop the old one"
              options={STOP_SECRET.map((one) => ({ ...one, disabled: busy }))}
              value={of.old}
              onChange={of.setOld}
            />
          </Screen>
        ),
      }}
    />
  );
}
