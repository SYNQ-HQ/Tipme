import { useIsFocused } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import {
  Modal,
  Pressable,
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
import Svg, { Path } from 'react-native-svg';
import { useAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { formatNaira } from '@/lib/demo-amount';
import { momentWords } from '@/lib/tip-arrival';
import { useNewest, whoTipped, type Arrived } from '~/shell/arrivals';
import { Heart } from '~/ui/heart';
import { Money } from '~/ui/money';
import { BRAND } from '~/ui/theme';
import { Txt } from '~/ui/type';

/**
 * A tip arriving while Home is open: the one big moment in the app. It says who, how much and what they wrote,
 * and stays until it is pressed. Home has it in the note's card after that.
 */
export function Moment() {
  const arrived = useNewest();
  const focused = useIsFocused();
  const live = arrived && !arrived.away ? arrived : null;
  // Once it is up it stays, also when the tip is no longer new.
  const [up, setUp] = useState<Arrived | null>(null);
  const [last, setLast] = useState<string | null>(null);
  // One that came while another page was open isn't kept for the way back.
  if (live && live.tip.tipId !== last) {
    setLast(live.tip.tipId);
    // More while one is still up: told together.
    if (focused)
      setUp(
        up
          ? {
              ...live,
              tips: [...live.tips, ...up.tips],
              more: live.more || up.more,
            }
          : live,
      );
  }
  return (
    up && <Shown key={up.tip.tipId} came={up} onDone={() => setUp(null)} />
  );
}

const BURST =
  'M50 3c4 0 6 7 10 8s9-4 13-2 2 9 5 12 10 1 12 5-3 9-2 13 8 6 8 11-7 7-8 11 4 9 2 13-9 2-12 5-1 10-5 12-9-3-13-2-6 8-10 8-6-7-10-8-9 4-13 2-2-9-5-12-10-1-12-5 3-9 2-13-8-6-8-11 7-7 8-11-4-9-2-13 9-2 12-5 1-10 5-12 9 3 13 2 6-9 10-9z';

function Shown({ came, onDone }: { came: Arrived; onDone: () => void }) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const still = useReducedMotion();
  const hidden = useAmountsHidden();
  const size = Math.min(260, height * 0.34, width * 0.7);
  const who = whoTipped(came);
  const words = momentWords(came.tips, {
    ...came,
    amountsHidden: hidden,
    first: false,
  });
  const wrote = words.note?.trim();
  const note = wrote && words.noteFrom ? `${words.noteFrom}: ${wrote}` : wrote;
  // What they gave, as the sentence under it says: what is kept of it is in the note's card.
  const given =
    words.minor === null
      ? null
      : came.tips.reduce((sum, tip) => sum + BigInt(tip.grossMinor), 0n);
  const said = [
    `${who}${given === null ? '' : ` ${formatNaira(given)}`}.`,
    ...(note ? [note] : []),
  ].join(' ');
  const moves = <Motion extends object>(motion: Motion) =>
    still ? null : motion;
  return (
    <Modal
      visible
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onDone}
    >
      <StatusBar style="light" />
      <ScrollView
        testID="tip-moment"
        accessibilityViewIsModal
        style={styles.purple}
        contentContainerStyle={styles.page}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={said}
          accessibilityHint="Closes this"
          onPress={onDone}
          style={[
            styles.inside,
            { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 },
          ]}
        >
          <Animated.View
            style={[
              styles.burst,
              { width: size, height: size },
              moves(MOVES.lands),
            ]}
          >
            <Animated.View
              style={[StyleSheet.absoluteFill, moves(MOVES.turns)]}
            >
              <Svg viewBox="0 0 100 100" width="100%" height="100%">
                <Path d={BURST} fill={DEEP} />
              </Svg>
            </Animated.View>
            <Heart mood="glad" size={size * 0.64} />
          </Animated.View>
          <Animated.View style={[styles.words, moves(MOVES.rises)]}>
            {given !== null && (
              <Txt
                kind="big"
                color={BRAND.white}
                center
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.5}
                style={styles.sum}
              >
                <Money minor={given} />
              </Txt>
            )}
            <Txt kind="sheet" color={BRAND.white} center>
              {who}
            </Txt>
            {note ? (
              <View style={styles.note}>
                <Txt color={BRAND.white} center>
                  {note}
                </Txt>
              </View>
            ) : null}
          </Animated.View>
        </Pressable>
      </ScrollView>
    </Modal>
  );
}

const DEEP = '#5800c8';
const ENTERS = cubicBezier(0.05, 0.7, 0.1, 1);
const MOVES = {
  lands: {
    animationName: {
      from: { opacity: 0, transform: [{ scale: 0.6 }] },
      to: { opacity: 1, transform: [{ scale: 1 }] },
    },
    animationDuration: 700,
    animationTimingFunction: cubicBezier(0.38, 1.21, 0.22, 1),
    animationFillMode: 'both',
  },
  turns: {
    animationName: {
      from: { transform: [{ rotate: '-50deg' }, { scale: 0.7 }] },
      to: { transform: [{ rotate: '0deg' }, { scale: 1 }] },
    },
    animationDuration: 1200,
    animationTimingFunction: cubicBezier(0.2, 0, 0, 1),
    animationFillMode: 'both',
  },
  rises: {
    animationName: {
      from: { opacity: 0, transform: [{ translateY: 16 }] },
      to: { opacity: 1, transform: [{ translateY: 0 }] },
    },
    animationDuration: 400,
    animationDelay: 150,
    animationTimingFunction: ENTERS,
    animationFillMode: 'both',
  },
} as const;

const styles = StyleSheet.create({
  purple: { backgroundColor: BRAND.purple },
  page: { flexGrow: 1 },
  inside: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  burst: { alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  words: { alignItems: 'center', gap: 4, maxWidth: 480 },
  sum: { fontSize: 57, lineHeight: 64 },
  note: { marginTop: 12 },
});
