import type { ThanksStyle } from '@tipme/contracts';
import { BRAND } from '~/ui/theme';

export const STYLES = [
  { id: 'paper', label: 'Paper' },
  { id: 'violet', label: 'Violet' },
  { id: 'night', label: 'Night' },
] as const satisfies readonly { id: ThanksStyle; label: string }[];
/** The card a supporter gets: its own colours, whatever the app's look is. */
export const CARD: Record<ThanksStyle, { ground: string; ink: string }> = {
  paper: { ground: '#f7f4ee', ink: BRAND.black },
  violet: { ground: BRAND.purple, ink: BRAND.white },
  night: { ground: BRAND.black, ink: BRAND.white },
};
