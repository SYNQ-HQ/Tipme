import { StyleSheet, View } from 'react-native';
import type { NotificationView } from '@tipme/contracts';
import { tipWhen } from '@/lib/poster-tips';
import { noticeHref, noticeIcon } from '@/lib/redesign-menu';
import { Icon } from '~/ui/icon';
import { Group, ListRow, Section } from '~/ui/list';
import { Alone, Face, LoadFailed, Notice, RowBones } from '~/ui/parts';
import { Screen } from '~/ui/screen';
import { BRAND } from '~/ui/theme';
import { noticeWords, sinceMidnight } from './notice-words';
import { useNotifications } from './use-notifications';

/** Everything the bell has said, today's first. */
export function Notifications() {
  const { list, all, now, isNew, recovery } = useNotifications();
  const today = (all ?? []).filter((n) => sinceMidnight(n.createdAt, now));
  const earlier = (all ?? []).filter((n) => !sinceMidnight(n.createdAt, now));
  const row = (n: NotificationView) => (
    <NoticeRow key={n.id} notice={n} now={now} fresh={isNew(n)} />
  );
  const failed = list.error === 'load';
  return (
    <Screen
      title="Notifications"
      reads={[list]}
      testID="notifications"
      middle={!recovery && (failed || all?.length === 0)}
    >
      {recovery && (
        <Notice
          title="Add a recovery email"
          body="So you can get back in if you lose your email."
          action={{ label: 'Add it', href: '/dashboard/settings/recovery' }}
        />
      )}
      {failed ? (
        <LoadFailed onRetry={list.reload} />
      ) : all === null ? (
        <Group>
          <RowBones rows={7} faces label="Loading your notifications" />
        </Group>
      ) : all.length === 0 ? (
        <Alone
          icon="bell"
          title="Nothing yet"
          body="Tips, withdrawals and milestones show here."
        />
      ) : (
        <>
          {today.length > 0 && (
            <Section name="Today" inset="face">
              {today.map(row)}
            </Section>
          )}
          {earlier.length > 0 && (
            <Section name="Earlier" inset="face">
              {earlier.map(row)}
            </Section>
          )}
        </>
      )}
    </Screen>
  );
}

function NoticeRow({
  notice,
  now,
  fresh,
}: {
  notice: NotificationView;
  now: number;
  fresh: boolean;
}) {
  const { title, small, value } = noticeWords(notice);
  const href = noticeHref(notice) ?? undefined;
  const icon = noticeIcon(notice.kind);
  // The heading over it already says it was today.
  const when = tipWhen(notice.createdAt, now).replace(/^Today, /, '');
  const who = value ? title.replace(/ tipped you$/, '') : null;
  return (
    <ListRow
      before={
        fresh ? (
          <View accessible accessibilityLabel="New" style={styles.fresh}>
            <Icon name={icon} color={BRAND.white} size={19} />
          </View>
        ) : who === 'Anonymous' ? (
          <Face />
        ) : (
          <Face name={who} icon={icon} />
        )
      }
      title={title}
      small={small ? `${small}\n${when}` : when}
      value={value}
      strong
      href={href}
      chev={Boolean(href) && !value}
    />
  );
}

const styles = StyleSheet.create({
  fresh: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: BRAND.purple,
  },
});
