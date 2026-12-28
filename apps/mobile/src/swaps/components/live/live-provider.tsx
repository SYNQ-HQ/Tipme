// The website's live connection (apps/web/src/components/live/live-provider.tsx) on a phone: the
// same client, timing and rules, with the app's own stream (cookies included) in place of a browser's
// EventSource, and "the app is in front" in place of a visible tab. test/swaps.test.mjs keeps the two
// files' exports the same.
import { AppState } from 'react-native';
import { ARRIVES_AFTER_MS, tipArrives } from '~/demo/arriving';
import { demoOn } from '~/demo/mode';
import { HAS_SERVER } from '~/native/config';
import { apiStream } from '~/native/net';
import { createFetchEventSource } from '@/lib/fetch-event-source';
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  LIVE_RECIPIENT_TYPES,
  LIVE_STAFF_TYPES,
  type LiveEventType,
} from '@tipme/contracts';
import {
  createLiveClient,
  probeAnswer,
  type LiveProbe,
  type LiveTimingOverrides,
  type LiveStatus,
} from '@/lib/live-client';
import {
  createRefetchScheduler,
  withdrawalsSignalDelay,
  type LiveRead,
  type RefetchScheduler,
} from '@/lib/live-refetch';
import { firstReadPhase, type FirstReadPhase } from '@/lib/first-read';
import { livePresence, type LivePresenceMember } from '@/lib/live-presence';
import { apiUrl } from '@/lib/session-client';
import { leaveIfPreviewRefused, PREVIEW_REQUIRED } from '@/lib/preview-expired';

interface LiveContextValue {
  scheduler: RefetchScheduler;
  status: LiveStatus;
  /** Whether panels hold their first read for the stream's ready (src/lib/first-read.ts). */
  phase: FirstReadPhase;
  /** Reasons a hidden tab keeps its stream (the armed tip sound). */
  keepers: Set<() => boolean>;
  /** Panels that know of a withdrawal of this person's still on its way. */
  inFlight: Set<() => boolean>;
}

const LiveContext = createContext<LiveContextValue | null>(null);

/** The demo and a build with no server have no stream: panels read once, and again when pulled down. */
const streams = () => HAS_SERVER && !demoOn();

const PATHS = { me: '/v1/me/events', ops: '/v1/ops/events' } as const;
const PROBE_TIMEOUT_MS = 5000;

/**
 * The staff stream's timing (addendum §3.4): its fallback polls every 30 s ± 3 s, and there is no
 * safety refresh, so a connected staff screen makes no timed requests.
 */
export const OPS_LIVE_TIMING = {
  pollMs: 30_000,
  pollJitterMs: 3_000,
  safetyMs: null,
} as const satisfies LiveTimingOverrides;

/**
 * Why the stream failed. EventSource can't read a status code, so this asks the same URL with
 * fetch and drops the body at once; probeAnswer says what the status means.
 */
