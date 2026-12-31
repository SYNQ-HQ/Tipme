import { useContext, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { ConnectedAppView } from '@tipme/contracts';
import { useConnectedApps } from '@/app/dashboard/settings/sections/use-connected-apps';
import {
  useDevices,
  useEmailChange,
} from '@/app/dashboard/settings/sections/use-security';
import { RecipientContext } from '@/components/account/recipient-context';
import { useWithdrawalPin } from '@/components/dashboard-redesign/use-withdrawal-pin';
import { whenUsed } from '@/lib/developers/developer-words';
import { APP_NEVER, SCOPE_WORDS, siteLabel } from '@/lib/oauth/scope-words';
import type { SettingsSheet } from '@/lib/redesign-settings';
import { whenAt } from '@/lib/redesign-withdraw';
import { PinPanel } from '~/withdraw/pin-panel';
import {
  Bones,
  Columns,
  Panel,
  Problem,
  Stack,
  SwitchRow,
  Tag,
} from '~/ui/parts';
import { Button, TextButton } from '~/ui/press';
import { Sheet } from '~/ui/sheet';
import { useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { EmailSheet, RecoverySheet, type Recovery } from './code-sheets';
import { NeedDot } from './need-dot';
import { Acts, Fresh, Line, SetRow, Soft } from './parts';

/**
 * Every way in, the withdrawal PIN, and where the account is open. A login with no page has its ways in and
 * its devices only: the rest is about a page.
 */
export function SettingsSecurity({
  sheet,
  open,
  recovery,
}: {
  sheet: SettingsSheet | null;
  open: (sheet: SettingsSheet | null) => void;
  recovery: Recovery;
}) {
  const profile = useContext(RecipientContext)?.profile;
  const email = useEmailChange();
  const { status } = recovery;
  const close = () => open(null);
  return (
    <>
      <Columns>
        <Stack>
          <Panel title="Ways in" style={styles.list}>
            <SetRow
              first
              title="Email you sign in with"
              now={
                email.signInEmail
                  ? `${email.signInEmail}${email.emailVerified ? '' : ', not confirmed'}`
                  : 'None yet'
              }
              onPress={() => open('email')}
            />
            <SetRow
              title="Recovery email"
              now={
                !status
                  ? ''
                  : status.confirmed
                    ? (status.hint ?? 'Added')
                    : 'None. Add one, in case you lose the first'
              }
              after={
                status?.confirmed === false &&
                !status.changesFrom && <NeedDot />
              }
              onPress={() => open('recovery')}
            />
            {profile?.emailVerified && (
              <SwitchRow
                on="sheet"
                label="Show my email on my page"
                value={profile.emailPublic}
                onChange={async (on) =>
                  say(
                    (await email.toggleEmailPublic(on))
                      ? on
                        ? 'Your email shows on your page'
                        : 'Your email is hidden'
                      : 'We couldn’t save that. Please try again.',
                  )
                }
              />
            )}
            {profile?.phone && (
              <Soft>{`Phone number on file: ${profile.phone}`}</Soft>
            )}
          </Panel>
          {profile && <Pin />}
        </Stack>
        <Stack>
          <Devices />
          {profile && <Apps />}
        </Stack>
      </Columns>
      <EmailSheet
        open={sheet === 'email'}
        email={email}
        hasPage={Boolean(profile)}
        onClose={close}
      />
      <Fresh open={sheet === 'recovery' && status !== null}>
        <RecoverySheet
          open={sheet === 'recovery'}
          recovery={recovery}
          onClose={close}
        />
      </Fresh>
    </>
  );
}

/** The withdrawal PIN: only while the server asks for one. */
function Pin() {
  const pin = useWithdrawalPin();
  const [opened, setOpened] = useState(false);
  if (!pin.state?.required) return null;
  const { gate, held, step, state } = pin;
  const [title, now] =
    gate === 'intro'
      ? ['Set a withdrawal PIN', '4 digits you enter each time you withdraw']
      : gate === 'lock'
        ? ['Set a new PIN', 'Withdrawals are locked after too many wrong tries']
        : [
            'Change withdrawal PIN',
            gate === 'wait' && state.withdrawalsFrom
              ? `New PIN set. Withdrawals open ${whenAt(state.withdrawalsFrom)}`
              : held && state.resetFrom
                ? `You can change it from ${whenAt(state.resetFrom)}`
                : 'You enter it each time you withdraw',
          ];
  const close = () => {
    pin.setStep(null);
    setOpened(false);
  };
  // "Keep my PIN" and a saved one that opens withdrawals leave nothing to show.
  const nothing = gate === 'open' && step === null && !held;
  if (opened && nothing) setOpened(false);
  return (
    <Panel title="Withdrawal PIN" style={styles.list}>
      <SetRow
        first
        title={title!}
        now={now}
        onPress={() => {
          if (gate === 'open' && !held) pin.setStep('forgot');
          setOpened(true);
        }}
      />
      <Sheet
        open={opened}
        title="Withdrawal PIN"
        onClose={close}
        testID="pin-sheet"
      >
        {gate === 'open' && step === null ? (
          held && (
            <>
              <Soft>{`${held} Your current PIN still works.`}</Soft>
              <Acts>
                <Button label="OK" full onPress={close} />
              </Acts>
            </>
          )
        ) : (
          <>
            <PinPanel pin={pin} onSaved={() => say('PIN saved')} />
            {gate === 'wait' && step === null && !held && (
              <Acts>
                <Button
                  label="Change it again"
                  kind="quiet"
                  full
                  onPress={() => pin.setStep('forgot')}
                />
              </Acts>
            )}
          </>
        )}
      </Sheet>
    </Panel>
  );
}

function Devices() {
  const t = useTheme();
  const { sessions, revoke, others } = useDevices();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const run = async (job: () => Promise<boolean>, words: string) => {
    if (busy) return;
    setBusy(true);
    const ok = await job();
    setBusy(false);
    say(ok ? words : 'That didn’t go through. Please try again.');
    if (ok) setAsking(false);
  };
  return (
    <Panel title="Where you’re signed in">
      {!sessions && (
        <Bones on="sheet" heights={[48]} label="Loading your devices" />
      )}
      {(sessions ?? []).map((session, index) => (
        <Line
          key={session.id}
          first={index === 0}
          title={session.deviceLabel}
          small={[
            session.current
              ? 'This device'
              : `Last used ${whenAt(session.lastSeenAt)}`,
          ]}
        >
          {!session.current && (
            <TextButton
              label="Sign out"
              accessibilityLabel={`Sign out ${session.deviceLabel}`}
              color={t.sheetLink}
              onPress={() => void run(() => revoke(session.id), 'Signed out')}
            />
          )}
        </Line>
      ))}
      {(sessions?.length ?? 0) > 1 && (
        <Acts>
          <Button
            label="Sign out everywhere else"
            kind="quiet"
            full
            onPress={() => setAsking(true)}
          />
        </Acts>
      )}
      <Sheet
        open={asking}
        title="Sign out everywhere else?"
        busy={busy}
        onClose={() => setAsking(false)}
        testID="others-sheet"
      >
        <Soft>
          Every other phone and computer will need a new code to get in. This
          one stays signed in.
        </Soft>
        <Acts>
          <Button
            label="Sign out the others"
            full
            busy={busy}
            onPress={() => void run(others, 'Signed out everywhere else')}
          />
          <Button
            label="Cancel"
            kind="quiet"
            full
            disabled={busy}
            onPress={() => setAsking(false)}
          />
        </Acts>
      </Sheet>
    </Panel>
  );
}

function Apps() {
  const t = useTheme();
  const apps = useConnectedApps();
  const { read, busy, error } = apps;
  // The sheet keeps its app's name while it slides away.
  const [last, setLast] = useState<ConnectedAppView | null>(null);
  if (read.kind === 'off' || read.kind === 'loading') return null;
  if (read.kind === 'failed')
    return (
      <Panel title="Connected apps">
        <Soft>They didn’t load. This is usually brief.</Soft>
        <Acts>
          <Button label="Try again" kind="quiet" full onPress={apps.reload} />
        </Acts>
      </Panel>
    );
  const asked = read.apps.find((app) => app.grant === apps.asking) ?? null;
  if (asked && asked !== last) setLast(asked);
  const take = async (app: ConnectedAppView) => {
    if (!busy && (await apps.revoke(app)))
      say(
        app.suspended
          ? `${app.appName} removed`
          : `${app.appName} can’t reach your account any more`,
      );
  };
  return (
    <Panel title="Connected apps">
      <Soft>
        {read.apps.length === 0
          ? 'None yet. When an app asks to connect, you’ll see what it wants first.'
          : APP_NEVER.replace(/^It/, 'They')}
      </Soft>
      {read.apps.map((app, index) => (
        <Line
          key={app.grant}
          first={index === 0}
          title={<AppName app={app} />}
          small={[
            siteLabel(app.website),
            app.suspended
              ? 'TipMe stopped this app. It can’t reach your account.'
              : app.scopes.map((scope) => SCOPE_WORDS[scope].title).join(', '),
            `Allowed ${whenAt(app.allowedAt)}. ${
              app.lastUsedAt
                ? `Last used ${whenUsed(app.lastUsedAt)}`
                : 'Not used yet'
            }`,
          ]}
        >
          <TextButton
            label={app.suspended ? 'Remove' : 'Disconnect'}
            accessibilityLabel={`${app.suspended ? 'Remove' : 'Disconnect'} ${app.appName}`}
            color={t.sheetLink}
            onPress={() => {
              if (busy) return;
              apps.setError('');
              if (app.suspended) void take(app);
              else apps.setAsking(app.grant);
            }}
          />
        </Line>
      ))}
      {!asked && <Problem>{error}</Problem>}
      <Sheet
        open={asked !== null}
        title={`Disconnect ${last?.appName ?? ''}?`}
        busy={busy}
        onClose={() => apps.setAsking(null)}
        testID="app-sheet"
      >
        <Soft>
          It loses access at once, and we tell the app. Tips it already sent you
          stay yours. To use it again, connect it from the app.
        </Soft>
        <Problem>{error}</Problem>
        <Acts>
          <Button
            label="Disconnect"
            full
            busy={busy}
            onPress={() => asked && void take(asked)}
          />
          <Button
            label="Keep it"
            kind="quiet"
            full
            disabled={busy}
            onPress={() => apps.setAsking(null)}
          />
        </Acts>
      </Sheet>
    </Panel>
  );
}

function AppName({ app }: { app: ConnectedAppView }) {
  const t = useTheme();
  return (
    <View style={styles.name}>
      <Txt kind="strong" color={t.sheetInk}>
        {app.appName}
      </Txt>
      {app.suspended ? (
        <Tag tone="bad" on="sheet">
          Stopped
        </Tag>
      ) : (
        !app.reviewed && <Plain>Not reviewed</Plain>
      )}
      {app.mode === 'test' && <Plain>Test</Plain>}
    </View>
  );
}
function Plain({ children }: { children: string }) {
  const t = useTheme();
  return (
    <View style={[styles.plain, { backgroundColor: t.sheetTile }]}>
      <Txt kind="label" weight={700} color={t.sheetInk}>
        {children}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  list: { paddingTop: 20, paddingBottom: 8 },
  name: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  plain: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999 },
});
