import { useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { OAuthAppView } from '@tipme/contracts';
import { docs } from '@/components/dashboard-poster/developers/parts';
import { useEmailCode } from '@/components/dashboard-redesign/dev-parts';
import { useOnline } from '@/components/use-online';
import { developerAppsApi } from '@/lib/developers/developer-api';
import { developerHref } from '@/lib/developers/developer-paths';
import { refusal, whenAt } from '@/lib/developers/developer-words';
import { dateOf } from '@/lib/lagos-time';
import { appLogoSrc } from '@/lib/oauth/scope-words';
import { lowerWhen, reviewStep } from '@/lib/redesign-developers';
import { SheetActs, useRun } from '~/business/sheets';
import { Logo } from '~/ui/avatar';
import { Field } from '~/ui/field';
import { Icon } from '~/ui/icon';
import { Card, Choices, Empty, Panel, Problem, Row } from '~/ui/parts';
import { Button, TextButton } from '~/ui/press';
import { useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { AppEarnings, EveryFee } from './app-earnings';
import { AppSettings, clientSecretOnce } from './app-form';
import { ReviewMark } from './apps';
import { DevPage, Tabs } from './frame';
import {
  Acts,
  Copyable,
  Failed,
  Legend,
  Mark,
  Soft,
  useRead,
  Wait,
} from './parts';
import { EmailCodeStep, Flow, OnceStep, Step, type Once } from './sheets';

const TABS = [
  { id: 'settings', name: 'Settings' },
  { id: 'credentials', name: 'Credentials' },
  { id: 'review', name: 'Review' },
  { id: 'earnings', name: 'Earnings' },
] as const;
type Tab = (typeof TABS)[number]['id'];

/** One app, on a page of its own; `fees`: every fee it earned, over that. */
export function AppPage({
  clientId,
  tab,
  fees,
}: {
  clientId: string;
  tab?: string;
  fees: boolean;
}) {
  // A client id only; anything else is not an app, and never goes into an address.
  const real = /^app_[0-9A-Za-z]{24}$/.test(clientId);
  return (
    <DevPage
      title={fees ? 'Every fee' : 'App'}
      up={
        fees && real
          ? { label: 'App', href: developerHref.app(clientId, 'earnings') }
          : { label: 'Apps', href: developerHref.apps }
      }
    >
      {() =>
        !real ? (
          <Gone />
        ) : fees ? (
          <EveryFee clientId={clientId} />
        ) : (
          <App clientId={clientId} first={tab} />
        )
      }
    </DevPage>
  );
}

const Gone = () => (
  <Empty title="We can’t find this app" body="It may have been deleted." />
);

function App({ clientId, first }: { clientId: string; first?: string }) {
  const t = useTheme();
  const [chosen, setChosen] = useState<string | undefined>(first);
  const { value, reload, set } = useRead(
    useCallback(() => developerAppsApi.read(clientId), [clientId]),
  );
  if (value.kind === 'loading') return <Wait words="Loading the app" />;
  if (value.kind === 'failed')
    return value.status === 404 ? (
      <Gone />
    ) : (
      <Failed what="The app" onRetry={reload} />
    );
  const app = value.data;
  // A deleted app is kept only for the money still in it.
  const tab: Tab = app.deletedAt
    ? 'earnings'
    : (TABS.find(({ id }) => id === chosen)?.id ?? 'settings');
  return (
    <>
      <View style={styles.head}>
        <Logo name={app.name} src={appLogoSrc(app.logoUploadId)} />
        <Txt
          kind="lead"
          color={t.ink}
          accessibilityRole="header"
          style={styles.shrink}
        >
          {app.name}
        </Txt>
        {app.deletedAt ? (
          <Mark tone="plain" on="ground">
            Deleted
          </Mark>
        ) : (
          <ReviewMark of={app} on="ground" />
        )}
      </View>
      {!app.deletedAt && (
        <Tabs label={app.name} tabs={TABS} now={tab} onChange={setChosen} />
      )}
      {tab === 'settings' && (
        <>
          <AppSettings
            key={JSON.stringify(app)}
            app={app}
            onSaved={(now, words) => {
              set(now);
              say(words);
            }}
          />
          <Remove app={app} />
        </>
      )}
      {tab === 'credentials' && <Credentials app={app} onChange={set} />}
      {tab === 'review' && <Review app={app} onChange={set} />}
      {tab === 'earnings' && <AppEarnings clientId={app.clientId} />}
    </>
  );
}

function Remove({ app }: { app: OAuthAppView }) {
  const online = useOnline();
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      <Button
        kind="ground"
        label="Delete this app"
        disabled={!online}
        onPress={() => setOpen(true)}
      />
      <Flow
        onClose={close}
        step={open && <RemoveStep app={app} onClose={close} />}
      />
    </>
  );
}

function RemoveStep({
  app,
  onClose,
}: {
  app: OAuthAppView;
  onClose: () => void;
}) {
  const router = useRouter();
  const [typed, setTyped] = useState('');
  const { busy, problem, setProblem, go } = useRun();
  const people = app.connections.live + app.connections.test;
  const remove = async () => {
    if (typed !== app.name) return 'Type the app’s name exactly as it is.';
    const result = await developerAppsApi.remove(app.clientId, typed);
    if (!result.ok) return refusal(result);
    onClose();
    // To the list, whatever this was opened from.
    router.dismissTo(developerHref.apps as never);
  };
  return (
    <Step title={`Delete ${app.name}?`} busy={busy}>
      <Soft>
        {`${
          people > 0
            ? `${people.toLocaleString('en-NG')} ${people === 1 ? 'connection ends' : 'connections end'} at once. `
            : ''
        }This can’t be undone.`}
      </Soft>
      <Field
        label={`Type ${app.name} to delete it`}
        autoComplete="off"
        autoCorrect={false}
        autoCapitalize="none"
        problem={problem}
        value={typed}
        onChangeText={(text) => {
          setTyped(text);
          setProblem('');
        }}
      />
      <SheetActs
        main="Delete"
        other="Keep it"
        busy={busy}
        onMain={() => void go(remove)}
        onOther={onClose}
      />
    </Step>
  );
}

const ADDRESSES = [
  ['Ask to connect', 'https://usetipme.xyz/oauth/authorize'],
  ['Get a token', 'https://open.usetipme.xyz/oauth/token'],
  ['Stop a token', 'https://open.usetipme.xyz/oauth/revoke'],
] as const;

function Credentials({
  app,
  onChange,
}: {
  app: OAuthAppView;
  onChange: (app: OAuthAppView) => void;
}) {
  const t = useTheme();
  const online = useOnline();
  const [open, setOpen] = useState<'ask' | Once | null>(null);
  const close = () => setOpen(null);
  return (
    <>
      <Panel title="Credentials">
        <Soft>The same in Test and Live.</Soft>
        <Legend>Client id</Legend>
        <Copyable wrap text={app.clientId} />
        {app.kind === 'public' ? (
          <Soft>
            There’s no client secret: a phone or browser app can’t keep one.
          </Soft>
        ) : (
          <Row
            on="sheet"
            lines={4}
            title="Client secret"
            small={[
              app.secretLast4 ? `••••${app.secretLast4}` : 'None. Make one.',
              app.secretMadeAt && `, made on ${dateOf(app.secretMadeAt)}`,
              app.previousSecretUntil &&
                `. The old one works until ${lowerWhen(whenAt(app.previousSecretUntil))}`,
            ]
              .filter(Boolean)
              .join('')}
            disabled={!online}
            onPress={() => setOpen('ask')}
          />
        )}
      </Panel>
      <Card title="Addresses">
        {ADDRESSES.map(([name, address]) => (
          <View key={address} style={styles.address}>
            <Txt weight={700} color={t.cardInk}>
              {name}
            </Txt>
            <Copyable wrap on="card" text={address} />
          </View>
        ))}
        <Soft on="card">Every app must use PKCE.</Soft>
        <TextButton
          label="How connecting works"
          href={docs.connect}
          color={t.link}
        />
      </Card>
      <Flow
        onClose={close}
        step={
          open === 'ask' ? (
            <RollSecret
              app={app}
              onMade={(now, secret) => {
                onChange(now);
                setOpen(secret ? clientSecretOnce(secret) : null);
              }}
            />
          ) : (
            open && <OnceStep once={open} onDone={close} />
          )
        }
      />
    </>
  );
}

function RollSecret({
  app,
  onMade,
}: {
  app: OAuthAppView;
  onMade: (app: OAuthAppView, secret: string | null) => void;
}) {
  const [old, setOld] = useState<'keep' | 'stop'>('keep');
  const [coding, setCoding] = useState(false);
  const { busy, problem, go } = useRun();
  const code = useEmailCode();
  const roll = async () => {
    const result = await developerAppsApi.rollSecret(app.clientId, {
      keepOld: old === 'keep',
      emailCode: code.code,
    });
    if (result.ok) return onMade(result.data.app, result.data.clientSecret);
    if (code.refused(result)) return;
    setCoding(false);
    return refusal(result);
  };
  if (coding)
    return (
      <EmailCodeStep
        code={code}
        yes="Make a new one"
        busy={busy}
        onSubmit={() => void go(roll)}
      />
    );
  return (
    <Step title="Make a new client secret" busy={busy}>
      <Legend>Stop the old one</Legend>
      <Choices
        label="Stop the old one"
        options={[
          {
            id: 'keep',
            label: 'In 24 hours',
            small: 'Time to change it on your server',
          },
          {
            id: 'stop',
            label: 'Now',
            small: 'Your app can’t connect anyone until you change it',
          },
        ]}
        value={old}
        onChange={setOld}
      />
      <Problem>{problem}</Problem>
      <Soft kind="small">We’ll email you a code first.</Soft>
      <SheetActs
        main="Make a new one"
        busy={busy}
        onMain={() =>
          void go(async () => {
            const failed = await code.ask();
            if (failed) return failed;
            setCoding(true);
          })
        }
      />
    </Step>
  );
}

/** What staff wrote, word for word. */
function Said({ by }: { by: string | null }) {
  const t = useTheme();
  return (
    by && (
      <Txt kind="panel" color={t.sheetInk} style={styles.said}>
        {`“${by}”`}
      </Txt>
    )
  );
}

function Review({
  app,
  onChange,
}: {
  app: OAuthAppView;
  onChange: (app: OAuthAppView) => void;
}) {
  const step = reviewStep(app);
  switch (step) {
    case 'draft':
    case 'rejected':
      return (
        <Send
          key={step}
          app={app}
          again={step === 'rejected'}
          onChange={onChange}
        />
      );
    case 'under':
      return (
        <Empty
          title={`We’re reviewing ${app.name}`}
          body={`${app.reviewSentAt ? `Sent on ${dateOf(app.reviewSentAt)}. ` : ''}We’ll email you. Test works while you wait.`}
        />
      );
    case 'suspended':
      return (
        <Panel title="TipMe suspended this app">
          <Said by={app.reviewReason} />
          <Soft>
            It can’t reach any account, and nobody can pay through it.
          </Soft>
          <Acts>
            <Button kind="black" label="Get help" href="/dashboard/help" />
          </Acts>
        </Panel>
      );
    case 'changed':
      return (
        <Empty
          title="We’re reviewing your changes"
          body="People see the old version until then."
        />
      );
    case 'reviewed':
      return (
        <>
          {app.rejectedRevision && (
            <Panel title="Your last changes weren’t approved">
              <Said by={app.rejectedRevision.reason} />
              <Soft>People still see the version before them.</Soft>
            </Panel>
          )}
          <Empty
            title="Anyone can connect it"
            body="If you change its name, logo, addresses or what it asks for, we review it again. People see the old version until then."
          />
        </>
      );
  }
}

const NEEDED = [
  ['A privacy policy that opens', 'It says what you do with people’s details.'],
  ['Only what you need', 'If you ask for messages, say why.'],
  ['Your own name and logo', 'Not TipMe’s, or another brand’s.'],
  ['Addresses on your own website', 'http://localhost is only for Test.'],
] as const;

function Send({
  app,
  again,
  onChange,
}: {
  app: OAuthAppView;
  again: boolean;
  onChange: (app: OAuthAppView) => void;
}) {
  const t = useTheme();
  const online = useOnline();
  const [note, setNote] = useState(app.reviewNote ?? '');
  const { busy, problem, setProblem, go } = useRun();
  const send = async () => {
    if (note.trim() === '') return 'Tell us what it does.';
    const result = await developerAppsApi.sendForReview(app.clientId, {
      note: note.trim(),
    });
    if (!result.ok) return refusal(result);
    onChange(result.data);
  };
  return (
    <Panel title={again ? 'Not approved yet' : 'Ready to send?'}>
      {again && <Said by={app.reviewReason} />}
      <Soft>
        Until it’s approved, anyone can connect in Test, and only you in Live.
      </Soft>
      <Legend>What we look for</Legend>
      {NEEDED.map(([title, small]) => (
        <View
          key={title}
          accessible
          style={[styles.needed, { borderTopColor: t.sheetLine }]}
        >
          <Icon name="check" color={t.sheetLink} size={20} />
          <View style={styles.grow}>
            <Txt weight={700} color={t.sheetInk}>
              {title}
            </Txt>
            <Txt kind="tiny" color={t.sheetQuiet}>
              {small}
            </Txt>
          </View>
        </View>
      ))}
      <Field
        multiline
        label="Tell us what it does"
        hint="With a link we can try."
        maxLength={1000}
        problem={problem}
        value={note}
        onChangeText={(text) => {
          setNote(text);
          setProblem('');
        }}
      />
      <Button
        full
        kind="purple"
        label={again ? 'Send it again' : 'Send for review'}
        busy={busy}
        disabled={!online}
        onPress={() => void go(send)}
        style={styles.send}
      />
    </Panel>
  );
}

const styles = StyleSheet.create({
  head: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 12,
  },
  shrink: { flexShrink: 1 },
  grow: { flex: 1, minWidth: 0 },
  address: { marginTop: 8 },
  said: { marginVertical: 8 },
  needed: {
    flexDirection: 'row',
    gap: 12,
    paddingVertical: 10,
    borderTopWidth: 1,
  },
  send: { marginTop: 16 },
});
