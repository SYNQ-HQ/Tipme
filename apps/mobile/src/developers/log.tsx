import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  PUBLIC_API_LOGGED_ROUTES,
  type ApiKeyView,
  type RequestLogPage,
} from '@tipme/contracts';
import { developerApi } from '@/lib/developers/developer-api';
import {
  logTime,
  requestLogPath,
  type LogFilters,
} from '@/lib/developers/developer-words';
import { SheetActs } from '~/business/sheets';
import { Search } from '~/ui/field';
import { Bones, Card, Chips, Choices, Empty, Tag } from '~/ui/parts';
import { Button } from '~/ui/press';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import type { Go } from './developers';
import type { Dev } from './frame';
import {
  Acts,
  Failed,
  Legend,
  MONO,
  Mono,
  Note,
  Older,
  useRead,
  Wait,
  Wrong,
} from './parts';
import { Flow, Step } from './sheets';
import { count } from './usage';

const EVERY: LogFilters = {
  key: '',
  status: '',
  route: '',
  window: '7d',
  requestId: '',
};
const ANSWERS = [
  { id: '', label: 'All' },
  { id: '2xx', label: 'Worked' },
  { id: '4xx', label: 'Refused' },
  { id: '5xx', label: 'TipMe errors' },
];
const REQUEST_ID = /^req_[0-9A-Za-z]{24}$/;

/** The calls made with this account's keys: how many, and each of them. */
export function Log({ dev: { mode }, go }: { dev: Dev; go: Go }) {
  const t = useTheme();
  const [filters, setFilters] = useState(EVERY);
  const [typed, setTyped] = useState('');
  const [checked, setChecked] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [more, setMore] = useState<'' | 'busy' | 'failed'>('');
  const summary = useRead(
    useCallback(() => developerApi.summary(mode), [mode]),
  );
  const keys = useRead(useCallback(() => developerApi.keys(mode), [mode]));
  const page = useRead(
    useCallback(
      () => developerApi.requests(requestLogPath(mode, filters, null)),
      [mode, filters],
    ),
  );
  const totals = summary.value.kind === 'ok' ? summary.value.data : null;
  const change = (patch: Partial<LogFilters>) => {
    setMore('');
    setFilters((was) => ({ ...was, ...patch }));
  };
  const asked = typed.trim();
  const badId = asked !== '' && !REQUEST_ID.test(asked);
  const find = () => {
    setChecked(true);
    if (!badId && asked !== filters.requestId) change({ requestId: asked });
  };
  const older = async (shown: RequestLogPage) => {
    if (more === 'busy') return;
    setMore('busy');
    const result = await developerApi.requests(
      requestLogPath(mode, filters, shown.nextCursor),
    );
    if (!result.ok) return setMore('failed');
    setMore('');
    page.set({
      requests: [...shown.requests, ...result.data.requests],
      nextCursor: result.data.nextCursor,
    });
  };

  // Only the first draw waits: a filter leaves the figures and the filters where they are.
  if (summary.value.kind === 'loading') return <Wait words="Loading the log" />;
  if (summary.value.kind === 'failed' && page.value.kind === 'failed')
    return (
      <Failed
        what="The log"
        onRetry={() => Promise.all([summary.reload(), page.reload()])}
      />
    );
  if (totals?.calls === 0)
    return (
      <Empty
        title={mode === 'live' ? 'No live calls yet' : 'No calls yet'}
        body="Each call you make shows here for 30 days."
        action={{ label: 'Make your first call', onPress: () => go('start') }}
      />
    );
  const narrowed = [filters.key, filters.route, filters.window !== '7d'].filter(
    Boolean,
  ).length;
  const shown = page.value.kind === 'ok' ? page.value.data : null;
  return (
    <>
      {totals && (
        <Card>
          <View style={styles.totals}>
            <Total name="Calls in 30 days" n={totals.calls} />
            <Total name="Refused" n={totals.refused} />
            <Total name="TipMe errors" n={totals.errors} />
          </View>
        </Card>
      )}
      <Card>
        <View style={styles.tools}>
          <Chips
            label="Answer"
            options={ANSWERS}
            value={filters.status}
            onChange={(status) => change({ status })}
          />
          <Search
            label="Request id"
            value={typed}
            onChangeText={(text) => {
              setTyped(text);
              setChecked(false);
              if (text === '' && filters.requestId) change({ requestId: '' });
            }}
            onBlur={find}
            onSubmitEditing={find}
          />
          <Wrong
            text={
              checked && badId
                ? 'A request id starts with req_, then 24 letters and numbers.'
                : ''
            }
          />
          <Button
            small
            kind="card"
            label={narrowed ? `Filters, ${narrowed} on` : 'More filters'}
            onPress={() => setChoosing(true)}
          />
        </View>
        {page.value.kind === 'loading' && (
          <Bones heights={[52, 52, 52]} label="Loading calls" />
        )}
        {page.value.kind === 'failed' && (
          <>
            <Wrong text="The log didn’t load." />
            <Acts>
              <Button
                small
                kind="white"
                label="Try again"
                onPress={() => void page.reload()}
              />
            </Acts>
          </>
        )}
        {shown?.requests.length === 0 && (
          <View accessibilityLiveRegion="polite">
            <Txt kind="lead" color={t.cardInk}>
              Nothing matches
            </Txt>
            <Acts>
              <Button
                small
                kind="white"
                label="Clear filters"
                onPress={() => {
                  setTyped('');
                  setMore('');
                  setFilters(EVERY);
                }}
              />
            </Acts>
          </View>
        )}
        {shown?.requests.map((row) => (
          <Call key={`${row.requestId}-${row.at}`} of={row} />
        ))}
        {shown?.nextCursor && (
          <Older more={more} onPress={() => void older(shown)} />
        )}
      </Card>
      <Note>
        Calls with a key TipMe doesn’t know aren’t shown. Many refusals in the
        same minute show once. If you ask for help, send us the request id.
      </Note>
      <Flow
        onClose={() => setChoosing(false)}
        step={
          choosing && (
            <Filters
              keys={keys.value.kind === 'ok' ? keys.value.data : []}
              now={filters}
              onShow={(chosen) => {
                setChoosing(false);
                change(chosen);
              }}
            />
          )
        }
      />
    </>
  );
}

