import { useRouter } from 'expo-router';
import { useCallback } from 'react';
import type { OAuthAppView } from '@tipme/contracts';
import { limitWords, PLAN_LABEL } from '@/lib/developers/app-words';
import { developerAppsApi } from '@/lib/developers/developer-api';
import { developerHref } from '@/lib/developers/developer-paths';
import { appLogoSrc } from '@/lib/oauth/scope-words';
import {
  connectedWords,
  REVIEW_TAG,
  reviewStep,
} from '@/lib/redesign-developers';
import { Logo } from '~/ui/avatar';
import { Empty, Panel, Row, type On } from '~/ui/parts';
import { Button } from '~/ui/press';
import { AppSettings } from './app-form';
import { DevPage } from './frame';
import { Failed, Mark, Told, useRead, Wait } from './parts';

export function ReviewMark({
  of,
  on,
}: {
  of: OAuthAppView;
  on: On | 'ground';
}) {
  const { tone, words } = REVIEW_TAG[reviewStep(of)];
  return (
    <Mark tone={tone} on={on}>
      {words}
    </Mark>
  );
}

const WHAT =
  'An app lets other people connect their TipMe page to what you build. They choose what it can see.';

/** The apps other people can connect their page to. */
export function Apps() {
  const { value, reload } = useRead(
    useCallback(() => developerAppsApi.list(), []),
  );
  if (value.kind === 'loading') return <Wait words="Loading your apps" />;
  if (value.kind === 'failed')
    return value.status === 404 ? (
      <Empty
        title="Apps aren’t open yet"
        body="They’ll let other people connect their TipMe page to what you build."
      />
    ) : (
      <Failed what="Your apps" onRetry={reload} />
    );
  const { apps, plan, limit, deleted = [] } = value.data;
  const full = apps.length >= limit;
  const more = limitWords(plan);
  return (
    <>
      {full ? (
        <Told
          title={`You’re using ${limit === 1 ? 'your 1 app' : `all ${limit} apps`} on ${PLAN_LABEL[plan]}.`}
          acts={
            <Button
              small
              kind="black"
              label={more.upgrade ? `See ${more.upgrade}` : 'Get help'}
              href={
                more.upgrade === 'Pro'
                  ? '/dashboard/pro'
                  : more.upgrade
                    ? '/dashboard/business'
                    : '/dashboard/help'
              }
            />
          }
        >
          {`Delete one to make another. ${more.more}`}
        </Told>
      ) : (
        apps.length > 0 && (
          <Button
            kind="white"
            icon="plus"
            label="Make an app"
            href={developerHref.newApp}
          />
        )
      )}
      {apps.length === 0 ? (
        <Empty
          title="No apps yet"
          body={WHAT}
          action={
            full
              ? undefined
              : { label: 'Make an app', href: developerHref.newApp }
          }
        />
      ) : (
        <Panel>
          {apps.map((app, i) => (
            <Row
              key={app.clientId}
              on="sheet"
              first={i === 0}
              chev
              before={
                <Logo name={app.name} src={appLogoSrc(app.logoUploadId)} />
              }
              title={app.name}
              small={connectedWords(app.connections.live)}
              end={<ReviewMark of={app} on="sheet" />}
              href={developerHref.app(app.clientId)}
            />
          ))}
        </Panel>
      )}
      {deleted.length > 0 && (
        <Panel title="Deleted, with money still in them">
          {deleted.map((app, i) => (
            <Row
              key={app.clientId}
              on="sheet"
              first={i === 0}
              before={<Logo name={app.name} src={null} />}
              title={app.name}
              href={developerHref.app(app.clientId, 'earnings')}
            />
          ))}
        </Panel>
      )}
    </>
  );
}

/** Make an app: once made, its page takes this one's place, at its credentials. */
export function NewApp() {
  const router = useRouter();
  return (
    <DevPage
      title="Make an app"
      up={{ label: 'Apps', href: developerHref.apps }}
    >
      {() => (
        <AppSettings
          onSaved={(app) =>
            router.replace(
              developerHref.app(app.clientId, 'credentials') as never,
            )
          }
        />
      )}
    </DevPage>
  );
}
