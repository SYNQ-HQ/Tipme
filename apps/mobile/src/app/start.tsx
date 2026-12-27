import { useLocalSearchParams, useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { setDemo } from '~/demo/mode';
import { HAS_SERVER } from '~/native/config';
import { Wordmark } from '~/ui/avatar';
import { Heart } from '~/ui/heart';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';

/** The first screen, signed out: make a page, sign in, or look around with made-up people. */
export default function Start() {
  const t = useTheme();
  const router = useRouter();
  const { next } = useLocalSearchParams<{ next?: string }>();
  const to = (path: string) =>
    router.push(
      (next ? `${path}?next=${encodeURIComponent(next)}` : path) as never,
    );
  return (
    <Screen root testID="start" top={<Wordmark />}>
      <View style={styles.middle}>
        <Heart mood="glad" size={190} />
        <Txt kind="big" color={t.ink} center accessibilityRole="header">
          A little tip goes a long way
        </Txt>
        <Txt kind="body" color={t.ink} center style={styles.lead}>
          Get tipped from your own page, and take the money out to your bank.
        </Txt>
      </View>
      <View style={styles.ways}>
        {HAS_SERVER && (
          <>
            <Button label="Create your page" onPress={() => to('/sign-up')} />
            <Button
              label="Sign in"
              kind="white"
              onPress={() => to('/sign-in')}
            />
          </>
        )}
        <Button
          label="Look around first"
          kind={HAS_SERVER ? 'ground' : 'black'}
          hint="Opens a demo with made-up people and money"
          onPress={() => {
            setDemo(true);
            router.replace('/dashboard' as never);
          }}
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  middle: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    paddingVertical: 32,
  },
  lead: { maxWidth: 320 },
  ways: { gap: 10, width: '100%', maxWidth: 440, alignSelf: 'center' },
});
