'use client';
import { useCallback, useEffect, useState } from 'react';
import {
  PUBLIC_API_LOGGED_ROUTES,
  type ApiKeyView,
  type RequestLogRow,
  type RequestLogSummary,
} from '@tipme/contracts';
import { developerApi } from '@/lib/developers/developer-api';
import { developerHref } from '@/lib/developers/developer-paths';
import {
  countOf,
  logTime,
  requestLogPath,
  statusTone,
  type LogFilters,
} from '@/lib/developers/developer-words';
import { DevelopersFrame, type DevContext } from './developers-frame';
import {
  Card,
  DocLink,
  docs,
  Failed,
  Field,
  Head,
  LiveClosed,
  LoadingCard,
  Mono,
  Pill,
  Stamp,
  Tag,
} from './parts';

// D4 Request log (board D4, approved 18 Dec 2026): L0 dense; the stamps count the last 30 days. Every
// call a key made: time, call, answer, key, request id, time taken. No bodies.

export function RequestLogScreen() {
  return (
    <DevelopersFrame tab="d4" testId="developers-log">
      {(ctx) => <Log key={ctx.mode} ctx={ctx} />}
    </DevelopersFrame>
  );
}

const NO_FILTERS: LogFilters = {
  key: '',
  status: '',
  route: '',
  window: '7d',
  requestId: '',
};
const REQUEST_ID = /^req_[0-9A-Za-z]{24}$/;

type Page =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ok'; rows: RequestLogRow[]; next: string | null };

