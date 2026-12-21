'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import type {
  OpsDeveloperOverview,
  OpsEndpointRow,
  OpsKeyAlert,
  OpsOverviewWindow,
} from '@tipme/contracts';
import { Slip } from '@tipme/ui';
import { Tape } from '@/components/dashboard-poster';
import { DevelopersTabs } from '@/components/ops/developers-tabs';
import {
  GiantCount,
  OpsCard,
  OpsTable,
  PosterHead,
} from '@/components/ops/ops-poster-parts';
import { can, useOpsAccess, when } from '@/lib/ops-client';
import {
  newestRevokedAlert,
  pausedWords,
} from '@/lib/developers/ops-key-search';
import {
  loadAlerts,
  loadOverview,
  markHandled,
  maskedKey,
  percentOf,
} from '@/lib/ops-developers-api';
import { hostOf, LockedPage } from './developers-poster-parts';

// Ops → Developers → Overview (public API step 10, board O1, approved 20 Dec 2026): live calls in
// the window as the giant, the error rate under it, and what needs staff now: paused keys, failing
// endpoints and leak alerts. Test is its own view, never mixed in. Counted again once a minute.

const nf = (n: number) => n.toLocaleString('en');

function endpointState(row: OpsEndpointRow) {
  return row.disabledReason === 'failing'
    ? { word: 'Turned off after 3 days', tone: 'bad' }
    : { word: 'Retrying', tone: 'warn' };
}

function lastAnswer(row: OpsEndpointRow): string {
  if (row.lastStatusCode) return String(row.lastStatusCode);
  if (row.lastError === 'timeout') return 'Timed out after 10 s';
  return row.lastError ? 'No answer' : '—';
}

