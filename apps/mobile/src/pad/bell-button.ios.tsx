import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useUnread } from '~/shell/unread';
import { Icon } from '~/ui/icon';
import { Press } from '~/ui/press';
import { BRAND, TAP, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { bell } from './bell';
import { usePad } from './room';

/**
 * The bell on Home, with how much there is to see. An iPad's own bar draws light glass over purple, which turns
 * pink, so there it is drawn by the app.
 */
export function Bell({ white }: { white: boolean }) {
  const t = useTheme();
  const router = useRouter();
  const pad = usePad();
  const news = useUnread().unread.length;
  return (
    <Press
      onPress={() =>
        pad ? bell.toggle() : router.push('/dashboard/notifications' as never)
      }
      accessibilityLabel={`Notifications, ${news === 0 ? 'none' : news} unread`}
      style={[styles.bell, { backgroundColor: white ? '#ffffff30' : t.tile }]}
    >
      <Icon name="bell" color={white ? BRAND.white : t.ink} size={18} />
      {news > 0 && (
        <View style={styles.news}>
          <Txt
            kind="tiny"
            weight={600}
            color={BRAND.white}
            maxFontSizeMultiplier={1}
          >
            {news > 99 ? '99+' : news}
          </Txt>
        </View>
      )}
    </Press>
  );
}

const styles = StyleSheet.create({
  bell: {
    width: TAP,
    height: TAP,
    borderRadius: TAP / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  news: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 20,
    height: 20,
    paddingHorizontal: 5,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#d70015',
  },
});
