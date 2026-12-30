import { BlurView } from 'expo-blur';
import {
  GlassView,
  isGlassEffectAPIAvailable,
  isLiquidGlassAvailable,
} from 'expo-glass-effect';
import { useEffect, useState, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  Platform,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useTheme } from './theme';

/**
 * What a floating control is made of on this phone: Apple's Liquid Glass (iOS 26 and later), the
 * frosted blur older iPhones have, or the design's plain see-through tile (Android, and anyone who asked
 * their phone for less transparency). Android's own bars and motion come from the system itself.
 */
export type Material = 'glass' | 'blur' | 'plain';
export function materialFor(o: {
  os: string;
  liquid: boolean;
  lessTransparency: boolean;
}): Material {
  if (o.lessTransparency || o.os !== 'ios') return 'plain';
  return o.liquid ? 'glass' : 'blur';
}

const LIQUID =
  Platform.OS === 'ios' &&
  isLiquidGlassAvailable() &&
  isGlassEffectAPIAvailable();

export function useMaterial(): Material {
  const [less, setLess] = useState(false);
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    let here = true;
    void AccessibilityInfo.isReduceTransparencyEnabled().then(
      (on) => here && setLess(on),
    );
    const sub = AccessibilityInfo.addEventListener(
      'reduceTransparencyChanged',
      setLess,
    );
    return () => {
      here = false;
      sub.remove();
    };
  }, []);
  return materialFor({
    os: Platform.OS,
    liquid: LIQUID,
    lessTransparency: less,
  });
}

/**
 * A floating surface on the ground: the four jobs on Home, the bell, a sheet's close button. Only
 * controls are glass, as Apple asks; cards people read stay solid black and what they change stays
 * white, so words never sit on a moving background.
 */
export function Glass({
  children,
  style,
  radius,
  on = 'ground',
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  radius: number;
  /** What it floats over: the coloured ground, or a white sheet. */
  on?: 'ground' | 'sheet';
}) {
  const theme = useTheme();
  const material = useMaterial();
  const shape: ViewStyle = { borderRadius: radius, overflow: 'hidden' };
  const plain = on === 'sheet' ? theme.sheetTile : theme.tile;
  if (material === 'glass')
    return (
      <GlassView
        isInteractive
        glassEffectStyle="regular"
        colorScheme={
          on === 'sheet' && theme.look !== 'dark'
            ? 'light'
            : theme.dark
              ? 'dark'
              : 'light'
        }
        tintColor={on === 'sheet' ? undefined : theme.tile}
        style={[{ borderRadius: radius }, style]}
      >
        {children}
      </GlassView>
    );
  return (
    <View style={[shape, { backgroundColor: plain }, style]}>
      {material === 'blur' && on === 'ground' && (
        <BlurView
          intensity={24}
          tint={theme.dark ? 'dark' : 'light'}
          style={[StyleSheet.absoluteFill, { opacity: 0.5 }]}
        />
      )}
      {children}
    </View>
  );
}
