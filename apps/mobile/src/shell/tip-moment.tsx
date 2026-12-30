import { Image } from 'expo-image';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
} from 'react-native';
import Animated, {
  Easing,
  FadeInUp,
  FadeOutUp,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatNaira } from '@/lib/demo-amount';
import { PILL_MS, type ArrivalWords } from '@/lib/tip-arrival';
import { Money } from '~/ui/money';
import { Button, buzz, IconButton } from '~/ui/press';
import { BRAND } from '~/ui/theme';
import { moneyFace, readFrom, Txt, type TextHandle } from '~/ui/type';

// The website's beats (dashboard-redesign/tip-moment.tsx): the heart lands and the amount counts, then
// who, then the note, then done.
const FALL_MS = 300;
const LANDS_MS = 775;
const COUNT_MS = 650;
const FROM_MS = 1350;
const NOTE_MS = 1750;
const END_MS = 2500;
const EASE_OUT = Easing.bezier(0.2, 0.8, 0.2, 1);
const IN_OUT = Easing.bezier(0.42, 0, 0.58, 1);

/** Counts up to `end`, easing out, one frame at a time. Returns its stop. */
export function countUp(
  from: bigint,
  end: bigint,
  ms: number,
  show: (minor: bigint) => void,
): () => void {
  const start = performance.now();
  let frame = requestAnimationFrame(function step() {
    const part = Math.min(1, Math.max(0, (performance.now() - start) / ms));
    const eased = 1 - (1 - part) ** 3;
    // Whole naira on the way; the last frame is the exact figure.
    const on =
      from +
      ((end - from) * BigInt(Math.round(eased * 10_000))) / BigInt(10_000);
    show(part < 1 ? on - (on % BigInt(100)) : end);
    if (part < 1) frame = requestAnimationFrame(step);
  });
  return () => cancelAnimationFrame(frame);
}

/**
 * A tip arriving: the one big moment in the app. Lilac floods up, the heart lands (and the phone ticks as
 * it does), the amount, then the name and the note. A tap anywhere finishes it early; it never closes by
 * itself. Reduced motion shows the end at once.
 */