function Log({ ctx }: { ctx: DevContext }) {
  const { mode, setMode, open, sub } = ctx;
  const [summary, setSummary] = useState<RequestLogSummary | null | 'failed'>(
    null,
  );
  const [keys, setKeys] = useState<ApiKeyView[]>([]);
  const [filters, setFilters] = useState<LogFilters>(NO_FILTERS);
  const [idText, setIdText] = useState('');
  const [page, setPage] = useState<Page>({ kind: 'loading' });
  const [more, setMore] = useState<'idle' | 'busy' | 'failed'>('idle');
  const [round, setRound] = useState(0);
  const reload = useCallback(() => setRound((n) => n + 1), []);

  // A new mode starts with no filters: the screen is keyed by mode.
  useEffect(() => {
    if (!open) return;
    let live = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the loading state shows while the read runs
    setSummary(null);
    void developerApi.summary(mode).then((r) => {
      if (live) setSummary(r.ok ? r.data : 'failed');
    });
    void developerApi.keys(mode).then((r) => {
      if (live && r.ok) setKeys(r.data);
    });
    return () => {
      live = false;
    };
  }, [mode, open, round]);
  useEffect(() => {
    if (!open) return;
    let live = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the loading state shows while the read runs
    setPage({ kind: 'loading' });
    setMore('idle');
    void developerApi
      .requests(requestLogPath(mode, filters, null))
      .then((r) => {
        if (!live) return;
        setPage(
          r.ok
            ? { kind: 'ok', rows: r.data.requests, next: r.data.nextCursor }
            : { kind: 'failed' },
        );
      });
    return () => {
      live = false;
    };
  }, [mode, open, filters, round]);

  const loadMore = async () => {
    if (page.kind !== 'ok' || !page.next) return;
    setMore('busy');
    const r = await developerApi.requests(
      requestLogPath(mode, filters, page.next),
    );
    if (!r.ok) return setMore('failed');
    setMore('idle');
    setPage({
      kind: 'ok',
      rows: [...page.rows, ...r.data.requests],
      next: r.data.nextCursor,
    });
  };

  const filtered =
    filters.key ||
    filters.status ||
    filters.route ||
    filters.requestId ||
    filters.window !== '7d';
  const set = (patch: Partial<LogFilters>) =>
    setFilters({ ...filters, ...patch });
  const applyId = () => {
    setIdChecked(true);
    const value = idText.trim();
    if (value === filters.requestId) return;
    if (value === '' || REQUEST_ID.test(value)) set({ requestId: value });
  };
  // Said once the id is entered (blur or Enter), not on the first keystroke (fix round 1, M10).
  const [idChecked, setIdChecked] = useState(false);
  const idBad =
    idChecked && idText.trim() !== '' && !REQUEST_ID.test(idText.trim());
  const empty =
    !filtered &&
    page.kind === 'ok' &&
    page.rows.length === 0 &&
    summary !== null &&
    summary !== 'failed' &&
    summary.calls === 0;

  const head = (
    <Head
      pre={sub}
      chip="Developers"
      hi="Request log"
      say={
        <>
          Every call your keys made in the last <em>30 days</em>. No bodies are
          kept.
        </>
      }
      stamps={
        open && summary && summary !== 'failed' && !empty ? (
          <>
            <Stamp label="Calls, last 30 days" value={countOf(summary.calls)} />
            <Stamp
              label="Refused (4xx)"
              value={countOf(summary.refused)}
              white
            />
            <Stamp label="TipMe errors (5xx)" value={countOf(summary.errors)} />
          </>
        ) : undefined
      }
    />
  );
  if (!open)
    return (
      <>
        {head}
        <LiveClosed what="Live keys" onTest={() => setMode('test')} />
      </>
    );
  if (page.kind === 'failed' && !filtered)
    return (
      <>
        {head}
        <Failed title="Your request log didn’t load." onRetry={reload} />
      </>
    );
  if (empty)
    return (
      <>
        {head}
        <Card label="Request log">
          <div className="dpd-empty">
            <b>
              {mode === 'live'
                ? 'No live calls yet.'
                : 'No calls in test mode yet.'}
            </b>
            <p className="dpd-p">
              Call <Mono>GET /v1/me</Mono> with a {mode} key and it shows here
              within a few seconds.
            </p>
            <div className="dpd-btns">
              <Pill tone="p" sm href={developerHref.keys}>
                Open API keys
              </Pill>
              <DocLink href={docs.quickStart}>Quick start</DocLink>
            </div>
          </div>
        </Card>
      </>
    );

  const keyOptions = keys.filter((k) => k.mode === mode);
  return (
    <>
      {head}
      <Card label="Filters">
        <div className="dpd-fil">
          <Field id="dpd-log-key" label="Key">
            {(c) => (
              <select
                {...c}
                value={filters.key}
                onChange={(e) => set({ key: e.target.value })}
              >
                <option value="">All keys</option>
                {keyOptions.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.name} ••••{k.last4}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field id="dpd-log-status" label="Answer">
            {(c) => (
              <select
                {...c}
                value={filters.status}
                onChange={(e) => set({ status: e.target.value })}
              >
                <option value="">All answers</option>
                <option value="2xx">Worked (2xx)</option>
                <option value="4xx">Refused (4xx)</option>
                <option value="5xx">TipMe errors (5xx)</option>
              </select>
            )}
          </Field>
          <Field id="dpd-log-route" label="Route">
            {(c) => (
              <select
                {...c}
                value={filters.route}
                onChange={(e) => set({ route: e.target.value })}
              >
                <option value="">All routes</option>
                {PUBLIC_API_LOGGED_ROUTES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field id="dpd-log-when" label="When">
            {(c) => (
              <select
                {...c}
                value={filters.window}
                onChange={(e) => set({ window: e.target.value })}
              >
                <option value="today">Today</option>
                <option value="7d">Last 7 days</option>
                <option value="30d">Last 30 days</option>
              </select>
            )}
          </Field>
          <Field
            id="dpd-log-id"
            label="Request id"
            className="full"
            error={
              idBad
                ? 'A request id starts with req_, then 24 letters and numbers.'
                : undefined
            }
          >
            {(c) => (
              <input
                {...c}
                value={idText}
                placeholder="req_…"
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => {
                  setIdText(e.target.value);
                  setIdChecked(false);
                  if (e.target.value.trim() === '' && filters.requestId)
                    set({ requestId: '' });
                }}
                onBlur={applyId}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') applyId();
                }}
              />
            )}
          </Field>
        </div>
      </Card>
      <div className="dpd-gap" />
      {page.kind === 'loading' && (
        <LoadingCard label="Loading your request log" />
      )}
      {page.kind === 'failed' && (
        <Failed title="Your request log didn’t load." onRetry={reload} />
      )}
      {page.kind === 'ok' &&
        (page.rows.length === 0 ? (
          <Card label="Calls">
            <div className="dpd-empty" style={{ gap: 10, padding: '6px 0' }}>
              <p className="dpd-p">No calls match these filters.</p>
              <Pill
                tone="ghost"
                sm
                onClick={() => {
                  setFilters(NO_FILTERS);
                  setIdText('');
                }}
              >
                Clear filters
              </Pill>
            </div>
          </Card>
        ) : (
          <Card label="Calls">
            <div className="dpd-gt">
              <table>
                <caption>
                  Newest first. Times are Lagos time. 403 and 429 answers are
                  kept once a minute per key.
                </caption>
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Answer</th>
                    <th>Call</th>
                    <th>Key</th>
                    <th>Request id</th>
                    <th className="r">Took</th>
                  </tr>
                </thead>
                <tbody>
                  {page.rows.map((row) => (
                    <tr key={`${row.requestId}-${row.at}`}>
                      <td className="lead" data-label="Time">
                        <time dateTime={row.at}>{logTime(row.at)}</time>
                      </td>
                      <td className="amt" data-label="Answer">
                        <Tag tone={statusTone(row.status)}>{row.status}</Tag>
                      </td>
                      <td data-label="Call">
                        <code>
                          {row.method} {row.route}
                        </code>
                      </td>
                      <td data-label="Key">
                        {row.key ? (
                          <>
                            {row.key.name} <code>••••{row.key.last4}</code>
                          </>
                        ) : (
                          <>
                            {row.app?.name} <code>{row.app?.id}</code>
                          </>
                        )}
                      </td>
                      <td data-label="Request id">
                        <code>{row.requestId}</code>
                      </td>
                      <td className="r" data-label="Took">
                        {row.durationMs.toLocaleString('en-NG')} ms
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {page.next && (
              <div className="dpd-btns" style={{ marginTop: 14 }}>
                <Pill
                  tone="ghost"
                  sm
                  busy={more === 'busy'}
                  onClick={() => void loadMore()}
                >
                  Load more
                </Pill>
                {more === 'failed' && (
                  <span className="dpd-status bad" role="alert">
                    More calls didn’t load. Try again.
                  </span>
                )}
              </div>
            )}
          </Card>
        ))}
      <p className="dpd-hint" style={{ marginTop: 10 }}>
        Calls made with a key TipMe doesn’t recognise aren’t logged. Quote the
        request id when you ask for help.
      </p>
    </>
  );
}
