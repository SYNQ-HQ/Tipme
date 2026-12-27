'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AppReviewState,
  OAuthAppView,
  OpsAppUrlChecks,
  OpsUrlCheck,
  PublicApiScope,
} from '@tipme/contracts';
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
import { ReasonAction } from '@/components/ops/reason-action';
import { AppRate, type AppFeesFacts } from './app-rate';
import { reviewTag } from '@/lib/developers/app-words';
import { appLetter, appLogoSrc } from '@/lib/oauth/scope-words';
import { can, useOpsAccess, when } from '@/lib/ops-client';
import { opsFetch } from '@/lib/ops-staff-api';

// Ops → Developers → Apps (public API step 8, boards A7–A8, approved 20 Dec 2026): the review queue,
// oldest first, and one app's sheet. Reading needs developers.view; approve, reject, suspend and
// restore need developers.manage and a fresh code (the server asks), each a hold, the last three
// with a reason the developer sees word for word. The owner shows as handle and plan, never email.

type Plan = 'free' | 'pro' | 'business_pro';
const PLAN: Record<Plan, string> = {
  free: 'Free',
  pro: 'Pro',
  business_pro: 'Business Pro',
};

/** A row of the queue (the API's OpsAppRow). */
interface QueueRow {
  clientId: string;
  name: string;
  ownerHandle: string | null;
  ownerPlan: Plan;
  scopes: PublicApiScope[];
  website: string;
  reviewState: AppReviewState;
  changes: boolean;
  sentAt: string | null;
  suspendedAt: string | null;
}

/** One app for Ops (the API's findAppForOps). */
interface OpsApp {
  app: OAuthAppView;
  ownerHandle: string | null;
  ownerPlan: Plan;
  ownerSince: string | null;
  /** Staff decisions, newest first, from the audit log (fix round 1): who, when and why. */
  history: {
    action: 'approved' | 'rejected' | 'suspended' | 'restored';
    at: string;
    staff: string | null;
    reason: string | null;
  }[];
  /** Step 9, board F9: the app's id, fee and custom TipMe rate. */
  appFees: AppFeesFacts;
}

const HISTORY_WORDS: Record<OpsApp['history'][number]['action'], string> = {
  approved: 'Approved',
  rejected: 'Rejected',
  suspended: 'Suspended',
  restored: 'Restored',
};

/** The URL check's answer in words (a checklist item, never a block). */
function urlWords(check: OpsUrlCheck): string {
  if (check.reachable) return `Opens (${check.status})`;
  switch (check.problem) {
    case 'http_status':
      return `Answers ${check.status}`;
    case 'redirect':
      return `Sends elsewhere (${check.status}): open it to check`;
    case 'timeout':
      return 'No answer in 5 seconds';
    case 'dns_failed':
      return 'The address doesn’t exist';
    case 'refused_address':
      return 'Not a public https address';
    default:
      return 'Couldn’t connect';
  }
}

const FILTERS = [
  ['under', 'Waiting'],
  ['reviewed', 'Reviewed'],
  ['rejected', 'Rejected'],
  ['suspended', 'Suspended'],
  ['all', 'All'],
] as const;
type Filter = (typeof FILTERS)[number][0];

const BASE = '/v1/ops/developers/apps';
const owner = (handle: string | null, plan: Plan) =>
  `${handle ? `@${handle}` : 'No page'} · ${PLAN[plan]}`;

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** The registrable part, roughly: the last two labels (books.example.com → example.com). */
function siteOf(host: string): string {
  return host.split('.').slice(-2).join('.');
}

/** Each sign-in address against the website's domain (board A8's tags). */
function addressTag(
  uri: string,
  website: string,
): { word: string; tone: string } {
  try {
    const url = new URL(uri);
    if (url.hostname === 'localhost' || url.hostname === '127.0.0.1')
      return { word: 'Test only', tone: 'plain' };
    return siteOf(url.hostname) === siteOf(hostOf(website))
      ? { word: 'Same domain', tone: 'ok' }
      : { word: 'Different domain', tone: 'warn' };
  } catch {
    return { word: 'Not an address', tone: 'bad' };
  }
}

