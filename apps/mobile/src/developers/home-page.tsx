import { useCallback } from 'react';
import { StyleSheet, View } from 'react-native';
import type { ApiKeyMode } from '@tipme/contracts';
import { useRecipient } from '@/components/account/recipient-context';
import { GUIDES } from '@/components/dashboard-poster/developers/parts';
import { developerApi, developerAppsApi } from '@/lib/developers/developer-api';
import { developerHref } from '@/lib/developers/developer-paths';
import { stepsOf } from '@/lib/developers/developer-words';
import { splitKeys } from '@/lib/developers/key-form';
import { checkoutCall, firstCall } from '@/lib/redesign-developers';
import { amountOptions } from '@/lib/tip-amounts';
import { useGoes, useOpenRow, useTwo } from '~/pad/beside';
import { FirstOf } from '~/pad/two';
import { Group, ListRow, Section } from '~/ui/list';
import { Problem, Tick } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { count } from './count';
import { KeysPage } from './key-pages';
import { Code, DevPlace, modeMenu, type DevHere } from './open';
import { useRead } from './parts';
import { devPlace, devSheet } from './places';
import { COPY_BY_HAND, useCopy } from './use-copy';

const STATUS = 'https://status.usetipme.xyz';

/** Developers: what is left to set up, and each part with how many it has. */
export const DevelopersHome = () => (
  <DevPlace title="Developers" large rows={6}>
    {(dev) => <Home dev={dev} />}
  </DevPlace>
);

/** The list; on an iPad, where it keeps its place, the keys beside it. */
export const DevelopersBeside = () => (
  <FirstOf list={<DevelopersHome />} draw={() => <KeysPage make={null} />} />
);
/** What is open in these is in Test or in Live. */
const OF_A_MODE: Partial<Record<string, string>> = {
  keys: developerHref.keys,
  webhooks: developerHref.webhooks,
  log: developerHref.log,
};

function Home({ dev }: { dev: DevHere }) {
  const { mode, overview } = dev;
  const goes = useGoes();
  const beside = useTwo()?.open;
  const open = useOpenRow('keys', false);
  const setMode = (next: ApiKeyMode) => {
    dev.setMode(next);
    // One key or webhook of the other mode doesn't stay open beside this list.
    const part = OF_A_MODE[beside ?? ''];
    if (part && next !== mode) goes.push(part as never);
  };
  const live = mode === 'live';
  const keys = useRead(useCallback(() => developerApi.keys(mode), [mode]));
  const hooks = useRead(
    useCallback(() => developerApi.endpoints(mode), [mode]),
  );
  const { done, count: ticked } = stepsOf(overview.steps);
  const steps = [
    { title: 'Make a test key', href: devSheet.key('test') },
    {
      title: 'Make your first call',
      href: devPlace.step('call'),
      row: 'call',
    },
    {
      title: 'Make a test payment',
      href: devPlace.step('payment'),
      row: 'payment',
    },
    { title: 'Hear about tips', href: devSheet.webhook('test') },
    {
      title: 'Go live',
      href: overview.modes.live ? devSheet.key('live') : null,
    },
  ];
  return (
    <Screen
      title="Developers"
      menu={modeMenu({ ...dev, setMode })}
      reads={dev.reads}
      testID="developers"
    >
      {!live && ticked < steps.length && (
        <Section name="Get set up" inset="icon">
          {steps.map(({ title, href, row }, i) =>
            done[i] ? (
              <ListRow
                key={title}
                title={title}
                before={<Tick done />}
                label={`${title}. Done`}
              />
            ) : href ? (
              <ListRow
                key={title}
                title={title}
                before={<Tick done={false} />}
                label={`${title}. Not yet`}
                href={href}
                open={row !== undefined && open === row}
              />
            ) : (
              <ListRow
                key={title}
                title={title}
                small="Live isn’t open yet"
                before={<Tick done={false} />}
              />
            ),
          )}
        </Section>
      )}
      <Section>
        <ListRow
          title="Keys"
          value={
            keys.value.kind === 'ok'
              ? count(splitKeys(keys.value.data).working.length)
              : undefined
          }
          href={developerHref.keys}
          open={open === 'keys'}
        />
        <ListRow
          title="Webhooks"
          value={
            hooks.value.kind === 'ok'
              ? count(hooks.value.data.length)
              : undefined
          }
          href={developerHref.webhooks}
          open={open === 'webhooks'}
        />
        <ListRow title="Log" href={developerHref.log} open={open === 'log'} />
        <ListRow
          title="Usage"
          href={developerHref.usage}
          open={open === 'usage'}
        />
      </Section>
      {overview.oauthApps ? (
        <WithApps open={open === 'apps'} />
      ) : (
        <Section>
          <ListRow title="Tip button" href={developerHref.button} />
        </Section>
      )}
      <Section
        foot={
          live ? 'Live keys take real money.' : 'Test never moves real money.'
        }
      >
        <ListRow title="Status" href={STATUS} />
      </Section>
      <Section name="Guides">
        {GUIDES.map(([name, href]) => (
          <ListRow
            key={name}
            title={name}
            label={`Guide: ${name}`}
            href={href}
          />
        ))}
      </Section>
    </Screen>
  );
}

/** How many apps there are is only asked where there can be any. */
function WithApps({ open }: { open: boolean }) {
  const { value } = useRead(useCallback(() => developerAppsApi.list(), []));
  return (
    <Section>
      <ListRow
        title="Apps"
        value={value.kind === 'ok' ? count(value.data.apps.length) : undefined}
        href={developerHref.apps}
        open={open}
      />
      <ListRow title="Tip button" href={developerHref.button} />
    </Section>
  );
}

/** A step that is done in a terminal: what to paste there. */
export function StepPage({ step }: { step: string }) {
  const { profile } = useRecipient();
  const pays = step === 'payment';
  const text = pays
    ? checkoutCall(profile.handle, amountOptions(profile.tipAmounts).minMinor)
    : firstCall;
  const { said, copy, send } = useCopy(text);
  return (
    <DevPlace title={pays ? 'A test payment' : 'Your first call'} rows={2}>
      {({ reads }) => (
        <Screen
          title={pays ? 'A test payment' : 'Your first call'}
          small
          reads={reads}
        >
          <Section
            bare
            foot={
              pays
                ? 'Put your key in and paste this into a terminal. Open the link it answers with, then press “Pay (test)”. The amount is in kobo.'
                : 'Put your key in, then paste this into a terminal.'
            }
          >
            <Group>
              <View style={styles.code}>
                <Code>{text}</Code>
              </View>
            </Group>
          </Section>
          <Button
            full
            kind="purple"
            label={said === 'done' ? 'Copied' : 'Copy'}
            onPress={() => void copy()}
          />
          <Button full kind="quiet" label="Share" onPress={send} />
          <Problem>{said === 'by-hand' ? COPY_BY_HAND : ''}</Problem>
        </Screen>
      )}
    </DevPlace>
  );
}

const styles = StyleSheet.create({
  code: { paddingHorizontal: 16, paddingVertical: 14 },
});
