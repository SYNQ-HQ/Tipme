import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  PUBLIC_API_LOGGED_ROUTES,
  type ApiKeyView,
  type RequestLogPage,
} from '@tipme/contracts';
import { logTime, type LogFilters } from '@/lib/developers/developer-words';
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
  Wait,
  Wrong,
} from './parts';
import { Flow, Step } from './sheets';
import { count } from './count';
import { ANSWERS, useLog } from './use-log';

/** The calls made with this account's keys: how many, and each of them. */
export function Log({ dev: { mode }, go }: { dev: Dev; go: Go }) {
  const t = useTheme();
  const log = useLog(mode);
  const { filters, change, summary, page, more } = log;
  const [choosing, setChoosing] = useState(false);
  const totals = summary.value.kind === 'ok' ? summary.value.data : null;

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
            value={log.typed}
            onChangeText={log.type}
            onBlur={log.find}
            onSubmitEditing={log.find}
          />
          <Wrong text={log.wrongId} />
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
                onPress={log.clear}
              />
            </Acts>
          </View>
        )}
        {shown?.requests.map((row) => (
          <Call key={`${row.requestId}-${row.at}`} of={row} />
        ))}
        {shown?.nextCursor && (
          <Older more={more} onPress={() => void log.older(shown)} />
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
              keys={log.keys}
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
