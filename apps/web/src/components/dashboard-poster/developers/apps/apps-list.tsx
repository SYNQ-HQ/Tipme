'use client';
import { useCallback, useEffect, useState } from 'react';
import type { OAuthAppList, OAuthAppView } from '@tipme/contracts';
import { developerAppsApi } from '@/lib/developers/developer-api';
import { developerHref } from '@/lib/developers/developer-paths';
import { madeOn } from '@/lib/developers/developer-words';
import {
  connectionsLine,
  limitWords,
  PLAN_LABEL,
} from '@/lib/developers/app-words';
import { DevelopersFrame, type DevContext } from '../developers-frame';
import {
  Card,
  DocLink,
  docs,
  Failed,
  Head,
  Icon,
  LoadingCard,
  Pill,
  Slip,
  Stamp,
} from '../parts';
import { AppTile, ReviewTag, Soon, tileTone } from './app-parts';

// A1 Apps (board A1, approved 20 Dec 2026): L1, a calm list; the stamps count apps against the plan.
// Only while the oauth_apps switch is on (the routes answer 404 otherwise, and the tab is hidden).

export function AppsScreen() {
  return (
    <DevelopersFrame tab="a1" testId="developers-apps">
      {(ctx) => <AppsList ctx={ctx} />}
    </DevelopersFrame>
  );
}

type Read =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'closed' }
  | { kind: 'ok'; data: OAuthAppList };

