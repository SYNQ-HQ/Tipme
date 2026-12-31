import { Icon } from './icon';
import { Press } from './press';
import { TAP, useTheme } from './theme';
import type { StepArrowProps } from './step-arrow-props';

/** To the stretch of time before, or the one after: one chevron, either way round. */
export function StepArrow({ label, onPress }: StepArrowProps) {
  const t = useTheme();
  return (
    <Press
      accessibilityLabel={label}
      accessibilityState={{ disabled: !onPress }}
      disabled={!onPress}
      onPress={onPress ?? undefined}
      style={{
        width: TAP,
        height: TAP,
        borderRadius: TAP / 2,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Icon
        name="chev"
        flip={label === 'Earlier'}
        color={onPress ? t.cardInk : t.cardLine}
        size={24}
      />
    </Press>
  );
}
