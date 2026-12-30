import Svg, { Path } from 'react-native-svg';
import { PATHS } from './icon-paths';

export type IconName = keyof typeof PATHS;

/** Decoration always: the words beside it, or the button's label, say what it is. */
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
  /** Turned round: the "back" arrow is the chevron the other way. */
  flip?: boolean;
}) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      style={flip ? { transform: [{ rotate: '180deg' }] } : undefined}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Path
        d={PATHS[name]}
        stroke={color}
        strokeWidth={width}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}
