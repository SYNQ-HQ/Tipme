import { useCallback, useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import type { WebhookDeliveryView } from '@tipme/contracts';
import { useOnline } from '@/components/use-online';
import { developerApi } from '@/lib/developers/developer-api';
import {
  hostPath,
  offSince,
  refusal,
  triesOf,
  whenAt,
} from '@/lib/developers/developer-words';
import { DEVELOPERS, developerHref } from '@/lib/developers/developer-paths';
import { answerWords, lowerWhen, toldAbout } from '@/lib/redesign-developers';
import { useRun } from '~/business/sheets';
import { askFirst, useTakeAway } from '~/business/team-pages';
import { changed } from '~/pad/beside';
import { ListRow, ListSwitch, Section, ValueRow } from '~/ui/list';
import { Alone, LoadFailed, Notice, RowBones, Tag } from '~/ui/parts';
import { Button, buzz } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { say } from '~/ui/toast';
import {
  CHECK,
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
import { findHook } from './use-hook';

/** The webhooks of one mode. `add`: a link asks for a new one at once, in this mode. */
export const HooksPage = ({ add }: { add: 'test' | 'live' | null }) => (
  <DevPlace title="Webhooks" rows={2} asked={add}>
    {(dev) => <Hooks key={dev.mode} dev={dev} makes={add === dev.mode} />}
  </DevPlace>
);

function Hooks({
  dev: { mode, overview, reads },
  makes,
}: {
  dev: DevHere;
  makes: boolean;
}) {
  const open = useOpen();
  const online = useOnline();
  const read = useRead(useCallback(() => developerApi.endpoints(mode), [mode]));
  useOpensOnce(makes ? devSheet.webhook(mode) : null);
  const list = read.value.kind === 'ok' ? read.value.data : null;
  const none = list?.length === 0;
  // Live ones are only sent while there is a live key.
  const keyFirst = mode === 'live' && !overview.steps.liveKey;
  return (
    <Screen
      title="Webhooks"
      small
      reads={reads}
      middle={none}
      testID="developers-webhooks"
      act={
        list && (!none || keyFirst)
          ? {
              label: 'New webhook',
              icon: 'plus',
              disabled: !online,
              onPress: () => open(devSheet.webhook(mode)),
            }
          : null
      }
    >
      {notYet(read, 'Loading your webhooks', 2)}
      {none && (
        <Alone
          icon="camp"
          title="No webhooks yet"
          body={`TipMe tells your server when a tip arrives.${keyFirst ? ' Make a live key first.' : ''}`}
        >
          <Button
            kind="purple"
            label={keyFirst ? 'New live key' : 'New webhook'}
            disabled={!online}
            onPress={() =>
              open(keyFirst ? devSheet.key('live') : devSheet.webhook(mode))
            }
          />
        </Alone>
      )}
      {list && !none && keyFirst && (
        <Notice
          title="Make a live key first"
          body="Live webhooks are only sent while you have one."
          action={{ label: 'New live key', href: devSheet.key('live') }}
        />
      )}
      {list && !none && (
        <Section>
          {list.map((hook) => (
            <ListRow
              key={hook.id}
              title={hook.description || hostPath(hook.url)}
              small={
                [
                  hook.description && hostPath(hook.url),
                  !hook.enabled && hook.disabledReason && 'Turned off by TipMe',
                ]
                  .filter(Boolean)
                  .join('. ') || undefined
              }
              end={
                hook.enabled ? (
                  <Tag tone="wait">On</Tag>
                ) : (
                  <Tag tone={hook.disabledReason ? 'bad' : 'wait'}>Off</Tag>
                )
              }
              href={developerHref.endpoint(hook.id)}
            />
          ))}
        </Section>
      )}
    </Screen>
  );
}

/** One webhook: whether it is on, and what it was sent. */
export const HookPage = ({ id }: { id: string }) => (
  <DevPlace title="Webhook">{(dev) => <OneHook dev={dev} id={id} />}</DevPlace>
);

const WHY = {
  failing: {
    title: 'TipMe turned this off',
    body: 'It failed for 3 days. Fix your server, then turn it on. What happens while it’s off isn’t sent later.',
  },
  recovered: {
    title: 'TipMe turned this off when your account was recovered',
    body: 'Check the address is yours before you turn it on again.',
  },
};

function OneHook({
  dev: { setMode, overview, reads },
  id,
}: {
  dev: DevHere;
  id: string;
}) {
  const { test, live } = overview.modes;
  const online = useOnline();
  const { busy, problem, go } = useRun();
  const away = useTakeAway();
  const found = useRead(
    useCallback(() => findHook(id, { test, live }), [id, test, live]),
  );
  const sent = useRead(useCallback(() => developerApi.deliveries(id), [id]));
  // Going back leads to the list it is in.
  const own = found.value.kind === 'ok' ? found.value.data.mode : null;
  useEffect(() => {
    if (own) setMode(own);
  }, [own, setMode]);
  if (found.value.kind === 'failed' && found.value.status === 404)
    return (
      <Gone
        title="We can’t find this webhook"
        body="It may have been removed."
      />
    );
  if (found.value.kind !== 'ok')
    return (
      <Screen title="Webhook" small middle={found.value.kind === 'failed'}>
        {notYet(found, 'Loading this webhook')}
      </Screen>
    );
  const hook = found.value.data;
  const off = offSince(hook);
  const why = hook.disabledReason && WHY[hook.disabledReason];
  const held = busy || away.busy;
  const turn = (enabled: boolean) =>
    void go(async () => {
      const result = await developerApi.updateEndpoint(id, { enabled });
      if (!result.ok) return refusal(result);
      found.set(result.data);
      say(enabled ? 'It’s on' : 'It’s off');
    });
  const tryIt = () =>
    void go(async () => {
      const result = await developerApi.testEvent(id);
      if (!result.ok) return refusal(result);
      buzz.done();
      say('Test event sent');
      void sent.reload();
    });
  return (
    <Screen
      title={hook.description || hostPath(hook.url)}
      small
      held={held}
      reads={reads}
      testID="developers-webhook"
    >
      {why && <Notice title={why.title} body={why.body} />}
      <Section foot={problem} bad>
        {[
          <ValueRow key="address" label="Address">
            {hostPath(hook.url)}
          </ValueRow>,
          why ? (
            <ListRow
              key="on"
              title="Turn on again"
              ink="link"
              busy={busy}
              disabled={!online}
              onPress={() => turn(true)}
            />
          ) : (
            <ListSwitch
              key="on"
              label="On"
              small={off ? `Off since ${lowerWhen(off)}` : undefined}
              value={hook.enabled}
              busy={busy}
              disabled={!online}
              onChange={turn}
            />
          ),
          <ListRow
            key="events"
            title="Told about"
            value={toldAbout(hook.events)}
            disabled={!online}
            href={devSheet.change(id)}
          />,
          <ListRow
            key="secret"
            title="Signing secret"
            small={
              hook.previousSecretUntil
                ? `The old one works until ${lowerWhen(whenAt(hook.previousSecretUntil))}`
                : undefined
            }
            value={hook.secretLast4 ? `Ends in ${hook.secretLast4}` : undefined}
            disabled={!online}
            href={devSheet.signing(id)}
          />,
        ]}
      </Section>
      <Section name="Sent lately">
        {sent.value.kind === 'loading' ? (
          <RowBones rows={2} label="Loading what was sent" />
        ) : sent.value.kind === 'failed' ? (
          <ListRow
            title="That didn’t load. Try again"
            ink="link"
            onPress={() => void sent.reload()}
          />
        ) : sent.value.data.length === 0 ? (
          <ListRow title="Nothing yet" ink="quiet" />
        ) : (
          sent.value.data.map((one) => (
            <ListRow
              key={one.id}
              title={<Code>{one.eventType}</Code>}
              small={
                one.lastAttemptAt ? whenAt(one.lastAttemptAt) : 'Not sent yet'
              }
              end={<Came of={one} off={!hook.enabled} />}
              href={devPlace.sent(id, one.id)}
            />
          ))
        )}
      </Section>
      {hook.mode === 'test' && hook.enabled && (
        <Section>
          <ListRow
            title="Send a test"
            ink="link"
            busy={busy}
            disabled={!online}
            onPress={tryIt}
          />
        </Section>
      )}
      <Section foot={away.problem} bad>
        <ListRow
          title="Remove"
          ink="bad"
          busy={held}
          disabled={!online}
          onPress={() =>
            askFirst(
              'Remove this webhook?',
              'Your server stops hearing from TipMe, and anything still waiting isn’t sent.',
              'Remove',
              () =>
                away.take(async () => {
                  const result = await developerApi.deleteEndpoint(id);
                  if (!result.ok) return { refused: refusal(result) };
                  changed(DEVELOPERS);
                  return { done: 'Removed' };
                }),
            )
          }
        />
      </Section>
    </Screen>
  );
}

/** What came of one: waiting ones aren't sent once the webhook is off. */
function Came({ of, off }: { of: WebhookDeliveryView; off: boolean }) {
  const answer = answerWords(of);
  const code = /^\d/.test(answer) ? answer : null;
  return of.status === 'succeeded' ? (
    <Tag tone="good">{code ?? 'Answered'}</Tag>
  ) : of.status === 'pending' && !off ? (
    <Tag tone="wait">{code ? `${code}, trying again` : 'Sending'}</Tag>
  ) : (
    <Tag tone="bad">{code ?? 'Failed'}</Tag>
  );
}

/** One message: what the server it went to answered, and sending it again. */
export const SentPage = ({ hook, id }: { hook: string; id: string }) => (
  <DevPlace title="Message">
    {(dev) => <OneSent dev={dev} hook={hook} id={id} />}
  </DevPlace>
);

function OneSent({
  dev: { overview, reads },
  hook: hookId,
  id,
}: {
  dev: DevHere;
  hook: string;
  id: string;
}) {
  const { test, live } = overview.modes;
  const online = useOnline();
  const { busy, problem, go } = useRun();
  const hook = useRead(
    useCallback(() => findHook(hookId, { test, live }), [hookId, test, live]),
  );
  const sent = useRead(
    useCallback(() => developerApi.deliveries(hookId), [hookId]),
  );
  if (hook.value.kind === 'loading' || sent.value.kind === 'loading')
    return (
      <Screen title="Message" small>
        {notYet(
          { value: { kind: 'loading' }, reload: sent.reload },
          'Loading this message',
        )}
      </Screen>
    );
  const one =
    sent.value.kind === 'ok' && sent.value.data.find((row) => row.id === id);
  const lost =
    (hook.value.kind === 'failed' && hook.value.status === 404) ||
    (sent.value.kind === 'ok' && !one);
  if (lost)
    return (
      <Gone
        title="We can’t find this message"
        body="They’re kept for 30 days."
      />
    );
  if (hook.value.kind === 'failed' || !one)
    return (
      <Screen title="Message" small middle>
        <LoadFailed
          body={CHECK}
          onRetry={() => Promise.all([hook.reload(), sent.reload()])}
        />
      </Screen>
    );
  const waiting = one.status === 'pending' && hook.value.data.enabled;
  return (
    <Screen
      title={one.eventType}
      small
      held={busy}
      reads={reads}
      testID="developers-sent"
    >
      <Section>
        {[
          <ValueRow key="when" label="Last sent">
            {one.lastAttemptAt ? whenAt(one.lastAttemptAt) : 'Not yet'}
          </ValueRow>,
          <ValueRow key="answer" label="Your server answered">
            {answerWords(one)}
          </ValueRow>,
          <ValueRow key="tries" label="Tries">
            {triesOf(one)}
          </ValueRow>,
          waiting && one.nextAttemptAt && (
            <ValueRow key="next" label="Next try">
              {whenAt(one.nextAttemptAt)}
            </ValueRow>
          ),
        ].filter(Boolean)}
      </Section>
      {one.lastResponse && (
        <Section name="What it said">
          <View style={styles.said}>
            <Code>{one.lastResponse}</Code>
          </View>
        </Section>
      )}
      <Section name="Event id">
        <CopyRow text={one.eventId} name="event id" />
      </Section>
      {!waiting && (
        <Section foot={problem} bad>
          <ListRow
            title="Send again"
            ink="link"
            busy={busy}
            disabled={!online}
            onPress={() =>
              void go(async () => {
                const result = await developerApi.resend(hookId, id);
                if (!result.ok) return refusal(result);
                buzz.done();
                say('Sent again');
                void sent.reload();
              })
            }
          />
        </Section>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  said: { paddingHorizontal: 16, paddingVertical: 14 },
});
