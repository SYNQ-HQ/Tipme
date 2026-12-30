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

/** Manrope is for what people wrote and for hello. Everything read or tapped is in the phone's own letters. */
export const FONT = {
  500: 'Manrope_500Medium',
  600: 'Manrope_600SemiBold',
  700: 'Manrope_700Bold',
  800: 'Manrope_800ExtraBold',
} as const;
/** For pictures of the website's pages, which are drawn as the website draws them. */
export const MONEY_FONT = {
  500: 'Inter_500Medium',
  600: 'Inter_600SemiBold',
  700: 'Inter_700Bold',
  800: 'Inter_700Bold',
} as const;
export type Weight = keyof typeof FONT;
/** The screens' own weights in the phone's letters. Their everyday weight, 500, is Apple's regular. */
const HEAVY = { 500: '400', 600: '600', 700: '700', 800: '800' } as const;
/** The letters money is written in on this phone: its own, with figures of one width. */
export const moneyFace = (weight: Weight): TextStyle => ({
  fontWeight: HEAVY[weight],
  fontVariant: ['tabular-nums'],
});

type Ramp = NonNullable<TextProps['dynamicTypeRamp']>;
/** Apple's text styles: size, line height, weight, and how it grows with the phone's own text size. */
const KINDS = {
  body: [17, 22, '400', 'body'],
  small: [15, 20, '400', 'subheadline'],
  tiny: [13, 18, '400', 'footnote'],
  label: [13, 18, '600', 'footnote'],
  strong: [17, 22, '600', 'headline'],
  button: [17, 22, '600', 'headline'],
  card: [20, 25, '700', 'title3'],
  panel: [20, 25, '700', 'title3'],
  sheet: [17, 22, '600', 'headline'],
  lead: [22, 28, '700', 'title2'],
  title: [34, 41, '700', 'largeTitle'],
  figure: [28, 34, '700', 'title1'],
  big: [34, 41, '700', 'largeTitle'],
  balance: [48, 54, '700', 'largeTitle'],
  note: [26, 33, '600', 'title1'],
} as const satisfies Record<
  string,
  readonly [number, number, TextStyle['fontWeight'], Ramp]
>;
export type Kind = keyof typeof KINDS;

/** The weight and size a piece of money inside a sentence takes on. */
const ALONE: { kind: Kind; weight: Weight } = { kind: 'body', weight: 500 };
const Around = createContext(ALONE);
export const useAround = () => useContext(Around);
/** Money beside ordinary words is as heavy as they are. */
const near = (weight: string): Weight =>
  weight === '400' ? 500 : (Number(weight) as Weight);

export function typeStyle(kind: Kind, weight?: Weight): TextStyle {
  const [size, line, own] = KINDS[kind];
  const wrote = kind === 'note';
  return {
    ...(wrote
      ? { fontFamily: FONT[weight ?? 600], letterSpacing: size * -0.03 }
      : { fontWeight: weight ? HEAVY[weight] : own }),
    fontSize: size,
    lineHeight: line,
  };
}

/** Every word in the app. Text grows with the phone's own text size, each kind at Apple's rate. */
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
  const set = typeStyle(kind, weight);
  // Unsaid, words are as dark as the page's own; inside other words they are what those are.
  const alone = useAround() === ALONE;
  const ink = color ?? (alone ? t.ink : undefined);
  const [size, , own, ramp] = KINDS[kind];
  return (
    <Around value={{ kind, weight: weight ?? near(own) }}>
      <Text
        dynamicTypeRamp={ramp}
        maxFontSizeMultiplier={size >= 20 ? 1.5 : 2.1}
        {...rest}
        style={[
          set,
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
