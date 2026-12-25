'use client';
import { useCallback, useId, useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  PUBLIC_API_LOGGED_ROUTES,
  type ApiKeyView,
  type RequestLogPage,
} from '@tipme/contracts';
import { developerApi } from '@/lib/developers/developer-api';
import { developerHref } from '@/lib/developers/developer-paths';
import {
  logTime,
  requestLogPath,
  type LogFilters,
} from '@/lib/developers/developer-words';
import { Failed, None, useRead, Wait } from './dev-parts';
import { RedesignDevelopers, type Dev } from './developers';
import { Tag } from './parts';
import { Main, Problem, SetSheet } from './settings-parts';

export const DevLog = () => (
  <RedesignDevelopers tab="log">
    {(dev) => <Log key={dev.mode} dev={dev} />}
  </RedesignDevelopers>
);

const EVERY: LogFilters = {
  key: '',
  status: '',
  route: '',
  window: '7d',
  requestId: '',
};
const ANSWERS = [
  ['', 'All'],
  ['2xx', 'Worked'],
  ['4xx', 'Refused'],
  ['5xx', 'TipMe errors'],
] as const;
const REQUEST_ID = /^req_[0-9A-Za-z]{24}$/;
const count = (n: number) => n.toLocaleString('en-NG');

function Log({ dev }: { dev: Dev }) {
  const { mode } = dev;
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
  const problemId = useId();
  const totals = summary.value.kind === 'ok' ? summary.value.data : null;

  const change = (patch: Partial<LogFilters>) => {
    setMore('');
    setFilters((was) => ({ ...was, ...patch }));
  };
  const find = () => {
    setChecked(true);
    const id = typed.trim();
    if (id === filters.requestId || (id !== '' && !REQUEST_ID.test(id))) return;
    change({ requestId: id });
  };
  const badId =
    checked && typed.trim() !== '' && !REQUEST_ID.test(typed.trim());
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

  // Only the first draw waits for both: a filter leaves the figures and the filters where they are.
  if (summary.value.kind === 'loading') return <Wait words="Loading the log" />;
  if (summary.value.kind === 'failed' && page.value.kind === 'failed')
    return (
      <Failed
        what="The log"
        onRetry={async () => {
          await Promise.all([summary.reload(), page.reload()]);
        }}
      />
    );
  if (totals?.calls === 0)
    return (
      <None
        title={mode === 'live' ? 'No live calls yet' : 'No calls yet'}
        words="Each call you make shows here for 30 days."
      >
        <Link
          className="dr-btn dr-btn--white dr-btn--small"
          href={developerHref.home}
        >
          Make your first call
        </Link>
      </None>
    );
  const narrowed = [filters.key, filters.route, filters.window !== '7d'].filter(
    Boolean,
  ).length;
  return (
    <>
      {totals && (
        <section className="dr-card">
          <h2 className="sr-only">The last 30 days</h2>
          <dl className="dr-log__totals">
            <div>
              <dt>Calls in 30 days</dt>
              <dd>{count(totals.calls)}</dd>
            </div>
            <div>
              <dt>Refused</dt>
              <dd>{count(totals.refused)}</dd>
            </div>
            <div>
              <dt>TipMe errors</dt>
              <dd>{count(totals.errors)}</dd>
            </div>
          </dl>
        </section>
      )}
      <section className="dr-card" aria-label="Calls">
        <div className="dr-log__tools">
          <div className="dr-filters" role="group" aria-label="Answer">
            {ANSWERS.map(([id, name]) => (
              <button
                key={name}
                type="button"
                aria-pressed={filters.status === id}
                onClick={() => change({ status: id })}
              >
                {name}
              </button>
            ))}
          </div>
          <label className="dr-search">
            <span className="sr-only">Find a request id</span>
            <svg className="dps-i" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M11 18A7 7 0 1 0 11 4A7 7 0 0 0 11 18ZM16 16L21 21" />
            </svg>
            <input
              type="search"
              placeholder="Request id"
              autoCapitalize="none"
              autoComplete="off"
              spellCheck={false}
              value={typed}
              aria-invalid={badId || undefined}
              aria-describedby={problemId}
              onChange={(event) => {
                setTyped(event.target.value);
                setChecked(false);
                if (event.target.value === '' && filters.requestId)
                  change({ requestId: '' });
              }}
              onBlur={find}
              onKeyDown={(event) => {
                if (event.key === 'Enter') find();
              }}
            />
          </label>
          <button
            type="button"
            className="dr-btn dr-btn--small"
            onClick={() => setChoosing(true)}
          >
            {narrowed ? `Filters, ${narrowed} on` : 'More filters'}
          </button>
        </div>
        <Problem
          id={problemId}
          text={
            badId
              ? 'A request id starts with req_, then 24 letters and numbers.'
              : ''
          }
        />
        {page.value.kind === 'loading' && <Wait words="Loading calls" />}
        {page.value.kind === 'failed' && (
          <Failed what="The log" onRetry={page.reload} />
        )}
        {page.value.kind === 'ok' &&
          (page.value.data.requests.length === 0 ? (
            <div role="status">
              <p className="dr-lead">Nothing matches</p>
              <div className="dr-acts">
                <button
                  type="button"
                  className="dr-btn dr-btn--white dr-btn--small"
                  onClick={() => {
                    setTyped('');
                    setMore('');
                    setFilters(EVERY);
                  }}
                >
                  Clear filters
                </button>
              </div>
            </div>
          ) : (
            <Calls page={page.value.data} />
          ))}
        {page.value.kind === 'ok' && page.value.data.nextCursor && (
          <div className="dr-acts">
            <button
              type="button"
              className="dr-btn dr-btn--small"
              aria-busy={more === 'busy'}
              onClick={() =>
                page.value.kind === 'ok' && void older(page.value.data)
              }
            >
              Show older
            </button>
            <span role="alert">
              {more === 'failed' && 'That didn’t load. Try again.'}
            </span>
          </div>
        )}
      </section>
      <p className="dr-dev__note">
        Calls with a key TipMe doesn’t know aren’t shown. Many refusals in the
        same minute show once. If you ask for help, send us the request id.
      </p>
      {choosing && (
        <Filters
          keys={keys.value.kind === 'ok' ? keys.value.data : []}
          now={filters}
          onClose={() => setChoosing(false)}
          onShow={(chosen) => {
            setChoosing(false);
            change(chosen);
          }}
        />
      )}
    </>
  );
}

