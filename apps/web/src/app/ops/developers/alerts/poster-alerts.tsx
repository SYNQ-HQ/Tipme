'use client';
import Link from 'next/link';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { OpsKeyAlert, OpsKeyAlertList } from '@tipme/contracts';
import { PosterSheet } from '@/components/dashboard-poster/poster-sheet';
import { DevelopersTabs } from '@/components/ops/developers-tabs';
import {
  GiantCount,
  HoldPill,
  OpsCard,
  OpsTable,
  PosterHead,
  useSlam,
} from '@/components/ops/ops-poster-parts';
import { can, useOpsAccess, when } from '@/lib/ops-client';
import { loadAlerts, markHandled, maskedKey } from '@/lib/ops-developers-api';
import { LockedPage, OwnerReveal } from '../developers-poster-parts';

// Ops → Developers → Leak alerts (public API step 10, board O4, approved 20 Dec 2026): every time a
// key was found in public (GitHub secret scanning) or sent from a browser, and what TipMe already
// did. Marking one handled is one person with developers.manage and a fresh code (the server asks),
// with an optional note. The "Where" address is shown as text and opens in a new tab: never fetched.

const WHAT: Record<OpsKeyAlert['outcome'], { tone: string; word: string }> = {
  revoked: { tone: 'bad', word: 'Revoked at once' },
  kept_test: { tone: 'warn', word: 'Test key: kept, owner told' },
  refused_browser: { tone: 'warn', word: 'Used from a browser: refused' },
  already_revoked: { tone: 'plain', word: 'Already revoked' },
};

function sourceWords(alert: OpsKeyAlert): string {
  if (alert.kind === 'browser') return 'TipMe · browser call';
  switch (alert.source) {
    case 'commit':
      return 'GitHub · commit';
    case 'content':
      return 'GitHub · file';
    case 'gist_content':
      return 'GitHub · gist';
    default:
      return alert.source ? `GitHub · ${alert.source}` : 'GitHub';
  }
}

function didWords(alert: OpsKeyAlert): string {
  switch (alert.outcome) {
    case 'revoked':
      return `Revoked ${when(alert.foundAt)}, the moment GitHub told us.${alert.ownerEmailed ? ' Emailed the owner.' : ''}`;
    case 'kept_test':
      return `Kept it working: test keys never touch real money.${alert.ownerEmailed ? ' Emailed the owner to roll it.' : ''}`;
    case 'refused_browser':
      return 'Refused the call: secret keys never work from a browser. Emailed the owner (at most once a day).';
    default:
      return 'Nothing: the key had already stopped working.';
  }
}

