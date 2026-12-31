import { PixelRatio } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { DRAWN } from './icon-drawn';

export type IconName = keyof typeof DRAWN;

/** Decoration always: the words beside it, or the button's label, say what it is. It grows with the words. */
export function Icon({
  name,
  size = 20,
  color,
  width = 2,
  flip = false,
}: {
  name: IconName;
  size?: number;
  color: string;
  width?: number;
  /** Turned round: the arrow the other way. */
  flip?: boolean;
}) {
  const [how, d] = DRAWN[name];
  const grown = Math.round(
    size * Math.min(Math.max(PixelRatio.getFontScale(), 1), 1.5),
  );
  return (
    <Svg
      width={grown}
      height={grown}
      viewBox="0 0 24 24"
      fill="none"
      style={flip ? { transform: [{ rotate: '180deg' }] } : undefined}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Path
        d={d}
        {...(how === 'fill'
          ? { fill: color, fillRule: 'evenodd' as const }
          : {
              stroke: color,
              strokeWidth: Math.min(width, 2.4),
              strokeLinecap: 'round' as const,
              strokeLinejoin: 'round' as const,
            })}
      />
    </Svg>
  );
}
