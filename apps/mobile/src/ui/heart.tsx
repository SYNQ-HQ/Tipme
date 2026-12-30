import { Image } from 'expo-image';
import type { ComponentProps } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import type { HeartMood } from '@/components/dashboard-redesign/heart';

/**
 * How the heart looks (apps/web/src/components/dashboard-redesign/heart.tsx, whose art and faces these
 * are): glad, puzzled, busy, sorry. Never on a failed payment or withdrawal (owner, 24 Dec 2026).
 */
export const MOODS: Record<
  HeartMood,
  { eyes: [number, number]; mouth: string; brows: string[] }
> = {
  glad: { eyes: [0, 0], mouth: 'M250 334Q320 384 393 334', brows: [] },
  wonder: {
    eyes: [10, -9],
    mouth: 'M290 352Q305 338 320 350T350 348',
    brows: ['M214 214Q240 192 272 204', 'M366 192Q396 170 424 192'],
  },
  busy: {
    eyes: [0, 7],
    mouth: 'M300 350L342 350',
    brows: ['M218 222Q246 214 274 224', 'M364 224Q392 214 420 222'],
  },
  oops: {
    eyes: [-4, 3],
    mouth: 'M282 362Q320 328 360 362',
    brows: ['M212 226Q240 220 268 198', 'M372 198Q400 220 428 226'],
  },
};
const EYES = [249, 389] as const;

export function Heart({
  mood,
  size = 120,
  look,
  onShown,
}: {
  mood: HeartMood;
  size?: number;
  /** Moves the eyes (ui/live-heart.ios.tsx). */
  look?: ComponentProps<typeof Animated.View>['style'];
  /** Its picture is on the screen. */
  onShown?: () => void;
}) {
  const face = MOODS[mood];
  const u = size / 640;
  return (
    <View
      style={{ width: size, height: size }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Image
        source={require('../../assets/heart/blank.webp')}
        onDisplay={onShown}
        style={StyleSheet.absoluteFill}
      />
      <Animated.View style={[StyleSheet.absoluteFill, look]}>
        {EYES.map((x) => (
          <Image
            key={x}
            source={require('../../assets/heart/eye.webp')}
            contentFit="contain"
            style={{
              position: 'absolute',
              left: (x - 29.5 + face.eyes[0]) * u,
              top: (237 + face.eyes[1]) * u,
              width: 59 * u,
              height: 70 * u,
            }}
          />
        ))}
      </Animated.View>
      <Svg viewBox="0 0 640 640" style={StyleSheet.absoluteFill}>
        <Path
          d={face.mouth}
          transform="translate(0 8)"
          stroke="#a26bff"
          strokeWidth={13}
          strokeLinecap="round"
          fill="none"
        />
        <Path
          d={face.mouth}
          stroke="#0d0713"
          strokeWidth={15}
          strokeLinecap="round"
          fill="none"
        />
        {face.brows.map((brow) => (
          <Path
            key={brow}
            d={brow}
            stroke="#1d1330"
            strokeWidth={12}
            strokeLinecap="round"
            fill="none"
          />
        ))}
      </Svg>
    </View>
  );
}