export function PosterAlerts() {
  const root = useRef<HTMLDivElement>(null);
  const { fire, stamp } = useSlam(root);
  const id = useId();
  const access = useOpsAccess();
  const allowed =
    can(access, 'developers.view') || can(access, 'developers.manage');
  const manage = can(access, 'developers.manage');
  const [show, setShow] = useState<'all' | 'not_handled'>('all');
  const [list, setList] = useState<OpsKeyAlertList | null>(null);
  const [more, setMore] = useState<OpsKeyAlert[]>([]);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);
  const reload = useCallback(() => setRound((n) => n + 1), []);
  useEffect(() => {
    if (!allowed) return;
    let live = true;
    void loadAlerts(show).then((r) => {
      if (!live) return;
      setFailed(!r.ok);
      setList(r.ok ? r.data : null);
      setMore([]);
    });
    return () => {
      live = false;
    };
  }, [allowed, show, round]);
  const [next, setNext] = useState<string | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the cursor follows the first page
    setNext(list?.nextBefore ?? null);
  }, [list]);
  const loadMore = async () => {
    if (!next) return;
    const r = await loadAlerts(show, next);
    if (!r.ok) return;
    setMore((was) => [...was, ...r.data.alerts]);
    setNext(r.data.nextBefore);
  };

  const [opened, setOpened] = useState<OpsKeyAlert | null>(null);
  // Opened from the overview's alert slip (`?alert=<id>`), once, when the list first arrives.
  const arrived = useRef(false);
  useEffect(() => {
    if (!list || arrived.current) return;
    arrived.current = true;
    const id = new URLSearchParams(window.location.search).get('alert');
    const found = id ? list.alerts.find((a) => a.id === id) : undefined;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the link names one alert to open
    if (found) setOpened(found);
  }, [list]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const handled = async () => {
    if (!opened) return;
    setBusy(true);
    setProblem('');
    const r = await markHandled(opened.id, note);
    setBusy(false);
    if (!r.ok) {
      setProblem(r.message ?? 'That didn’t go through. Nothing changed.');
      return;
    }
    setOpened(null);
    fire('HANDLED', `${opened.key.name} is marked handled.`);
    reload();
  };

  if (!allowed)
    return (
      <LockedPage
        title="Leak alerts"
        chip="Leak alerts"
        sticker={{ kind: 'bell', tilt: 10 }}
      />
    );

  const alerts = [...(list?.alerts ?? []), ...more];
  const waiting = list?.notHandled ?? 0;
  const newest = alerts.find((a) => !a.handledAt);
  const hi = 'Not handled yet:';
  return (
    <div ref={root} className="dp ops-now ops-platform-poster ops-dev-poster">
      <PosterHead
        title="Leak alerts"
        chip="Leak alerts"
        hi={hi}
        big={
          <GiantCount
            value={failed || !list ? '—' : String(waiting)}
            label={hi}
          />
        }
        say={
          !list
            ? null
            : waiting && newest
              ? newest.kind === 'github'
                ? {
                    text: `GitHub found a ${newest.key.mode} key in public. ${newest.outcome === 'revoked' ? 'It was revoked at once.' : 'Its owner was told.'}`,
                    highlight: 'in public',
                  }
                : {
                    text: 'A secret key was sent from a browser. It was refused.',
                    highlight: 'refused',
                  }
              : {
                  text: 'Nothing waiting. Found keys are revoked at once.',
                  highlight: 'revoked at once',
                }
        }
        sticker={{ kind: 'bell', tilt: 10 }}
      />
      {stamp}
      <DevelopersTabs />
      {failed && (
        <p role="alert" className="ops-error">
          <strong>Leak alerts didn’t load.</strong>{' '}
          <button type="button" className="ops-link" onClick={reload}>
            Try again
          </button>
        </p>
      )}
      {!list && !failed && (
        <p className="ops-mute" role="status">
          Loading alerts
        </p>
      )}
      {list && alerts.length === 0 && show === 'all' ? (
        <OpsCard title="Last 30 days">
          <p>No key has been found in public or used from a browser.</p>
          <p className="ops-mute">
            GitHub tells TipMe when a TipMe secret key appears in a public
            repository, gist, issue or log. TipMe revokes a live key at once and
            emails its owner.
          </p>
        </OpsCard>
      ) : (
        list && (
          <>
            <div className="ops-fil dp-rv">
              <div className="ops-seg" role="group" aria-label="Show">
                {(
                  [
                    ['not_handled', 'Not handled'],
                    ['all', 'All'],
                  ] as const
                ).map(([value, words]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={show === value}
                    onClick={() => setShow(value)}
                  >
                    {words}
                  </button>
                ))}
              </div>
            </div>
            <OpsCard title="Newest first">
              {alerts.length === 0 ? (
                <p className="ops-mute">Nothing waiting.</p>
              ) : (
                <OpsTable
                  label="Each alert says where the key was found and what TipMe did. A row opens the alert."
                  head={['When', 'Key', 'What TipMe did', 'Owner', 'Staff']}
                  rows={alerts.map((a) => ({
                    key: a.id,
                    cells: [
                      <span key="w" className="ops-cell">
                        <b>{when(a.foundAt)}</b>
                        <small>{sourceWords(a)}</small>
                      </span>,
                      <span key="k" className="ops-cell">
                        <b>{a.key.name}</b>
                        <small>
                          <code>{maskedKey(a.key.start, a.key.last4)}</code> ·{' '}
                          {a.key.ownerHandle
                            ? `@${a.key.ownerHandle}`
                            : 'No page'}
                        </small>
                      </span>,
                      <span
                        key="d"
                        className={`ops-tag ops-${WHAT[a.outcome].tone}`}
                      >
                        {WHAT[a.outcome].word}
                      </span>,
                      a.ownerEmailed ? 'Emailed' : 'No email',
                      a.handledAt ? (
                        'Handled'
                      ) : (
                        <span key="s" className="ops-tag ops-bad">
                          Not handled
                        </span>
                      ),
                    ],
                    hot: !a.handledAt,
                    onOpen: () => {
                      setNote('');
                      setProblem('');
                      setOpened(a);
                    },
                    openLabel: `${a.key.name}, ${when(a.foundAt)}. Open`,
                  }))}
                />
              )}
              {next && (
                <button
                  type="button"
                  className="ops-link"
                  onClick={() => void loadMore()}
                >
                  Show older alerts
                </button>
              )}
            </OpsCard>
          </>
        )
      )}
      <PosterSheet
        open={opened !== null}
        onClose={() => setOpened(null)}
        busy={busy}
        title={opened ? `Leaked key: ${opened.key.name}` : 'Leaked key'}
        testId="ops-key-alert"
      >
        {opened && (
          <div className="ops-dps-page ops-dev-form">
            <dl className="ops-kv">
              <div>
                <dt>Found</dt>
                <dd>
                  {when(opened.foundAt)} · {sourceWords(opened)}
                </dd>
              </div>
              <div>
                <dt>Where</dt>
                <dd>
                  {opened.url ? (
                    <a
                      className="ops-olink"
                      href={opened.url}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                    >
                      {opened.url.replace(/^https:\/\//, '')}
                    </a>
                  ) : opened.kind === 'browser' ? (
                    'Sent from a browser (an Origin header came with it)'
                  ) : (
                    'GitHub sent no public address'
                  )}
                </dd>
              </div>
              <div>
                <dt>Key</dt>
                <dd>
                  {opened.key.name} ·{' '}
                  <code>{maskedKey(opened.key.start, opened.key.last4)}</code> ·{' '}
                  {opened.key.mode === 'live' ? 'Live' : 'Test'}{' '}
                  {opened.key.kind === 'secret' ? 'secret' : 'publishable'}
                </dd>
              </div>
              <div>
                <dt>Owner</dt>
                <dd>
                  <OwnerReveal
                    handle={opened.key.ownerHandle}
                    userId={opened.key.ownerUserId}
                    maskedEmail={opened.key.ownerEmail}
                    canReveal={can(access, 'private.view')}
                  />
                </dd>
              </div>
              <div>
                <dt>What TipMe did</dt>
                <dd>{didWords(opened)}</dd>
              </div>
              {opened.kind === 'github' && (
                <div>
                  <dt>Answer to GitHub</dt>
                  <dd>
                    <code>true_positive</code>
                  </dd>
                </div>
              )}
              {opened.handledAt && (
                <div>
                  <dt>Handled</dt>
                  <dd>
                    {when(opened.handledAt)}
                    {opened.handledBy ? ` by ${opened.handledBy}` : ''}
                    {opened.handledNote ? ` · “${opened.handledNote}”` : ''}
                  </dd>
                </div>
              )}
            </dl>
            {!opened.handledAt && manage && (
              <>
                <label htmlFor={`${id}-note`}>
                  <b>Note (optional)</b>
                </label>
                <textarea
                  id={`${id}-note`}
                  className="ops-inp ops-why"
                  maxLength={500}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                />
              </>
            )}
            {problem && (
              <p role="alert" className="ops-error">
                <strong>Not done.</strong> {problem}
              </p>
            )}
            <div className="ops-acts">
              {!opened.handledAt && manage && (
                <HoldPill
                  label="Hold to mark handled"
                  name={`Hold to mark handled: ${opened.key.name}`}
                  atOnce={`${opened.key.name} leaves the alerts still to handle. It is recorded as you.`}
                  yes="Yes, mark handled"
                  busy={busy}
                  onDone={() => void handled()}
                />
              )}
              {/* A key TipMe kept working (a test key, a browser refusal): staff can still revoke it,
                  in Key lookup's own revoke sheet (board O4 "Revoke key…"). */}
              {manage &&
                (opened.outcome === 'kept_test' ||
                  opened.outcome === 'refused_browser') && (
                  <Link
                    className="dp-pill ops-pill-bad"
                    href={`/ops/developers/keys?${new URLSearchParams({ keyId: opened.key.keyId, revoke: '1' })}`}
                  >
                    Revoke key…
                  </Link>
                )}
              <Link
                className="ops-link"
                href={`/ops/developers/keys?keyId=${encodeURIComponent(opened.key.keyId)}`}
              >
                Open in Key lookup
              </Link>
            </div>
          </div>
        )}
      </PosterSheet>
    </div>
  );
}