export function TipMoment({
  words,
  addBank,
  onDone,
}: {
  words: ArrivalWords;
  addBank: (() => void) | null;
  onDone: () => void;
}) {
  const still = useReducedMotion();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const heading = useRef<TextHandle>(null);
  // 0: falling, 1: landed, 2: who, 3: the note, 4: everything.
  const [beat, setBeat] = useState(still ? 4 : 0);
  const [shown, setShown] = useState(0n);
  const stop = useRef<() => void>(() => undefined);
  const { minor } = words;
  const flood = useSharedValue(still ? 1 : 0);
  const y = useSharedValue(still ? 0 : -height);
  const sx = useSharedValue(1);
  const sy = useSharedValue(1);

  useEffect(() => {
    if (still) {
      buzz.done();
      return;
    }
    const timers: ReturnType<typeof setTimeout>[] = [];
    let stopCount: () => void = () => undefined;
    const at = (ms: number, run: () => void) =>
      timers.push(setTimeout(run, ms));
    flood.set(
      withTiming(1, { duration: 550, easing: Easing.bezier(0.6, 0, 0.15, 1) }),
    );
    // Falls, squashes, hops, settles: dr-drop's keyframes.
    y.set(
      withDelay(
        FALL_MS,
        withSequence(
          withTiming(0, {
            duration: 475,
            easing: Easing.bezier(0.5, 0, 0.9, 0.5),
          }),
          withDelay(
            125,
            withTiming(-34, { duration: 175, easing: Easing.out(Easing.quad) }),
          ),
          withTiming(0, { duration: 175, easing: Easing.in(Easing.quad) }),
        ),
      ),
    );
    const beats: [number, number, number][] = [
      [0.95, 1.08, 475],
      [1.24, 0.72, 125],
      [0.93, 1.08, 175],
      [1.09, 0.92, 175],
      [0.98, 1.02, 150],
      [1, 1, 150],
    ];
    const run = (i: 0 | 1) =>
      withDelay(
        FALL_MS,
        withSequence(
          ...beats.map((b) =>
            withTiming(b[i], { duration: b[2], easing: IN_OUT }),
          ),
        ),
      );
    sx.set(run(0));
    sy.set(run(1));
    at(LANDS_MS, () => {
      buzz.done();
      setBeat(1);
      if (minor !== null) stopCount = countUp(0n, minor, COUNT_MS, setShown);
    });
    at(FROM_MS, () => setBeat(2));
    at(NOTE_MS, () => setBeat(3));
    at(END_MS, () => setBeat(4));
    const end = () => {
      timers.forEach(clearTimeout);
      stopCount();
    };
    stop.current = end;
    return end;
    // Once per moment: its words don't change while it is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (beat === 4) readFrom(heading.current);
  }, [beat]);

  const finish = () => {
    if (beat === 4) return;
    stop.current();
    flood.set(1);
    y.set(0);
    sx.set(1);
    sy.set(1);
    setBeat(4);
  };

  const reach = Math.hypot(width / 2, height) * 1.02;
  const floods = useAnimatedStyle(() => ({
    transform: [{ scale: Math.max(0.001, flood.get()) }],
  }));
  const drops = useAnimatedStyle(() => ({
    transform: [
      { translateY: y.get() },
      { scaleX: sx.get() },
      { scaleY: sy.get() },
    ],
  }));
  const size = Math.min(300, width * 0.58, height * 0.36);
  const figure = minor === null || beat === 4 ? minor : shown;
  const long = minor !== null && formatNaira(minor).length > 8;
  const sum =
    minor === null
      ? 44
      : Math.min(long ? width * 0.14 : width * 0.19, height * 0.19, 130);
  return (
    <Modal
      transparent
      visible
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      supportedOrientations={['portrait', 'landscape']}
      onRequestClose={onDone}
    >
      <StatusBar style="dark" />
      <Animated.View
        style={[
          {
            position: 'absolute',
            width: reach * 2,
            height: reach * 2,
            borderRadius: reach,
            left: width / 2 - reach,
            top: height - reach,
            backgroundColor: BRAND.moment,
          },
          floods,
        ]}
      />
      <ScrollView
        testID="tip-moment"
        accessibilityViewIsModal
        contentContainerStyle={[
          styles.page,
          { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 26 },
        ]}
      >
        <Pressable
          style={styles.inside}
          onPress={finish}
          onAccessibilityEscape={onDone}
          accessible={false}
        >
          <Animated.View
            style={[
              { width: size, height: size, transformOrigin: '50% 92%' },
              drops,
            ]}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            <Image
              source={require('../../assets/heart/idle.webp')}
              style={[StyleSheet.absoluteFill, { opacity: beat === 0 ? 1 : 0 }]}
            />
            <Image
              source={require('../../assets/heart/squeeze.webp')}
              style={[StyleSheet.absoluteFill, { opacity: beat === 0 ? 0 : 1 }]}
            />
          </Animated.View>
          <Up on={beat >= 1} still={still}>
            <Txt
              ref={heading}
              color={BRAND.black}
              center
              weight={700}
              adjustsFontSizeToFit
              numberOfLines={minor === null ? 2 : 1}
              accessibilityRole="header"
              accessibilityLabel={
                minor === null
                  ? 'You got tipped.'
                  : `You got ${formatNaira(minor)}`
              }
              style={{
                marginTop: 10,
                fontSize: sum,
                lineHeight: sum * 1.12,
                letterSpacing: -sum * 0.06,
                // iOS cuts off as much of the last figure as the letters were drawn together.
                paddingHorizontal: sum * 0.06,
                ...(minor === null
                  ? null
                  : {
                      ...moneyFace(700),
                      fontVariant: ['tabular-nums'],
                    }),
              }}
            >
              {figure === null ? 'You got tipped.' : formatNaira(figure)}
            </Txt>
          </Up>
          {words.from && (
            <Up on={beat >= 2} still={still}>
              <Txt
                weight={700}
                color={BRAND.black}
                center
                style={{ marginTop: 10, fontSize: 19, lineHeight: 26 }}
              >
                {words.from}
              </Txt>
            </Up>
          )}
          {words.note && (
            <Up on={beat >= 3} still={still}>
              <Txt
                kind="note"
                color={BRAND.black}
                center
                style={{ marginTop: 18, maxWidth: 420 }}
              >
                {words.note}
              </Txt>
              {words.noteFrom && (
                <Txt
                  weight={700}
                  color={BRAND.black}
                  center
                  style={{ marginTop: 8, fontSize: 17 }}
                >
                  {words.noteFrom}
                </Txt>
              )}
            </Up>
          )}
          <Up on={beat >= 4} still={still} style={styles.acts}>
            <Button
              label={addBank ? 'Add my bank' : 'Done'}
              style={styles.act}
              onPress={addBank ?? onDone}
              light
            />
            {addBank && (
              <Button
                label="Later"
                kind="white"
                style={styles.act}
                onPress={onDone}
              />
            )}
          </Up>
        </Pressable>
      </ScrollView>
    </Modal>
  );
}