function Total({ name, n }: { name: string; n: number }) {
  const t = useTheme();
  return (
    <View style={styles.total} accessible>
      <Txt kind="tiny" color={t.cardQuiet}>
        {name}
      </Txt>
      <Txt kind="lead" color={t.cardInk}>
        {count(n)}
      </Txt>
    </View>
  );
}

/** One call: what was asked and the answer; whose key and when; its id, to copy by hand; how long it took. */
function Call({ of: row }: { of: RequestLogPage['requests'][number] }) {
  const t = useTheme();
  const by = row.key?.name ?? row.app?.name;
  return (
    <View style={[styles.call, { borderTopColor: t.cardLine }]}>
      <View style={styles.pair}>
        <Txt
          kind="small"
          weight={700}
          color={t.cardInk}
          style={[styles.grow, styles.code]}
        >
          {`${row.method} ${row.route}`}
        </Txt>
        <Tag
          tone={row.status < 400 ? 'good' : row.status < 500 ? 'wait' : 'bad'}
        >
          {String(row.status)}
        </Tag>
      </View>
      <View style={styles.pair}>
        <Txt kind="tiny" color={t.cardQuiet}>
          {logTime(row.at)}
        </Txt>
        {by && (
          <Txt kind="tiny" color={t.cardQuiet} style={styles.shrink}>
            {by}
          </Txt>
        )}
      </View>
      <View style={styles.pair}>
        <Txt
          kind="label"
          weight={500}
          color={t.cardQuiet}
          selectable
          style={styles.shrink}
        >
          <Mono>{row.requestId}</Mono>
        </Txt>
        <Txt kind="tiny" color={t.cardQuiet}>
          {`${count(row.durationMs)} ms`}
        </Txt>
      </View>
    </View>
  );
}

type Chosen = Pick<LogFilters, 'key' | 'route' | 'window'>;

function Filters({
  keys,
  now,
  onShow,
}: {
  keys: ApiKeyView[];
  now: LogFilters;
  onShow: (chosen: Chosen) => void;
}) {
  const [chosen, setChosen] = useState<Chosen>({
    key: now.key,
    route: now.route,
    window: now.window,
  });
  const pick = (
    name: keyof Chosen,
    label: string,
    options: { id: string; label: string }[],
  ) => (
    <>
      <Legend>{label}</Legend>
      <Choices
        label={label}
        options={options}
        value={chosen[name]}
        onChange={(id) => setChosen({ ...chosen, [name]: id })}
      />
    </>
  );
  return (
    <Step title="Filters">
      {pick('window', 'When', [
        { id: 'today', label: 'Today' },
        { id: '7d', label: 'Last 7 days' },
        { id: '30d', label: 'Last 30 days' },
      ])}
      {pick('key', 'Key', [
        { id: '', label: 'Any key' },
        ...keys.map((key) => ({
          id: key.id,
          label: `${key.name}, ends in ${key.last4}`,
        })),
      ])}
      {pick('route', 'Call', [
        { id: '', label: 'Any call' },
        ...PUBLIC_API_LOGGED_ROUTES.map((route) => ({
          id: route as string,
          label: route as string,
        })),
      ])}
      <SheetActs main="Show" onMain={() => onShow(chosen)} />
    </Step>
  );
}

const styles = StyleSheet.create({
  totals: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  total: { flexGrow: 1, flexBasis: 88, justifyContent: 'space-between' },
  tools: { gap: 10, marginBottom: 12 },
  call: { paddingVertical: 12, borderTopWidth: 1, gap: 3 },
  pair: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    columnGap: 12,
  },
  grow: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1 },
  code: { fontFamily: MONO, letterSpacing: 0 },
});
