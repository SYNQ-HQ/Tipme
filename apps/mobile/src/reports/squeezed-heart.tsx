import { Image } from 'expo-image';
import { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

const TIME = 380;
const ease = Easing.bezier(0.3, 0, 0.2, 1);
const over = (part: number) => ({ duration: TIME * part, easing: ease });

/** The heart with its eyes open, or shut in a happy squeeze. Each new `beat` is one squeeze. */
export function SqueezedHeart({
  shut,
  beat,
  size,
}: {
  shut: boolean;
  beat: number;
  size: number;
}) {
  const still = useReducedMotion();
  const x = useSharedValue(1);
  const y = useSharedValue(1);
  useEffect(() => {
    if (beat === 0 || still) return;
    x.value = withSequence(
      withTiming(1.09, over(0.35)),
      withTiming(0.97, over(0.35)),
      withTiming(1, over(0.3)),
    );
    y.value = withSequence(
      withTiming(0.88, over(0.35)),
      withTiming(1.04, over(0.35)),
      withTiming(1, over(0.3)),
    );
  }, [beat, still, x, y]);
  const squeezed = useAnimatedStyle(() => ({
    transform: [{ scaleX: x.value }, { scaleY: y.value }],
  }));
  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[{ width: size, height: size }, squeezed]}
    >
      <Image
        source={require('../../assets/heart/idle.webp')}
        style={[StyleSheet.absoluteFill, shut ? styles.gone : null]}
      />
      <Image
        source={require('../../assets/heart/squeeze.webp')}
        style={[StyleSheet.absoluteFill, shut ? null : styles.gone]}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({ gone: { opacity: 0 } });
