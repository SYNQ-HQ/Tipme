import { useCallback, useEffect, useEffectEvent } from 'react';
import {
  PUBLIC_API_LOGGED_ROUTES,
  type RequestLogPage,
} from '@tipme/contracts';
import { developerApi } from '@/lib/developers/developer-api';
import { requestLogPath, whenAt } from '@/lib/developers/developer-words';
import { ListRow, Section, ValueRow } from '~/ui/list';
import type { BarMenu } from '~/ui/menu';
import { Alone, Notice, RowBones, Tag } from '~/ui/parts';
import { Screen } from '~/ui/screen';
import { count } from './count';
import { Code, CopyRow, DevPlace, Gone, notYet, type DevHere } from './open';
import { useRead } from './parts';
import { devPlace } from './places';
import { ANSWERS, EVERY, useLog } from './use-log';

type Call = RequestLogPage['requests'][number];
/** Time to finish typing a request id before it is looked for. */
const TYPED = 700;
const WHEN = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: 'Last 7 days' },
  { id: '30d', label: 'Last 30 days' },
] as const;

/** The calls made with this account's keys: how many, and each of them. */
export const LogPage = () => (
  <DevPlace title="Log" rows={3}>
    {(dev) => <Log key={dev.mode} dev={dev} />}
  </DevPlace>
);

function Log({ dev: { mode, reads } }: { dev: DevHere }) {
  const log = useLog(mode);
  const { filters, change, summary, page, more, typed } = log;
  const totals = summary.value.kind === 'ok' ? summary.value.data : null;
  const shown = page.value.kind === 'ok' ? page.value.data : null;
  const find = useEffectEvent(log.find);
  useEffect(() => {
    if (!typed) return;
    const timer = setTimeout(() => find(), TYPED);
    return () => clearTimeout(timer);
  }, [typed]);

  // Only the first draw waits: a filter leaves the figures where they are.
  const waits =
    summary.value.kind === 'failed' && page.value.kind !== 'ok'
      ? {
          value: page.value,
          reload: () => Promise.all([summary.reload(), page.reload()]),
        }
      : summary.value.kind === 'loading'
        ? summary
        : null;
  if (waits)
    return (
      <Screen title="Log" small middle={waits.value.kind === 'failed'}>
        {notYet(waits, 'Loading the log', 3)}
      </Screen>
    );
  if (totals?.calls === 0)
    return (
      <Screen title="Log" small middle reads={reads}>
        <Alone
          icon="code"
          title={mode === 'live' ? 'No live calls yet' : 'No calls yet'}
          body="Each call you make shows here."
        />
      </Screen>
    );
  const one = (
    name: 'status' | 'key' | 'route' | 'window',
    options: readonly { id: string; label: string }[],
  ) =>
    options.map(({ id, label }) => ({
      label,
      on: filters[name] === id,
      // Pressed again, a key or a call is let go of; an answer and a time always have one.
      onPress: () =>
        change({
          [name]:
            filters[name] === id && (name === 'key' || name === 'route')
              ? ''
              : id,
        }),
    }));
  const menu: BarMenu = {
    label: 'Filter',
    icon: 'filter',
    active:
      filters.status !== '' ||
      filters.key !== '' ||
      filters.route !== '' ||
      filters.window !== EVERY.window,
    groups: [
      one(
        'status',
        ANSWERS.map((answer) =>
          answer.id === '' ? { ...answer, label: 'All calls' } : answer,
        ),
      ),
      one(
        'key',
        log.keys.map((key) => ({ id: key.id, label: key.name })),
      ),
      one(
        'route',
        PUBLIC_API_LOGGED_ROUTES.map((route) => ({ id: route, label: route })),
      ),
      one('window', WHEN),
    ].filter((group) => group.length > 0),
  };
  return (
    <Screen
      title="Log"
      small
      reads={reads}
      menu={menu}
      search={{ placeholder: 'Request id', onChange: log.type }}
      testID="developers-log"
    >
      {log.wrongId !== '' && <Section bare foot={log.wrongId} bad />}
      {totals && (
        <Section name="Last 30 days">
          <ValueRow label="Calls">{count(totals.calls)}</ValueRow>
          <ValueRow label="Refused">{count(totals.refused)}</ValueRow>
          <ValueRow label="TipMe errors">{count(totals.errors)}</ValueRow>
        </Section>
      )}
      {page.value.kind === 'loading' && (
        <Section name="Latest">
          <RowBones rows={4} label="Loading calls" />
        </Section>
      )}
      {page.value.kind === 'failed' && (
        <Section name="Latest" foot="The log didn’t load." bad>
          <ListRow
            title="Try again"
            ink="link"
            onPress={() => void page.reload()}
          />
        </Section>
      )}
      {shown?.requests.length === 0 && (
        <Section name="Latest">
          <ListRow title="Nothing matches" ink="quiet" />
          <ListRow title="Clear filters" ink="link" onPress={log.clear} />
        </Section>
      )}
      {shown && shown.requests.length > 0 && (
        <Section
          name="Latest"
          foot="If you ask for help, send us the request id."
        >
          {shown.requests.map((row) => (
            <ListRow
              key={`${row.requestId}-${row.at}`}
              title={<Code>{row.route}</Code>}
              small={`${row.method}, ${whenAt(row.at)}`}
              end={
                <Tag tone={row.status < 400 ? 'good' : 'bad'}>
                  {String(row.status)}
                </Tag>
              }
              href={devPlace.call(row.requestId)}
            />
          ))}
        </Section>
      )}
      {shown?.nextCursor && (
        <Section
          foot={more === 'failed' ? 'That didn’t load. Try again.' : undefined}
          bad
        >
          <ListRow
            title="Show older"
            ink="link"
            busy={more === 'busy'}
            onPress={() => void log.older(shown)}
          />
        </Section>
      )}
    </Screen>
  );
}