function StateTag({
  state,
  changes,
}: {
  state: AppReviewState;
  changes: boolean;
}) {
  const tag = reviewTag(state, changes);
  return (
    <span className={`ops-tag ops-${tag.tone || 'plain'}`}>{tag.label}</span>
  );
}

type Action = 'approve' | 'reject' | 'suspend' | 'restore';
const DONE: Record<Action, string> = {
  approve: 'ACCEPTED',
  reject: 'REJECTED',
  suspend: 'SUSPENDED',
  restore: 'RESTORED',
};

const DONE_WORDS: Record<Action, string> = {
  approve: 'approved',
  reject: 'rejected',
  suspend: 'suspended',
  restore: 'restored',
};

export function PosterApps() {
  const root = useRef<HTMLDivElement>(null);
  const { fire, stamp } = useSlam(root);
  const access = useOpsAccess();
  const manage = can(access, 'developers.manage');
  const [filter, setFilter] = useState<Filter>('under');
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<QueueRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);
  const reload = useCallback(() => setRound((n) => n + 1), []);
  useEffect(() => {
    let live = true;
    const query = new URLSearchParams({ state: filter });
    if (q.trim()) query.set('q', q.trim());
    const timer = window.setTimeout(
      () => {
        void opsFetch<QueueRow[]>(`${BASE}?${query}`).then((r) => {
          if (!live) return;
          setFailed(!r.ok);
          setRows(r.ok ? r.data : null);
        });
      },
      q ? 250 : 0,
    );
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [filter, q, round]);

  const [opened, setOpened] = useState<string | null>(null);
  const [detail, setDetail] = useState<OpsApp | null>(null);
  const [detailFailed, setDetailFailed] = useState(false);
  const [asking, setAsking] = useState<Action | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [urls, setUrls] = useState<
    OpsAppUrlChecks | 'checking' | 'failed' | null
  >(null);
  const checkUrls = async () => {
    if (!opened) return;
    setUrls('checking');
    const r = await opsFetch<OpsAppUrlChecks>(
      `${BASE}/${encodeURIComponent(opened)}/url-check`,
    );
    setUrls(r.ok ? r.data : 'failed');
  };
  useEffect(() => {
    if (!opened) return;
    let live = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the sheet shows loading while the read runs
    setDetail(null);
    setDetailFailed(false);
    setUrls(null);
    void opsFetch<OpsApp>(`${BASE}/${encodeURIComponent(opened)}`).then((r) => {
      if (!live) return;
      if (r.ok) setDetail(r.data);
      else setDetailFailed(true);
    });
    return () => {
      live = false;
    };
  }, [opened]);
  // After a custom rate change: read the app again, keeping the sheet as it is.
  const refreshDetail = async () => {
    if (!opened) return;
    const r = await opsFetch<OpsApp>(`${BASE}/${encodeURIComponent(opened)}`);
    if (r.ok) setDetail(r.data);
  };

  const act = async (
    action: Action,
    reason?: string,
  ): Promise<string | null> => {
    if (!opened) return null;
    setBusy(true);
    setProblem('');
    const r = await opsFetch<{ done: true }>(
      `${BASE}/${encodeURIComponent(opened)}/${action}`,
      { method: 'POST', body: reason ? { reason } : {} },
    );
    setBusy(false);
    if (!r.ok) {
      const words =
        r.code === 'OAUTH_APP_STATE'
          ? 'Its state changed meanwhile. Close this and look again.'
          : (r.message ?? 'That didn’t go through. Nothing changed.');
      setProblem(words);
      return words;
    }
    fire(
      DONE[action],
      detail ? `${detail.app.name} is ${DONE_WORDS[action]}.` : '',
    );
    setAsking(null);
    setOpened(null);
    reload();
    return null;
  };

  const label = FILTERS.find(([id]) => id === filter)?.[1] ?? 'Waiting';
  const hi =
    filter === 'under'
      ? 'Apps waiting for review:'
      : filter === 'suspended'
        ? 'Suspended apps:'
        : `${label} apps:`;
  const app = detail?.app ?? null;
  return (
    <div ref={root} className="dp ops-now ops-platform-poster ops-apps-poster">
      <PosterHead
        title="Developer apps"
        chip="Developers · Apps"
        hi={hi}
        big={
          <GiantCount
            value={failed || !rows ? '—' : String(rows.length)}
            label={hi}
          />
        }
        say={
          filter === 'suspended'
            ? {
                text: 'These apps can’t reach any account. Restoring one needs a reason.',
                highlight: 'can’t reach',
              }
            : {
                text: 'Check each app before it reaches other people’s accounts.',
                highlight: 'before it reaches',
              }
        }
        sticker={{ kind: 'bell', tilt: 8 }}
      />
      {stamp}
      <DevelopersTabs />
      <div className="ops-fil dp-rv">
        <div className="ops-seg" role="group" aria-label="Show">
          {FILTERS.map(([id, words]) => (
            <button
              key={id}
              type="button"
              aria-pressed={filter === id}
              onClick={() => setFilter(id)}
            >
              {words}
            </button>
          ))}
        </div>
        <input
          className="ops-inp"
          aria-label="Search apps"
          placeholder="App name, client id or @owner"
          value={q}
          onChange={(event) => setQ(event.target.value)}
        />
      </div>
      {failed && (
        <p role="alert" className="ops-error">
          <strong>Apps didn’t load.</strong>{' '}
          <button type="button" className="ops-link" onClick={reload}>
            Try again
          </button>
        </p>
      )}
      {!rows && !failed && (
        <p className="ops-mute" role="status">
          Loading apps
        </p>
      )}
      {rows && (
        <OpsCard title="Oldest first">
          {rows.length === 0 ? (
            <div className="ops-empty">
              <b>Nothing {filter === 'under' ? 'waiting' : 'here'}.</b>
              <p className="ops-mute">
                New apps sent for review show here, oldest first. The developer
                is emailed when you decide.
              </p>
            </div>
          ) : (
            <OpsTable
              label="Developer apps"
              head={['App', 'Owner', 'Asks for', 'Website', 'Sent', 'State']}
              rows={rows.map((row) => ({
                key: row.clientId,
                cells: [
                  row.name,
                  owner(row.ownerHandle, row.ownerPlan),
                  <span key="s">
                    <code>{row.scopes.length} scopes</code>
                    {row.scopes.includes('tips.messages:read') && (
                      <span className="ops-tag ops-warn ops-tag-after">
                        Messages
                      </span>
                    )}
                  </span>,
                  hostOf(row.website),
                  row.reviewState === 'suspended' && row.suspendedAt
                    ? `Suspended ${when(row.suspendedAt)}`
                    : row.sentAt
                      ? `${when(row.sentAt)}${row.changes ? ' (changes)' : ''}`
                      : '—',
                  <StateTag
                    key="t"
                    state={row.reviewState}
                    changes={row.changes}
                  />,
                ],
                onOpen: () => {
                  setAsking(null);
                  setProblem('');
                  setOpened(row.clientId);
                },
                openLabel: `${row.name}. Open`,
              }))}
            />
          )}
          {!manage && (
            <p className="ops-mute">
              You can look, not decide: approving, rejecting and suspending need
              developers.manage.
            </p>
          )}
        </OpsCard>
      )}
      <PosterSheet
        open={opened !== null}
        onClose={() => {
          setOpened(null);
          setAsking(null);
          setProblem('');
        }}
        busy={busy}
        title={app?.name ?? 'App'}
        testId="ops-app-sheet"
      >
        {opened && !detail && !detailFailed && (
          <p className="ops-mute" role="status">
            Loading the app
          </p>
        )}
        {detailFailed && (
          <p role="alert" className="ops-error">
            The app didn’t load. Close this and try again.
          </p>
        )}
        {detail && app && (
          <div className="ops-dps-page ops-app">
            <dl className="ops-kv">
              <div>
                <dt>Logo</dt>
                <dd>
                  <OpsAppLogo
                    name={(app.pendingRevision ?? app).name}
                    logo={(app.pendingRevision ?? app).logoUploadId}
                  />
                </dd>
              </div>
              <div>
                <dt>Client id</dt>
                <dd>
                  <code>{app.clientId}</code>
                </dd>
              </div>
              <div>
                <dt>Owner</dt>
                <dd>
                  {owner(detail.ownerHandle, detail.ownerPlan)}
                  {detail.ownerSince
                    ? ` · account since ${new Date(detail.ownerSince).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })}`
                    : ''}
                </dd>
              </div>
              <div>
                <dt>State</dt>
                <dd>
                  <StateTag
                    state={app.reviewState}
                    changes={app.pendingRevision !== null}
                  />
                </dd>
              </div>
              <div>
                <dt>Website</dt>
                <dd>{(app.pendingRevision ?? app).website}</dd>
              </div>
              <div>
                <dt>Privacy policy</dt>
                <dd>{(app.pendingRevision ?? app).privacyUrl}</dd>
              </div>
              <div>
                <dt>Sign-in addresses</dt>
                <dd>
                  {(app.pendingRevision ?? app).redirectUris.map((uri) => {
                    const tag = addressTag(
                      uri,
                      (app.pendingRevision ?? app).website,
                    );
                    return (
                      <span key={uri} className="ops-app-uri">
                        <code>{uri}</code>{' '}
                        <span className={`ops-tag ops-${tag.tone}`}>
                          {tag.word}
                        </span>
                      </span>
                    );
                  })}
                </dd>
              </div>
              <div>
                <dt>Scopes</dt>
                <dd>
                  {(app.pendingRevision ?? app).scopes.map((scope) => (
                    <code key={scope}>{scope} </code>
                  ))}
                </dd>
              </div>
              <div>
                <dt>Connections</dt>
                <dd>
                  {app.connections.live} live · {app.connections.test} test
                </dd>
              </div>
              {app.ownerOnCollect !== undefined && (
                // I-3 (owner, 21 Dec 2026, option 1): only an owner on You collect can charge a fee.
                <div>
                  <dt>Owner on You collect</dt>
                  <dd>{app.ownerOnCollect ? 'Yes' : 'No'}</dd>
                </div>
              )}
              {app.reviewSentAt && (
                <div>
                  <dt>Sent</dt>
                  <dd>{when(app.reviewSentAt)}</dd>
                </div>
              )}
              {app.reviewReason &&
                (app.reviewState === 'rejected' ||
                  app.reviewState === 'suspended') && (
                  <div>
                    <dt>Reason</dt>
                    <dd>“{app.reviewReason}”</dd>
                  </div>
                )}
            </dl>
            {app.pendingRevision && (
              <p className="ops-mute">
                Changes waiting: the facts above are the new ones. The reviewed
                version keeps working until you decide.
              </p>
            )}
            {detail.appFees && (
              <AppRate
                facts={detail.appFees}
                onChanged={() => void refreshDetail()}
              />
            )}
            {app.reviewNote && (
              <>
                <h3 className="ops-app-h3">Their note</h3>
                <p className="ops-app-quote">“{app.reviewNote}”</p>
              </>
            )}
            <h3 className="ops-app-h3">Check</h3>
            <ul className="ops-app-check">
              <li>Name and logo don’t copy TipMe or another brand</li>
              <li>Privacy policy opens and covers TipMe data</li>
              <li>Scopes match what the app does</li>
              <li>Sign-in addresses belong to the website</li>
              <li className="ops-app-urls">
                <span>Website and privacy policy open</span>
                {urls && typeof urls === 'object' ? (
                  <span className="ops-app-urlres" role="status">
                    {(
                      [
                        ['Website', urls.website],
                        ['Privacy policy', urls.privacyUrl],
                      ] as const
                    ).map(([label, check]) => (
                      <span key={label}>
                        <span
                          className={`ops-tag ops-${check.reachable ? 'ok' : 'warn'}`}
                        >
                          {label}
                        </span>{' '}
                        {urlWords(check)}
                      </span>
                    ))}
                  </span>
                ) : urls === 'failed' ? (
                  <span className="ops-app-urlres" role="alert">
                    The check didn’t run. Try again, or open the pages.
                  </span>
                ) : null}
                <button
                  type="button"
                  className="ops-app-urlbtn"
                  disabled={urls === 'checking'}
                  onClick={() => void checkUrls()}
                >
                  {urls === 'checking'
                    ? 'Checking…'
                    : urls
                      ? 'Check again'
                      : 'Check they open'}
                </button>
              </li>
            </ul>
            <p className="ops-mute">
              The check only says whether the pages answer. It never decides for
              you.
            </p>
            <h3 className="ops-app-h3">History</h3>
            {detail.history.length === 0 ? (
              <p className="ops-mute">No decisions yet.</p>
            ) : (
              <ol className="ops-app-history">
                {detail.history.map((entry) => (
                  <li key={`${entry.at}-${entry.action}`}>
                    <b>{HISTORY_WORDS[entry.action]}</b>
                    <span>
                      {when(entry.at)}
                      {entry.staff ? ` · ${entry.staff}` : ''}
                    </span>
                    {entry.reason && <q>{entry.reason}</q>}
                  </li>
                ))}
              </ol>
            )}
            {problem && (
              <p role="alert" className="ops-confirm-error">
                <strong>Not done.</strong> {problem}
              </p>
            )}
            {!manage ? (
              <p className="ops-mute">
                You can look, not decide: deciding needs developers.manage.
              </p>
            ) : (
              <Decide
                app={app}
                asking={asking}
                setAsking={setAsking}
                busy={busy}
                act={act}
              />
            )}
          </div>
        )}
      </PosterSheet>
    </div>
  );
}

