import { useRouter } from 'expo-router';
import { useUnread } from '~/shell/unread';
import { IconButton } from '~/ui/press';

/** The bell on Home: a red dot while there is something new behind it. */
export function Bell(_: { white: boolean }) {
  const router = useRouter();
  const news = useUnread().unread.length;
  return (
    <IconButton
      icon="bell"
      dot={news > 0}
      label={`Notifications, ${news === 0 ? 'none' : news} unread`}
      onPress={() => router.push('/dashboard/notifications' as never)}
    />
  );
}
