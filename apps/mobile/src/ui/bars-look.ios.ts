import type { ViewStyle } from 'react-native';
import { BRAND, useTheme } from './theme';

export const BAR_SHAPE = {
  borderRadius: 6,
  borderCurve: 'continuous',
} satisfies ViewStyle;
export function useBarColour(): (on: boolean) => string {
  const t = useTheme();
  return (on) => (on ? BRAND.purple : t.dark ? '#5a4a86' : BRAND.lilac);
}
