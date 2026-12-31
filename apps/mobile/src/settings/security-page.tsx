import { useContext, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Ask } from '~/ui/ask';
import type { ConnectedAppView, SessionView } from '@tipme/contracts';
import { useConnectedApps } from '@/app/dashboard/settings/sections/use-connected-apps';
import { useDevices } from '@/app/dashboard/settings/sections/use-security';
import { RecipientContext } from '@/components/account/recipient-context';
import { maskEmail } from '@/components/account/use-email-code';
import { useWithdrawalPin } from '@/components/dashboard-redesign/use-withdrawal-pin';
import { whenUsed } from '@/lib/developers/developer-words';
import { SCOPE_WORDS, siteLabel } from '@/lib/oauth/scope-words';
import { whenAt } from '@/lib/redesign-withdraw';
import { ownDevice } from '~/pad/room';
import { AppLock } from '~/lock/app-lock';
import { canLock, useLock } from '~/lock/lock';
import { useLockPages } from '~/lock/lock-pages';
import type { FlowPage } from '~/shell/flow';
import { SheetFlow } from '~/shell/sheet-flow';
import { Icon } from '~/ui/icon';
import { ListRow, ListSwitch, Section, ValueRow } from '~/ui/list';
import { RowBones } from '~/ui/parts';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { useFacePin } from '~/withdraw/face-pin';
import { usePinPages } from '~/withdraw/pin-pages';
import { useEmailChangePages } from './email-page';
import { Moves } from './moves';
import { useRecoveryPages } from './recovery-page';

type At = 'email' | 'recovery' | 'lock' | 'pin' | 'device' | 'app';

/**
 * Every way in, the app's own lock, the withdrawal PIN, where the account is open, and the apps let in (the board, batch 22). A
 * login with no page has its ways in and its devices only: the rest is about a page. `first`: opened by a link
 * at one of its pages.
 */
export function SecurityPage({ first }: { first?: 'email' | 'recovery' }) {
  const hasPage = useContext(RecipientContext) !== null;
  const [at, setAt] = useState<At | null>(first ?? null);
  const close = () => setAt(null);
  const email = useEmailChangePages(hasPage, close);
  const recovery = useRecoveryPages(close);
  const devices = useDevices();
  const [device, setDevice] = useState<SessionView | null>(null);
  const apps = useConnectedApps();
  const [app, setApp] = useState<ConnectedAppView | null>(null);
  const pin = useWithdrawalPin();
  const pins = usePinPages(pin);
  const face = useFacePin();
  const lock = useLock();
  const locks = useLockPages();
  // A PIN that was just saved: withdrawals are open, and the list says so.
  if (at === 'pin' && pin.known && !pins.closed) setAt(null);

  const main: FlowPage = {
    key: 'security',
    title: 'Sign-in and security',
    small: true,
    body: (
      <Screen testID="security">
        <Moves />
        <WaysIn
          email={email}
          recovery={recovery.status}
          onOpen={(to) => setAt(to)}
        />
        {canLock() && (
          <Section>
            <ListRow
              title="App lock"
              value={lock.on ? 'On' : 'Off'}
              chev
              role="button"
              label={`App lock, ${lock.on ? 'On' : 'Off'}`}
              onPress={() => {
                setAt('lock');
                if (!lock.on) locks.start('set');
              }}
            />
          </Section>
        )}
        {hasPage && pin.state?.required && (
          <Section
            foot={
              pins.problem ||
              (face.on && !face.ready
                ? `Enter your PIN the next time you withdraw. ${face.Name} does it after that.`
                : undefined)
            }
            bad={Boolean(pins.problem)}
          >
            <PinRow
              pin={pin}
              busy={pins.busy}
              onPress={() => (pins.closed ? setAt('pin') : pins.forgot())}
            />
            {face.name && pin.state.set && (
              <ListSwitch
                label={`Use ${face.name} to withdraw`}
                value={face.on}
                onChange={(on) => (on ? void face.turnOn() : face.turnOff())}
              />
            )}
          </Section>
        )}
        <SignedIn
          devices={devices}
          onOpen={(session) => {
            setDevice(session);
            setAt('device');
          }}
        />
        {hasPage && (
          <Apps
            apps={apps}
            onOpen={(one) => {
              setApp(one);
              setAt('app');
            }}
          />
        )}
      </Screen>
    ),
  };
  const pages: FlowPage[] = [
    main,
    ...(at === 'email' ? email.pages : []),
    ...(at === 'recovery' ? recovery.pages : []),
    ...(at === 'device' && device
      ? [devicePage(device, devices.revoke, close)]
      : []),
    ...(at === 'app' && app ? [appPage(app, apps, close)] : []),
    ...(at === 'pin' && pins.closed
      ? [
          {
            key: 'pin',
            title: 'Withdrawal PIN',
            small: true,
            body: pins.closed(close, true),
          },
        ]
      : []),
    ...pins.pages,
    ...(at === 'lock' && lock.on
      ? [
          {
            key: 'lock',
            title: 'App lock',
            small: true,
            body: <AppLock onStart={locks.start} />,
          },
        ]
      : []),
    ...locks.pages,
  ];
  return (
    <SheetFlow
      pages={pages}
      onBack={() => {
        if (locks.pages.length > 0) locks.back();
        else if (pins.pages.length > 0) pins.back();
        else if (at === 'email') {
          if (!email.back()) close();
        } else if (at === 'recovery') {
          if (!recovery.back()) close();
        } else close();
      }}
    />
  );
}