/** One call: what was asked, by which key, and its id. */
export const CallPage = ({ id }: { id: string }) => (
  <DevPlace title="Call">{(dev) => <OneCall dev={dev} id={id} />}</DevPlace>
);

const happened = ({ status }: Call) =>
  status < 400
    ? null
    : status < 500
      ? `Refused: ${status}`
      : `TipMe error: ${status}`;

function OneCall({ dev: { mode, reads }, id }: { dev: DevHere; id: string }) {
  const read = useRead(
    useCallback(
      () =>
        developerApi.requests(
          requestLogPath(
            mode,
            { ...EVERY, window: '30d', requestId: id },
            null,
          ),
        ),
      [mode, id],
    ),
  );
  const call = read.value.kind === 'ok' ? read.value.data.requests[0] : null;
  if (read.value.kind === 'ok' && !call)
    return (
      <Gone title="We can’t find this call" body="They’re kept for 30 days." />
    );
  if (!call)
    return (
      <Screen title="Call" small middle={read.value.kind === 'failed'}>
        {notYet(read, 'Loading this call')}
      </Screen>
    );
  const wrong = happened(call);
  const by = call.key ?? call.app;
  return (
    <Screen title="Call" small reads={reads} testID="developers-call">
      {wrong && <Notice title={wrong} />}
      <Section>
        {[
          <ValueRow key="call" label="Call">
            <Code quiet>{`${call.method} ${call.route}`}</Code>
          </ValueRow>,
          !wrong && (
            <ValueRow key="answer" label="Answer">
              {String(call.status)}
            </ValueRow>
          ),
          <ValueRow key="when" label="When">
            {whenAt(call.at)}
          </ValueRow>,
          by && (
            <ValueRow key="by" label={call.key ? 'Key' : 'App'}>
              {by.name}
            </ValueRow>
          ),
          <ValueRow key="took" label="Took">
            {`${count(call.durationMs)} ms`}
          </ValueRow>,
        ].filter(Boolean)}
      </Section>
      <Section name="Request id">
        <CopyRow text={call.requestId} name="request id" />
      </Section>
    </Screen>
  );
}