/** Fades up into its place when its turn comes; until then it holds the place, unseen and unread. */
function Up({
  on,
  still,
  style,
  children,
}: {
  on: boolean;
  still: boolean;
  style?: object;
  children: React.ReactNode;
}) {
  return (
    <Animated.View
      pointerEvents={on ? 'auto' : 'none'}
      accessibilityElementsHidden={!on}
      importantForAccessibility={on ? 'auto' : 'no-hide-descendants'}
      style={[
        {
          maxWidth: '100%',
          opacity: on ? 1 : 0,
          transform: [{ translateY: on ? 0 : 16 }],
        },
        still
          ? null
          : ({
              transitionProperty: ['opacity', 'transform'],
              transitionDuration: 450,
              transitionTimingFunction: 'ease-out',
            } as object),
        style,
      ]}
    >
      {children}
    </Animated.View>
  );
}

const IN = FadeInUp.duration(300).easing(EASE_OUT);
const OUT = FadeOutUp.duration(200).easing(EASE_OUT);

/** A tip while the person is busy: one line at the top that leaves by itself. */
export function TipLine({
  words,
  onSee,
  onGone,
}: {
  words: { who: string | null; rest: string; minor: bigint | null };
  onSee: () => void;
  onGone: (closed: boolean) => void;
}) {
  const insets = useSafeAreaInsets();
  const gone = useRef(onGone);
  useEffect(() => {
    gone.current = onGone;
  });
  useEffect(() => {
    buzz.done();
    const timer = setTimeout(() => gone.current(false), PILL_MS);
    return () => clearTimeout(timer);
  }, [words.who, words.rest, words.minor]);
  return (
    <Animated.View
      entering={IN}
      exiting={OUT}
      testID="tip-line"
      accessibilityLiveRegion="polite"
      style={[
        styles.line,
        {
          top: insets.top + 8,
          left: insets.left + 12,
          right: insets.right + 12,
        },
      ]}
    >
      <Image
        source={require('../../assets/heart/squeeze.webp')}
        style={{ width: 38, height: 38 }}
      />
      <Txt
        kind="small"
        color={BRAND.white}
        style={styles.lineWords}
        numberOfLines={3}
      >
        {words.who && (
          <Txt kind="small" weight={700} color={BRAND.white}>
            {words.who}{' '}
          </Txt>
        )}
        {words.rest}
        {words.minor !== null && (
          <> {<Money minor={words.minor} weight={700} />}</>
        )}
      </Txt>
      <Button label="See it" kind="white" small onPress={onSee} />
      <IconButton
        icon="x"
        label="Close"
        onPress={() => onGone(true)}
        plain
        color={BRAND.white}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  page: { flexGrow: 1 },
  inside: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 22,
  },
  acts: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    justifyContent: 'center',
    width: '100%',
    marginTop: 28,
  },
  act: { minWidth: 170, alignSelf: 'center' },
  line: {
    position: 'absolute',
    maxWidth: 460,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    paddingLeft: 12,
    paddingRight: 8,
    borderRadius: 24,
    borderCurve: 'continuous',
    backgroundColor: BRAND.black,
    borderWidth: 1,
    borderColor: '#ffffff33',
    boxShadow: '0 10px 30px #00000066',
  },
  lineWords: { flex: 1, minWidth: 0 },
});
