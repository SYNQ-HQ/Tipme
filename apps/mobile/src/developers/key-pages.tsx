import { useCallback } from 'react';
import type { ApiKeyView } from '@tipme/contracts';
import { useOnline } from '@/components/use-online';
import { developerApi } from '@/lib/developers/developer-api';
import { DEVELOPERS, developerHref } from '@/lib/developers/developer-paths';
import {
  madeOn,
  maskKey,
  refusal,
  whenAt,
  whenUsed,
} from '@/lib/developers/developer-words';
import { livePause, splitKeys } from '@/lib/developers/key-form';
import { longDateOf } from '@/lib/lagos-time';
import { lowerWhen, SCOPES } from '@/lib/redesign-developers';
import { askFirst, useTakeAway } from '~/business/team-pages';
import { changed } from '~/pad/beside';
import { ListRow, Section, ValueRow } from '~/ui/list';
import { Alone, Notice, Tag } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import {
  Code,
  DevPlace,
  Gone,
  notYet,
  Ticked,
  useOpen,
  useOpensOnce,
  type DevHere,
} from './open';
import { useRead } from './parts';
import { devPlace, devSheet } from './places';
import { findKey, turnOffWords } from './use-keys';

/** "today", "15 Dec 2026": the day alone. */
const dayOf = (iso: string) => lowerWhen(whenAt(iso)).split(',')[0];

function lineOf(key: ApiKeyView): string {
  const kind = key.kind === 'secret' ? 'Secret' : 'For websites';
  const when = key.expiresAt
    ? `Stops ${lowerWhen(whenAt(key.expiresAt))}`
    : key.lastUsedAt
      ? `Used ${dayOf(key.lastUsedAt)}`
      : 'Never used';
  return `${kind}. ${when}`;
}

/** The keys of one mode. `make`: a link asks for a new one at once, in this mode. */
export const KeysPage = ({ make }: { make: 'test' | 'live' | null }) => (
  <DevPlace title="Keys" rows={3} asked={make}>
    {(dev) => <Keys key={dev.mode} dev={dev} makes={make === dev.mode} />}
  </DevPlace>
);

function Keys({
  dev: { mode, reads },
  makes,
}: {
  dev: DevHere;
  makes: boolean;
}) {
  const open = useOpen();
  const online = useOnline();
  const read = useRead(useCallback(() => developerApi.keys(mode), [mode]));
  useOpensOnce(makes ? devSheet.key(mode) : null);
  const list = read.value.kind === 'ok' ? read.value.data : null;
  const { working, ended } = splitKeys(list ?? []);
  const paused = livePause(list ?? []);
  const none = list !== null && working.length === 0;
  return (
    <Screen
      title="Keys"
      small
      reads={reads}
      testID="developers-keys"
      middle={none && ended.length === 0}
      act={
        list && !none
          ? {
              label: 'New key',
              icon: 'plus',
              disabled: !online,
              onPress: () => open(devSheet.key(mode)),
            }
          : null
      }
    >
      {notYet(read, 'Loading your keys', 3)}
      {paused && (
        <>
          <Notice
            title={`Your live keys are paused until ${lowerWhen(whenAt(paused))}`}
            body="Too many payments failed in an hour, which can mean someone is testing stolen cards. No key can start payments until then."
          />
          <Section>
            <ListRow title="See the log" ink="link" href={developerHref.log} />
            <ListRow title="Get help" ink="link" href="/dashboard/help" />
          </Section>
        </>
      )}
      {none && (
        <Alone
          icon="key"
          title={`No ${mode} keys yet`}
          body={
            mode === 'live'
              ? 'Live keys take real money.'
              : 'Test keys never move real money.'
          }
        >
          <Button
            kind="purple"
            label={`New ${mode} key`}
            disabled={!online}
            onPress={() => open(devSheet.key(mode))}
          />
        </Alone>
      )}
      {working.length > 0 && (
        <Section>
          {working.map((key) => (
            <ListRow
              key={key.id}
              title={key.name}
              small={lineOf(key)}
              end={
                key.pausedUntil ? (
                  <Tag tone="bad">Paused</Tag>
                ) : key.status === 'expiring' ? (
                  <Tag tone="wait">Stopping</Tag>
                ) : undefined
              }
              href={devPlace.key(key.id)}
            />
          ))}
        </Section>
      )}
      {ended.length > 0 && (
        <Section name="Turned off">
          {ended.map((key) => (
            <ListRow
              key={key.id}
              title={key.name}
              small={`Turned off on ${longDateOf(key.revokedAt ?? key.createdAt)}`}
            />
          ))}
        </Section>
      )}
    </Screen>
  );
}