function WaysIn({
  email,
  recovery,
  onOpen,
}: {
  email: ReturnType<typeof useEmailChangePages>;
  recovery: ReturnType<typeof useRecoveryPages>['status'];
  onOpen: (to: 'email' | 'recovery') => void;
}) {
  const t = useTheme();
  const { profile, signInEmail, emailVerified } = email;
  const none = recovery?.confirmed === false;
  const second = !recovery ? '' : none ? 'None' : (recovery.hint ?? 'Added');
  const [saving, setSaving] = useState<boolean | null>(null);
  return (
    <Section>
      <ListRow
        title="Email"
        value={signInEmail ? maskEmail(signInEmail) : 'None'}
        small={signInEmail && !emailVerified ? 'Not confirmed yet' : undefined}
        chev
        role="button"
        label={`Email, ${signInEmail ? maskEmail(signInEmail) : 'none'}`}
        onPress={() => onOpen('email')}
      />
      <ListRow
        title="Recovery email"
        value={second}
        chev
        role="button"
        label={['Recovery email', second].filter(Boolean).join(', ')}
        end={
          none &&
          !recovery.changesFrom && <Icon name="warn" color={t.bad} size={20} />
        }
        onPress={() => onOpen('recovery')}
      />
      {profile?.emailVerified && (
        <ListSwitch
          label="Show email on my page"
          value={saving ?? profile.emailPublic}
          busy={saving !== null}
          onChange={(on) => {
            setSaving(on);
            void email.toggleEmailPublic(on).then((saved) => {
              setSaving(null);
              if (!saved) say('We couldn’t save that. Please try again.');
            });
          }}
        />
      )}
      {profile?.phone && <ValueRow label="Phone">{profile.phone}</ValueRow>}
    </Section>
  );
}

function PinRow({
  pin,
  busy,
  onPress,
}: {
  pin: ReturnType<typeof useWithdrawalPin>;
  busy: boolean;
  onPress: () => void;
}) {
  const { gate, state } = pin;
  const now = gate === 'intro' ? 'Not set' : gate === 'lock' ? 'Locked' : 'On';
  return (
    <ListRow
      title="Withdrawal PIN"
      value={now}
      small={
        gate === 'wait' && state?.withdrawalsFrom
          ? `Withdrawals open ${whenAt(state.withdrawalsFrom)}`
          : undefined
      }
      chev
      role="button"
      label={`Withdrawal PIN, ${now}`}
      busy={busy}
      onPress={onPress}
    />
  );
}

const onPhone = (label: string) => /iphone|android|phone|tipme/i.test(label);
/** Another phone or computer, as the list and its own page name it. */
export const deviceIcon = (label: string) =>
  /ipad|tablet/i.test(label) ? 'pad' : onPhone(label) ? 'phone' : 'web';

function SignedIn({
  devices: { sessions, others },
  onOpen,
}: {
  devices: ReturnType<typeof useDevices>;
  onOpen: (session: SessionView) => void;
}) {
  const t = useTheme();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const leave = async () => {
    setBusy(true);
    setFailed(false);
    const ok = await others();
    setBusy(false);
    if (ok) say('Signed out everywhere else');
    else setFailed(true);
  };
  if (!sessions)
    return (
      <Section name="Signed in">
        <RowBones rows={2} label="Loading your devices" />
      </Section>
    );
  return (
    <Section
      name="Signed in"
      inset="icon"
      foot={failed && 'That didn’t go through. Please try again.'}
      bad
    >
      {sessions.map((session) => {
        const icon = (
          <View style={{ width: 28, alignItems: 'center' }}>
            <Icon
              name={deviceIcon(
                session.current ? ownDevice() : session.deviceLabel,
              )}
              color={t.cardQuiet}
              size={21}
            />
          </View>
        );
        const last = `Last used ${whenAt(session.lastSeenAt)}`;
        return session.current ? (
          <ListRow
            key={session.id}
            title={`This ${ownDevice()}`}
            small="Now"
            before={icon}
          />
        ) : (
          <ListRow
            key={session.id}
            title={session.deviceLabel}
            small={last}
            before={icon}
            chev
            role="button"
            label={`${session.deviceLabel}, ${last}`}
            onPress={() => onOpen(session)}
          />
        );
      })}
      {sessions.length > 1 && (
        <ListRow
          title="Sign out everywhere else"
          ink="link"
          busy={busy}
          end={busy && <ActivityIndicator />}
          onPress={() =>
            Ask.alert(
              'Sign out everywhere else?',
              `Other phones and computers will need a new code. This ${ownDevice()} stays signed in.`,
              [
                { text: 'Cancel', style: 'cancel' },
                {
                  text: 'Sign out',
                  style: 'destructive',
                  onPress: () => void leave(),
                },
              ],
            )
          }
        />
      )}
    </Section>
  );
}

