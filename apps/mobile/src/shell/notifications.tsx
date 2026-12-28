import { useEffect, useRef, useState } from 'react';
import type { NotificationView } from '@tipme/contracts';
import { usePanel } from '@/components/dashboard/use-panel';
import { withArrivals } from '@/lib/notification-list';
import { tipWhen } from '@/lib/poster-tips';
import { noticeHref, noticeIcon } from '@/lib/redesign-menu';
import {
  Bones,
  Card,
  Dot,
  Empty,
  Face,
  LoadFailed,
  Notice,
  Row,
} from '~/ui/parts';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { useShell } from './session';
import { useUnread } from './unread';

/** The app sells no plan for a business (ADR-0019), so a notice about one says what happened and no more. */
export const withoutSelling = (kind: string, body: string): string =>
  kind.startsWith('business_pro_') ? body.replace(/ Renew [^.]*\./, '') : body;

const LIVE = ['notifications.changed'] as const;

/** Everything the bell has said, newest first. Seen here is read; a list that failed marks nothing. */
export function Notifications() {
  const t = useTheme();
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
  const recovery = shown?.some((item) => item.id === 'add_recovery_email');
  const [now] = useState(() => Date.now());
  return (
    <Screen title="Notifications" reads={[list]} testID="notifications">
      {recovery && (
        <Notice
          title="Add a recovery email"
          body="So you can get back in if you lose your email."
          action={{ label: 'Add it', href: '/dashboard/settings/recovery' }}
        />
      )}
      {list.error === 'load' ? (
        <LoadFailed
          onRetry={list.reload}
          title="They didn’t load."
          body="Check your connection and try again."
        />
      ) : all === null ? (
        <Card>
          <Bones
            label="Loading your notifications"
            heights={[52, 52, 52, 52]}
          />
        </Card>
      ) : all.length === 0 ? (
        <Empty title="Nothing yet" body="Tips and withdrawals show here." />
      ) : (
        <Card>
          {all.map((n, i) => {
            const isNew = !n.read || fresh.has(n.id);
            return (
              <Row
                key={n.id}
                first={i === 0}
                before={<Face icon={noticeIcon(n.kind)} />}
                title={n.title}
                after={isNew && <Dot label="new" color={t.link} />}
                small={`${withoutSelling(n.kind, n.body)}\n${tipWhen(n.createdAt, now)}`}
                lines={6}
                href={noticeHref(n) ?? undefined}
              />
            );
          })}
        </Card>
      )}
    </Screen>
  );
}
