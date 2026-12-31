import { useCallback, useRef } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Ask } from '~/ui/ask';
import { bpsWords, type OAuthAppView } from '@tipme/contracts';
import { ImagePicker } from '@/components/image-picker/image-picker';
import { useOnline } from '@/components/use-online';
import { formatNaira } from '@/lib/demo-amount';
import { feeExample, feeSettingOfForm } from '@/lib/developers/app-fee-words';
import { formOf, limitWords, PLAN_LABEL } from '@/lib/developers/app-words';
import { developerAppsApi } from '@/lib/developers/developer-api';
import { DEVELOPERS, developerHref } from '@/lib/developers/developer-paths';
import { refusal, whenAt } from '@/lib/developers/developer-words';
import { longDateOf } from '@/lib/lagos-time';
import { appLogoSrc } from '@/lib/oauth/scope-words';
import {
  connectedWords,
  lowerWhen,
  reviewStep,
  SCOPES,
} from '@/lib/redesign-developers';
import { askFirst, useTakeAway } from '~/business/team-pages';
import { changed } from '~/pad/beside';
import { EditPage } from '~/page/edit';
import { Price, Words } from '~/settings/parts';
import { Logo } from '~/ui/avatar';
import { Icon } from '~/ui/icon';
import { ListField, ListPick, ListRow, Section } from '~/ui/list';
import { Money } from '~/ui/money';
import { Alone, Notice } from '~/ui/parts';
import { PicturePull } from '~/ui/picture-pull';
import { Button, buzz } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { BRAND, useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { AppEarned, EveryFee } from './app-money-pages';
import {
  Code,
  CopyRow,
  DevPlace,
  Gone,
  notYet,
  useOpen,
  useOpensOnce,
  type DevHere,
} from './open';
import { useRead } from './parts';
import { devPlace, devSheet } from './places';
import { Refused, Switches } from './sheet-parts';
import {
  APP_ADDRESSES,
  isClientId,
  NEEDED,
  useAppForm,
  useAppLogo,
  useReview,
  type SavedApp,
} from './use-app';
import { useCopy } from './use-copy';

type Step = ReturnType<typeof reviewStep>;
/** Where it stands with TipMe, under its name. */
const STANDS: Record<Step, string> = {
  draft: 'Not reviewed yet',
  under: 'We’re reviewing it',
  reviewed: 'Reviewed. Anyone can connect it',
  changed: 'We’re reviewing your changes',
  rejected: 'Not approved yet',
  suspended: 'TipMe suspended it',
};
/** In the list, only one that people can connect says how many have. */
const lineOf = (app: OAuthAppView) => {
  const step = reviewStep(app);
  return step === 'reviewed'
    ? connectedWords(app.connections.live)
    : STANDS[step];
};

/** What stands for an app that has no logo: grey in a list, lilac on its own page. */
function Letter({
  name,
  size,
  round = false,
}: {
  name: string;
  size: number;
  round?: boolean;
}) {
  const t = useTheme();
  // Android's lilac is dark in the dark, and has an ink of its own.
  const onLilac = Platform.OS === 'android' ? t.lilacInk : BRAND.purple;
  return (
    <View
      style={[
        styles.letter,
        { width: size, height: size, backgroundColor: t.face },
        round ? { borderRadius: size / 2, backgroundColor: t.lilac } : null,
      ]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Txt
        weight={600}
        color={round ? onLilac : t.faceInk}
        maxFontSizeMultiplier={1}
        style={{ fontSize: size * 0.43, lineHeight: size * 0.6 }}
      >
        {(Array.from(name.trim())[0] ?? '').toUpperCase()}
      </Txt>
    </View>
  );
}
const AppMark = ({ app }: { app: OAuthAppView }) => (
  <Logo
    name={app.name}
    src={app.deletedAt ? null : appLogoSrc(app.logoUploadId)}
    size={40}
    letter={<Letter name={app.name} size={40} />}
  />
);

/** The apps other people can connect their page to. `make`: a link asks for a new one at once. */
export const AppsPage = ({ make = false }: { make?: boolean }) => (
  <DevPlace title="Apps" rows={2}>
    {(dev) => <Apps dev={dev} make={make} />}
  </DevPlace>
);

function Apps({ dev: { reads }, make }: { dev: DevHere; make: boolean }) {
  const open = useOpen();
  const online = useOnline();
  const read = useRead(useCallback(() => developerAppsApi.list(), []));
  useOpensOnce(make ? devSheet.app : null);
  if (read.value.kind === 'failed' && read.value.status === 404)
    return (
      <Screen title="Apps" small middle reads={reads}>
        <Alone
          icon="phone"
          title="Apps aren’t open yet"
          body="They’ll let other people connect their TipMe to what you build."
        />
      </Screen>
    );
  const got = read.value.kind === 'ok' ? read.value.data : null;
  const { apps = [], deleted = [], plan = 'free', limit = 0 } = got ?? {};
  const full = got !== null && apps.length >= limit;
  const more = limitWords(plan);
  const none = got !== null && apps.length === 0;
  const add = () => open(devSheet.app);
  return (
    <Screen
      title="Apps"
      small
      reads={reads}
      testID="developers-apps"
      middle={read.value.kind === 'failed' || (none && deleted.length === 0)}
      act={
        apps.length > 0 && !full
          ? { label: 'New app', icon: 'plus', disabled: !online, onPress: add }
          : null
      }
    >
      {notYet(read, 'Loading your apps', 2)}
      {full && (
        <Notice
          title={`You’re using ${limit === 1 ? 'your 1 app' : `all ${limit} apps`} on ${PLAN_LABEL[plan]}.`}
          // Only Pro is sold in the app.
          body={`Delete one to make another.${more.upgrade === 'Pro' ? ` ${more.more}` : ''}`}
          action={
            more.upgrade === 'Pro'
              ? { label: 'See Pro', href: '/dashboard/pro' }
              : { label: 'Get help', href: '/dashboard/help' }
          }
        />
      )}
      {none && !full && (
        <Alone
          icon="phone"
          title="No apps yet"
          body="An app lets other people connect their TipMe to what you build."
        >
          <Button
            kind="purple"
            label="New app"
            disabled={!online}
            onPress={add}
          />
        </Alone>
      )}
      {apps.length > 0 && (
        <Section inset="face">
          {apps.map((app) => (
            <ListRow
              key={app.clientId}
              before={<AppMark app={app} />}
              title={app.name}
              small={lineOf(app)}
              href={developerHref.app(app.clientId)}
            />
          ))}
        </Section>
      )}
      {deleted.length > 0 && (
        <Section name="Deleted, with money still in them" inset="face">
          {deleted.map((app) => (
            <ListRow
              key={app.clientId}
              before={<AppMark app={app} />}
              title={app.name}
              href={devPlace.app(app.clientId, 'earnings')}
            />
          ))}
        </Section>
      )}
    </Screen>
  );
}

const NoApp = () => (
  <Gone title="We can’t find this app" body="It may have been deleted." />
);

/** One app, or one of the pages about it (`tab`); `fees`: every fee it earned. */
export function AppPage({
  id,
  tab,
  fees,
}: {
  id: string;
  tab?: string;
  fees: boolean;
}) {
  if (!isClientId(id)) return <NoApp />;
  const title = fees ? 'Every fee' : (TITLES[tab ?? ''] ?? 'App');
  return (
    <DevPlace title={title} rows={3}>
      {({ reads }) =>
        fees ? (
          <EveryFee id={id} reads={reads} />
        ) : tab === 'earnings' ? (
          <AppEarned id={id} reads={reads} />
        ) : (
          <OneApp id={id} title={title} tab={tab} reads={reads} />
        )
      }
    </DevPlace>
  );
}
const TITLES: Partial<Record<string, string>> = {
  fee: 'Your fee',
  ask: 'What it can ask for',
  credentials: 'Client id and secret',
  earnings: 'Earned',
};
type Reads = DevHere['reads'];

function OneApp({
  id,
  title,
  tab,
  reads,
}: {
  id: string;
  title: string;
  tab?: string;
  reads: Reads;
}) {
  const read = useRead(useCallback(() => developerAppsApi.read(id), [id]));
  if (read.value.kind === 'failed' && read.value.status === 404)
    return <NoApp />;
  if (read.value.kind !== 'ok')
    return (
      <Screen title={title} small middle={read.value.kind === 'failed'}>
        {notYet(read, 'Loading the app', 3)}
      </Screen>
    );
  const app = read.value.data;
  // A deleted app is kept only for the money still in it.
  if (app.deletedAt) return <AppEarned id={id} reads={reads} />;
  switch (tab) {
    case 'fee':
      return <Fee app={app} onChange={read.set} />;
    case 'ask':
      return <CanAsk app={app} onChange={read.set} />;
    case 'credentials':
      return <Credentials app={app} reads={reads} />;
    case 'review':
      return <Review app={app} reads={reads} onChange={read.set} />;
    default:
      return <Whole app={app} reads={reads} onChange={read.set} />;
  }
}

type Changes = { app: OAuthAppView; onChange: (app: OAuthAppView) => void };

/** What was saved, said: at the bottom, or in full when it matters to people already connected. */
function tell({ words, raised }: SavedApp) {
  buzz.done();
  if (raised) Ask.alert('Your fee goes up', words, [{ text: 'OK' }]);
  else say(words);
}

function Whole({ app, onChange, reads }: Changes & { reads: Reads }) {
  const t = useTheme();
  const online = useOnline();
  const { busy, problem, take } = useTakeAway();
  const id = app.clientId;
  const earned = useRead(
    useCallback(() => developerAppsApi.earnings(id), [id]),
  );
  const step = reviewStep(app);
  const fee = app.fee ?? { kind: 'none' };
  const { live, test } = app.connections;
  const review = devPlace.app(id, 'review');
  return (
    <Screen
      title={app.name}
      small
      held={busy}
      reads={reads}
      testID="developers-app"
    >
      <View style={styles.who}>
        <AppLogo app={app} onChange={onChange} />
        <Txt kind="lead" color={t.ink} center style={styles.name}>
          {app.name}
        </Txt>
        <Txt kind="small" color={t.cardQuiet} center>
          {STANDS[step]}
        </Txt>
      </View>
      {step !== 'reviewed' ? (
        <Section>
          <ListRow
            title={
              step === 'draft'
                ? 'Send for review'
                : step === 'rejected'
                  ? 'See why, and send it again'
                  : 'What this means'
            }
            ink={step === 'draft' ? 'link' : undefined}
            href={review}
          />
        </Section>
      ) : (
        app.rejectedRevision && (
          <Section>
            <ListRow title="Your last changes weren’t approved" href={review} />
          </Section>
        )
      )}
      <Section>
        <ListRow title="Connected" value={live.toLocaleString('en-NG')} />
        <ListRow
          title="Your fee"
          value={
            fee.kind === 'percent' ? (
              bpsWords(fee.bps)
            ) : fee.kind === 'fixed' ? (
              <Price minor={fee.amount} />
            ) : (
              'None'
            )
          }
          href={devPlace.app(id, 'fee')}
        />
        <ListRow
          title="Earned"
          value={
            earned.value.kind === 'ok' && earned.value.data.open ? (
              <Money minor={earned.value.data.readyMinor} />
            ) : undefined
          }
          href={devPlace.app(id, 'earnings')}
        />
      </Section>
      <Section>
        <ListRow title="Name and addresses" href={devSheet.details(id)} />
        <ListRow
          title="What it can ask for"
          value={String(app.scopes.length)}
          href={devPlace.app(id, 'ask')}
        />
        <ListRow
          title="Client id and secret"
          href={devPlace.app(id, 'credentials')}
        />
      </Section>
      <Section foot={problem} bad>
        <ListRow
          title="Delete app"
          ink="bad"
          busy={busy}
          disabled={!online}
          onPress={() =>
            askFirst(
              `Delete ${app.name}?`,
              `${
                live > 0
                  ? `${live === 1 ? '1 person is' : `${live.toLocaleString('en-NG')} people are`} disconnected at once. `
                  : test > 0
                    ? 'Its test connections end at once. '
                    : ''
              }You can’t undo this.`,
              'Delete',
              () =>
                take(async () => {
                  const result = await developerAppsApi.remove(id, app.name);
                  if (!result.ok) return { refused: refusal(result) };
                  changed(DEVELOPERS);
                  return { done: 'Deleted' };
                }),
            )
          }
        />
      </Section>
    </Screen>
  );
}

function AppLogo({ app, onChange }: Changes) {
  const { busy, error, save, remove } = useAppLogo({
    app,
    onSaved: (saved) => {
      onChange(saved.app);
      tell(saved);
    },
  });
  const has = app.logoUploadId !== null;
  return (
    <ImagePicker
      kind="logo"
      keepAlpha
      hasImage={has}
      tile={
        <Logo
          name={app.name}
          src={appLogoSrc(app.logoUploadId)}
          size={FACE}
          letter={<Letter name={app.name} size={FACE} round />}
        />
      }
      limits=""
      error={error}
      disabled={busy}
      onSave={save}
      around={(picture, { choose, take, saving }) => (
        <PicturePull
          what="logo"
          has={has}
          busy={saving || busy}
          choose={choose}
          take={take}
          remove={() => void remove()}
        >
          {picture}
        </PicturePull>
      )}
    />
  );
}

/** The app's own fee on top of each tip. TipMe sets the most it can be, and says so, not how much. */
function Fee({ app, onChange }: Changes) {
  const of = useAppForm({
    app,
    onSaved: (saved) => {
      onChange(saved.app);
      tell(saved);
    },
    onWrong: () => buzz.refused(),
  });
  const { form, set, errors, busy } = of;
  const { fee, feesOpen, ownerOnCollect } = form;
  const off = !feesOpen || !ownerOnCollect;
  const setting = feeSettingOfForm(fee);
  const example = off || !setting ? null : feeExample(setting);
  const wrong = errors.fee;
  const limit =
    fee.kind === 'percent'
      ? 'TipMe sets the most it can be.'
      : 'On a small tip it’s cut to the most TipMe allows.';
  return (
    <EditPage
      title="Your fee"
      testID="developers-app-fee"
      changed={!off && JSON.stringify(fee) !== JSON.stringify(formOf(app).fee)}
      busy={busy}
      save={of.submit}
    >
      <Refused>{of.problem}</Refused>
      <ListPick
        options={[
          { id: 'none', label: 'None', disabled: off || busy },
          { id: 'percent', label: 'A percentage', disabled: off || busy },
          { id: 'fixed', label: 'A fixed amount', disabled: off || busy },
        ]}
        value={fee.kind}
        onChange={(kind) => set('fee', { ...fee, kind })}
        foot={
          !feesOpen
            ? 'Adding a fee isn’t open yet.'
            : !ownerOnCollect
              ? 'TipMe has to collect your own tips before you can add a fee.'
              : fee.kind === 'none'
                ? 'It’s added on top of each tip, and the supporter pays it.'
                : undefined
        }
      />
      {feesOpen && !ownerOnCollect && (
        <Section>
          <ListRow
            title="Ask us to move you"
            ink="link"
            href="/dashboard/help"
          />
        </Section>
      )}
      {!off && fee.kind !== 'none' && (
        <Section
          bad={Boolean(wrong)}
          foot={
            wrong ?? (
              <Words
                of={`${
                  example
                    ? `On a ₦5,000 tip, people pay ${formatNaira(example.paysMinor)}. ${formatNaira(example.feeMinor)} is yours, less the cost of the payment. `
                    : ''
                }${limit}`}
              />
            )
          }
        >
          {fee.kind === 'percent' ? (
            <ListField
              key="percent"
              right
              label="Percentage"
              keyboardType="decimal-pad"
              autoComplete="off"
              placeholder="2.5"
              editable={!busy}
              value={fee.percent}
              onChangeText={(percent) => set('fee', { ...fee, percent })}
            />
          ) : (
            <ListField
              key="fixed"
              right
              label="Amount in naira"
              keyboardType="number-pad"
              autoComplete="off"
              placeholder="100"
              editable={!busy}
              value={fee.naira}
              onChangeText={(naira) => set('fee', { ...fee, naira })}
            />
          )}
        </Section>
      )}
    </EditPage>
  );
}

function CanAsk({ app, onChange }: Changes) {
  const of = useAppForm({
    app,
    onSaved: (saved) => {
      onChange(saved.app);
      tell(saved);
    },
    onWrong: () => buzz.refused(),
  });
  const { form, errors, busy } = of;
  const now = [...form.scopes].sort().join();
  const step = reviewStep(app);
  return (
    <EditPage
      title="What it can ask for"
      testID="developers-app-ask"
      changed={now !== [...app.scopes].sort().join()}
      busy={busy}
      save={of.submit}
    >
      <Refused>{of.problem}</Refused>
      <Switches
        options={SCOPES}
        chosen={form.scopes}
        problem={errors.scopes}
        disabled={busy}
        foot={
          step === 'reviewed' || step === 'changed'
            ? 'Changing this sends your app for review again.'
            : undefined
        }
        onChange={of.setScope}
      />
    </EditPage>
  );
}

/** What connects it: its id, its secret's last figures, and where to ask. */
function Credentials({ app, reads }: { app: OAuthAppView; reads: Reads }) {
  const online = useOnline();
  return (
    <Screen
      title="Client id and secret"
      small
      reads={reads}
      testID="developers-app-credentials"
    >
      <Section name="Client id" foot="The same in Test and Live.">
        <CopyRow text={app.clientId} name="client id" />
      </Section>
      {app.kind === 'public' ? (
        <Section name="Secret">
          <ListRow
            title="None"
            small="A phone or browser app can’t keep one."
          />
        </Section>
      ) : (
        <Section
          name="Secret"
          foot={
            app.previousSecretUntil
              ? `The old one works until ${lowerWhen(whenAt(app.previousSecretUntil))}.`
              : undefined
          }
        >
          {[
            app.secretLast4 && (
              <ListRow
                key="last"
                title={<Code>{`••••${app.secretLast4}`}</Code>}
                small={
                  app.secretMadeAt
                    ? `Made on ${longDateOf(app.secretMadeAt)}`
                    : undefined
                }
              />
            ),
            <ListRow
              key="new"
              title={app.secretLast4 ? 'Make a new secret' : 'Make a secret'}
              ink="link"
              chev={false}
              disabled={!online}
              href={devSheet.secret(app.clientId)}
            />,
          ].filter(Boolean)}
        </Section>
      )}
      <Section name="Addresses" foot="Every app must use PKCE.">
        {APP_ADDRESSES.map(([name, address]) => (
          <AddressRow key={address} name={name} address={address} />
        ))}
      </Section>
    </Screen>
  );
}

/** An address with its name: a touch copies the whole of it. */
function AddressRow({ name, address }: { name: string; address: string }) {
  const t = useTheme();
  const { said, copy } = useCopy(address);
  const done = said === 'done';
  return (
    <ListRow
      title={name}
      small={<Code quiet>{address.replace('https://', '')}</Code>}
      label={done ? `${name}. Copied` : `${name}. Copy ${address}`}
      onPress={() => void copy()}
      end={<Icon name={done ? 'check' : 'copy'} color={t.link} size={18} />}
    />
  );
}

/** What staff wrote, word for word. */
const Said = ({ by }: { by: string | null }) =>
  by ? (
    <Section name="What TipMe said">
      <ListRow title={by} />
    </Section>
  ) : null;

function Review({ app, onChange, reads }: Changes & { reads: Reads }) {
  const step = reviewStep(app);
  if (step === 'draft' || step === 'rejected')
    return (
      <Send
        key={step}
        app={app}
        again={step === 'rejected'}
        reads={reads}
        onChange={onChange}
      />
    );
  const alone = {
    under: {
      title: `We’re reviewing ${app.name}`,
      body: `${app.reviewSentAt ? `Sent on ${longDateOf(app.reviewSentAt)}. ` : ''}We’ll email you. Test works while you wait.`,
    },
    changed: {
      title: 'We’re reviewing your changes',
      body: 'People see the old version until then.',
    },
    suspended: {
      title: 'TipMe suspended this app',
      body: 'It can’t reach any account, and nobody can pay through it.',
    },
    reviewed: app.rejectedRevision
      ? {
          title: 'Your last changes weren’t approved',
          body: 'People still see the version before them.',
        }
      : {
          title: 'Anyone can connect it',
          body: 'If you change its name, logo, addresses or what it asks for, we review it again.',
        },
  }[step];
  const said =
    step === 'suspended'
      ? app.reviewReason
      : step === 'reviewed'
        ? (app.rejectedRevision?.reason ?? null)
        : null;
  const bad = step === 'suspended' || said !== null;
  return (
    <Screen
      title={app.name}
      small
      reads={reads}
      middle={!said && step !== 'suspended'}
      testID="developers-app-review"
    >
      <Alone
        top={bad}
        icon={bad ? 'warn' : step === 'reviewed' ? 'check' : 'clock'}
        title={alone.title}
        body={alone.body}
      />
      <Said by={said} />
      {step === 'suspended' && (
        <Section>
          <ListRow title="Get help" ink="link" href="/dashboard/help" />
        </Section>
      )}
    </Screen>
  );
}

function Send({
  app,
  again,
  reads,
  onChange,
}: Changes & { again: boolean; reads: Reads }) {
  const online = useOnline();
  const field = useRef<{ focus: () => void }>(null);
  const of = useReview({
    app,
    onChange: (now) => {
      buzz.done();
      onChange(now);
    },
  });
  return (
    <Screen
      title={app.name}
      small
      held={of.busy}
      reads={reads}
      testID="developers-app-review"
    >
      <Notice
        quiet={!again}
        icon={again ? 'warn' : 'clock'}
        title={again ? 'Not approved yet' : 'Not reviewed yet'}
        body="Until it’s approved, anyone can connect in Test, and only you in Live."
      />
      {again && <Said by={app.reviewReason} />}
      <Section name="What we look for">
        {NEEDED.map(([title, small]) => (
          <ListRow key={title} title={title} small={small} />
        ))}
      </Section>
      <Section
        name="Tell us what it does"
        bad={Boolean(of.problem)}
        foot={of.problem || 'With a link we can try.'}
      >
        <ListField
          ref={field as never}
          multiline
          hideLabel
          label="What it does"
          maxLength={1000}
          editable={!of.busy}
          value={of.note}
          onChangeText={of.type}
        />
      </Section>
      <Button
        full
        kind="purple"
        label={again ? 'Send it again' : 'Send for review'}
        busy={of.busy}
        disabled={!online}
        onPress={() => {
          if (of.note.trim() === '') field.current?.focus();
          of.send();
        }}
      />
    </Screen>
  );
}

const FACE = 88;
const styles = StyleSheet.create({
  who: { alignItems: 'center', gap: 1, marginBottom: 20 },
  name: { marginTop: 10 },
  letter: { alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
});
