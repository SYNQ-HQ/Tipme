'use client';
import Link from 'next/link';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { ApiKeyMode, DeveloperOverview } from '@tipme/contracts';
import { developerApi } from '@/lib/developers/developer-api';
import { devMode, devTabs, type DevTabId } from '@/lib/redesign-developers';
import { Failed, None, useRead, Wait } from './dev-parts';
import { Toast, useToast } from './toast';

/** Today's Developers keeps the chosen mode under this name too. */
const MODE_KEY = 'tipme-developer-mode';
/** Apps were open when last read here, so its tab is drawn at once on the next screen. */
let appsSeen = false;

export type Dev = {
  overview: DeveloperOverview;
  mode: ApiKeyMode;
  setMode: (mode: ApiKeyMode) => void;
  say: (words: string) => void;
};

/**
 * The redesigned Developers (approved on the review board, 24 Dec 2026): one heading, its tabs, and
 * the Test or Live switch over all that has a mode. Every read and request is developer-api.ts's,
 * which today's Developers calls too. A 404 for the overview means Developers isn't open here.
 */
export function RedesignDevelopers({
  tab,
  back,
  onMode,
  children,
}: {
  tab: DevTabId;
  /** Came from another screen (My QR): the way back to it. */
  back?: ReactNode;
  /** After Test or Live is chosen, when that leads somewhere else. */
  onMode?: () => void;
  children: (dev: Dev) => ReactNode;
}) {
  const read = useCallback(() => developerApi.overview(), []);
  const { value, reload } = useRead(read);
  const [chosen, setChosen] = useState<ApiKeyMode>('test');
  const { text, say } = useToast();
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read once the page is in the browser, so server and browser first draw the same
      if (localStorage.getItem(MODE_KEY) === 'live') setChosen('live');
    } catch {
      // Storage blocked: Test.
    }
  }, []);
  const setMode = useCallback((mode: ApiKeyMode) => {
    setChosen(mode);
    try {
      localStorage.setItem(MODE_KEY, mode);
    } catch {
      // Storage blocked: the switch still works on this page.
    }
  }, []);
  const overview = value.kind === 'ok' ? value.data : null;
  useEffect(() => {
    if (overview) appsSeen = overview.oauthApps;
  }, [overview]);

  if (value.kind === 'failed' && value.status === 404)
    return (
      <>
        <div className="dr-title">
          <h1>Developers</h1>
        </div>
        <None
          title="Developer tools aren’t open yet"
          words="Your tip page works as usual."
        />
      </>
    );
  const mode = overview ? devMode(chosen, overview.modes) : chosen;
  // An app works in both modes, and the tip button in neither.
  const switches = tab !== 'apps' && tab !== 'button';
  const closed =
    overview && !overview.modes.live
      ? 'Live isn’t open yet. Test works fully.'
      : overview && !overview.modes.test
        ? 'Test isn’t open right now.'
        : null;
  return (
    <div className="dr-dev" data-testid={`developers-${tab}`}>
      {back}
      <div className="dr-title dr-dev__title">
        <h1>Developers</h1>
        {switches && (
          <div
            className="dr-seg dr-seg--ground"
            role="group"
            aria-label="Test or live"
          >
            {(['test', 'live'] as const).map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={mode === option}
                disabled={!overview?.modes[option]}
                aria-describedby={closed ? 'dr-dev-closed' : undefined}
                onClick={() => {
                  setMode(option);
                  onMode?.();
                }}
              >
                {option === 'live' ? 'Live' : 'Test'}
              </button>
            ))}
          </div>
        )}
      </div>
      {switches && closed && (
        <p id="dr-dev-closed" className="dr-dev__closed">
          {closed}
        </p>
      )}
      <DevTabs
        label="Developers"
        tabs={devTabs(overview?.oauthApps ?? appsSeen, tab)}
        now={tab}
      />
      <div className="dr-setcol dr-dev__body">
        {value.kind === 'loading' && <Wait words="Loading Developers" />}
        {value.kind === 'failed' && (
          <Failed what="Your developer tools" onRetry={reload} />
        )}
        {overview && children({ overview, mode, setMode, say })}
      </div>
      <Toast text={text} />
    </div>
  );
}

/** On a phone the tabs scroll sideways: the one you are on is in view, also once Apps joins them. */
export function DevTabs({
  label,
  tabs,
  now,
}: {
  label: string;
  tabs: { id: string; name: string; href: string }[];
  now: string;
}) {
  const nav = useRef<HTMLElement>(null);
  const count = tabs.length;
  useEffect(() => {
    const current = nav.current?.querySelector<HTMLElement>('[aria-current]');
    if (nav.current && current)
      nav.current.scrollLeft = current.offsetLeft - 60;
  }, [now, count]);
  return (
    <nav className="dr-dev__tabs" aria-label={label} ref={nav}>
      {tabs.map((one) => (
        <Link
          key={one.id}
          href={one.href}
          aria-current={one.id === now ? 'page' : undefined}
        >
          {one.name}
        </Link>
      ))}
    </nav>
  );
}