/** The app's logo for staff to check (fix round 1), or a note that it has none. */
function OpsAppLogo({ name, logo }: { name: string; logo: string | null }) {
  const src = appLogoSrc(logo);
  if (!src)
    return (
      <span className="ops-app-nologo">
        <span className="ops-app-tile" aria-hidden="true">
          {appLetter(name)}
        </span>
        None: people see the first letter
      </span>
    );
  return (
    // eslint-disable-next-line @next/next/no-img-element -- a small API-served logo, already 256 px
    <img
      className="ops-app-tile img"
      src={src}
      alt={`${name}’s logo`}
      width={48}
      height={48}
    />
  );
}

function Decide({
  app,
  asking,
  setAsking,
  busy,
  act,
}: {
  app: OAuthAppView;
  asking: Action | null;
  setAsking: (action: Action | null) => void;
  busy: boolean;
  act: (action: Action, reason?: string) => Promise<string | null>;
}) {
  const waiting =
    app.reviewState === 'under' ||
    (app.reviewState === 'reviewed' && app.pendingRevision !== null);
  if (asking === 'reject' || asking === 'suspend' || asking === 'restore') {
    const words = {
      reject: {
        open: `Reject ${app.name}…`,
        field: 'Reason, shown to the developer',
        submit: 'Reject',
        hint: 'Plain words. They see it on their Review tab and by email. Up to 500 characters.',
      },
      suspend: {
        open: `Suspend ${app.name}…`,
        field: 'Reason, shown to the developer',
        submit: 'Suspend',
        hint: `Suspending stops all ${app.connections.live + app.connections.test} connections’ tokens and the app’s open checkouts at once. They see the reason on their Review tab and by email.`,
      },
      restore: {
        open: `Restore ${app.name}…`,
        field: 'Reason for restoring',
        submit: 'Restore',
        hint: 'Its connections come back; tokens that ran out don’t. Recorded in the audit log.',
      },
    }[asking];
    return (
      <ReasonAction
        startOpen
        holdMidSend
        open={words.open}
        field={words.field}
        submit={words.submit}
        hint={words.hint}
        variant="primary"
        onCancel={() => setAsking(null)}
        onSubmit={(reason) => act(asking, reason)}
      />
    );
  }
  return (
    <div className="ops-acts">
      {waiting && (
        <>
          <HoldPill
            label="Hold to approve"
            name={`Hold to approve ${app.name}`}
            atOnce={`${app.name} can reach other people’s accounts straight away, and its developer is emailed.`}
            yes="Yes, approve"
            busy={busy}
            onDone={() => {
              if (!busy) void act('approve');
            }}
          />
          <button
            type="button"
            className="dp-pill ops-pill-chip"
            disabled={busy}
            onClick={() => setAsking('reject')}
          >
            Reject…
          </button>
        </>
      )}
      {app.reviewState !== 'suspended' && (
        <HoldPill
          label="Hold to suspend"
          name={`Hold to suspend ${app.name}`}
          tone="bad"
          onDone={() => {
            if (!busy) setAsking('suspend');
          }}
        />
      )}
      {app.reviewState === 'suspended' && (
        <HoldPill
          label="Hold to restore"
          name={`Hold to restore ${app.name}`}
          onDone={() => {
            if (!busy) setAsking('restore');
          }}
        />
      )}
    </div>
  );
}
