import type { ViewStyle } from 'react-native';
import { useTheme } from './theme';

/** A chart's bars as Google draws them: a little round at the top, on a flat foot. */
export const BAR_SHAPE = {
  borderRadius: 4,
  borderTopLeftRadius: 8,
  borderTopRightRadius: 8,
} satisfies ViewStyle;
export function useBarColour(): (on: boolean) => string {
  const t = useTheme();
  return (on) => (on ? t.main : t.fill);
}