/** One key: what it is, what it can do, and turning it off. */
export const KeyPage = ({ id }: { id: string }) => (
  <DevPlace title="Key">{(dev) => <OneKey dev={dev} id={id} />}</DevPlace>
);

function OneKey({
  dev: { overview, reads },
  id,
}: {
  dev: DevHere;
  id: string;
}) {
  const { test, live } = overview.modes;
  const online = useOnline();
  const { busy, problem, take } = useTakeAway();
  const read = useRead(
    useCallback(() => findKey(id, { test, live }), [id, test, live]),
  );
  if (read.value.kind === 'failed' && read.value.status === 404)
    return (
      <Gone
        title="We can’t find this key"
        body="It may have been turned off."
      />
    );
  if (read.value.kind !== 'ok')
    return (
      <Screen title="Key" small middle={read.value.kind === 'failed'}>
        {notYet(read, 'Loading this key')}
      </Screen>
    );
  const { key } = read.value.data;
  const off = key.status === 'revoked';
  const site = key.kind === 'publishable';
  return (
    <Screen
      title={key.name}
      small
      held={busy}
      reads={reads}
      testID="developers-key"
    >
      {key.pausedUntil && !off && (
        <Notice
          title={`Paused until ${lowerWhen(whenAt(key.pausedUntil))}`}
          body="Too many payments failed in an hour. It can’t start payments until then."
        />
      )}
      <Section>
        {[
          <ValueRow key="key" label="Key">
            <Code quiet>{maskKey(key.prefix, key.last4)}</Code>
          </ValueRow>,
          <ValueRow key="kind" label="Kind">
            {site ? 'For websites' : 'Secret'}
          </ValueRow>,
          <ValueRow key="made" label="Made">
            {madeOn(key.createdAt)}
          </ValueRow>,
          <ValueRow key="used" label="Used">
            {whenUsed(key.lastUsedAt)}
          </ValueRow>,
          key.expiresAt && !off && (
            <ValueRow key="stops" label="Stops">
              {whenAt(key.expiresAt)}
            </ValueRow>
          ),
          off && (
            <ValueRow key="off" label="Turned off">
              {madeOn(key.revokedAt ?? key.createdAt)}
            </ValueRow>
          ),
        ].filter(Boolean)}
      </Section>
      <Section name="It can" inset="icon">
        {SCOPES.filter((scope) =>
          (key.scopes as readonly string[]).includes(scope.id),
        ).map((scope) => (
          <ListRow
            key={scope.id}
            title={scope.name}
            small={scope.small}
            before={<Ticked />}
          />
        ))}
      </Section>
      {site && (
        <Section name="Works on">
          {key.allowedOrigins.length === 0 ? (
            <ListRow title="No website yet" ink="quiet" />
          ) : (
            key.allowedOrigins.map((one) => <ListRow key={one} title={one} />)
          )}
        </Section>
      )}
      {key.returnUrls.length > 0 && (
        <Section name="Sends people back to">
          {key.returnUrls.map((one) => (
            <ListRow key={one} title={one} />
          ))}
        </Section>
      )}
      {key.status === 'active' && (
        <Section foot="A key can’t be changed. To change what it can do, make a new one.">
          <ListRow
            title="Replace it"
            ink="link"
            chev={false}
            disabled={!online || busy}
            href={devSheet.replace(key.id)}
          />
        </Section>
      )}
      {!off && (
        <Section foot={problem} bad>
          <ListRow
            title="Turn off"
            ink="bad"
            busy={busy}
            disabled={!online}
            onPress={() =>
              askFirst(
                'Turn off this key?',
                turnOffWords(key),
                'Turn off',
                () =>
                  take(async () => {
                    const result = await developerApi.revokeKey(key.id);
                    if (!result.ok) return { refused: refusal(result) };
                    changed(DEVELOPERS);
                    return { done: 'Turned off' };
                  }),
              )
            }
          />
        </Section>
      )}
    </Screen>
  );
}
