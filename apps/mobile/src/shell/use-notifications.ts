import { useEffect, useRef, useState } from 'react';
import type { NotificationView } from '@tipme/contracts';
import { usePanel } from '@/components/dashboard/use-panel';
import { withArrivals } from '@/lib/notification-list';
import { useShell } from './session';
import { useUnread } from './unread';

const LIVE = ['notifications.changed'] as const;

/** Everything the bell has said, newest first. Seen here is read; a list that failed marks nothing. */
export function useNotifications() {
  const { shown } = useShell();
  const { unread, markRead } = useUnread();
  const list = usePanel<NotificationView[]>('/v1/me/notifications', {
    live: LIVE,
  });
  const sent = useRef(new Set<string>());
  // New ones stay marked as new while this page is open.
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const arriving = unread.filter(({ id }) => !fresh.has(id));
  if (arriving.length > 0)
    setFresh(new Set([...fresh, ...arriving.map(({ id }) => id)]));
  const all = withArrivals(list.data, unread);
  useEffect(() => {
    if (!list.data) return;
    const arrived = unread.filter(({ id }) => !sent.current.has(id));
    if (arrived.length === 0) return;
    for (const { id } of arrived) sent.current.add(id);
    void markRead(arrived);
  }, [list.data, unread, markRead]);
  const [now] = useState(() => Date.now());
  return {
    list,
    all,
    now,
    isNew: (n: NotificationView) => !n.read || fresh.has(n.id),
    /** Their account has no recovery email yet. */
    recovery: shown?.some((item) => item.id === 'add_recovery_email') ?? false,
  };
}