function AppsList({ ctx }: { ctx: DevContext }) {
  const { sub } = ctx;
  const [read, setRead] = useState<Read>({ kind: 'loading' });
  const [round, setRound] = useState(0);
  const reload = useCallback(() => setRound((n) => n + 1), []);
  useEffect(() => {
    let live = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the loading state shows while the read runs
    setRead({ kind: 'loading' });
    void developerAppsApi.list().then((r) => {
      if (!live) return;
      if (r.ok) setRead({ kind: 'ok', data: r.data });
      else setRead({ kind: r.status === 404 ? 'closed' : 'failed' });
    });
    return () => {
      live = false;
    };
  }, [round]);

  const say = (
    <>
      Let other TipMe accounts <em>connect your app</em>, with their permission.
      They can disconnect it any time.
    </>
  );
  if (read.kind !== 'ok')
    return (
      <>
        <Head pre={sub} chip="Developers" hi="Apps" say={say} />
        {read.kind === 'loading' && <LoadingCard label="Loading your apps" />}
        {read.kind === 'failed' && (
          <Failed title="Your apps didn’t load." onRetry={reload} />
        )}
        {read.kind === 'closed' && (
          <Slip tone="unsure" title="Apps aren’t open yet.">
            TipMe hasn’t opened Connect with TipMe. API keys and webhooks work
            now.
          </Slip>
        )}
      </>
    );

  const { apps, plan, limit } = read.data;
  // Round 5 (N-3): deleted apps that still have money with them, so it can be seen and withdrawn.
  const deleted = read.data.deleted ?? [];
  const full = apps.length >= limit;
  const planLabel = PLAN_LABEL[plan];
  const live = apps.reduce((n, a) => n + a.connections.live, 0);
  const lim = limitWords(plan);
  return (
    <>
      <Head
        pre={sub}
        chip="Developers"
        hi="Apps"
        say={say}
        acts={
          full ? (
            <Pill tone="p" icon="plus" disabled>
              Make an app
            </Pill>
          ) : (
            <Pill tone="p" icon="plus" href={developerHref.newApp}>
              Make an app
            </Pill>
          )
        }
        stamps={
          <>
            <Stamp
              label="Apps"
              value={`${apps.length} of ${limit}`}
              small={`${planLabel} plan`}
            />
            <Stamp
              label="Live connections"
              value={String(live)}
              small="across your apps"
              white
            />
          </>
        }
      />
      {apps.length === 0 ? (
        <>
          <Card label="Your apps">
            <div className="dpd-empty">
              <b>No apps yet.</b>
              <p className="dpd-p">
                Make an app to get a client id, then send people to TipMe to
                connect it. Build with test connections first: they never touch
                real money.
              </p>
              <div className="dpd-btns">
                <Pill tone="p" sm icon="plus" href={developerHref.newApp}>
                  Make an app
                </Pill>
                <DocLink href={docs.connect}>Read: Connect with TipMe</DocLink>
              </div>
            </div>
          </Card>
          {deleted.length > 0 && <DeletedApps apps={deleted} />}
          <Card title="How connecting works">
            <ol className="dpa-steps">
              <li>
                You make an app here and list where TipMe may send people back
                to.
              </li>
              <li>
                Your app sends a person to TipMe. They sign in and see what your
                app asks for.
              </li>
              <li>
                They press Allow. Your server swaps the code for tokens at
                open.usetipme.xyz.
              </li>
              <li>
                Before anyone but you can connect it live, TipMe reviews the
                app.
              </li>
            </ol>
          </Card>
        </>
      ) : (
        <>
          {full && (
            <>
              <Slip
                tone="error"
                title={`You have ${limit} apps, the most on ${planLabel}.`}
                actions={
                  lim.upgrade ? (
                    <Pill tone="k" sm href="/dashboard/pro">
                      See {lim.upgrade}
                    </Pill>
                  ) : (
                    <Pill tone="k" sm href="/dashboard/help">
                      Get help
                    </Pill>
                  )
                }
              >
                Delete an app you no longer use. {lim.more}
              </Slip>
              <div className="dpd-gap" />
            </>
          )}
          <Card label="Your apps">
            {apps.map((app, i) => (
              <div className="dpd-row" key={app.clientId}>
                <AppTile
                  name={app.name}
                  tone={tileTone(i)}
                  logo={app.logoUploadId}
                />
                <span className="dpd-txt">
                  <b>
                    {app.name}{' '}
                    <ReviewTag
                      state={app.reviewState}
                      changes={app.pendingRevision !== null}
                    />
                  </b>
                  <small>{connectionsLine(app.connections)}</small>
                  <small>Made {madeOn(app.createdAt)}</small>
                </span>
                <div className="dpd-btns">
                  <Pill tone="ghost" sm href={developerHref.app(app.clientId)}>
                    Open<span className="dpd-sr"> {app.name}</span>
                    <Icon name="chev" />
                  </Pill>
                </div>
              </div>
            ))}
          </Card>
          {deleted.length > 0 ? (
            <DeletedApps apps={deleted} />
          ) : read.data.apps.some((app) => app.feesOpen) ? null : (
            <Card title="App earnings">
              <Soon>
                Apps will be able to add their own fee to tips, shown to
                supporters before they pay, and withdraw it from here.
              </Soon>
            </Card>
          )}
        </>
      )}
    </>
  );
}

/**
 * Round 5 (N-3): a deleted app still holding money (a payment already under way when it was
 * deleted, or a lost dispute after) stays here, marked "Deleted app", and opens to its App earnings.
 */
function DeletedApps({ apps }: { apps: OAuthAppView[] }) {
  return (
    <div data-testid="dpa-deleted-apps">
      <Card title="App earnings">
        {apps.map((app, i) => (
          <div className="dpd-row" key={app.clientId}>
            <AppTile name={app.name} tone={tileTone(i)} logo={null} />
            <span className="dpd-txt">
              <b>
                {app.name} <span className="dpd-tag">Deleted app</span>
              </b>
            </span>
            <div className="dpd-btns">
              <Pill
                tone="ghost"
                sm
                href={developerHref.app(app.clientId, 'earnings')}
              >
                Open<span className="dpd-sr"> {app.name}</span>
                <Icon name="chev" />
              </Pill>
            </div>
          </div>
        ))}
      </Card>
    </div>
  );
}
