import { useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import {
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated, {
  cubicBezier,
  useReducedMotion,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { opening } from '~/account/opening';
import { Wordmark } from '~/ui/avatar';
import { LiveHeart } from '~/ui/live-heart';
import { Button } from '~/ui/press';
import { Purple, TOP } from '~/ui/purple';
import { BRAND, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';

const HELLO = 'A little tip goes a long way';

/**
 * The first screen, signed out: make a page or sign in. As the app opens, the launch screen's purple grows
 * down into it and the heart comes up; the next time it is simply there.
 */
export default function Start() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const still = useReducedMotion();
  const { next } = useLocalSearchParams<{ next?: string }>();
  const grows = opening.first && !still;
  useEffect(() => {
    // Kept until it has played: a second drawing in the middle of it must not cut it short.
    const played = setTimeout(() => (opening.first = false), 800);
    return () => clearTimeout(played);
  }, []);
  const to = (path: string) =>
    router.push(
      (next ? `${path}?next=${encodeURIComponent(next)}` : path) as never,
    );
  const comes = (delay: number) => (grows ? rise(delay) : null);
  return (
    <View style={styles.page} testID="start">
      <StatusBar style="light" />
      <ScrollView
        alwaysBounceVertical={false}
        contentContainerStyle={[
          styles.inside,
          { paddingTop: insets.top + 7, paddingBottom: insets.bottom + 6 },
        ]}
      >
        <Animated.View style={grows ? MOVES.logo : null}>
          <Wordmark ink={BRAND.white} accent={BRAND.white} height={30} />
        </Animated.View>
        <View style={styles.middle}>
          <Animated.View style={grows ? MOVES.heart : null}>
            <LiveHeart
              testID="start-heart"
              size={Math.min(288, width * 0.7, height * 0.38)}
            />
          </Animated.View>
          <Animated.View style={comes(160)}>
            {/* Broken here so neither line is one lone word, from 320 to 430 wide. */}
            <Txt
              color={BRAND.white}
              center
              accessibilityRole="header"
              accessibilityLabel={HELLO}
              maxFontSizeMultiplier={1.5}
              style={styles.hello}
            >
              {'A little tip goes\na long\u00a0way'}
            </Txt>
          </Animated.View>
          <Animated.View style={comes(200)}>
            <Txt color={BRAND.white} center style={styles.words}>
              Get tipped from your own page. Withdraw to your bank.
            </Txt>
          </Animated.View>
        </View>
        <Animated.View style={[styles.acts, comes(240)]}>
          <Button
            label="Create your page"
            kind="onPurple"
            full
            onPress={() => to('/sign-up')}
          />
          <Button
            label="Sign in"
            kind="onPurpleQuiet"
            full
            onPress={() => to('/sign-in')}
          />
        </Animated.View>
      </ScrollView>
      {grows && (
        <>
          <Animated.View style={[styles.top, MOVES.top]} pointerEvents="none">
            <Purple />
          </Animated.View>
          <Animated.View
            pointerEvents="none"
            style={[
              styles.under,
              MOVES.under,
              {
                backgroundColor: t.ground,
                animationName: {
                  from: { transform: [{ translateY: 0 }] },
                  to: { transform: [{ translateY: height - TOP }] },
                },
              },
            ]}
          />
        </>
      )}
    </View>
  );
}

const OUT = cubicBezier(0.23, 1, 0.32, 1);
const rise = (delay: number) => ({
  animationName: {
    from: { opacity: 0, transform: [{ translateY: 10 }] },
    to: { opacity: 1, transform: [{ translateY: 0 }] },
  },
  animationDuration: 500,
  animationDelay: delay,
  animationTimingFunction: OUT,
  animationFillMode: 'both' as const,
});

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: BRAND.purple },
  inside: { flexGrow: 1, alignItems: 'center', paddingHorizontal: 24 },
  middle: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
  },
  hello: {
    fontFamily: 'Manrope_700Bold',
    fontSize: 38,
    lineHeight: 42,
    letterSpacing: -1.5,
    marginTop: 18,
    marginBottom: 10,
  },
  words: { maxWidth: 260 },
  acts: { alignSelf: 'stretch', gap: 10 },
  /** The launch screen's own purple, which turns into the page's. */
  top: { position: 'absolute', top: 0, left: 0, right: 0, height: TOP },
  /** The rest of it, on its way down and out. */
  under: { position: 'absolute', top: TOP, left: 0, right: 0, bottom: 0 },
});

const MOVES = {
  logo: {
    animationName: { from: { opacity: 0 }, to: { opacity: 1 } },
    animationDuration: 400,
    animationDelay: 100,
    animationTimingFunction: 'ease-out',
    animationFillMode: 'both',
  },
  heart: {
    animationName: {
      from: { opacity: 0, transform: [{ scale: 0.86 }] },
      to: { opacity: 1, transform: [{ scale: 1 }] },
    },
    animationDuration: 700,
    animationTimingFunction: cubicBezier(0.3, 1.35, 0.5, 1),
    animationFillMode: 'both',
  },
  top: {
    animationName: { from: { opacity: 1 }, to: { opacity: 0 } },
    animationDuration: 300,
    animationTimingFunction: 'ease-out',
    animationFillMode: 'both',
  },
  under: {
    animationDuration: 620,
    animationTimingFunction: cubicBezier(0.32, 0.72, 0, 1),
    animationFillMode: 'both',
  },
} as const;