const devicePage = (
  session: SessionView,
  revoke: (id: string) => Promise<boolean>,
  onDone: () => void,
): FlowPage => ({
  key: 'device',
  title: session.deviceLabel,
  small: true,
  body: <Device session={session} revoke={revoke} onDone={onDone} />,
});
function Device({
  session,
  revoke,
  onDone,
}: {
  session: SessionView;
  revoke: (id: string) => Promise<boolean>;
  onDone: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <Screen testID="device">
      <Section>
        <ValueRow label="Last used">{whenAt(session.lastSeenAt)}</ValueRow>
        <ValueRow label="Signed in">{whenAt(session.createdAt)}</ValueRow>
      </Section>
      <Section foot={failed && 'That didn’t go through. Please try again.'} bad>
        <ListRow
          title="Sign out"
          ink="bad"
          busy={busy}
          end={busy && <ActivityIndicator />}
          onPress={() => {
            setBusy(true);
            setFailed(false);
            void revoke(session.id).then((ok) => {
              setBusy(false);
              if (!ok) return setFailed(true);
              say('Signed out');
              onDone();
            });
          }}
        />
      </Section>
    </Screen>
  );
}

type ConnectedApps = ReturnType<typeof useConnectedApps>;
/** What an app may do, in a line. */
const can = (app: ConnectedAppView) =>
  app.scopes.map((scope) => SCOPE_WORDS[scope].title);
/** TipMe stopped it, or hasn't looked at it, or it only plays: said beside its name. */
const standing = (app: ConnectedAppView) =>
  [
    app.suspended ? 'Stopped' : app.reviewed ? '' : 'Not reviewed',
    app.mode === 'test' ? 'Test' : '',
  ]
    .filter(Boolean)
    .join(', ');

/** Only while there are any: nothing to say about none. */
function Apps({
  apps: { read, reload },
  onOpen,
}: {
  apps: ConnectedApps;
  onOpen: (app: ConnectedAppView) => void;
}) {
  if (read.kind === 'failed')
    return (
      <Section name="Connected apps" foot="They didn’t load.">
        <ListRow title="Try again" ink="link" onPress={reload} />
      </Section>
    );
  if (read.kind !== 'ok' || read.apps.length === 0) return null;
  return (
    <Section
      name="Connected apps"
      foot="They can never move money or change your bank."
    >
      {read.apps.map((app) => {
        const words = app.suspended
          ? 'TipMe stopped this app'
          : can(app).join(', ');
        return (
          <ListRow
            key={app.grant}
            title={app.appName}
            small={words}
            value={standing(app)}
            chev
            role="button"
            label={[app.appName, words, standing(app)]
              .filter(Boolean)
              .join(', ')}
            onPress={() => onOpen(app)}
          />
        );
      })}
    </Section>
  );
}

const appPage = (
  app: ConnectedAppView,
  apps: ConnectedApps,
  onDone: () => void,
): FlowPage => ({
  key: 'app',
  title: app.appName,
  small: true,
  body: <App app={app} apps={apps} onDone={onDone} />,
});
function App({
  app,
  apps,
  onDone,
}: {
  app: ConnectedAppView;
  apps: ConnectedApps;
  onDone: () => void;
}) {
  const { busy, error, revoke, setError } = apps;
  const take = async () => {
    if (!(await revoke(app))) return;
    say(
      app.suspended
        ? `${app.appName} removed`
        : `${app.appName} can’t reach your account any more`,
    );
    onDone();
  };
  const what = app.suspended ? 'Remove' : 'Disconnect';
  return (
    <Screen testID="app">
      <Section
        foot={
          app.suspended &&
          'TipMe stopped this app. It can’t reach your account.'
        }
        bad
      >
        <ValueRow label="Website">{siteLabel(app.website)}</ValueRow>
        {standing(app) !== '' && (
          <ValueRow label="Standing">{standing(app)}</ValueRow>
        )}
        <ValueRow label="Allowed">{whenAt(app.allowedAt)}</ValueRow>
        <ValueRow label="Last used">{whenUsed(app.lastUsedAt)}</ValueRow>
      </Section>
      {!app.suspended && (
        <Section name="It can">
          {can(app).map((one) => (
            <ListRow key={one} title={one} />
          ))}
        </Section>
      )}
      <Section foot={error || undefined} bad>
        <ListRow
          title={what}
          ink="bad"
          busy={busy}
          end={busy && <ActivityIndicator />}
          onPress={() => {
            setError('');
            if (app.suspended) return void take();
            Ask.alert(
              `Disconnect ${app.appName}?`,
              `${
                app.scopes.includes('tips:read')
                  ? 'It can’t see your tips any more.'
                  : 'It can’t reach your account any more.'
              } Connect again from the app.`,
              [
                { text: 'Cancel', style: 'cancel' },
                {
                  text: 'Disconnect',
                  style: 'destructive',
                  onPress: () => void take(),
                },
              ],
            );
          }}
        />
      </Section>
    </Screen>
  );
}
