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
import { withoutSelling } from './notice-words';
import { useNotifications } from './use-notifications';

/** Everything the bell has said, newest first. */
export function Notifications() {
  const t = useTheme();
  const { list, all, now, isNew, recovery } = useNotifications();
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
          {all.map((n, i) => (
            <Row
              key={n.id}
              first={i === 0}
              before={<Face icon={noticeIcon(n.kind)} />}
              title={n.title}
              after={isNew(n) && <Dot label="new" color={t.link} />}
              small={`${withoutSelling(n.kind, n.body)}\n${tipWhen(n.createdAt, now)}`}
              lines={6}
              href={noticeHref(n) ?? undefined}
            />
          ))}
        </Card>
      )}
    </Screen>
  );
}
