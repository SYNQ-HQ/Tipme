'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback } from 'react';
import type { OAuthAppView } from '@tipme/contracts';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { limitWords, PLAN_LABEL } from '@/lib/developers/app-words';
import { developerAppsApi } from '@/lib/developers/developer-api';
import { developerHref } from '@/lib/developers/developer-paths';
import {
  connectedWords,
  REVIEW_TAG,
  reviewStep,
} from '@/lib/redesign-developers';
import { AppSettings, AppTile } from './dev-app-form';
import { Failed, Mark, None, useRead, Wait } from './dev-parts';
import { RedesignDevelopers } from './developers';

export const DevApps = () => (
  <RedesignDevelopers tab="apps">{() => <Apps />}</RedesignDevelopers>
);

export const ReviewMark = ({ of }: { of: OAuthAppView }) => {
  const { tone, words } = REVIEW_TAG[reviewStep(of)];
  return <Mark tone={tone}>{words}</Mark>;
};

const WHAT =
  'An app lets other people connect their TipMe page to what you build. They choose what it can see.';

function Apps() {
  const { value, reload } = useRead(
    useCallback(() => developerAppsApi.list(), []),
  );
  if (value.kind === 'loading') return <Wait words="Loading your apps" />;
  if (value.kind === 'failed')
    return value.status === 404 ? (
      <None
        title="Apps aren’t open yet"
        words="They’ll let other people connect their TipMe page to what you build."
      />
    ) : (
      <Failed what="Your apps" onRetry={reload} />
    );
  const { apps, plan, limit } = value.data;
  const deleted = value.data.deleted ?? [];
  const full = apps.length >= limit;
  const more = limitWords(plan);
  return (
    <>
      {full ? (
        <div className="dr-slip dr-dev__slip" role="status">
          <b>
            You’re using {limit === 1 ? 'your 1 app' : `all ${limit} apps`} on{' '}
            {PLAN_LABEL[plan]}.
          </b>
          Delete one to make another. {more.more}
          <div className="dr-acts">
            <Link
              className="dr-btn dr-btn--black dr-btn--small"
              href={
                more.upgrade === 'Pro'
                  ? '/dashboard/pro'
                  : more.upgrade
                    ? '/dashboard/business'
                    : '/dashboard/help'
              }
            >
              {more.upgrade ? `See ${more.upgrade}` : 'Get help'}
            </Link>
          </div>
        </div>
      ) : (
        apps.length > 0 && (
          <div className="dr-dev__top">
            <Link className="dr-btn dr-btn--white" href={developerHref.newApp}>
              <NavIcon name="plus" />
              Make an app
            </Link>
          </div>
        )
      )}
      {apps.length === 0 ? (
        <None title="No apps yet" words={WHAT}>
          {!full && (
            <Link
              className="dr-btn dr-btn--white dr-btn--small"
              href={developerHref.newApp}
            >
              Make an app
            </Link>
          )}
        </None>
      ) : (
        <section className="dr-panel dr-setlist" aria-label="Your apps">
          {apps.map((app) => (
            <Link
              key={app.clientId}
              className="dr-row dr-row--go"
              href={developerHref.app(app.clientId)}
            >
              <AppTile name={app.name} logo={app.logoUploadId} />
              <span className="dr-row__words">
                <b>{app.name}</b>
                <small>{connectedWords(app.connections.live)}</small>
              </span>
              <ReviewMark of={app} />
              <NavIcon name="chev" />
            </Link>
          ))}
        </section>
      )}
      {deleted.length > 0 && (
        <section className="dr-panel dr-setlist" aria-label="Deleted apps">
          <h2>Deleted, with money still in them</h2>
          {deleted.map((app) => (
            <Link
              key={app.clientId}
              className="dr-row dr-row--go"
              href={developerHref.app(app.clientId, 'earnings')}
            >
              <AppTile name={app.name} logo={null} />
              <span className="dr-row__words">
                <b>{app.name}</b>
              </span>
              <NavIcon name="chev" />
            </Link>
          ))}
        </section>
      )}
    </>
  );
}

const Back = () => (
  <Link className="dr-setback dr-dev__back" href={developerHref.apps}>
    <NavIcon name="chev" />
    Apps
  </Link>
);

export function DevNewApp() {
  const router = useRouter();
  return (
    <RedesignDevelopers tab="apps">
      {() => (
        <>
          <Back />
          <h2 className="dr-dev__name">Make an app</h2>
          <AppSettings
            onSaved={(app) =>
              router.push(developerHref.app(app.clientId, 'credentials'))
            }
          />
        </>
      )}
    </RedesignDevelopers>
  );
}
