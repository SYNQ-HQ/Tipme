import { StyleSheet, View } from 'react-native';
import { Avatar, Wordmark } from '~/ui/avatar';
import { Notice } from '~/ui/parts';
import { IconButton, Press } from '~/ui/press';
import { useShell } from './session';
import { useUnread } from './unread';

/** The row on the bottom bar's own screens: the logo, the bell, and the person. */
export function TopRow() {
  const { profile } = useShell();
  const { unread } = useUnread();
  return (
    <View style={styles.row}>
      <Wordmark />
      <View style={styles.end}>
        <IconButton
          icon="bell"
          label={`Notifications, ${unread.length === 0 ? 'none' : unread.length} unread`}
          href="/dashboard/notifications"
          dot={unread.length > 0}
        />
        {profile && (
          <Press
            href="/dashboard/more"
            accessibilityLabel="Your account and more pages"
            hitSlop={4}
          >
            <Avatar
              who={{
                name: profile.displayName,
                avatarPath: profile.avatarPath ?? null,
              }}
              size={44}
              onGround
            />
          </Press>
        )}
      </View>
    </View>
  );
}

/** What every screen but Home says about the account: a paused page, and what needs doing here. */
export function Banners({ home = false }: { home?: boolean }) {
  const { profile, shown } = useShell();
  return (
    <>
      {profile?.suspended && (
        <Notice
          title="TipMe has paused your page"
          body={`Visitors see “This page isn’t available right now” and nobody can start a new tip. Tips already on their way still reach you, and you can still withdraw your balance.${
            profile.suspendedReason
              ? ` Reason: “${profile.suspendedReason}”`
              : ''
          } Questions? Reply to any TipMe email or contact support.`}
        />
      )}
      {!home &&
        shown?.map((item) => (
          <Notice
            key={item.id}
            title={item.title}
            body={item.body}
            {...(item.action ? { action: item.action } : {})}
          />
        ))}
    </>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 44,
    marginBottom: 14,
  },
  end: { flexDirection: 'row', alignItems: 'center', gap: 10 },
});
