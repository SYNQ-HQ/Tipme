'use client';
import {
  useEffect,
  useState,
  useSyncExternalStore,
  type ComponentType,
  type ReactNode,
} from 'react';
import type { BrowserLockOn } from '@tipme/contracts';
import { Container } from '@tipme/ui';
import {
  lastUsed,
  lockWatch,
  lockedNow,
  onLockChange,
} from '@/lib/browser-lock';
import { apiFetch } from '@/lib/session-client';

/** The locked page, its look included: only a browser with the lock on loads it. */
const load = (): Promise<ComponentType> =>
  import('./locked-page').then((page) => page.LockedPage);

/** Fetched while the browser is still open, so it is there when the connection isn't. */
function getReady() {
  if (lastUsed() !== null) load().catch(() => undefined);
}

/** How long before the locked page is asked for again, when it couldn't be fetched. */
const LOAD_AGAIN_MS = 3_000;

/** The locked page. While its code can't be fetched the page is still gone, and says why. */
function Locked() {
  const [Page, setPage] = useState<ComponentType | null>(null);
  useEffect(() => {
    let timer: number | undefined;
    let here = true;
    const fetchIt = () =>
      load().then(
        (page) => {
          if (here) setPage(() => page);
        },
        () => {
          if (here) timer = window.setTimeout(fetchIt, LOAD_AGAIN_MS);
        },
      );
    void fetchIt();
    return () => {
      here = false;
      window.clearTimeout(timer);
    };
  }, []);
  if (Page) return <Page />;
  return (
    <main id="main" tabIndex={-1} className="dashboard-page">
      <Container>
        <h1>TipMe is locked</h1>
      </Container>
    </main>
  );
}

/** How often the page looks at the clock. */
const LOOK_EVERY_MS = 10_000;
const USES = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchmove'];

/**
 * Around the dashboard and the admin area (ADR-0026). While this browser is locked the page behind is
 * gone, not covered, and it is read again from the start once it opens. In a browser with no lock this
 * asks the server nothing.
 */
export function BrowserLock({ children }: { children: ReactNode }) {
  const locked = useSyncExternalStore(onLockChange, lockedNow, () => false);
  useEffect(() => {
    const watch = lockWatch({
      send: () =>
        apiFetch<BrowserLockOn>('/v1/me/browser-lock/active', {
          method: 'POST',
          body: {},
        }),
    });
    const used = () => void watch.used();
    const seen = () => {
      if (document.visibilityState === 'visible') watch.look();
    };
    if (document.visibilityState === 'visible') void watch.arrived();
    getReady();
    const clock = window.setInterval(() => {
      getReady();
      watch.look();
    }, LOOK_EVERY_MS);
    for (const use of USES)
      window.addEventListener(use, used, { passive: true, capture: true });
    document.addEventListener('visibilitychange', seen);
    window.addEventListener('focus', seen);
    window.addEventListener('pageshow', seen);
    return () => {
      window.clearInterval(clock);
      for (const use of USES)
        window.removeEventListener(use, used, { capture: true });
      document.removeEventListener('visibilitychange', seen);
      window.removeEventListener('focus', seen);
      window.removeEventListener('pageshow', seen);
    };
  }, []);
  return locked ? <Locked /> : children;
}