const Calls = ({ page }: { page: RequestLogPage }) => (
  <table className="dr-log">
    <thead>
      <tr>
        <th scope="col">Time</th>
        <th scope="col">Answer</th>
        <th scope="col">Call</th>
        <th scope="col">Key</th>
        <th scope="col">Request id</th>
        <th scope="col">Took</th>
      </tr>
    </thead>
    <tbody>
      {page.requests.map((row) => (
        <tr key={`${row.requestId}-${row.at}`}>
          <td>
            <time dateTime={row.at}>{logTime(row.at)}</time>
          </td>
          <td>
            <Tag
              tone={
                row.status < 400 ? 'good' : row.status < 500 ? 'wait' : 'bad'
              }
            >
              {row.status}
            </Tag>
          </td>
          <td>
            <code>
              {row.method} {row.route}
            </code>
          </td>
          <td>{row.key?.name ?? row.app?.name}</td>
          <td>
            <code>{row.requestId}</code>
          </td>
          <td>{count(row.durationMs)} ms</td>
        </tr>
      ))}
    </tbody>
  </table>
);

function Filters({
  keys,
  now,
  onShow,
  onClose,
}: {
  keys: ApiKeyView[];
  now: LogFilters;
  onShow: (chosen: Pick<LogFilters, 'key' | 'route' | 'window'>) => void;
  onClose: () => void;
}) {
  const id = useId();
  const [chosen, setChosen] = useState({
    key: now.key,
    route: now.route,
    window: now.window,
  });
  const pick = (
    name: keyof typeof chosen,
    label: string,
    options: [string, string][],
  ) => (
    <>
      <label className="dr-field" htmlFor={`${id}-${name}`}>
        {label}
      </label>
      <select
        id={`${id}-${name}`}
        className="dr-input"
        value={chosen[name]}
        onChange={(event) =>
          setChosen({ ...chosen, [name]: event.target.value })
        }
      >
        {options.map(([value, words]) => (
          <option key={value} value={value}>
            {words}
          </option>
        ))}
      </select>
    </>
  );
  return (
    <SetSheet title="Filters" onClose={onClose}>
      <form
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          onShow(chosen);
        }}
      >
        {pick('key', 'Key', [
          ['', 'Any key'],
          ...keys.map((key): [string, string] => [
            key.id,
            `${key.name}, ends in ${key.last4}`,
          ]),
        ])}
        {pick('route', 'Call', [
          ['', 'Any call'],
          ...PUBLIC_API_LOGGED_ROUTES.map((route): [string, string] => [
            route,
            route,
          ]),
        ])}
        {pick('window', 'When', [
          ['today', 'Today'],
          ['7d', 'Last 7 days'],
          ['30d', 'Last 30 days'],
        ])}
        <Main>Show</Main>
      </form>
    </SetSheet>
  );
}
