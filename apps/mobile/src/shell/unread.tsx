import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState } from 'react-native';
import type { NotificationView } from '@tipme/contracts';
import {
  useFirstReadPhase,
  useLiveEvents,
  useLiveStatus,
} from '@/components/live/live-provider';
import {
  createFirstRead,
  FIRST_READ_CAP_MS,
  type FirstRead,
} from '@/lib/first-read';
import { ownTimerRuns } from '@/lib/own-timer';
import { apiFetch } from '@/lib/session-client';

const CHANGED = ['notifications.changed'] as const;
const POLL_MS = 10_000;

interface Unread {
  unread: readonly NotificationView[];
  markRead: (seen: readonly NotificationView[]) => Promise<void>;
}
const UnreadContext = createContext<Unread>({
  unread: [],
  markRead: async () => undefined,
});
export const useUnread = () => useContext(UnreadContext);

/** The bell's unread list, read once for the whole app, as the website's bell reads it (notification-bell.tsx). */
export function UnreadProvider({ children }: { children: ReactNode }) {
  const [unread, setUnread] = useState<readonly NotificationView[]>([]);
  const first = useRef<FirstRead | null>(null);
  const reload = useCallback(async () => {
    first.current?.started();
    const result = await apiFetch<NotificationView[]>(
      '/v1/me/notifications?unreadOnly=1',
    );
    // A failed read keeps the last list; the bell stays quiet about it.
    if (result.ok) setUnread(result.data);
  }, []);
  useLiveEvents(CHANGED, reload);
  const poll = ownTimerRuns(useLiveStatus());
  useEffect(() => {
    const controller = createFirstRead({
      capMs: FIRST_READ_CAP_MS,
      read: () => void reload(),
      setTimeout: (fn, ms) => window.setTimeout(fn, ms),
      clearTimeout: (timer) => window.clearTimeout(timer as number),
    });
    first.current = controller;
    return () => controller.dispose();
  }, [reload]);
  const phase = useFirstReadPhase();
  useEffect(() => {
    first.current?.update(phase);
  }, [phase, reload]);
  useEffect(() => {
    if (!poll) return;
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void reload();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [poll, reload]);

  const markRead = useCallback(async (seen: readonly NotificationView[]) => {
    const ids = seen.map(({ id }) => id);
    if (ids.length === 0) return;
    const result = await apiFetch('/v1/me/notifications/read', {
      method: 'POST',
      body: { ids },
    });
    if (result.ok)
      setUnread((now) => now.filter(({ id }) => !ids.includes(id)));
  }, []);
  const value = useMemo(() => ({ unread, markRead }), [unread, markRead]);
  return <UnreadContext value={value}>{children}</UnreadContext>;
}