async function probe(url: string, stream: 'me' | 'ops'): Promise<LiveProbe> {
  const abort = new AbortController();
  const timer = window.setTimeout(() => abort.abort(), PROBE_TIMEOUT_MS);
  try {
    const response = await apiStream(url, {
      credentials: 'include',
      signal: abort.signal,
      headers: { accept: 'text/event-stream' },
    });
    // A 401's small JSON is read first: staging's preview refusal sends the page to the
    // password page, and the stream stops for good on 'preview' (live-client.ts).
    const preview = await leaveIfPreviewRefused(response);
    abort.abort();
    return probeAnswer(
      response.status,
      stream,
      preview ? PREVIEW_REQUIRED : undefined,
    );
  } catch {
    return 'error';
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * One live connection per tab (spec §6.1). Panels register what to re-read with useLiveEvents;
 * a signal, a resync and the fallback poll all run those same reads. Draws nothing.
 */
export function LiveProvider({
  stream,
  children,
  keepOpenWhenHidden,
  onSignedOut,
  enabled = true,
  timing,
}: {
  stream: 'me' | 'ops';
  children: ReactNode;
  /** Overrides of the client's timing (OPS_LIVE_TIMING for the staff stream). */
  timing?: LiveTimingOverrides;
  /** False until the page knows who is signed in: nothing connects before then. */
  enabled?: boolean;
  keepOpenWhenHidden?: () => boolean;
  onSignedOut?: () => void;
}) {
  const [inFlight] = useState(() => new Set<() => boolean>());
  const [scheduler] = useState(() =>
    createRefetchScheduler({
      debounceMs: 300,
      setTimeout: (fn, ms) => window.setTimeout(fn, ms),
      clearTimeout: (timer) => window.clearTimeout(timer as number),
      // A broadcast can't be told apart from one's own signal: spread unless one is in flight.
      signalDelay: withdrawalsSignalDelay({
        random: Math.random,
        inFlight: () => [...inFlight].some((known) => known()),
      }),
    }),
  );
  const [status, setStatus] = useState<LiveStatus>('idle');
  const [keepers] = useState(() => new Set<() => boolean>());
  const keepOpen = useRef(keepOpenWhenHidden);
  const signedOut = useRef(onSignedOut);
  // Read once per connection: a stream's timing is fixed for its life.
  const timingRef = useRef(timing);
  useEffect(() => {
    keepOpen.current = keepOpenWhenHidden;
    signedOut.current = onSignedOut;
    timingRef.current = timing;
  });

  // The update notice's registry (src/lib/live-presence.ts). Joined on mount whether or not live
  // is enabled: a provider with live off counts as "provider, not connected" (5-minute checks).
  const presence = useRef<LivePresenceMember | null>(null);
  useEffect(() => {
    const member = livePresence.join();
    presence.current = member;
    return () => {
      presence.current = null;
      member.leave();
    };
  }, []);

  // In the demo one tip comes in by itself, told of as a real one is: a signal, then a read.
  useEffect(() => {
    if (!enabled || !demoOn()) return;
    const timer = setTimeout(() => {
      if (!tipArrives()) return;
      for (const type of [
        'tips.changed',
        'payments.changed',
        // The balance it went into is what can be withdrawn.
        'withdrawals.changed',
        'notifications.changed',
      ] as const)
        scheduler.signal(type);
    }, ARRIVES_AFTER_MS);
    return () => clearTimeout(timer);
  }, [enabled, scheduler]);

  useEffect(() => {
    if (!enabled) return;
    if (!streams()) return;
    const url = apiUrl(PATHS[stream]);
    const client = createLiveClient({
      url,
      EventSource: createFetchEventSource({
        headers: {},
        fetch: apiStream,
        credentials: 'include',
      }).EventSource,
      now: () => performance.now(),
      setTimeout: (fn, ms) => window.setTimeout(fn, ms),
      clearTimeout: (timer) => window.clearTimeout(timer as number),
      random: Math.random,
      visible: () => AppState.currentState === 'active',
      probe: () => probe(url, stream),
      keepOpenWhenHidden: () =>
        (keepOpen.current?.() ?? false) || [...keepers].some((keep) => keep()),
      timing: timingRef.current,
    });
    const offs = [
      ...[...LIVE_RECIPIENT_TYPES, ...LIVE_STAFF_TYPES].map((type) =>
        client.on(type, () => scheduler.signal(type)),
      ),
      client.onResync(({ immediate }) =>
        scheduler.resyncAll(immediate ? { delayMs: 0 } : undefined),
      ),
      client.onStatus((next) => {
        setStatus(next);
        presence.current?.status(next);
      }),
      client.onReady(() => presence.current?.ready()),
      client.onSignedOut(() => signedOut.current?.()),
    ];
    const visibility = () => client.visibilityChanged();
    const online = () => client.online();
    const front = AppState.addEventListener('change', visibility);
    window.addEventListener('online', online);
    client.start();
    return () => {
      front.remove();
      window.removeEventListener('online', online);
      for (const off of offs) off();
      client.stop();
      // The listeners are gone before stop says 'idle': tell the registry the stream has ended.
      presence.current?.status('idle');
    };
  }, [stream, scheduler, enabled, keepers]);

  return (
    <LiveContext.Provider
      value={{
        scheduler,
        status,
        keepers,
        inFlight,
        phase: firstReadPhase({
          enabled,
          supported: streams(),
          status,
        }),
      }}
    >
      {children}
    </LiveContext.Provider>
  );
}

/**
 * Re-runs `refetch` on any of `types`, and on every resync and fallback poll. A no-op outside a
 * LiveProvider. `refetch` may change every render; the registration follows the latest one. A
 * staff screen passes `read` (the background marker) to its reads: they are not staff activity.
 */
export function useLiveEvents(
  types: readonly LiveEventType[],
  refetch: (read: LiveRead) => Promise<void>,
  options?: { resync?: boolean },
): void {
  const resync = options?.resync ?? true;
  const scheduler = useContext(LiveContext)?.scheduler;
  const latest = useRef(refetch);
  useEffect(() => {
    latest.current = refetch;
  });
  const key = types.join(',');
  useEffect(() => {
    if (!scheduler) return;
    return scheduler.register(
      key ? (key.split(',') as LiveEventType[]) : [],
      (read) => latest.current(read),
      { resync },
    );
  }, [scheduler, key, resync]);
}

/** 'idle' outside a provider. */
export function useLiveStatus(): LiveStatus {
  return useContext(LiveContext)?.status ?? 'idle';
}

/** While `keep()` is true, a hidden tab keeps its stream open past 5 minutes. */
export function useKeepStreamOpenWhenHidden(keep: () => boolean): void {
  const keepers = useContext(LiveContext)?.keepers;
  const latest = useRef(keep);
  useEffect(() => {
    latest.current = keep;
  });
  useEffect(() => {
    if (!keepers) return;
    const entry = () => latest.current();
    keepers.add(entry);
    return () => {
      keepers.delete(entry);
    };
  }, [keepers]);
}

/** 'free' outside a provider: nothing to wait for. */
export function useFirstReadPhase(): FirstReadPhase {
  return useContext(LiveContext)?.phase ?? 'free';
}

/**
 * While `known()` is true, this person has a withdrawal on its way, so a `withdrawals.changed` is
 * re-read at once instead of after a random 0-10 s (live-refetch.ts, withdrawalsSignalDelay).
 */
export function useWithdrawalInFlight(known: () => boolean): void {
  const registry = useContext(LiveContext)?.inFlight;
  const latest = useRef(known);
  useEffect(() => {
    latest.current = known;
  });
  useEffect(() => {
    if (!registry) return;
    const entry = () => latest.current();
    registry.add(entry);
    return () => {
      registry.delete(entry);
    };
  }, [registry]);
}
