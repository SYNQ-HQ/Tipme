import {
  createContext,
  useContext,
  type ComponentRef,
  type ReactNode,
  type Ref,
} from 'react';
import {
  AccessibilityInfo,
  Platform,
  Text,
  type StyleProp,
  type TextProps,
  type TextStyle,
} from 'react-native';

export const FONT = {
  500: 'Manrope_500Medium',
  600: 'Manrope_600SemiBold',
  700: 'Manrope_700Bold',
  800: 'Manrope_800ExtraBold',
} as const;
/** Money: Inter, which draws ₦ and has figures of one width (owner, 17 Nov 2026). */
export const MONEY_FONT = {
  500: 'Inter_500Medium',
  600: 'Inter_600SemiBold',
  700: 'Inter_700Bold',
  800: 'Inter_700Bold',
} as const;
export type Weight = keyof typeof FONT;

/** size, line height (a multiple), letter spacing (in ems) and weight, from the approved board. */
const KINDS = {
  body: [16, 1.5, 0, 500],
  small: [14.5, 1.4, 0, 500],
  tiny: [14, 1.35, 0, 500],
  label: [13, 1.3, 0, 600],
  strong: [15.5, 1.35, 0, 700],
  button: [16, 1.2, 0, 700],
  card: [17, 1.35, -0.02, 700],
  panel: [21, 1.2, -0.03, 700],
  sheet: [23, 1.15, -0.035, 700],
  lead: [22, 1.15, -0.04, 700],
  title: [28, 1.2, -0.045, 700],
  figure: [27, 1.15, -0.04, 700],
  big: [36, 1.08, -0.045, 700],
  balance: [54, 1.1, -0.055, 700],
  note: [25, 1.18, -0.035, 700],
} as const satisfies Record<string, readonly [number, number, number, Weight]>;
export type Kind = keyof typeof KINDS;

/** The weight and size a piece of money inside a sentence takes on. */
const Around = createContext<{ kind: Kind; weight: Weight }>({
  kind: 'body',
  weight: 500,
});
export const useAround = () => useContext(Around);

export function typeStyle(kind: Kind, weight?: Weight): TextStyle {
  const [size, line, spacing, own] = KINDS[kind];
  return {
    fontFamily: FONT[weight ?? own],
    fontSize: size,
    lineHeight: Math.round(size * line),
    letterSpacing: size * spacing,
    // Android cuts a letter's tail at the edge of its box when lines are this close: room for it, given
    // back outside the box so nothing moves.
    ...(Platform.OS === 'android' && line < 1.25
      ? {
          paddingBottom: Math.ceil(size * 0.15),
          marginBottom: -Math.ceil(size * 0.15),
        }
      : null),
  };
}

/** Every word in the app. Text grows with the phone's own text size; the largest figures stop at 1.3. */
export function Txt({
  kind = 'body',
  weight,
  color,
  center,
  style,
  children,
  ...rest
}: Omit<TextProps, 'style'> & {
  kind?: Kind;
  weight?: Weight;
  color?: string;
  center?: boolean;
  style?: StyleProp<TextStyle>;
  children?: ReactNode;
  ref?: Ref<ComponentRef<typeof Text>>;
}) {
  const set = typeStyle(kind, weight);
  return (
    <Around value={{ kind, weight: weight ?? KINDS[kind][3] }}>
      <Text
        maxFontSizeMultiplier={(set.fontSize ?? 16) >= 34 ? 1.3 : 2}
        {...rest}
        style={[
          set,
          color ? { color } : null,
          center ? { textAlign: 'center' } : null,
          style,
        ]}
      >
        {children}
      </Text>
    </Around>
  );
}

export type TextHandle = ComponentRef<typeof Text>;
/** Puts a screen reader on these words: a sheet opened, or a moment ended. */
export function readFrom(words: TextHandle | null): void {
  if (words) AccessibilityInfo.sendAccessibilityEvent(words, 'focus');
}
