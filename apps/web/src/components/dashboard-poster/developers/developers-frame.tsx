'use client';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { ApiKeyMode, DeveloperOverview } from '@tipme/contracts';
import { developerApi } from '@/lib/developers/developer-api';
import {
  DocLink,
  docs,
  Failed,
  Head,
  LoadingCard,
  Pill,
  SubNav,
  Word,
  type DevTab,
} from './parts';

// The gate every Developers screen sits in (public API step 6b): the overview says which modes are
// open. A 404 (both developer switches off) draws D1's "Soon." (D1.5, owner's call 7); loading and a
// failed read are D1.6 and D1.7 with the sub-nav. The Test/Live switch is remembered on this device
// (board D1 notes).

const MODE_KEY = 'tipme-developer-mode';

function storedMode(): ApiKeyMode {
  try {
    return localStorage.getItem(MODE_KEY) === 'live' ? 'live' : 'test';
  } catch {
    return 'test';
  }
}

export type DevContext = {
  overview: DeveloperOverview;
  mode: ApiKeyMode;
  setMode: (mode: ApiKeyMode) => void;
  /** The chosen mode answers (live: `developer_api` on). */
  open: boolean;
  /** The sub-nav for this screen, to put first in its head. */
  sub: ReactNode;
  reloadOverview: () => void;
};

type Read =
  | { kind: 'loading' }
  | { kind: 'closed' }
  | { kind: 'failed' }
  | { kind: 'ok'; overview: DeveloperOverview };

export function DevelopersFrame({
  tab,
  testId,
  loadingLabel = 'Loading Developers',
  failedTitle = 'Developers didn’t load.',
  children,
}: {
  tab: DevTab;
  testId: string;
  /** A screen's own words for D1.6 and D1.7 (Button & links says its own name). */
  loadingLabel?: string;
  failedTitle?: string;
  children: (ctx: DevContext) => ReactNode;
}) {
  const [read, setRead] = useState<Read>({ kind: 'loading' });
  const [round, setRound] = useState(0);
  const [mode, setModeState] = useState<ApiKeyMode>('test');
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the stored mode is read after hydration so server and client match
  useEffect(() => setModeState(storedMode()), []);
  const setMode = useCallback((next: ApiKeyMode) => {
    setModeState(next);
    try {
      localStorage.setItem(MODE_KEY, next);
    } catch {
      // Storage blocked: the switch still works for this page.
    }
  }, []);
  useEffect(() => {
    let live = true;
    void developerApi.overview().then((r) => {
      if (!live) return;
      if (r.ok) setRead({ kind: 'ok', overview: r.data });
      else setRead({ kind: r.status === 404 ? 'closed' : 'failed' });
    });
    return () => {
      live = false;
    };
  }, [round]);
  const reloadOverview = useCallback(() => setRound((n) => n + 1), []);

  if (read.kind === 'closed') return <Soon testId={testId} />;
  const sub = (
    <SubNav
      tab={tab}
      mode={mode}
      setMode={setMode}
      apps={read.kind === 'ok' && read.overview.oauthApps}
    />
  );
  if (read.kind !== 'ok')
    return (
      <div
        className="dp dpd"
        data-testid={testId}
        aria-busy={read.kind === 'loading' || undefined}
      >
        <Head pre={sub} chip="Developers" />
        {read.kind === 'loading' ? (
          <LoadingCard label={loadingLabel} />
        ) : (
          <Failed title={failedTitle} onRetry={reloadOverview} />
        )}
      </div>
    );
  const { overview } = read;
  return (
    <div className="dp dpd" data-testid={testId} data-mode={mode}>
      {children({
        overview,
        mode,
        setMode,
        open: overview.modes[mode],
        sub,
        reloadOverview,
      })}
    </div>
  );
}

/** D1.5: both switches off and someone followed an old link. */
function Soon({ testId }: { testId: string }) {
  return (
    <div className="dp dpd dpd-short" data-testid={testId}>
      <Head
        chip="Developers"
        big={<Word heading>Soon.</Word>}
        say={
          <>
            Developer tools aren’t open on TipMe yet. Your tip page{' '}
            <em>works as usual</em>.
          </>
        }
        acts={
          <Pill tone="p" href="/dashboard">
            Back to Home
          </Pill>
        }
        after={
          <DocLink href={docs.quickStart}>Read the developer docs</DocLink>
        }
      />
    </div>
  );
}