export function PosterOverview() {
  const access = useOpsAccess();
  const router = useRouter();
  const allowed =
    can(access, 'developers.view') || can(access, 'developers.manage');
  const [window, setWindow] = useState<OpsOverviewWindow>('24h');
  const [mode, setMode] = useState<'live' | 'test'>('live');
  const [data, setData] = useState<OpsDeveloperOverview | null>(null);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!allowed) return;
    let live = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the page shows loading while the read runs
    setData(null);
    setFailed(false);
    void loadOverview(window, mode).then((r) => {
      if (!live) return;
      if (r.ok) setData(r.data);
      else setFailed(true);
    });
    return () => {
      live = false;
    };
  }, [allowed, window, mode, round]);

  // Board O1's alert slip: the newest live key GitHub's report revoked that nobody has handled.
  const manage = can(access, 'developers.manage');
  const [revokedAlert, setRevokedAlert] = useState<OpsKeyAlert | null>(null);
  const [handling, setHandling] = useState(false);
  const [handleProblem, setHandleProblem] = useState('');
  useEffect(() => {
    if (!allowed) return;
    let live = true;
    void loadAlerts('not_handled').then((r) => {
      if (live)
        setRevokedAlert(r.ok ? newestRevokedAlert(r.data.alerts) : null);
    });
    return () => {
      live = false;
    };
  }, [allowed, round]);
  const handleAlert = async () => {
    if (!revokedAlert) return;
    setHandling(true);
    setHandleProblem('');
    const r = await markHandled(revokedAlert.id, '');
    setHandling(false);
    if (!r.ok) {
      setHandleProblem(r.message ?? 'That didn’t go through. Nothing changed.');
      return;
    }
    setRound((n) => n + 1);
  };

  const modeWord = mode === 'live' ? 'Live' : 'Test';
  const hi = `${modeWord} API calls, last ${window === '24h' ? '24 hours' : '7 days'}:`;
  if (!allowed)
    return (
      <LockedPage
        title="Developers"
        chip="Developers"
        sticker={{ kind: 'bell', tilt: 12 }}
      />
    );

  const pausedCount = data?.topKeys.filter((k) => k.paused).length ?? 0;
  const newAlerts = data?.alerts.notHandled ?? 0;
  const say = !data
    ? null
    : !data.open
      ? {
          text: `The ${mode} API is closed. ${mode === 'live' ? 'Test calls show under Test.' : 'Live calls show under Live.'}`,
          highlight: 'closed',
        }
      : revokedAlert
        ? {
            text: `${percentOf(data.errorRateBps)} answered with an error. 1 leaked key was revoked ${when(revokedAlert.foundAt)}.`,
            highlight: '1 leaked key',
          }
        : newAlerts > 0
          ? {
              text: `${percentOf(data.errorRateBps)} answered with an error. ${newAlerts} leak ${newAlerts === 1 ? 'alert is' : 'alerts are'} not handled.`,
              highlight: `${newAlerts} leak`,
            }
          : pausedCount > 0
            ? {
                text: `${percentOf(data.errorRateBps)} answered with an error. ${pausedWords(pausedCount)}`,
                highlight: 'paused',
              }
            : {
                text: `${percentOf(data.errorRateBps)} answered with an error.`,
                highlight: '',
              };
  const tape = data
    ? [
        ...data.topKeys
          .filter((k) => k.paused)
          .map((k) => ({
            id: `p-${k.keyId}`,
            content: `${k.name} paused: failed payments`,
          })),
        ...data.failingEndpoints.map((e) => ({
          id: `e-${e.url}`,
          content:
            e.disabledReason === 'failing'
              ? `Endpoint ${hostOf(e.url)} turned off`
              : `Endpoint ${hostOf(e.url)} failing`,
        })),
        ...(newAlerts > 0
          ? [
              {
                id: 'alerts',
                content: `${newAlerts} leak ${newAlerts === 1 ? 'alert' : 'alerts'} not handled`,
              },
            ]
          : []),
      ]
    : [];

  return (
    <div className="dp ops-now ops-platform-poster ops-dev-poster">
      <PosterHead
        title="Developers"
        chip="Developers"
        hi={hi}
        big={
          <GiantCount
            value={failed || !data ? '—' : String(data.calls)}
            label={hi}
          />
        }
        say={say}
        sticker={{ kind: 'bell', tilt: 12 }}
      >
        {data && (
          <div className="dp-stamps dp-rl">
            <div className="dp-stamp">
              <span>Errors</span>
              <b className="dp-num">{percentOf(data.errorRateBps)}</b>
              <small>4xx and 5xx</small>
            </div>
            <div className="dp-stamp">
              <span>{modeWord} keys working</span>
              <b className="dp-num">{nf(data.liveKeysWorking)}</b>
            </div>
            <div className="dp-stamp">
              <span>Failing endpoints</span>
              <b className="dp-num">{nf(data.failingEndpoints.length)}</b>
            </div>
            <Link className="dp-stamp ops-lstamp" href="/ops/developers/alerts">
              <span>Leak alerts</span>
              <b className="dp-num">{nf(newAlerts)} new</b>
            </Link>
          </div>
        )}
      </PosterHead>
      <Tape items={tape} tone="black" angle={-2.2} />
      <DevelopersTabs />
      <div className="ops-fil dp-rv">
        <div className="ops-seg" role="group" aria-label="Window">
          {(
            [
              ['24h', '24 hours'],
              ['7d', '7 days'],
            ] as const
          ).map(([id, words]) => (
            <button
              key={id}
              type="button"
              aria-pressed={window === id}
              onClick={() => setWindow(id)}
            >
              {words}
            </button>
          ))}
        </div>
        <div className="ops-seg" role="group" aria-label="Mode">
          {(
            [
              ['live', 'Live'],
              ['test', 'Test'],
            ] as const
          ).map(([id, words]) => (
            <button
              key={id}
              type="button"
              aria-pressed={mode === id}
              onClick={() => setMode(id)}
            >
              {words}
            </button>
          ))}
        </div>
      </div>
      {failed && (
        <p role="alert" className="ops-error">
          <strong>Developers didn’t load.</strong>{' '}
          <button
            type="button"
            className="ops-link"
            onClick={() => setRound((n) => n + 1)}
          >
            Try again
          </button>
        </p>
      )}
      {!data && !failed && (
        <p className="ops-mute" role="status">
          Loading Developers
        </p>
      )}
      {data && !data.open && (
        <div className="ops-note dp-rv" role="note">
          <b>The {mode} API is closed.</b>
          <p>
            The{' '}
            <code>
              {mode === 'live' ? 'developer_api' : 'developer_test_mode'}
            </code>{' '}
            switch is off, so {mode} keys answer API_CLOSED and nothing new is
            counted here.
          </p>
          <div className="ops-note-acts">
            <Link
              className="dp-pill ops-pill-sm ops-pill-chip"
              href="/ops/switches"
            >
              Open Switches
            </Link>
          </div>
        </div>
      )}
      {data && revokedAlert && (
        <div className="ops-dps-page ops-today">
          <Slip
            tone="error"
            title="A live key was found in public and revoked."
            dense
            actions={
              <>
                <Link
                  className="dp-pill dp-pill-black ops-pill-sm"
                  href={`/ops/developers/alerts?${new URLSearchParams({ alert: revokedAlert.id })}`}
                >
                  Open the alert
                </Link>
                {manage && (
                  <button
                    type="button"
                    className="dp-pill ops-pill-chip ops-pill-sm"
                    disabled={handling}
                    onClick={() => void handleAlert()}
                  >
                    Mark handled
                  </button>
                )}
              </>
            }
          >
            GitHub reported <b>{revokedAlert.key.name}</b> (
            <code>
              {maskedKey(revokedAlert.key.start, revokedAlert.key.last4)}
            </code>
            {revokedAlert.key.ownerHandle
              ? `, @${revokedAlert.key.ownerHandle}`
              : ''}
            ) in public at {when(revokedAlert.foundAt)}. TipMe revoked it at
            once{revokedAlert.ownerEmailed ? ' and emailed the owner' : ''}.
          </Slip>
          {handleProblem && (
            <p role="alert" className="ops-error">
              <strong>Not done.</strong> {handleProblem}
            </p>
          )}
        </div>
      )}
      {data && (
        <div className="ops-dev-grid">
          <div>
            <OpsCard title="Top keys">
              {data.topKeys.length === 0 ? (
                <p className="ops-mute">No {mode} calls yet.</p>
              ) : (
                <OpsTable
                  label={`${modeWord} keys by calls. A row opens the key in Key lookup.`}
                  head={[
                    'Key',
                    'Owner',
                    'Calls',
                    'Errors',
                    'Checkouts',
                    'Paid',
                  ]}
                  columns={[
                    undefined,
                    undefined,
                    'ops-num',
                    'ops-num',
                    'ops-num ops-op',
                    'ops-num ops-op',
                  ]}
                  rows={data.topKeys.map((k) => ({
                    key: k.keyId,
                    cells: [
                      <span key="k" className="ops-cell">
                        <b>
                          {k.name}
                          {k.paused && (
                            <span className="ops-tag ops-bad ops-tag-after">
                              Paused
                            </span>
                          )}
                        </b>
                        <small>
                          <code>{maskedKey(k.start, k.last4)}</code> ·{' '}
                          {k.kind === 'secret' ? 'Secret' : 'Publishable'}
                        </small>
                      </span>,
                      k.ownerHandle ? `@${k.ownerHandle}` : 'No page',
                      nf(k.calls),
                      nf(k.errors),
                      nf(k.checkouts),
                      nf(k.paid),
                    ],
                    onOpen: () => {
                      router.push(
                        `/ops/developers/keys?keyId=${encodeURIComponent(k.keyId)}`,
                      );
                    },
                    openLabel: `${k.name}. Open in Key lookup`,
                    hot: k.paused,
                  }))}
                />
              )}
            </OpsCard>
            <OpsCard title="Top apps">
              {data.topApps.length === 0 ? (
                <p className="ops-mute">No apps yet.</p>
              ) : (
                <OpsTable
                  label="Connected apps by calls."
                  head={['App', 'Review', 'Calls', 'Errors']}
                  rows={data.topApps.map((a) => ({
                    key: a.clientId,
                    cells: [
                      <span key="a" className="ops-cell">
                        <b>{a.name}</b>
                        <small>
                          {a.ownerHandle ? `@${a.ownerHandle}` : 'No page'}
                        </small>
                      </span>,
                      <span
                        key="r"
                        className={`ops-tag ${a.reviewed ? 'ops-ok' : 'ops-warn'}`}
                      >
                        {a.reviewed ? 'Reviewed' : 'Not reviewed'}
                      </span>,
                      nf(a.calls),
                      nf(a.errors),
                    ],
                  }))}
                />
              )}
            </OpsCard>
          </div>
          <div>
            <OpsCard title="Key leaks">
              <div className="ops-dev-leaks">
                <span className="ops-dev-leaks-txt">
                  <b>
                    {newAlerts > 0 ? `${newAlerts} not handled` : 'All handled'}
                  </b>
                  <small>
                    {data.alerts.last30Days} in the last 30 days:{' '}
                    {data.alerts.github} from GitHub, {data.alerts.browser}{' '}
                    browser {data.alerts.browser === 1 ? 'call' : 'calls'},{' '}
                    {data.alerts.alreadyRevoked} already revoked.
                  </small>
                </span>
                <Link
                  className="dp-pill ops-pill-sm dp-pill-black"
                  href="/ops/developers/alerts"
                >
                  Open Leak alerts
                </Link>
              </div>
            </OpsCard>
            <OpsCard title="Failing webhook endpoints">
              {data.failingEndpoints.length === 0 ? (
                <p className="ops-mute">None failing.</p>
              ) : (
                <OpsTable
                  label={`${modeWord} endpoints whose last deliveries failed.`}
                  head={['Endpoint', 'Owner', 'Last answer', 'State']}
                  rows={data.failingEndpoints.map((e) => {
                    const state = endpointState(e);
                    return {
                      key: e.url + (e.failingSince ?? ''),
                      cells: [
                        <span key="u" className="ops-cell">
                          <b className="ops-url">{e.url}</b>
                          <small>
                            {e.failingSince
                              ? `Since ${when(e.failingSince)}`
                              : ''}
                          </small>
                        </span>,
                        e.ownerHandle ? `@${e.ownerHandle}` : 'No page',
                        lastAnswer(e),
                        <span key="s" className={`ops-tag ops-${state.tone}`}>
                          {state.word}
                        </span>,
                      ],
                      hot: e.disabledReason === 'failing',
                    };
                  })}
                />
              )}
            </OpsCard>
            <OpsCard title="Where the numbers come from">
              <p className="ops-mute">
                The request log (30 days, no bodies), live checkouts and webhook
                deliveries. Counted again every minute.
              </p>
            </OpsCard>
          </div>
        </div>
      )}
    </div>
  );
}
