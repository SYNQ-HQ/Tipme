import type { StudioStyleId } from '@tipme/contracts';
import { FONT, MONEY_FONT, Txt } from '~/ui/type';

const LETTERS: Record<
  StudioStyleId,
  readonly [ground: string, ink: string, font: string]
> = {
  classic: ['#f3f2ee', '#000000', FONT[800]],
  clear: ['#f5f5f7', '#1d1d1f', MONEY_FONT[600]],
  journal: ['#ffffff', '#1c1b1a', 'Georgia-Bold'],
  linen: ['#f6f1e8', '#2b2520', 'Georgia-Bold'],
  stage: ['#0f0f12', '#f4f4f6', FONT[700]],
  signboard: ['#faf8f3', '#17150f', FONT[800]],
  sprint: ['#ffffff', '#111111', MONEY_FONT[700]],
  tiles: ['#eeeef1', '#1d1d1f', MONEY_FONT[600]],
  horizon: ['#ffffff', '#171a20', MONEY_FONT[500]],
  creator: ['#f7f5fc', '#17131f', FONT[800]],
  professional: ['#f2efea', '#16151a', MONEY_FONT[500]],
};
export const GROUND = Object.fromEntries(
  Object.entries(LETTERS).map(([style, [ground]]) => [style, ground]),
) as Record<StudioStyleId, string>;

/** A style in two letters, as the page writes a name: on its ground, in its ink and its own letters. */
export function Letters({ style }: { style: StudioStyleId }) {
  const [, ink, font] = LETTERS[style];
  return (
    <Txt
      color={ink}
      maxFontSizeMultiplier={1}
      style={{ fontSize: 32, lineHeight: 42, fontFamily: font }}
    >
      Aa
    </Txt>
  );
}
