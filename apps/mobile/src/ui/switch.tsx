import { StyleSheet, View, type ViewStyle } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import { useTheme } from './theme';

/** Google's switch, drawn: the row around it is what is pressed (list.tsx). The knob grows as it goes on. */
export function Switched({ on, off = false }: { on: boolean; off?: boolean }) {
  const t = useTheme();
  const still = useReducedMotion();
  const moves = still ? null : styles.moves;
  return (
    <View
      testID="switch"
      style={[
        styles.track,
        {
          backgroundColor: on ? t.main : t.top,
          borderColor: on ? t.main : t.edge,
        },
        off ? styles.off : null,
      ]}
    >
      <Animated.View
        style={[
          styles.knob,
          moves,
          {
            backgroundColor: on ? t.mainInk : t.edge,
            transform: [{ translateX: on ? 20 : 0 }, { scale: on ? 1 : 2 / 3 }],
          },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    width: 52,
    height: 32,
    borderRadius: 16,
    borderWidth: 2,
    justifyContent: 'center',
    paddingHorizontal: 2,
  },
  off: { opacity: 0.4 },
  knob: { width: 24, height: 24, borderRadius: 12 },
  moves: {
    transitionProperty: ['transform', 'backgroundColor'],
    transitionDuration: 200,
    transitionTimingFunction: 'ease-out',
  } as ViewStyle,
});
