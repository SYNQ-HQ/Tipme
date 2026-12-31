import { StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

/** How far down the purple goes before anything is on it: the launch screen's own (plugins/launch-screen.js). */
export const TOP = 277;

/** The purple behind the balance, and on the launch screen. */
export function Purple() {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id="purple" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#823cfb" />
            <Stop offset="1" stopColor="#6a1fe8" />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#purple)" />
      </Svg>
    </View>
  );
}
