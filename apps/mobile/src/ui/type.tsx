import {
  createContext,
  useContext,
  type ComponentRef,
  type ReactNode,
  type Ref,
} from 'react';
import {
  AccessibilityInfo,
  Text,
  type StyleProp,
  type TextProps,
  type TextStyle,
} from 'react-native';
import { useTheme } from './theme';

/** On Android every word is in TipMe's own letters: Google leaves an app its own. */
export const FONT = {
  500: 'Manrope_500Medium',
  600: 'Manrope_600SemiBold',
  700: 'Manrope_700Bold',
  800: 'Manrope_800ExtraBold',
} as const;
export const MONEY_FONT = {
  500: 'Inter_500Medium',
  600: 'Inter_600SemiBold',
  700: 'Inter_700Bold',
  800: 'Inter_700Bold',
} as const;
export type Weight = keyof typeof FONT;
/** The letters money is written in: Inter, with figures of one width. */
export const moneyFace = (weight: Weight): TextStyle => ({
  fontFamily: MONEY_FONT[weight],
  fontVariant: ['tabular-nums'],
});

/** Google's sizes: size, line height, weight. The names are the iPhone's (type.ios.tsx). */
const KINDS = {
  body: [16, 23, 500],
  small: [14, 20, 500],
  tiny: [14, 20, 500],
  label: [14, 20, 600],
  strong: [16, 24, 700],
  button: [16, 22, 700],
  // Above a part of a page, small and quiet.
  card: [14, 20, 700],
  panel: [20, 28, 600],
  sheet: [22, 28, 600],
  lead: [24, 32, 600],
  title: [28, 36, 600],
  figure: [28, 36, 700],
  big: [45, 52, 700],
  balance: [45, 54, 700],
  note: [18, 26, 600],
} as const satisfies Record<string, readonly [number, number, Weight]>;
export type Kind = keyof typeof KINDS;
/** Kinds that are nearly always an amount, so the words beside it stand on its line. */
const MONEY: ReadonlySet<Kind> = new Set(['figure', 'big', 'balance']);

/** The weight and size a piece of money inside a sentence takes on. */
const ALONE: { kind: Kind; weight: Weight } = { kind: 'body', weight: 500 };
const Around = createContext(ALONE);
export const useAround = () => useContext(Around);

export function typeStyle(kind: Kind, weight?: Weight): TextStyle {
  const [size, line, own] = KINDS[kind];
  return {
    fontFamily: (MONEY.has(kind) ? MONEY_FONT : FONT)[weight ?? own],
    fontSize: size,
    lineHeight: line,
    letterSpacing: MONEY.has(kind) ? size * -0.02 : 0,
  };
}

/** Every word in the app. It grows with the phone's own text size: what is read to twice, a title less. */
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
  const t = useTheme();
  // Unsaid, words are as dark as the page's own; inside other words they are what those are.
  const alone = useAround() === ALONE;
  const ink = color ?? (alone ? t.ink : undefined);
  const [size, , own] = KINDS[kind];
  return (
    <Around value={{ kind, weight: weight ?? own }}>
      <Text
        maxFontSizeMultiplier={size >= 20 ? 1.45 : 2}
        {...rest}
        style={[
          // Inside other words, what isn't said is theirs.
          alone || kind !== 'body' || weight ? typeStyle(kind, weight) : null,
          ink ? { color: ink } : null,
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
