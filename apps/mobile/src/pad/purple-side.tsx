import { useState, type ReactNode } from 'react';
import { Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Wordmark } from '~/ui/avatar';
import { LiveHeart } from '~/ui/live-heart';
import { Purple } from '~/ui/purple';
import { BRAND } from '~/ui/theme';
import { isPad, useRoom } from './room';
import {
  QuestionContext,
  SideFaceContext,
  WidthContext,
  type SideFace,
} from './width';

const SHARE = 0.44;

/**
 * Opening the app on an iPad (the board, batch 29): the purple keeps one side with the heart on it, and the
 * questions take turns on the other. In a narrow window there is only the question, as on an iPhone, and
 * nothing typed goes when the window is pulled.
 */
export function PurpleSide({ children }: { children: ReactNode }) {
  const room = useRoom();
  // An Android tablet held upright has the question alone, in the middle.
  const pad = Platform.OS === 'android' ? room === 'wide' : room !== 'phone';
  const { width } = useWindowDimensions();
  const [face, setFace] = useState<SideFace>('glad');
  if (!isPad()) return children;
  const side = Math.round(width * SHARE);
  return (
    <View style={styles.all}>
      {pad && <Side key="side" width={side} face={face} />}
      <View key="question" style={styles.fill}>
        <WidthContext
          value={room === 'phone' ? null : pad ? width - side : width}
        >
          <QuestionContext value={room !== 'phone'}>
            <SideFaceContext value={pad ? setFace : null}>
              {children}
            </SideFaceContext>
          </QuestionContext>
        </WidthContext>
      </View>
    </View>
  );
}

function Side({ width, face }: { width: number; face: SideFace }) {
  const { top } = useSafeAreaInsets();
  const { height, progress } = useReanimatedKeyboardAnimation();
  // The keyboard is as wide as the screen: the heart stands in the middle of what it leaves.
  const over = useAnimatedStyle(() => ({
    transform: [
      { translateY: height.get() / 2 },
      { scale: 1 - 0.3 * progress.get() },
    ],
  }));
  return (
    <View testID="purple-side" style={[styles.side, { width }]}>
      <Purple />
      <View style={[styles.logo, { top: top + 28 }]}>
        <Wordmark ink={BRAND.white} accent={BRAND.white} height={30} />
      </View>
      <Animated.View style={over}>
        {face !== 'none' && (
          <LiveHeart
            testID="side-heart"
            mood={face}
            size={Math.min(300, width * 0.62)}
          />
        )}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  all: { flex: 1, flexDirection: 'row' },
  fill: { flex: 1 },
  side: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    ...(Platform.OS === 'android'
      ? { borderTopRightRadius: 32, borderBottomRightRadius: 32 }
      : null),
  },
  logo: { position: 'absolute', left: 40 },
});
